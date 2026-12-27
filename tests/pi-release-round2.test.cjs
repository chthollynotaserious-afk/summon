'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-rc2-'));
const {controller}=require('../src/pi/control.cjs'),{runtime}=require('../src/pi/runtime.cjs');
const {command}=require('../src/pi/commands.cjs'),u=require('../src/pi/usage.cjs');
const base={effort:'low',location:'cloud',authorized:true,billing:'subscription',online:true,tools:['text']};
const go={...base,id:'ds',target:'ds',location:'local',pool:'go',model:'opencode-go/deepseek-v4.1-flash'};
const req={target:'ds',location:'local',reason:'local-cli',general:true,prompt:'sample'};
const approve=async()=>true;
const manual={...base,id:'remote',target:'agy',manual:true,model:'gemini-4-neon-low',noExtraCost:true,
  remote:{verified:true,project:'fixture',conversation:'test'}};
const by=(project,opts={})=>u.query({project,scope:'project',details:true,...opts});
test('undated expiry survives older observations and cannot undo a later verified renewal',()=>{
  const now=Date.now();
  const make=(project,expiresAt,subscriptionObservedAt)=>controller({project,routes:[{...go,expiresAt,subscriptionObservedAt}]});
  const inspect=c=>c.status().routes[0].state;
  const first=make('old',now-1000),prior=make('prior',now+60000,now-60000);
  assert.equal(inspect(first),'exhausted');assert.equal(inspect(make('other',now+60000)),'exhausted');
  assert.equal(inspect(prior),'exhausted');assert.throws(()=>prior.reserve(req));
  assert.equal(inspect(make('tie',now+60000,now-1000)),'exhausted');
  const fresh=make('new',now+60000,now-100);
  assert.equal(inspect(fresh),'idle');
  assert.equal(inspect(first),'exhausted');assert.equal(inspect(fresh),'idle');
  const j=fresh.reserve(req);fresh.claim(j.id);inspect(first);assert.ok(fresh.permit(j.id));
  fresh.receive(j.id,{state:'returned',output:'done'});
});
test('tied handoff receipts preserve the accepted text but surface disputed token counts',async()=>{
  const project='manual',r=runtime({project,routes:[manual]});
  const h=JSON.parse(await command(r,'handoff agy ping',approve));
  const send=(n,response='ok')=>command(r,'agy-receipt '+JSON.stringify({localId:h.id,
    project:'fixture',conversation_id:'test',status:'SUCCESS',response,usage:{total_tokens:n}}),approve);
  await send(12);const before=by(project);await send(12);
  assert.deepEqual(by(project).details,before.details);assert.equal(before.metrics.total.full,12);
  await assert.rejects(send(80,'other'));assert.equal(by(project).metrics.total.full,12);
  assert.match(await send(80),/用量待核/);
  const conflict=by(project);
  assert.equal(conflict.pending,1);assert.equal(conflict.coordination.percent,'UNKNOWN');
  assert.equal(conflict.metrics.total.full,'UNKNOWN');assert.equal(r.c.job(h.id).output,'ok');
  assert.equal(r.c.status().pending.length,0);
  await command(r,'counts '+JSON.stringify({id:h.id,tokens:{total_tokens:80},revision:1}),approve);
  assert.equal(by(project).metrics.total.full,80);assert.equal(by(project).calls,1);
});
test('uncertain parent links propagate pending, not the other calls in the same child',()=>{
  const project='tree',row={project,task:'parent',at:Date.now()-1000,target:'codex',phase:'execute'};
  const add=(localId,total,extra)=>u.record({...row,localId,tokens:{total},...extra});
  add('A',30);
  add('B',20,{task:'child',parent:'parent'});add('B',20,{task:'child',parent:'unrelated'});
  add('C',50,{task:'child',parent:'parent'});
  const query=task=>by(project,{scope:'task',task});
  const related=query('parent'),other=query('unrelated');
  assert.equal(related.metrics.total.known,80);assert.equal(related.pending,1);
  assert.equal(other.pending,1);assert.equal(other.calls,0);assert.equal(other.metrics.total.known,'UNKNOWN');
  add('D',10,{task:'leaf',parent:'child'});
  assert.equal(query('parent').metrics.total.known,90);assert.equal(query('unrelated').calls,0);
  add('B',20,{task:'child',parent:'parent',revision:1});
  assert.equal(query('parent').metrics.total.full,110);assert.equal(query('unrelated').pending,0);
});
test('status and choice exclude a completed native session owned elsewhere, a usable peer remains',async()=>{
  const a={...manual,id:'first',remote:{...manual.remote,conversation:'original'}};
  const b={...a,id:'second',remote:{...a.remote,conversation:'another'}};
  const r=runtime({project:'owner',routes:[a]});
  const first=JSON.parse(await command(r,'handoff agy test',approve));
  await command(r,'agy-receipt '+JSON.stringify({localId:first.id,project:'fixture',
    conversation_id:'original',response:'ok',status:'SUCCESS'}),approve);
  const s=runtime({project:'another',routes:[a,b]});
  assert.equal(s.c.status({readOnly:true}).routes[0].state,'unknown');
  assert.equal(s.c.status().routes[1].state,'idle');
  const j=JSON.parse(await command(s,'handoff agy hello',approve));
  assert.equal(s.c.job(j.id).route,'second');
});

