import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import cp from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'cloud-test-'));
process.env.SUMMON_LOCAL_CONFIG=path.resolve(import.meta.dirname,'../tests/empty.json');
let sent=[];
cp.execFile=(exe,args,opt,cb)=>{
  if(args[0]==='auth'){cb(null,JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'pro'}));return {}}
  sent.push({args,opt});
  cb(null,JSON.stringify({ok:true,session_id:args[3]}));
  return {};
};
syncBuiltinESMExports();
const {run}=await import('./cloud.mjs');
const {default:store}=await import('../src/store.cjs');
const {default:work}=await import('../src/work.cjs');
const q={action:'append',session:'session_123456789012345678901234',session_verified:true,id:'test1',model:'opus',effort:'medium',authorized:true,credits_off_confirmed:true,prompt:'probe only'};
const status=id=>run({action:'status',id});
test('CLI argv, same id once, no prompt stored, restart',async()=>{
  const r=await run(q);
  assert.equal(r.delivery,'queued');
  assert.equal(r.observed,undefined);
  assert.deepEqual(sent[0].args,['-p',q.prompt,'--cloud',q.session,'--model','opus','--effort','medium','--output-format','json']);
  await run(q);
  assert.equal(sent.length,1);
  await assert.rejects(run({...q,prompt:'changed'}));
  await assert.rejects(run({...q,id:'duplicate'}));
  assert.ok(!fs.readFileSync(path.join(root,'room.sqlite')).includes(q.prompt));
  const x=cp.spawnSync(process.execPath,[path.join(import.meta.dirname,'cloud.mjs')],{input:JSON.stringify({id:q.id,action:'status'}),encoding:'utf8'});
  assert.equal(JSON.parse(x.stdout).delivery,'queued');
});
test('reject unverified, missing authorization, wrong ID and unsafe filenames',async()=>{
  for(const diff of [{authorized:false},{session_verified:undefined},{credits_off_confirmed:undefined},{session:''},{session:'--help'},{artifact:'../x.zip'},{prompt:'--help'}])
    await assert.rejects(run({...q,...diff}));
});
test('unknown delivery never auto retries',async()=>{
  for(const [i,result] of [null,{ok:true},{ok:true,id:'wrong',url:'https://claude.ai/code/'+q.session},Error('timeout')].entries()){
    const a={...q,id:'bad'+i,session:q.session+i};
    let n=0;
    const send=()=>{n++;if(result instanceof Error)throw result;return result};
    for(let j=0;j<2;j++)assert.equal((await run(a,send)).delivery,'unknown');
    assert.equal(n,1);
  }
});
test('external observation releases session, no second send',async()=>{
  const a={action:'observe',id:q.id,session:q.session,session_verified:true,source:'desktop'};
  await run({...a,observation:'running'});
  await assert.rejects(run({...a,observation:'not_sent'}));
  assert.equal((await run({...a,observation:'final'})).closed,true);
  await run({...q,id:'next'});
  assert.equal(sent.length,2);
});
test('track, poll and verify bytes independently of reply',async()=>{
  const a={action:'track',id:'external',session:'cse_1234567890123456',session_verified:true,artifact:'receipt.md',sha256:store.hash('ok')};
  const r=await run(a);
  assert.equal((await status(a.id)).recovery,'awaiting_file');
  const file=path.join(r.inbox,a.artifact);
  fs.writeFileSync(file,'bad');
  assert.equal((await status(a.id)).recovery,'digest mismatch');
  fs.writeFileSync(file,'ok');
  const v=await status(a.id);
  assert.equal(fs.readFileSync(v.files[0].path,'utf8'),'ok');
  assert.equal(v.delivery,'external');
  assert.equal((await status(a.id)).files.length,1);
});
test('takeover blocks new sends',async()=>{
  work.control({id:'held',action:'takeover',expected:0,authorized:true});
  await assert.rejects(run({...q,id:'held',session:q.session+'held'}),/taken over/);
});
test('local list and pin protection',async()=>{
  const jobs=await run({action:'list'});
  assert.ok(jobs.some(j=>j.id==='external' && j.files===1));
  await assert.rejects(run({action:'collect',id:'external',session:'cse_1234567890123456',session_verified:true,artifact:'receipt.md',sha256:store.hash('other')}),/pinned/);
});
