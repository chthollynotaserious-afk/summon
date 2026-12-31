'use strict';
// Exercise the actual composer and the reservation/receipt reducer. Desk
// may suggest work, but it cannot convert a discussion into user consent.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'dispatch-language-'));
const {desktop,setup}=require('./fixtures/pi-rework.cjs');
let serial=0;
async function open(t,answers){
  const r=setup('intent-'+(++serial),{answers,work:'ok'}),w=desktop(r);
  t.after(()=>w.win.close());
  await w.act('access',{id:'full'});
  const started=()=>r.sent.map(x=>x.position);
  return {...w,r,started};
}
const plan={action:'gather',parts:[{seat:'work',ask:'检查材料'}]};
test('a question about assigning the task is sent whole to Desk only, even under full access',async t=>{
  const d=await open(t,[{action:'chat',reply:'我们先讨论材料的范围。'},plan]);
  await d.send('先讨论怎样准备材料');
  const phrase='研究如何让 Kimi 检查材料';
  const res=await d.send(phrase);
  assert.deepEqual(d.started(),['triage','triage']);
  assert(d.r.sent[1].prompt.includes(phrase));
  assert(d.r.sent[1].prompt.includes('先讨论怎样准备材料'));
  assert.equal(res.approvals.length,0);
});
test('role constraints update the existing draft without being treated as delivery verbs',async t=>{
  const d=await open(t,[plan]);
  await d.send('先记下需求，分析接口');
  const revised='Codex 只做 Lead，Work 全交给 DS';
  const response=await d.send(revised,()=>false);
  assert.deepEqual(d.started(),[]);
  assert.equal(response.approvals.length,0);
  await d.send('确认，开始吧',()=>false);
  assert(d.r.sent[0]?.prompt.includes('分析接口')&&d.r.sent[0].prompt.includes(revised));
  assert.deepEqual(d.started(),['triage']);
});
test('a role constraint without an actionable task requests clarification instead of sending its tail',async t=>{
  const d=await open(t,[{action:'dispatch'}]);
  const r=await d.send('Codex 只做 Lead，Work 全交给 DS',()=>false);
  assert.deepEqual(d.started(),['triage']);
  assert.equal(r.approvals.length,0);
});
test('a negative or authorization condition never starts a member, and an explicit address remains strict',async t=>{
  const d=await open(t,[plan,plan,plan]);
  for(const s of ['不要派给 Claude','等获得用户授权后，让 DS 处理','撤销这次派单','@DS 经批准才执行','@Lead 和 @DS 谁来处理？']){
    await d.send(s,()=>false);assert.deepEqual(d.started(),[],s);
  }
  await d.send('@DS 核对结果');
  assert.deepEqual(d.started(),['work']);
});
test('reported examples are data, not a grant to ask the quoted member',async t=>{
  const d=await open(t,[plan]);
  await d.send('解释“让 Kimi 检查材料”这句话是什么意思');
  assert(!d.started().some(x=>x!=='triage'));
});
test('an ambiguous reference can only produce a proposal, even when Desk suggests immediate delivery',async t=>{
  const d=await open(t,[{action:'dispatch'}]);
  const ask='也许可以交给 DS，看看这份方案';
  const response=await d.send(ask,()=>false);
  assert.deepEqual(d.started(),['triage']);
  assert(d.r.sent[0].prompt.includes(ask));
  assert.equal(response.approvals.length,1);
});
test('an explicit order of two named jobs preserves the prerequisite',async t=>{
  const d=await open(t,[plan]);
  const response=await d.send('DS 做初稿，然后 Codex 做复核',()=>false);
  assert.deepEqual(d.started(),['triage']);
  assert.equal(response.approvals[0].brief.kind,'gather');
  assert.match(response.approvals[0].brief.seats[1].ask,/等待 work/);
});
