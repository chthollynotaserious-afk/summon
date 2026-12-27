'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const test=require('node:test'),assert=require('node:assert/strict');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-chat-'));
const {setup,desktop,dialogue,raw,replies}=require('./fixtures/pi-rework.cjs');
const {execute}=require('../src/pi/ui.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
const yes=async()=>true;
const send=(r,line,group='default',consent=yes)=>execute(r,group,line,consent,()=>true);
const roles=r=>r.sent.map(x=>x.position);
const publicText=({jobs,notes})=>[...jobs.filter(j=>!j.hiddenChat).map(j=>j.body),...notes.map(n=>n.body)].join('\n');

test('six-message desktop replay: one explicit local measurement, no directory scan or phantom Work',async t=>{
  const r=setup('replay'),w=desktop(r);t.after(w.win.close);
  const log=[];
  for(const line of dialogue)log.push(await w.send(line));
  assert.deepEqual(roles(r),['triage','triage','triage']);
  assert.deepEqual(r.reads,['memory']);
  assert.match(publicText(log[0]),/物理内存/);
  const permission=log[2].approvals.at(-1);
  assert.match(permission.message,/仅读取本机内存/);
  assert.ok(permission.message.includes(dialogue[0]));
  assert.match(log[2].jobs[0].body,/62\.5%/);
  assert.match(log[3].jobs[0].body,/Work 未启动/);
  assert.match(log[4].jobs[0].body,/没有.*确认/);
  assert.match(log[5].jobs[0].body,/你好/);
  for(const e of log)assert.doesNotMatch(publicText(e),/可以交给|你想查看进度|dispatch ·|DSML|等待回执|工单已登记/);
  assert.equal(r.c.board().jobs.length,3);
  assert.ok(r.c.board().jobs.every(j=>j.position==='triage'&&j.closed));
});
test('a confirmed continuation preserves the exact original user scope and cap, not Desk output',async t=>{
  const r=setup('compose',{work:'The figures agree.'}),w=desktop(r);t.after(w.win.close);
  const goal='请核对 32 + 15 = 47，只读，Work 并发上限 2';
  for(const line of [goal,dialogue[1]])await w.send(line);
  const result=await w.send('可以，开始吧！');
  assert.deepEqual(roles(r),['triage','triage','triage','work']);
  const j=r.sent[3];
  assert.ok(j.prompt.includes(goal));
  assert.doesNotMatch(j.prompt,/物理内存|只能随任务/);
  assert.equal(j.workCap,2);
  assert.ok(result.approvals.at(-1).details.includes(goal));
  assert.match(publicText(result),/The figures agree/);
  assert.doesNotMatch(publicText(result),/dispatch|交给 Work|登记/);
  assert.equal(result.jobs.find(x=>x.key==='3').hiddenChat,true);
  for(const input of ['现在work开工了吗','是的','Work 有结果了吗？','hi','Has Work started?', 'yes']){
    const e=await w.send(input);assert.equal(e.approvals.length,0);
    assert.equal(e.jobs[0].local,true);
  }
  assert.equal(r.sent.length,4);assert.equal(r.c.job(4).closed,undefined);
});
test('query current group and greet with and without Desk, never even a Kimi or CLI preview',async()=>{
  for(const desk of [false,true]){
    const r=setup('query-'+desk,{desk,work:'plain synthetic reply'});
    await send(r,'@work 对账');
    const other=r.c.createGroup('隔离').id;
    let questions=0;
    const accept=async()=>{questions++;return true};
    for(const line of ['现在work开工了吗','Work 开始了吗？','work 的进度呢','进展如何？','#1 完成了吗','任务 #1 状态','Is Work running?','Status of Work?', 'How is Work doing?', 'Any progress?', '@Work 有结果了吗？']){
      const answer=await send(r,line,'default',accept);
      assert.match(answer,/#1.*Work/s,line);assert.match(answer,/未验证/,line);
      assert.doesNotMatch(await send(r,line,other,accept),/#1|synthetic reply/,line);
    }
    for(const line of ['hi','Hi!','Hello.','嗨！','你好呀','是的','可以，开始吧','yes','go ahead']){
      assert.ok(await send(r,line,'default',accept));
    }
    assert.equal(questions,0);assert.deepEqual(roles(r),['work']);
  }
});
test('a text stop containing a tool envelope fails closed and does not become a product',async()=>{
  for(const [i,work] of [raw,'<|DSML|tool_calls><|DSML|invoke name="list">','<tool_call>{"name":"bash","arguments":{}}</tool_call>',
    '{"tool_calls":[{"type":"function","function":{"name":"bash","arguments":"{}"}}]}'].entries()){
    const r=setup('unexecuted-'+i,{work});
    await send(r,'@work 对账');
    const j=r.c.job(1);
    assert.equal(j.state,'failed');assert.equal(j.reason,'tool_request_unexecuted');
    assert.equal(j.output,undefined);assert.equal(j.digest,undefined);
    assert.ok(j.tokens.input&&j.remoteId);assert.deepEqual(roles(r),['work']);
    assert.doesNotMatch(await send(r,'/summon show 1'),/synthetic-path|invoke name|<tool_call>/);
    assert.match(await send(r,'Work进行到哪了？'),/工具请求/);
    await assert.rejects(send(r,'/summon review 1'));
  }
});

