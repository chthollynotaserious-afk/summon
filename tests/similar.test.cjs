'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {describe,compare}=require('../src/similar.cjs');
const match=(a,b)=>compare(describe(a),describe(b));
test('conservative paraphrases, mixed language and action order',()=>{
  for(const [a,b] of [
    ['请核查视频中的人物是否有穿帮','检查这段视频里角色有没有穿帮'],
    ['审查登录模块的并发问题','检查登录模块是否存在并发风险'],
    ['Please review API 模块的并发隐患','检查 API 模块并发问题'],
    ['对比 PNG 图片和 JPG 图片','比较 PNG 图像和 JPG 图像'],
    ['帮我总结错误报告','错误报告归纳']
  ]){
    assert.ok(match(a,b).suggest,a);
    assert.deepEqual(match(a,b),match(b,a));
  }
});
test('changed requirements stay separate even with long common context',()=>{
  const prefix='检查项目各阶段的交付记录并核实同一版本对应的测试报告及相关要求。';
  for(const [a,b] of [
    ['检查登录模块','修复登录模块'],['禁止发布','发布'],['保留音频','移除音频'],
    ['视频 10 秒','视频 11 秒'],['视频 10 秒','视频 10 分钟'],
    ['审查 A.ts','审查 B.ts'],['检查用户登录','检查管理员登录'],
    ['把 A 改为 B','把 B 改为 A'],['执行检查','只执行检查'],
    ['检查画面','检查画面和音轨'],['检查 API < 5','检查 API > 5']
  ])assert.equal(match(prefix+a,prefix+b).suggest,false,a);
});
test('bounded digest, JSON roundtrip and conservative rejection',()=>{
  const a=describe('检查 PrivateModule 的并发问题');
  const raw=JSON.stringify(a);
  assert.ok(raw.length<300&&!raw.includes('PrivateModule')&&!raw.includes('并发'));
  assert.equal(compare(a,JSON.parse(raw)).score,1);
  for(const bad of [null,{},describe(' '),describe('检查'.repeat(5000))])
    assert.deepEqual(compare(a,bad),{score:0,suggest:false,reason:'invalid'});
});
