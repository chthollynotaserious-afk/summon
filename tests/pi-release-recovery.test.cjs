'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-recovery-'));
const {controller}=require('../src/pi/control.cjs');
const {configure}=require('../src/pi/config.cjs'),{runtime}=require('../src/pi/runtime.cjs');
const {command}=require('../src/pi/commands.cjs'),usage=require('../src/pi/usage.cjs');
const {tx,hash}=require('../src/store.cjs');
const route={target:'codex',id:'cloud',model:'sample',effort:'low',online:true,authorized:true,
  billing:'subscription',location:'cloud',tools:['text']};
const q={target:'codex',task:'only',prompt:'one'};
const verified={state:'not_sent',evidence:'receipt',confirmed:true};
const query=project=>usage.query({project,scope:'project',details:true});
for(const how of ['preflight','lost','pause']){
  test('budget 1 can recover exactly one proven non-dispatch: '+how,()=>{
    const c=controller({project:how,routes:[{...route,id:how}],budget:1});
    const j=c.reserve(q);assert.ok(c.claim(j.id));
    if(how==='pause'){c.pause(true);c.pause(false)}
    if(how==='preflight')c.receive(j.id,{state:'blocked',reason:'login_unconfirmed'});
    if(how==='lost'){
      assert.ok(c.permit(j.id));c.receive(j.id,{state:'unknown'});
      assert.throws(()=>c.reserve({...q,retry:true}));
      assert.throws(()=>c.reconcile(j.id,{...verified,confirmed:false}));
      c.reconcile(j.id,verified);
      assert.equal(query(how).inFlight,0);assert.equal(query(how).excludedNotSent,1);
    }
    assert.throws(()=>c.reconcile(j.id,verified));
    const next=c.reserve({...q,retry:true});assert.equal(next.attempt,2);assert.equal(next.budget,1);
    assert.ok(c.claim(next.id));assert.ok(c.permit(next.id));
    c.receive(next.id,{state:'failed',tokens:{total_tokens:4}});
    assert.equal(query(how).metrics.total.full,4);
    assert.throws(()=>c.reserve({...q,step:'new'}),/budget/);
  });
}
test('an ambiguous block after permit or a metered failure cannot earn another dispatch',()=>{
  const c=controller({project:'ambiguous',routes:[{...route,id:'ambiguous'}],budget:1});
  const j=c.reserve(q);c.claim(j.id);c.permit(j.id);
  assert.equal(c.receive(j.id,{state:'blocked',reason:'socket'}).state,'unknown');
  assert.throws(()=>c.reserve({...q,retry:true}));
  c.receive(j.id,{state:'unknown',tokens:{total_tokens:9}});
  assert.throws(()=>c.reconcile(j.id,verified));
  c.reconcile(j.id,{...verified,state:'failed'});
  assert.equal(query('ambiguous').metrics.total.full,9);
});
const manual={...route,id:'handoff',target:'agy',manual:true,readOnlyVerified:true,model:'gemini-4-neon-low',
  remote:{verified:true,project:'project1',conversation:'thread1'}};
const on={SUMMON_PI_ENABLE:'handoff',SUMMON_PI_SUBSCRIPTION:'no-overage'};
const host=(project,env=on,routes=[manual])=>runtime(configure({project,budget:1,routes:routes.map(r=>({...r,id:r.id+'-'+project,
  remote:{...r.remote,conversation:'thread-'+project}}))},env===on?{...on,SUMMON_PI_ENABLE:'handoff-'+project}:env));
const cmd=(r,s,fn=async()=>true)=>command(r,s,fn);
const receipt=j=>({localId:j.id,project:'project1',conversation_id:j.argv[j.argv.indexOf('--conversation')+1],model:manual.model,effort:'low',
  status:'SUCCESS',response:'raw\n',usage:{total_tokens:12}});
test('AGY handoff retries through public command keep the same root, attempt, snapshot and budget',async()=>{
  const r=host('retry'),j=JSON.parse(await cmd(r,'handoff agy rerun'));
  const args={task:j.task,target:'agy',prompt:'rerun',phase:'handoff',retry:true,handoff:true};
  const submit=x=>cmd(r,'submit '+JSON.stringify(x));
  await assert.rejects(submit(args));
  await cmd(r,'observe '+JSON.stringify({id:j.id,remoteId:'thread-retry',state:'not_sent',evidence:'checked'}));
  assert.equal(query('retry').inFlight,0);
  for(const change of [{prompt:'different'},{target:'kimi'},{phase:'execute'},{task:'else'},{handoff:false}]){
    await assert.rejects(submit({...args,...change}));
  }
  await assert.rejects(command(r,'submit '+JSON.stringify(args)));
  const second=JSON.parse(await submit(args));
  assert.equal(second.state,'waiting');assert.equal(second.task,j.task);assert.equal(second.prompt,'rerun');
  assert.equal(r.c.job(second.id).attempt,2);
  await cmd(r,'agy-receipt '+JSON.stringify(receipt(second)));
  assert.throws(()=>r.c.reserve({...args,step:'more',retry:false}),/budget/);
});
test('manual admission persists while paused with no live route, with exact identity and idempotence',async()=>{
  const r=host('manual'),j=JSON.parse(await cmd(r,'handoff agy hello'));
  assert.equal(query('manual').inFlight,1);assert.equal(query('manual').calls,0);
  r.c.pause(true);
  const off=host('manual',{},[]),valid=receipt(j);
  const submit=patch=>cmd(off,'agy-receipt '+JSON.stringify({...valid,...patch}));
  for(const change of [{model:'wrong'},{project:'wrong'},{conversation_id:'wrong'},{localId:'wrong'},{effort:'medium'}]){
    await assert.rejects(submit(change));
  }
  assert.match(await submit({}),/returned/);assert.match(await submit({}),/raw/);
  await assert.rejects(submit({response:'forged'}));await assert.rejects(submit({model:'wrong'}));
  const v=off.c.job(j.id);assert.equal(v.output,'raw\n');assert.equal(v.provider?.model,undefined);
  assert.equal(v.reportedModel,manual.model);assert.equal(v.source,'manual');
  assert.equal(query('manual').calls,1);assert.equal(query('manual').metrics.total.full,12);
  assert.equal(query('manual').models[0].model,'UNKNOWN');
  assert.ok(off.c.status().paused);assert.equal(off.c.status().pending.length,0);
  assert.throws(()=>off.c.reserve({target:'agy',prompt:'disabled'}));
  off.c.pause(false);
  const lock=off.c.control('agy','take');off.c.control('agy','release',lock.epoch);
});
test('a pre-upgrade handoff can reconcile from the exact original offline configuration only',async()=>{
  const r=host('legacy'),j=JSON.parse(await cmd(r,'handoff agy original'));
  tx((get,put)=>{
    const key='pi:job:'+hash(JSON.stringify([j.id])),v=get(key);
    delete v.manualIdentity;put(key,v);
  });
  const send=host=>cmd(host,'agy-receipt '+JSON.stringify(receipt(j)));
  await assert.rejects(send(host('legacy',{},[])));
  await assert.rejects(send(host('legacy',{},[{...manual,remote:{...manual.remote,project:'wrong'}}])));
  assert.match(await send(host('legacy',{})),/returned/);
});
