'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {setTimeout:delay}=require('node:timers/promises');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-runtime-'));
const {runtime}=require('../src/pi/runtime.cjs'),{configure}=require('../src/pi/config.cjs');
const {query}=require('../src/pi/usage.cjs');
const demo=()=>runtime(configure({project:'offline',demo:true,budget:5}));
async function until(check,attempts=150){
  for(let i=0;i<attempts;i++){const r=check();if(r)return r;await delay(50)}
  assert.fail('timed out');
}
test('separate workers survive host loss, real SQLite overlaps and no duplicate usage',async t=>{
  // Three separate processes need not start within one demo reply time on a
  // busy machine. Synchronize these three synthetic replies in the fixture.
  const {ChildProcess}=require('node:child_process'),launch=ChildProcess.prototype.spawn;
  const gate=path.join(__dirname,'fixtures','pi-demo-barrier.cjs');
  const hook=t.mock.method(ChildProcess.prototype,'spawn',function(options){
    assert.deepEqual(options.args.slice(1),[require.resolve('../src/pi/runtime.cjs'),'worker']);
    options.args.splice(1,0,'--require',gate);
    return launch.call(this,options);
  });
  const r=demo();
  r.c.focus('agy');
  const [a,b]=await Promise.all(['claude','codex'].map(target=>r.submit({task:'shared',target,
    step:target,background:true,prompt:'line\n'+target})));
  let f,reopen;
  try{
    await until(()=>[a,b].every(j=>r.c.job(j.id).dispatched),400);
    await delay(1050); // Deliberately start the third after the nominal 900 ms.
    f=await r.submit({task:'foreground',prompt:'typed while busy'});
    reopen=demo();
    assert.equal(hook.mock.callCount(),3);
    await until(()=>reopen.c.job(f.id).dispatched,400);
    assert.equal(reopen.c.status().focus,'agy');
    assert.equal(reopen.c.status().pending.length,3);
    assert.equal(query({scope:'task',task:'shared',project:'offline'}).inFlight,2);
  }finally{
    hook.mock.restore();
    fs.writeFileSync(path.join(home,'release-demo'),'go');
  }
  await until(()=>!reopen.c.status().pending.length);
  const [x,y,z]=[a,b,f].map(j=>reopen.c.job(j.id));
  for(const j of [x,y,z]){
    assert.equal(j.state,'returned');assert.ok(j.dispatched<j.finished);assert.ok(!j.meterGap);
    assert.equal(j.source,'demo');assert.ok(!j.prompt);
    reopen.c.receive(j.id,{state:'returned',output:j.output});
  }
  assert.ok(Math.max(x.dispatched,y.dispatched,z.dispatched)<Math.min(x.finished,y.finished,z.finished));
  assert.match(x.output,/line\nclaude/);assert.match(y.output,/line\ncodex/);assert.match(z.output,/typed while busy/);
  const usage=query({scope:'task',task:'shared',project:'offline'});
  assert.equal(usage.calls,2);assert.equal(usage.inFlight,0);
  assert.equal(usage.metrics.total.full,'UNKNOWN');
  assert.equal(query({scope:'session',session:r.c.status().session,project:'offline'}).calls,1);
});
test('default deny; wrong platforms, unsigned destinations, missing credit assurance stay offline',()=>{
  const raw={project:'example',routes:['codex','agy','claude','ds','kimi'].map(target=>({
    id:target,target,model:'sample',effort:'low',authorized:true,billing:'subscription',online:true,location:'cloud'}))};
  const r=runtime(configure(raw,{}));
  assert.ok(r.c.status().routes.every(s=>s.state!=='idle'));
  assert.throws(()=>r.c.reserve({prompt:'text'}));
  assert.throws(()=>configure({...raw,demo:true}));
  assert.throws(()=>configure({...raw,routes:[...raw.routes,...raw.routes]}));
});
test('unclaimed handoff, lost launch and confirmed uncertainty are recoverable without redispatch',()=>{
  const {c}=demo(),q={target:'agy',prompt:'draft',task:'lost',background:true};
  const a=c.reserve(q);
  c.pause(true); c.pause(false);
  assert.equal(c.claim(a.id),false);
  const b=c.reserve({...q,retry:true});
  assert.ok(c.claim(b.id));assert.ok(c.permit(b.id));assert.equal(c.permit(b.id),false);
  assert.throws(()=>c.reconcile(b.id,{state:'not_sent',confirmed:true,evidence:'one'}));
  c.receive(b.id,{state:'unknown'});
  assert.throws(()=>c.reconcile(b.id,{state:'not_sent',confirmed:false,evidence:'one'}));
  assert.equal(c.reconcile(b.id,{state:'not_sent',confirmed:true,evidence:'one'}).state,'blocked');
  const j=c.reserve({...q,retry:true});
  c.claim(j.id);c.permit(j.id);c.receive(j.id,{state:'returned',output:'good'});
  assert.equal(c.job(j.id).attempt,3);
});

test('Go sample: DS alone is eligible, only original candidate can close, stale source invalidates final ticket',()=>{
  const raw=require('../config/pi.example.json');
  const enabled=r=>({...r,authorized:true,online:true,readOnlyVerified:true,billing:'subscription',
    expiresAt:Date.now()+60000,pinnedOnly:true});
  const env={SUMMON_PI_ENABLE:'ds-go,kimi-final',SUMMON_PI_SUBSCRIPTION:'no-overage',SUMMON_PI_GO:'balance-off'};
  const single=configure({...raw,routes:raw.routes.map(r=>r.target==='ds'?enabled(r):r)},env);
  assert.equal(runtime(single).c.status().routes.find(r=>r.target==='ds').state,'idle');
  const config=configure({project:'pinned',routes:raw.routes.filter(r=>r.pool==='go').map(enabled)},env);
  const c=runtime(config).c;
  const q={task:'sample',prompt:'candidate',target:'ds',location:'local',reason:'local-cli',general:true};
  const d=c.reserve(q);
  c.claim(d.id);c.permit(d.id);const src=c.receive(d.id,{state:'returned',output:'candidate'});
  const review={...q,target:'kimi',step:'review',candidate:d.id,candidateDigest:src.digest,phase:'review',acceptance:true};
  const first=c.reserve(review);c.claim(first.id);c.permit(first.id);
  const reply=c.receive(first.id,{state:'returned',output:'looks fine'});
  assert.throws(()=>c.review(reply.id,{version:1,digest:reply.digest}));
  const second=c.reserve({...review,step:'review-2'});
  const lock=c.control('ds','take');c.control('ds','release',lock.epoch);
  assert.equal(c.claim(second.id),false);assert.equal(c.permit(second.id),false);
});
test('single route and budget one remain usable after paused unclaimed handoff',()=>{
  const cfg=configure({project:'pause-one',budget:1,demo:true});cfg.routes=cfg.routes.slice(0,1);
  const c=runtime(cfg).c,q={target:'auto',task:'test',prompt:'pending'};
  c.reserve(q);c.pause(true);c.pause(false);
  const second=c.reserve({...q,retry:true});assert.ok(c.claim(second.id));assert.ok(c.permit(second.id));
  c.receive(second.id,{state:'returned',output:'done'});
  assert.throws(()=>c.reserve({...q,step:'extra'}),/budget/);
});
