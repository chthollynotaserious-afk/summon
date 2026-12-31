'use strict';
// Exercise the actual UI, coordinator, controller, SQLite journal and morning
// handoff. Only the transports are replaced. No access to a user account.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const home=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'summon-night-repair-')));
process.env.SUMMON_ROOM_HOME=home;
delete process.env.SUMMON_PI_PIN_FILE;
const {setup,desktop}=require('./fixtures/pi-rework.cjs');
const {tx,hash}=require('../src/store.cjs');
const handoff=require('../src/pi/desk-handoff.cjs');
// Seats can use the same underlying client across projects. Give each
// independent fault case its own ledger, including any unresolved ticket.
test.afterEach(()=>fs.rmSync(path.join(home,'room.sqlite'),{force:true}));
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
const chat=(reply,...basis)=>({action:'chat',reply,...(basis.length?{basis}:{})});
const gather=(...seats)=>({action:'gather',parts:seats.map(seat=>({seat,ask:'核对材料'}))});
const fixed='请 work 负责核对清单';
const ok=chat('清单有甲乙两项','A1 有甲乙两项');
const bogus='<invoke name="Bash"><parameter name="command">synthetic-do-not-run</parameter></invoke>';
let serial=0;
function create(t,answers,work='清单为甲乙两项。'){
  const project='repair'+(++serial),r=setup(project,{answers:[...answers],work});
  const key='pi:desktop:'+hash(JSON.stringify([project,false]));
  let w=desktop(r);
  const get=suffix=>tx(get=>get(key+':'+suffix)||[],true)[0];
  const result=()=>get('outcomes'),panel=()=>get('panels');
  const until=async (predicate=result)=>{
    for(let i=0;i<65;i++){
      await new Promise(ok=>setImmediate(ok));
      w.win.refresh(true);
      const v=predicate();if(v)return v;
    }
    assert.fail(JSON.stringify({seats:seats(),note:w.last('note'),wait:panel()?.wait,problem:panel()?.problem}));
  };
  const seats=()=>r.sent.map(x=>x.position);
  const start=async (goal=fixed,cap='3+4',time=new Date(Date.now()+3600000).toTimeString().slice(0,5))=>{
    return w.send('/night '+cap+' '+time+' '+goal);
  };
  const report=()=>fs.readFileSync(handoff.file(result().task,result().time),'utf8');
  const reopen=()=>{w.win.close();w=desktop(r)};
  t.after(()=>w.win.close());
  return {r,c:r.c,start,seats,until,panel,result,report,reopen,ui:()=>w};
}
test('night honors confirmed fixed roles even if the first Desk response is a premature chat',async t=>{
  const d=create(t,[chat('这件事已经安排好了。'),ok]);
  const {approvals}=await d.start(fixed,'1+2');
  assert.equal(approvals.length,1);
  const result=await d.until();
  assert.deepEqual(d.seats(),['triage','work','triage']);
  assert.equal(result.blocked,false);
  assert.match(d.r.sent[1].prompt,/负责核对清单/);
  assert.doesNotMatch(d.r.sent[0].prompt,/可直接|最终答复严格/);
  assert.match(approvals[0].message,/一轮/);
  assert.match(d.report(),/指定分工/);
});
test('night a tool frame and a markdown PARTIAL cannot turn into success through ticket references',async t=>{
  const d=create(t,[gather('lead','work'),chat('现在还不能作为夜班正式交付收口。','A1 A2 已经完成')],
    j=>j.position==='lead'?bogus:'**PARTIAL｜任务二**\n仅做了分析，未执行。');
  await d.start('请 lead 负责梳理文档，请 work 负责核对清单','2+4');
  const result=await d.until();
  assert.equal(result.blocked,true);
  assert.deepEqual(d.seats(),['triage','lead','work','triage']);
  assert.match(result.body,/未完成/);
  assert.doesNotMatch(d.report().split('## 详情')[0],/^- 完成 /m);
  assert.match(d.report(),/PARTIAL/);
  assert.doesNotMatch(d.report(),/synthetic-do-not-run/);
  assert.ok(result.checkpoint);
});
test('night repairs only the incomplete work, then requires evidence from the replacement',async t=>{
  const d=create(t,[gather('lead','work'),chat('清单核对完毕','A1 A2 有甲乙两项'),chat('两人核对一致','A1 A3 有甲乙两项')],
   j=>j.position==='work'&&j.step==='work'?'**PARTIAL｜核对**\n还没有清单':'清单有甲乙两项。');
  await d.start('请 lead 负责梳理文档，请 work 负责核对清单','3+3');
  const result=await d.until();
  assert.deepEqual(d.seats(),['triage','lead','work','work','triage','triage']);
  assert.equal(result.blocked,false);
  assert.match(d.r.sent[3].prompt,/补交/);
  assert.equal(d.r.sent[3].step,'work-2');
  assert.match(d.report(),/补交/);
});
test('night retry preserves blind dependencies, and does not rerun completed upstream work',async t=>{
  const d=create(t,[gather('work','lead'),chat('清单已复核','A2 A3 核对甲乙两项')],
    j=>j.step==='work'?'{"s":"BLOCKED"}':j.position==='work'?'private-upstream-001':'独立完成清单核对');
  await d.start('请 work 负责清单，然后请 lead 盲审清单','3+2');
  const result=await d.until();
  assert.deepEqual(d.seats(),['triage','work','work','lead','triage']);
  assert.equal(result.blocked,false);
  assert.doesNotMatch(d.r.sent[3].prompt,/private-upstream-001/);
});
test('night remains incomplete for false execution claims, short budgets and absent evidence',async t=>{
  const d=create(t,[gather('work'),chat('已实测','A1 已验收')],'已实测，验收成功。');
  await d.start('请 work 负责运行测试','1+2');
  const result=await d.until();
  assert.equal(result.blocked,true);
  assert.match(d.report(),/未执行测试|只读/);
  assert.doesNotMatch(result.body,/已实测|验收成功/);
});
test('night rejects expired absolute times, distinguishes concurrency and total calls',async t=>{
  const d=create(t,[gather('lead','work'),chat('清单有两项','A1 A2 核对一致')]);
  const expired=await d.start(fixed,'2+2','2000-01-01T08:50:00Z');
  assert.equal(expired.approvals.length,0);
  assert.match(JSON.stringify(expired.notes),/停止时间|已过期/);
  assert.equal(d.seats().length,0);
  const {approvals}=await d.start('--parallel=1 请 lead 负责说明，请 work 负责清单','2+2',new Date(Date.now()+3600000).toISOString());
  assert.match(approvals[0].message,/并发 ≤ 1/);
  await d.until();
  assert.deepEqual(d.seats(),['triage','lead','work','triage']);
});
test('fixed directive can request suggestions as a deliverable but never silently promotes a tentative request',()=>{
  const a=require('../src/pi/assignments.cjs'),list=[{name:'work',free:true,route:'R'}];
  assert.equal(a.parse('请 work 负责给出修复建议',list)?.parts[0].seat,'work');
  for(const line of ['建议让 work 负责修复','考虑让 work 负责给出修复建议','让 work 负责给出修复建议可以吗','不要让 work 负责建议','他说让 work 负责给出建议','请先获得授权后让 work 负责给出建议']){
    assert.equal(a.parse(line,list),undefined,line);
  }
});
function intercept(d,seat='work',state){
  const actual=d.r.submit;
  const held=[];
  d.r.submit=(q,prior)=>{
    if(q.position!==seat||held.length)return actual(q,prior);
    const j=d.c.reserve({...q,viaPi:true},prior);
    assert.ok(d.c.claim(j.id)&&d.c.permit(j.id));
    d.r.sent.push(j);held.push(j);
    if(state)return d.c.receive(j.id,{state,source:'offline'});
    return j;
  };
  return held;
}
test('unknown delivery is neither repeated nor given to an approved standby',async t=>{
  const d=create(t,[gather('work'),chat('任务待核对','缺少材料')]);
  intercept(d,'work','unknown');
  await d.start('--backup=work:lead '+fixed);
  const result=await d.until();
  assert.equal(result.blocked,true);
  assert.deepEqual(d.seats(),['triage','work','triage']);
  assert.match(d.report(),/状态未知/);
});
test('a known failure can switch to a confirmed standby once and preserve the original role',async t=>{
  const d=create(t,[gather('work'),ok]);
  intercept(d,'work','failed');
  const {approvals}=await d.start('--backup=work:lead '+fixed);
  assert.match(approvals[0].message,/lead 接手/);
  const result=await d.until();
  assert.deepEqual(d.seats(),['triage','work','lead','triage']);
  assert.match(d.r.sent[2].prompt,/负责核对清单/);
  assert.equal(result.blocked,false);
});
test('lost launch acknowledgement is reconciled by intent and receipt on reopen',async t=>{
  const d=create(t,[gather('work'),ok]);
  const actual=d.r.submit;let detached=false;
  d.r.submit=(q,prior)=>{
    const j=actual(q,prior);
    if(q.position==='work'){
      detached=true;
      return new Promise(()=>{});
    }
    return j;
  };
  await d.start();await d.until(()=>detached);
  assert.equal(d.panel().intent.position,'work');
  d.reopen();
  assert.equal((await d.until()).blocked,false);
  assert.deepEqual(d.seats(),['triage','work','triage']);
});
test('paused or STOPped work does not automatically repair after a late receipt',async t=>{
  const d=create(t,[gather('work'),ok]);
  const held=intercept(d);
  await d.start();await d.until(()=>held.length);
  await d.ui().send('STOP');
  d.c.receive(held[0].id,{state:'returned',output:'PARTIAL'});
  d.reopen();
  assert.equal((await d.until()).blocked,true);
  assert.deepEqual(d.seats(),['triage','work']);
});
test('bounded repair respects no-progress stop and never treats a receipt-only acknowledgement as delivery',async t=>{
  const d=create(t,[gather('work'),chat('已完成','A1 已整理')],'已收到');
  await d.start(fixed,'9+8');
  const result=await d.until();
  assert.equal(result.blocked,true);
  assert.deepEqual(d.seats(),['triage','work','work','work','triage']);
  assert.match(d.report(),/仅确认接收/);
});
test('concurrency is checked while work is still running and survives a host reopen',async t=>{
  const d=create(t,[gather('work','lead'),chat('清单有两项','A1 A2 两项')]);
  const held=intercept(d);
  await d.start('--parallel=1 请 work 负责清单，请 lead 负责说明','2+2');
  await d.until(()=>held.length);
  d.reopen();await d.until(()=>d.panel()?.wait?.includes('在途'));
  assert.deepEqual(d.seats(),['triage','work']);
  d.c.receive(held[0].id,{state:'returned',output:'清单有两项'});
  assert.equal((await d.until()).blocked,false);
  assert.deepEqual(d.seats(),['triage','work','lead','triage']);
});
test('after Desk replies early a replan stays inside the original call budget',async t=>{
  const d=create(t,[chat('已安排。'),gather('work'),ok]);
  await d.start('汇总清单','1+3');
  const result=await d.until();
  assert.equal(result.blocked,false,JSON.stringify([d.seats(),result.body,d.report().slice(0,750)]));
  assert.deepEqual(d.seats(),['triage','triage','work','triage']);
});
test('malformed returned plan does not move the ledger parent to a child ticket',async t=>{
  const d=create(t,[{unexpected:true},gather('work'),ok]);
  await d.start(fixed,'1+3');
  assert.equal((await d.until()).blocked,false);
  assert.deepEqual(d.seats(),['triage','triage','work','triage']);
});
test('reject a citation whose original changed during the last Desk call',async t=>{
  const d=create(t,[gather('work'),ok]);
  const details=d.c.jobDetails;
  d.c.jobDetails=(...args)=>details(...args).map(j=>d.r.sent.length>=3&&j.position==='work'?{...j,output:'另一份材料'}:j);
  await d.start(fixed,'1+2');
  const result=await d.until();
  assert.equal(result.blocked,true);
  assert.match(result.body,/原件已变化或不可读取/);
  assert.deepEqual(d.seats(),['triage','work','triage']);
});
