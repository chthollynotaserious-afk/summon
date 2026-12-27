'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {ask}=require('../src/pi/commands.cjs');
test('free text cannot dispatch or mutate local state without triage, including in demo',async()=>{
  for(const demo of [true,false]){
    const r={config:{demo},submit:assert.fail};
    for(const line of ['先别往前做，暂停这张单。','请 Claude 整理','继续 #2','查一下进度','不要派单','交付配置','恢复旧任务','“急停”是什么意思？'])
      assert.match(await ask(r,line,assert.fail),/未派发/);
    for(const line of ['@nobody hi','@kimi hi','/bad','!shell'])await assert.rejects(ask(r,line),/unknown target/);
    assert.match(await ask(r,'@claude @agy hi'),/未派发/);
  }
});
test('only exact emergency commands bypass triage',async()=>{
  const calls=[],r={config:{triage:true},submit:assert.fail,c:{preferences:()=>({}),pause:v=>calls.push(v)}};
  await ask(r,'暂停',assert.fail);assert.deepEqual(calls,[true]);
  assert.match(await ask(r,'暂停是什么意思？',async()=>false),/未授权/);
  assert.deepEqual(calls,[true]);
});
