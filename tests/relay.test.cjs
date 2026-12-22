const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'relay-test-'));
process.env.SUMMON_SESSIONS=root;
require('./mock.cjs');
const {relay}=require('../src/summon.cjs');
test('Summon config wins over the legacy launcher setting',()=>{
  const {localConfigEnv,legacyConfigKey}=require('../src/paths.cjs');
  assert.equal(localConfigEnv({}),undefined);
  assert.equal(localConfigEnv({[legacyConfigKey]:'old.json'}),'old.json');
  assert.equal(localConfigEnv({[legacyConfigKey]:'old.json',SUMMON_LOCAL_CONFIG:'new.json'}),'new.json');
});
const {prompt,receipt}=require('../src/wish.cjs');
const q={local_reason:'offline_only',no_extra_cost_confirmed:true,target:'claude',model:'future/Model',effort:'tiny',mode:'creative',prompt:'song',retain:true,authorized:true,credits_off_confirmed:true};
test('creative body and missing identity',()=>{
  assert.equal(receipt('  song\n').output,'  song\n');
  assert.equal(receipt('song').reported.model,'UNKNOWN');
  assert.doesNotMatch(prompt(q),/handover/);
  assert.match(prompt({...q,mode:'engineering'}),/handover/);
});
test('different sources stay separate',async()=>{
  const r=await relay(q);
  assert.equal(r.provider.model,'actual');
  assert.equal(r.provider.effort,null);
  assert.equal(r.reported.model,'other');
  assert.equal(r.requested.effort,'tiny');
  assert.equal(r.output,'  reply\n');
  fs.unlinkSync(path.join(root,r.checkpoint));
});
test('errors and stop',async()=>{
  assert.equal((await relay({...q,prompt:'fail'})).error,'unsupported');
  const ctl=new AbortController();
  const pending=relay({...q,prompt:'hang'},ctl.signal);
  ctl.abort();
  assert.equal((await pending).state,'stopped');
});
test.after(()=>fs.rmdirSync(root));
