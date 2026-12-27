'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const display=require('../src/pi/display.cjs');
const rows=require('../src/pi/ui-strings.json');
test('shared desktop and Pi catalog rejects duplicates, missing text and placeholder drift',()=>{
  assert.equal(new Set(rows.map(x=>x[0])).size,rows.length);
  const slots=s=>[...s.matchAll(/\{(\d+)\}/g)].map(x=>+x[1]).sort();
  for(const [key,en,cn] of rows){
    assert.ok(key.trim()&&en.trim()&&cn!=='',key);
    assert.deepEqual(slots(en),slots(key),key);
    if(cn)assert.deepEqual(slots(cn),slots(key),key);
    assert.doesNotMatch(en,/\p{Script=Han}/u,key);
  }
  for(const key of ['仅本次只读文本','材料','未授权，未派发','已验证','已回复','待验收','请求中断','待核实','已结束','已验收'])
    assert.notEqual(display.error(key,true),key);
  assert.equal(display.error('unidentified-cli-status',true),'unidentified-cli-status');
});
test('translate only the trusted confirmation envelope, never the request, route, name or clip',()=>{
  const name='默认群 · 终端与旧单',line='@Lead · {1} $& · D:\\模型 1\n原话　仅本次只读文本\n材料　仅文本\n紧急 STOP';
  const route='lead · 模型 · model-1 · low · v1';
  const req=name+' · 仅本次只读文本\n'+route+'\n原话　'+line;
  const answer=display.question(req,name,true,false);
  assert.ok(answer.startsWith(name));
  assert.ok(answer.endsWith(line)&&answer.includes(route));
  assert.ok(!display.question(req,name,true,true).startsWith(name));
  assert.equal(display.question(req,name,false,true),req);
  const body=route+'\n材料　仅文本\n'+line;
  const translated=display.details(body,true);
  assert.ok(translated.startsWith(route)&&translated.endsWith(line));
  assert.equal(display.details(body,false),body);
  const reply='已结束\n\n任务记录\n群 one\n岗位 work · 路线 a\n\n任务记录\n群 b\n岗位 lead · 路线 x';
  assert.ok(display.result(reply,true,'show').startsWith(reply.slice(0,reply.lastIndexOf('\n\n任务记录'))));
});
test('status and quota text stays local to interface fields',()=>{
  assert.equal(display.error('已回复',false),'等你检查');
  assert.equal(display.error('已验证',true),'Checks passed');
  const low='weekly quota below stop line: cli-2';
  assert.match(display.error(low,false),/^cli-2 本周剩余额度低于你设置的下限/);
  assert.match(display.error(low,true),/^cli-2 has less weekly quota/);
  for(const english of [false,true]){
    const other='user: '+low;
    assert.equal(display.error(other,english),other);
  }
});
