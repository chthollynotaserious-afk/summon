const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'relay-test-'));
process.env.SUMMON_SESSIONS=root;
require('./mock.cjs');
const {relay,checkProxyEcho}=require('../src/summon.cjs');
test('proxy hosts, ports, exclusions and short password substrings are ordinary text',()=>{
  const env={NO_PROXY:'localhost',HTTP_PROXY:'http://127.0.0.1:7890',HTTPS_PROXY:'http://user:1234@proxy.invalid:7890'};
  for(const text of ['localhost','http://127.0.0.1:7890','proxy.invalid:7890','12345','1234','http://user@proxy.invalid:7890'])
    assert.doesNotThrow(()=>checkProxyEcho(text,env));
  assert.throws(()=>checkProxyEcho(env.HTTPS_PROXY,env),/invalid client output/);
});
test('credentialed proxy addresses and long raw or escaped passwords stay out of replies',()=>{
  const env={http_proxy:'http://user:long%20fixture@localhost:7890'};
  for(const value of [env.http_proxy,'long fixture','long%20fixture','http:\\/\\/user:long%20fixture@localhost:7890'])
    assert.throws(()=>checkProxyEcho(value,env),/invalid client output/);
  assert.doesNotThrow(()=>checkProxyEcho('http://localhost:7890',env));
});
test('Summon config wins over the legacy launcher setting',()=>{
  const {localConfigEnv,legacyConfigKey}=require('../src/paths.cjs');
  assert.equal(localConfigEnv({}),undefined);
  assert.equal(localConfigEnv({[legacyConfigKey]:'old.json'}),'old.json');
  assert.equal(localConfigEnv({[legacyConfigKey]:'old.json',SUMMON_LOCAL_CONFIG:'new.json'}),'new.json');
});
const {prompt,receipt}=require('../src/wish.cjs');
const q={target:'claude',model:'future/Model',effort:'tiny',mode:'creative',prompt:'song',retain:true,authorized:true,credits_off_confirmed:true};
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
