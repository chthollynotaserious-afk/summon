import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'dispatch-check-'));
process.env.SUMMON_LOCAL_CONFIG=path.resolve(import.meta.dirname,'../tests/empty.json');
process.env.CODEX_CLI=path.join(process.env.SUMMON_ROOM_HOME,'mock-only');
const {dispatch}=await import('./route.mjs');
const {run,matches}=await import('./cloud.mjs');
const {default:codex}=await import('../src/codex.cjs');
const {default:bg}=await import('../src/background.cjs');
const {default:room}=await import('../src/room.cjs');
const {default:relay}=await import('../src/summon.cjs');
const {default:policy}=await import('../src/policy.cjs');
const auth={authorized:true,no_extra_cost_confirmed:true};
const q={...auth,id:'example',target:'agy',model:'gemini-4-neon-medium',effort:'medium',mode:'raw',prompt:'synthetic'};
const a={...q,remote:{verified:true,project:'project01',conversation:'thread01'}};
const c={...q,id:'cx',target:'codex',model:'fixture',remote:{verified:true,environment:'env-1',branch:'fixture/dev'}};
const gh={...auth,id:'gh',target:'codespaces',remote:{verified:true,codespace:'abc',repository:'demo/repo',commit:'1'.repeat(40),suite:'head',existing_ssh:true,spending_blocked:true}};
test('no automatic local or paid route, no auto launch from plan',async()=>{
 let count=0;
 for(const x of [a,c,gh]){
  const plan=await dispatch({...x,action:'plan'},()=>count++);
  assert.equal(plan.state,'planned');
  for(const diff of [{no_extra_cost_confirmed:false},{authorized:false},{remote:undefined},{remote:{...x.remote,verified:false}},{local_reason:'cloud_failed'},{local_reason:'local_files'}]){
   assert.equal((await dispatch({...x,...diff},()=>count++)).state,'blocked');
  }
 }
 assert.equal(count,0);
 assert.equal((await dispatch(q)).error,'verify_cloud_destination');
 assert.equal((await bg.run('send',{...q,room:'unavailable'})).error,'cloud_required');
 assert.equal((await relay.relay(q)).error,'cloud_required');
 assert.equal((await room.once(q)).error,'cloud_required');
 assert.throws(()=>room.grant(q),/cloud_required/);
 assert.equal((await room.runText({...q,local_reason:'local_runtime',no_extra_cost_confirmed:false})).error,'billing_unverified');
});
test('AGY explicit project and exact conversation; no G1 credit use; dedup concurrent',async()=>{
 let calls=0;
 const mock=async(exe,args,env,cwd,input)=>{
  calls++;
  assert.equal(input,'synthetic');
  assert.deepEqual(args.slice(0,5),['--remote-agent','--project','project01','--conversation','thread01']);
  assert.equal(JSON.parse(fs.readFileSync(args[args.indexOf('--settings')+1])).useG1Credits,false);
  assert.ok(!env.GEMINI_API_KEY);
  return {ok:true,out:JSON.stringify({status:'SUCCESS',conversation_id:'thread01',response:'ok'})};
 };
 const [first,replay]=await Promise.all([dispatch(a,mock),dispatch(a,mock)]);
 assert.equal(first.output,'ok');assert.equal(calls,1);assert.equal(replay.replay,true);
 assert.equal((await dispatch({...a,prompt:'different'},mock)).error,'id_conflict');
 assert.equal((await dispatch({id:a.id,target:a.target,action:'status'})).state,'returned');
});
test('Codex requires subscription and exact destination, one attempt only',async()=>{
 let calls=0;
 codex.subscription=async()=>false;
 assert.equal((await dispatch({...c,id:'denied'},async()=>calls++)).state,'blocked');
 codex.subscription=async()=>true;
 const res=await dispatch(c,async(exe,args,env)=>{
  calls++;assert.deepEqual(args.slice(0,8),['cloud','exec','--env','env-1','--branch','fixture/dev','--attempts','1']);
  assert.equal(env.OPENAI_API_KEY,undefined);
  return {ok:true,out:'https://chatgpt.com/codex/tasks/task_1234567890'};
 });
 assert.equal(res.state,'queued');assert.equal(res.task,'task_1234567890');assert.equal(calls,1);
 assert.equal((await dispatch({...c,id:'other'})).state,'blocked');
 await assert.rejects(dispatch({id:c.id,target:c.target,action:'resolve',authorized:true,verified:true,outcome:'not_sent'}));
});
test('Codespace closed, wrong repo, unknown billing: no SSH; available uses pinned suite',async()=>{
 let calls=0;
 for(const [i,state] of ['Shutdown','Available'].entries()){
  const v=await dispatch({...gh,id:'no'+i},async(exe,args)=>{
   assert.equal(args[0],'api');calls++;return {ok:true,out:'abc\t'+state+'\t'+(i?'wrong/repo':'demo/repo')};
  });
  assert.equal(v.state,'blocked');
 }
 assert.equal((await dispatch({...gh,remote:{...gh.remote,spending_blocked:false}},()=>calls++)).state,'blocked');
 assert.equal(calls,2);
 const result=await dispatch(gh,async(exe,args)=>{
  if(args[0]==='api')return {ok:true,out:'abc\tAvailable\tdemo/repo'};
  assert.equal(args[1],'ssh');assert.ok(args.at(-1).includes(gh.remote.commit));
  return {ok:true,out:gh.remote.commit};
 });
 assert.equal(result.state,'returned');
});
test('unknown holds the route until external verification; no retry',async()=>{
 const x={...a,id:'uncertain'};
 let n=0;
 const mock=async()=>{n++;throw Error('timeout')};
 for(let i=0;i<2;i++)assert.equal((await dispatch(x,mock)).state,'unknown');
 assert.equal((await dispatch({...x,id:'replacement'},mock)).state,'blocked');
 assert.equal(n,1);
 const resolved=await dispatch({id:x.id,target:x.target,action:'resolve',verified:true,authorized:true,outcome:'failed'});
 assert.equal(resolved.closed,true);
});
test('Claude exact ID, legacy web URL, hard cap five includes uncertain sends',async()=>{
 const id='session_012345678912345678901234';
 assert.ok(matches({ok:true,session_id:id,url:'https://claude.ai/epitaxy/'+id+'?x=y'},id));
 assert.ok(!matches({ok:true,session_id:id,url:'https://claude.ai/code/'+id+'Z'},id));
 assert.ok(!matches({ok:true,url:'https://evil.test/code/'+id},id));
 let n=0;
 const send=async q=>{n++;return {ok:true,session_id:q.session}};
 const job=i=>({id:'example'+i,session:id+i,session_verified:true,action:'append',authorized:true,credits_off_confirmed:true,model:'claude-opus-5-6',effort:'medium',prompt:'synthetic'});
 await Promise.all([1,2,3,4,5].map(i=>run(job(i),send)));
 await assert.rejects(run(job(6),send),/claude_limit/);
 await assert.rejects(policy.limited({target:'claude'},async()=>{}),/claude_limit/);
 assert.equal(n,5);
});
