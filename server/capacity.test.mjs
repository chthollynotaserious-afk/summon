import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-slots-'));
process.env.SUMMON_LOCAL_CONFIG=path.resolve(import.meta.dirname,'../tests/empty.json');
const {default:p}=await import('../src/policy.cjs');
const {default:mon}=await import('../src/monitor.cjs');
const {default:room}=await import('../src/room.cjs');
const {run}=await import('./cloud.mjs');
const {dispatch}=await import('./route.mjs');
const auth={authorized:true,no_extra_cost_confirmed:true,credits_off_confirmed:true,model:'claude-opus-5-6',effort:'high',prompt:'fixture',mode:'raw'};
const agy=(id,allocation)=>({...auth,target:'agy',model:'gemini-4-neon-high',id,remote:{verified:true,project:'project',conversation:'c'+id},allocation});
const job=(id,allocation)=>({action:'append',id,session:'session_123456789012'+id,session_verified:true,authorized:true,credits_off_confirmed:true,model:auth.model,effort:auth.effort,prompt:auth.prompt,allocation});
const close=id=>run({action:'observe',id,session:job(id).session,session_verified:true,source:'web',observation:'final'});
const claude=(id,allocation)=>({...auth,target:'claude',id,remote:{verified:true,session:job(id).session},allocation});
const team={team:'agent_teams'},swarm={team:'swarm'},goal={goal:true};
const mock=async q=>({ok:true,session_id:q.session});
test('plan is read-only and invalid modes block before launch',async()=>{
 assert.equal((await dispatch({...agy('p',goal),action:'plan'})).capacity.used.total,0);
 assert.equal(fs.existsSync(path.join(process.env.SUMMON_ROOM_HOME,'room.sqlite')),false);
 for(const q of [agy('p',team),claude('c',swarm),{...agy('p',swarm),target:'codex'}]){
  assert.equal((await dispatch(q,()=>assert.fail())).error,'invalid_allocation');
 }
 assert.equal((await dispatch(agy('p',{goal:1}))).state,'blocked');
 assert.equal((await dispatch({...agy('p',swarm),no_extra_cost_confirmed:false})).error,'billing_unverified');
 await assert.rejects(run(job('bad',swarm),mock),/invalid_allocation/);
});
test('Claude Goal and Team overlap once, local reservations count and no replay re-launch',async()=>{
 await run(job('a',{...goal,...team}),mock);
 assert.deepEqual(p.plan({target:'claude'}).used,{goal:1,team:1,total:1});
 assert.equal((await run(job('a',{...team,...goal}),()=>assert.fail())).delivery,'queued');
 await assert.rejects(run(job('a'),mock),/id conflict/);
 await assert.rejects(run(job('b',goal),mock),/claude_goal_limit/);
 await p.limited({target:'claude',allocation:team},async()=>{
  assert.equal((await dispatch({...claude('c',team),action:'plan'})).blocked_by,'claude_team_limit');
  await assert.rejects(run(job('b',team),mock),/claude_team_limit/);
  const q={...auth,id:'local-test',target:'claude',allocation:team,local_reason:'local_files',disposable:true};
  assert.equal((await room.runText(q)).error,'claude_team_limit');
  assert.equal((await room.runText({...q,lookup_only:true})).state,'miss');
  await run(job('b'),mock);
  assert.equal(p.plan(claude('p')).used.total,3);
 });
 await close('a');await close('b');
 assert.equal(p.plan(claude('p')).used.total,0);
});
test('observed unconfirmed goal survives partial observations; explicit completion releases only goal',async()=>{
 await run(job('obs'),mock);
 const o={id:'obs',target:'claude',route:'claude_cloud',verified:true,source:'web',at:Date.now()-800000};
 mon.observe({...o,goal:'unchecked',team:'agent_teams'});
 mon.observe({...o,at:o.at+1,effort:'high'});
 assert.deepEqual(p.plan(claude('p')).used,{total:1,goal:1,team:1});
 await assert.rejects(run(job('new',goal),mock),/claude_goal_limit/);
 mon.observe({...o,at:o.at+2,goal:'completed'});
 assert.deepEqual(p.plan(claude('p')).used,{total:1,goal:0,team:1});
 await close('obs');
 assert.deepEqual(p.plan(claude('p')).used,{total:0,goal:0,team:0});
});
test('AGY unknown holds until verified resolution. local and remote share the same ceiling',async()=>{
 let sent=0;
 const timeout=async()=>{sent++;throw Error('timeout')};
 const q=agy('n1',{...goal,...swarm});
 assert.equal((await dispatch(q,timeout)).state,'unknown');
 assert.equal((await dispatch(q,timeout)).replay,true);
 assert.equal((await dispatch({...q,allocation:swarm},timeout)).error,'id_conflict');
 assert.equal((await dispatch(agy('n2',swarm),timeout)).error,'agy_swarm_limit');
 await assert.rejects(p.limited({target:'agy',allocation:goal},timeout),/agy_goal_limit/);
 await p.limited({target:'agy'},async()=>{
  assert.equal((await dispatch(agy('n2'),timeout)).error,'agy_limit');
  assert.equal((await dispatch(q,timeout)).replay,true);
  assert.equal(p.plan(claude('p')).used.total,0);
 });
 assert.equal(sent,1);
 await dispatch({id:q.id,target:q.target,action:'resolve',authorized:true,verified:true,outcome:'failed'});
 assert.equal(p.plan(q).used.total,0);
 const success=async()=>({ok:true,out:JSON.stringify({status:'SUCCESS',conversation_id:'cn2',response:'ok'})});
 assert.equal((await dispatch(agy('n2',swarm),success)).state,'returned');
 assert.equal(p.plan(q).used.total,0);
});
test('parallel requests admit exactly the ceiling and release on thrown errors',async()=>{
 for(const [target,n] of [['claude',5],['agy',2]]){
  let release,started=0;
  const latch=new Promise(r=>{release=r});
  const trials=Array.from({length:14},()=>p.limited({target},async()=>{started++;await latch;throw Error('fixture')}));
  const done=Promise.allSettled(trials);
  assert.equal(started,n);
  assert.equal(p.plan({target}).used.total,n);
  release();
  const outcomes=await done;
  assert.equal(outcomes.filter(x=>x.reason?.message===target+'_limit').length,14-n);
  assert.equal(p.plan({target}).used.total,0);
 }
});