test('two approved roots using the same local child label cannot borrow each other’s counters',()=>{
  const project='reuse',at=Date.now()-500,add=(localId,parent,total,task='step',root)=>u.record({
    project,task,root,parent,at,localId,target:'codex',phase:'execute',tokens:{total}});
  add('one','A',31);add('two','B',52);add('leaf','step',13,'detail','A');
  const q=task=>by(project,{scope:'task',task});
  assert.equal(q('A').metrics.total.full,44);assert.equal(q('B').metrics.total.full,52);
  assert.equal(by(project).metrics.total.full,96);
  add('unscoped','step',9,'unknown-leaf');
  assert.equal(q('A').metrics.total.known,44);assert.equal(q('B').metrics.total.known,52);
  assert.equal(q('A').pending,1);assert.equal(q('B').pending,1);assert.equal(by(project).metrics.total.full,105);
});
test('a duplicate worker observation can enrich but cannot overwrite totals or close a conflict silently',()=>{
  const project='worker-observation',r=runtime({project,routes:[{...base,id:'client',target:'codex',model:'sample'}]});
  const c=r.c,j=c.reserve({prompt:'demo'});c.claim(j.id);c.permit(j.id);
  const same={state:'returned',output:'one',tokens:{total_tokens:57}};
  c.receive(j.id,same);c.receive(j.id,same);assert.equal(by(project).calls,1);
  c.receive(j.id,{...same,tokens:{input_tokens:50,output_tokens:7,total_tokens:57}});
  assert.equal(by(project).metrics.input.full,50);
  c.receive(j.id,{...same,tokens:{total_tokens:60}});
  assert.equal(by(project).pending,1);assert.equal(by(project).metrics.total.full,'UNKNOWN');
  assert.equal(c.job(j.id).output,'one');assert.equal(c.job(j.id).tokens.total_tokens,57);
});
test('runtime cannot queue unpreviewed Kimi work even with a current candidate',async()=>{
  const project='runtime-final';
  const routes=[{...base,id:'origin',target:'codex',model:'sample'},
    {...go,id:'kimi',target:'kimi',model:'opencode-go/kimi-k3.2-flash',noExtraCost:false}];
  const r=runtime({project,routes});
  const j=r.c.reserve({target:'codex',prompt:'fixture'});
  r.c.claim(j.id);r.c.permit(j.id);
  const origin=r.c.receive(j.id,{state:'returned',output:'ok'});
  const q={task:j.task,step:'final-'+j.id,acceptance:true,candidate:j.id,candidateDigest:origin.digest,
    target:'kimi',phase:'review',location:'local',reason:'local-cli',prompt:'unpreviewed'};
  await assert.rejects(r.submit(q),/preview/);
  assert.equal(r.c.status().recent.length,1);
});
