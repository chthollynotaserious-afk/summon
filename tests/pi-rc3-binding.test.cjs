'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const cp=require('node:child_process'),{promisify}=require('node:util');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-rc3-bind-'));
const {controller}=require('../src/pi/control.cjs'),{runtime}=require('../src/pi/runtime.cjs');
const {configure}=require('../src/pi/config.cjs'),{command}=require('../src/pi/commands.cjs');
const u=require('../src/pi/usage.cjs'),cloud=require('../src/pi/cloud.cjs');
const {hash,tx}=require('../src/store.cjs');
tx(()=>{});
const remote=(id='route',conversation=id)=>({target:'agy',manual:true,model:'gemini-4-neon-low',effort:'low',
  id,location:'cloud',online:true,authorized:true,noExtraCost:true,billing:'subscription',tools:['text'],
  readOnlyVerified:true,remote:{verified:true,project:'native-site',conversation}});
const setup=(project,r)=>runtime({project,routes:[r]});
const run=(r,line)=>command(r,line,async()=>true);
const hand=async r=>JSON.parse(await run(r,'handoff agy sample'));
async function close(r,j){
  await run(r,'agy-receipt '+JSON.stringify({localId:j.id,project:'native-site',
    conversation_id:r.config.routes[0].remote.conversation,status:'SUCCESS',response:'original-'+r.config.project,usage:{total_tokens:8}}));
}
const state=r=>r.c.status({readOnly:true}).routes[0];
const legacy=j=>'pi:native:'+hash(JSON.stringify([j.sessionKey]));
const snapshot=()=>tx((g,p,d,db)=>hash(JSON.stringify(db.prepare('SELECT * FROM records ORDER BY k').all())),true);
const processRun=async(project,route,line,dir=home)=>{
  const code=`const {runtime}=require(process.argv[1]),{command}=require(process.argv[2]);
  const [project,route,line]=JSON.parse(process.argv[3]),r=runtime({project,routes:[route]});
  command(r,line,async()=>true).then(v=>console.log(JSON.stringify({ok:true,v})),e=>console.log(JSON.stringify({ok:false,msg:e.message})))`;
  const result=await promisify(cp.execFile)(process.execPath,['-e',code,require.resolve('../src/pi/runtime.cjs'),
    require.resolve('../src/pi/commands.cjs'),JSON.stringify([project,route,line])],
    {env:{...process.env,SUMMON_ROOM_HOME:dir},windowsHide:true,timeout:30000});
  return JSON.parse(result.stdout);
};
test('a completed native binding rejects foreign takeover and metadata writes before any effect',async()=>{
  const a=remote('private'),r=setup('red',a),j=await hand(r);await close(r,j);
  const changed={...a,id:'alias',pool:'foreign',expiresAt:Date.now()-2,remote:{...a.remote,project:'site-alias'}};
  const b=setup('blue',changed);
  const first=snapshot();
  assert.match(state(b).reason,/another project/);
  await assert.rejects(hand(b),/another project/);
  await assert.rejects(run(b,'take agy'),/another project/);
  assert.equal(snapshot(),first);assert.deepEqual(b.c.status().recent,[]);
  assert.equal(snapshot(),first);
  assert.doesNotMatch(JSON.stringify(b.c.status()),/original-red|native-site|site-alias|\bred\b/);
  const own=JSON.parse(await run(r,'take agy'));
  assert.doesNotMatch(JSON.stringify(b.c.status()),/\bred\b/);
  await assert.rejects(run(b,'release agy '+own.epoch));
  await run(r,'release agy '+own.epoch);
});
test('handover uses two human confirmations and monotonic versions, and cannot resurrect old candidates',async()=>{
  const route=remote('handover'),other={...route,id:'new-name'},a=setup('one',route),b=setup('two',other);
  const j=await hand(a);
  await assert.rejects(run(a,'release-session handover two 0'),/pending/);
  await close(a,j);
  assert.equal(state(a).bindingVersion,0);
  assert.equal(a.c.job(j.id).state,'returned');
  await assert.rejects(command(a,'release-session handover two 0'),/confirmation/);
  const lease=JSON.parse(await run(a,'take agy'));
  await assert.rejects(run(a,'release-session handover two 0'),/held/);
  await run(a,'release agy '+lease.epoch);
  const second=await hand(a);await close(a,second);
  const release=JSON.parse(await run(a,'release-session handover two 0'));
  assert.equal(release.bindingVersion,1);
  for(const h of [a,b,setup('third',route)]){
    assert.notEqual(state(h).state,'idle');await assert.rejects(hand(h));
  }
  await assert.rejects(run(setup('third',route),'bind-session handover 1'));
  await assert.rejects(run(b,'bind-session new-name 0'));
  await assert.rejects(command(b,'bind-session new-name 1'),/confirmation/);
  const [x,y]=await Promise.all([0,1].map(()=>processRun('two',other,'bind-session new-name 1')));
  assert.equal([x,y].filter(v=>v.ok).length,1);
  assert.equal(state(b).state,'idle');assert.equal(state(b).bindingVersion,2);
  assert.notEqual(state(a).state,'idle');
  await assert.rejects(run(a,'take agy'));await assert.rejects(run(a,'release-session handover two 0'));
  assert.throws(()=>b.c.job(second.id),/unknown job/);
  const k=await hand(b);await close(b,k);
  assert.equal(b.c.job(k.id).output,'original-two');
  const at=Date.now()-10;
  for(const parent of ['p','q'])u.record({project:'two',at,task:'sub',parent,localId:'same',target:'agy',tokens:{total:12}});
  assert.equal(u.query({scope:'project',project:'two'}).ledger.total.full,20);
  assert.equal(u.query({scope:'project',project:'one'}).ledger.total.full,16);
  await run(b,'release-session new-name one 2');await run(a,'bind-session handover 3');
  assert.equal(a.c.job(second.id).state,'stale');assert.throws(()=>a.c.candidate(second.id));
  assert.equal(state(a).bindingVersion,4);
  await assert.rejects(run(a,'release-session handover two 0'));
  await run(a,'release-session handover two 4');
  await run(a,'bind-session handover 5');
  assert.equal(state(a).state,'idle');assert.notEqual(state(b).state,'idle');
});
test('pending origin can be read after reboot while changed native ownership blocks all recovery paths',async t=>{
  const route={...remote('cloud-check'),manual:false,target:'codex',remote:{session:'surrogate'}};
  const r=setup('bound',route),j=r.c.reserve({prompt:'test'});
  assert.ok(r.c.claim(j.id));assert.ok(r.c.permit(j.id));
  r.c.receive(j.id,{state:'waiting',remoteId:'task_12345678'});
  let calls=0;
  t.mock.method(cloud,'inspect',async()=>{calls++;return {state:'waiting',remoteId:'task_12345678'}});
  const again=setup('bound',route);
  await again.recover();assert.equal(calls,1);
  tx((get,put)=>put(legacy(j),hash('foreign-project')));
  const frozen=snapshot();
  assert.notEqual(state(again).state,'idle');
  await assert.rejects(again.inspect(j.id),/binding|another project/);
  await again.recover();assert.equal(calls,1);
  assert.throws(()=>r.c.receive(j.id,{state:'returned',output:'foreign'}));
  assert.equal(snapshot(),frozen);
  tx((get,put)=>put(legacy(j),hash('bound')));
  assert.equal(r.c.receive(j.id,{state:'returned',output:'ok'}).state,'returned');
});
test('changing bindings after preflight or after claim cannot spend the last dispatch permit',async()=>{
  const route=remote('swapped'),r=setup('original',route),s=setup('new',route);
  assert.equal(state(s).state,'idle');
  const j=r.c.reserve({target:'agy',phase:'handoff',handoff:true,prompt:'before'});
  assert.ok(r.c.claim(j.id));
  await assert.rejects(hand(s));assert.equal(s.c.status().recent.length,0);
  tx((get,put)=>put(legacy(j),hash('new')));
  const frozen=snapshot();
  assert.equal(r.c.permit(j.id),false);
  assert.equal(snapshot(),frozen);assert.equal(r.c.job(j.id).state,'running');
  tx((get,put)=>put(legacy(j),hash('original')));
  assert.equal(r.c.permit(j.id),true);
  await close(r,j);
});
test('two racing aliases have one winner; Windows spelling and current directory are not project credentials',async()=>{
  const route=remote('concurrent','unique-conversation');
  const dir=path.join(home,'unused');fs.mkdirSync(dir);
  const alt=(process.platform==='win32'?home.toUpperCase():home)+path.sep+'unused'+path.sep+'..';
  const replies=await Promise.all([processRun('owner-a',route,'handoff agy one'),processRun('owner-b',{...route,id:'second-id'},'handoff agy two',alt)]);
  assert.equal(replies.filter(v=>v.ok).length,1);
  const i=replies.findIndex(v=>v.ok),project=['owner-a','owner-b'][i],j=JSON.parse(replies[i].v);
  await close(setup(project,route),j);
  const same=await processRun(project,{...route,id:'independent-name'},'show '+j.id,alt);
  assert.ok(same.ok);assert.match(same.v,/original-owner/);
  assert.notEqual(state(setup(project.toUpperCase(),route)).state,'idle');
  for(const project of ['C:\\test\\Demo','c:/test/demo/','..\\demo'])assert.throws(()=>configure({project,routes:[route]}));
});
test('the same route label and native number in different client namespaces remain independent',async()=>{
  const name='session_abcdefghijklmnop',r=setup('namespace1',remote('common',name));
  const j=await hand(r);
  const s=setup('namespace2',{...remote('common'),model:'opus',target:'claude',manual:false,remote:{session:name}});
  assert.equal(state(s).state,'idle');const k=s.c.reserve({target:'claude',prompt:'independent'});
  assert.ok(s.c.claim(k.id));assert.ok(s.c.permit(k.id));s.c.receive(k.id,{state:'returned',output:'ok'});
  await close(r,j);
});
test('a verified cloud destination survives route renaming and JSON order on lookup, never on dispatch',async t=>{
  const r1={...remote('route-id'),manual:false,target:'codex',model:'configured',remote:{
    verified:true,environment:'sample',branch:'main',model:'configured',effort:'low'}};
  const a=setup('same',r1),j=a.c.reserve({prompt:'question',task:'lookup'});
  a.c.claim(j.id);a.c.permit(j.id);a.c.receive(j.id,{state:'waiting',remoteId:'task_12345678'});
  let n=0;t.mock.method(cloud,'inspect',async()=>{++n;return {state:'waiting',remoteId:'task_12345678'}});
  const r2={...r1,id:'route-renamed',remote:Object.fromEntries(Object.entries(r1.remote).reverse())};
  const again=setup('same',r2);await again.inspect(j.id);assert.equal(n,1);
  await assert.rejects(setup('same',{...r2,remote:{...r2.remote,branch:'other'}}).inspect(j.id));
  assert.equal(n,1);
  assert.throws(()=>again.c.reserve({task:'lookup',prompt:'question',retry:true}));
  a.c.receive(j.id,{state:'returned',output:'ok'});
});
test('legacy anonymous binding remains usable by its owner, malformed remnants cannot be silently acquired',async()=>{
  const route=remote('pinned'),dest=hash(JSON.stringify(['agy','pinned']));
  const key=legacy({sessionKey:dest});
  const r=setup('home',route),other=setup('foreign',route);
  tx((get,put)=>put(key,hash('home')));
  assert.equal(state(r).state,'idle');assert.match(state(other).reason,/another project/);
  const j=await hand(r);await close(r,j);
  tx((get,put)=>put(key,''));
  assert.notEqual(state(other).state,'idle');await assert.rejects(hand(other));
  tx((get,put)=>put(key,hash('home')));
  assert.equal(state(r).state,'idle');
});
test('unclaimed earlier step cannot be retried across a handover and return to the same owner',async()=>{
  const route=remote('transfer'),r=setup('first',route),peer=setup('second',route);
  const q={prompt:'before',target:'agy',phase:'handoff',handoff:true,task:'old'};
  r.c.reserve(q);r.c.pause(true);r.c.pause(false);
  await run(r,'release-session transfer second 0');
  await run(peer,'bind-session transfer 1');
  await run(peer,'release-session transfer first 2');
  await run(r,'bind-session transfer 3');
  assert.throws(()=>r.c.reserve({...q,retry:true}),/binding|decision/);
  const j=await hand(r);await close(r,j);
});
test('status can recover the pending handover number after restart for the two named projects only',async()=>{
  const route=remote('transfer-progress'),sender=setup('sender',route);
  const j=await hand(sender);await close(sender,j);
  await run(sender,'release-session transfer-progress receiver 0');
  for(const project of ['sender','receiver','outside']){
    const result=await processRun(project,route,'status');
    assert.ok(result.ok);assert.doesNotMatch(result.v,/original-sender/);
    if(project==='outside')assert.doesNotMatch(result.v,/绑定版本|binding_transfer_pending|sender|receiver/);
    else{
      assert.match(result.v,/binding_transfer_pending/);assert.match(result.v,/绑定版本=1/);
      assert.notEqual(state(setup(project,route)).state,'idle');
    }
  }
  const receiver=setup('receiver',route);
  assert.equal(JSON.parse(await run(receiver,'bind-session transfer-progress 1')).bindingVersion,2);
  assert.equal(state(receiver).state,'idle');
});
