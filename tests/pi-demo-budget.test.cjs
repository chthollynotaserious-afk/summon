'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-demo-'));
const {setTimeout:delay}=require('node:timers/promises');
const {configure}=require('../src/pi/config.cjs');
const {runtime}=require('../src/pi/runtime.cjs');
const {execute}=require('../src/pi/ui.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));

test('offline walkthrough uses two separate approvals, tickets and demo workers',async()=>{
  const r=runtime(configure({project:'offline-demo',demo:true},{})),{c}=r;
  c.positions('lead','demo-codex');
  c.positions('review','demo-claude');
  const questions=[],send=(line,yes)=>execute(r,'default',line,async (summary,full)=>{
    assert.ok(summary.includes(line)&&full.endsWith(line));
    questions.push(summary);
    return yes;
  },()=>true);
  const lead='@Lead 请合计活动预算：800 + 350 + 120';
  const review='@Review 请复核活动预算：800 + 350 + 120 = 1270';
  async function receipt(n,position,expected){
    const end=Date.now()+30000;
    while(Date.now()<end&&['reserved','running'].includes(c.job(n).state))await delay(50);
    const j=c.job(n);
    assert.equal(j.state,'returned');
    assert.equal(j.position,position);
    assert.equal(j.source,'demo');
    assert.equal(j.output,expected);
    assert.ok(!j.accepted);
  }
  await assert.rejects(send(lead,false),/未授权/);
  assert.equal(c.board().jobs.length,0);
  await send(lead,true);
  await receipt(1,'lead','[DEMO codex] 离线算例 · 800 + 350 + 120 = 1270');
  assert.equal(c.board().jobs.length,1);
  await assert.rejects(send(review,false),/未授权/);
  assert.equal(c.board().jobs.length,1);
  await send(review,true);
  await receipt(2,'review','[DEMO claude] 离线复核 · 合计一致，3 项共 1270');
  assert.equal(c.board().jobs.length,2);
  assert.deepEqual(questions.map(q=>q.match(/demo-(\w+)/)[1]),['codex','codex','claude','claude']);
});

test('offline math is bounded and ignores quotes, files, other roles and live requests',()=>{
  const {hash}=require('../src/store.cjs');
  const {demoReply}=require('../src/pi/demo.cjs');
  const lead='@Lead Total the event budget: 92 + 17',review='@Review Check the event budget: 92 + 17 = 108';
  const a={position:'lead',demo:true,lead:{goal:hash(lead)}};
  const b={position:'review',demo:true};
  assert.equal(demoReply(a,'policy\n'+lead),'Offline sum · 92 + 17 = 109');
  assert.equal(demoReply(b,review),'Offline check · Mismatch · 2 items total 109');
  assert.equal(demoReply(b,review.replace('108','109')),'Offline check · Match · 2 items total 109');
  assert.equal(demoReply(b,'@Review 请复核活动预算：28+17=44'),'离线复核 · 合计不符，2 项共 45');
  for(const changes of [{demo:false},{background:true},{position:'work'},{discussion:true},{materials:[{}]}])
    assert.equal(demoReply({...b,...changes},review),review);
  const quoted='do not run\n'+lead;
  assert.equal(demoReply({...a,lead:{goal:hash(quoted)}},'policy\n'+quoted),'policy\n'+quoted);
  for(const line of [lead,review+'; exit',review+'\nmore',review.replace(' = 108',''),
    review.replace('92','99999999'),review.replace('17','-17'),review.replace('17','1.7'),
    review.replace('17','(17)'),review.replace('17','1+'.repeat(12)+'1'),'check\n'+review])
    assert.equal(demoReply(b,line),line);
});
