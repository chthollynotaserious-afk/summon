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


test('a short continuation cannot cross a room, role change, explicit progress, expiry or rejection',async t=>{
  for(const change of ['switch','rebind','expired','progress','decline','concurrent','stop','access','hi']){
    const r=setup('intent-'+change),w=desktop(r);t.after(w.win.close);
    await w.send('请把 2 + 3 算出来。');
    switch(change){
      case 'switch':await w.act('create',{name:'新群'});await w.act('switch',{group:'default'});break;
      case 'rebind':r.c.positions('lead','B');break;
      case 'progress':await w.send('进度如何？');break;
      case 'decline':await w.send('是的',()=>false);break;
      case 'concurrent':await send(r,'@lead check 1 + 1');break;
      case 'stop':await w.send('STOP');break;
      case 'access':await w.act('access',{id:'full'});break;
      case 'hi':await w.send('hi');break;
      case 'expired':{
        const later=Date.now()+125000;
        const clock=t.mock.method(Date,'now',()=>later);
        try{await w.send('可以，开始吧')}finally{clock.mock.restore()}
      }
    }
    const a=await w.send('可以，开始吧');
    assert.equal(a.approvals.length,0,change);
    assert.equal(r.sent.length,change==='concurrent'?2:1,change);
    assert.equal(r.reads.length,0);
  }
});

test('a short yes cannot authorise a transfer, change project settings or grant a new role',async t=>{
  for(const action of ['dispatch','grant','pause','lead']){
    const second=action==='grant'?{action,member:'codex',scope:'next'}:{action};
    const r=setup('no-auto-'+action,{answers:[replies[0],second]}),w=desktop(r);t.after(w.win.close);
    await w.act('access',{id:'full'});
    await w.send('请检查 8+9，不过要先问我。');
    const result=await w.send('是的');
    assert.equal(result.approvals.length,1);
    assert.deepEqual(roles(r),['triage','triage']);
    assert.ok(!r.c.preferences().paused&&!r.c.positions().some(x=>x.grant));
  }
});
test('a read requires an explicit choice even under full access, in demo no live counter is opened',async t=>{
  for(const mode of ['decline','missing','demo','ok']){
    const r=setup('memory-'+mode,{answers:[{action:'dispatch'}]});
    if(mode==='missing')delete r.readMemory;
    if(mode==='demo')r.config.demo=true;
    const w=desktop(r);t.after(w.win.close);
    if(mode!=='demo')await w.act('access',{id:'full'});
    const e=await w.send('How much RAM is my computer using? Check memory usage.',q=>mode!=='decline'||!q.message.includes('仅读取'));
    assert.deepEqual(roles(r),['triage']);
    assert.equal(r.reads.length,mode==='ok'?1:0);
    assert.equal(e.approvals.filter(q=>q.message.includes('仅读取本机')).length,['decline','ok'].includes(mode)?1:0);
    if(mode!=='ok')assert.doesNotMatch(publicText(e),/62\.5/);
  }
});
test('unknown if a counter is invalid, denied, missing, timed out or merely a text assertion',async()=>{
  for(const [i,read] of [()=>null,()=>({total:8,free:9}),()=>({total:0,free:0}),()=>({total:8,free:0}),
    ()=>({total:8.5,free:1}),()=>raw,()=>['bin','src'],()=>'',()=>{throw Error('EACCES private-path')},
    ()=>new Promise(()=>{})].entries()){
    const r=setup('probe-'+i,{desk:false,read});
    const value=await send(r,'查看本机内存占比');
    assert.match(value,/结果未知/);assert.doesNotMatch(value,/EACCES|private-path|bin|DSML|%/);
    assert.deepEqual(r.sent,[]);assert.equal(r.reads.length,1);
  }
  for(const [i,work] of ['bin\nsrc\nindex.cjs','65%',{state:'unknown',reason:'inspect_original'},
    {state:'failed',reason:'go_timeout'},''].entries()){
    const r=setup('no-capability-'+i,{work});
    await send(r,'@work 扫描这台电脑，看看内存占比');
    assert.equal(r.reads.length,0);
    const j=r.c.job(1);assert.notEqual(j.state,'returned');
    assert.equal(j.output,undefined);assert.ok(!j.accepted);
    if(j.state==='unknown')r.c.receive(j.id,{state:'cancelled'});
  }
});
test('ordinary replies remain verbatim and a late tool envelope cannot replace them',async()=>{
  const work='To inspect your own project, run the tests. The words "DSML", ls, bash and <tool> are just text.';
  const r=setup('real-text',{work});
  await send(r,'@work Explain these nouns');
  assert.equal(r.c.job(1).output,work);
  assert.equal(r.c.receive(r.c.job(1).id,{state:'returned',output:raw}).output,work);
  assert.equal(r.c.job(1).state,'returned');
  assert.deepEqual(roles(r),['work']);
});

test('atomic Work ceiling survives restart and unknown delivery, never spawns workers',async()=>{
  const {controller}=require('../src/pi/control.cjs');
  const r=setup('seats'),{c}=r;
  c.positions('work.b','B');c.positions('work.c','C');
  const first=c.reserve({position:'work',prompt:'只校对摘要，Work席位上限2',background:true});
  assert.ok(c.claim(first.id)&&c.permit(first.id));
  assert.equal(c.board().jobs.length,1);
  const b=controller(r.config);
  const second=b.reserve({position:'work.b',prompt:'另一条',background:true});
  assert.ok(b.claim(second.id)&&b.permit(second.id));
  const third={position:'work.c',prompt:'check another figure',background:true};
  assert.throws(()=>c.reserve(third),/work_capacity_reached/);
  assert.equal(c.board().jobs.length,2);
  c.receive(first.id,{state:'unknown',reason:'check_original'});
  assert.throws(()=>b.reserve(third),/work_capacity_reached/);
  const status=await send(r,'现在work开工了吗');
  assert.match(status,/还不确定/);assert.match(status,/已发出/);
  assert.deepEqual(r.sent,[]);
  b.receive(second.id,{state:'returned',output:'ok'});
  const j=c.reserve(third);
  assert.ok(c.claim(j.id)&&c.permit(j.id));
  assert.equal(c.board().jobs.length,3);
  c.receive(first.id,{state:'cancelled'});c.receive(j.id,{state:'cancelled'});
});
test('mixed and unsupported Work limits never turn into unbounded dispatch',async()=>{
  const {workCap}=require('../src/pi/conversation.cjs');
  for(const input of ['Work 席位上限 2','Work并发上限：２','最多两个 Work 席位','最多同时开2个work',
    'up to 2 Work seats','Work slots ≤ 2','limit Work concurrency to two','Work at most 2 seats'])assert.equal(workCap(input),2,input);
  for(const input of ['Work上限0','Work 并发上限 -2','work最多2.5','work席位上限二十','work最多2 或 3','Work上限2 但 Work上限3']){
    assert.throws(()=>workCap(input),/上限/,input);
  }
  const r=setup('impossible');r.c.positions('work.b','B');
  await assert.rejects(send(r,'@Work 和 @work.b 各自检查，Work 最多 1 席'),/澄清|上限/);
  const res=await send(r,'@work @work.b 各自检查 Work limit 1');
  assert.match(res,/上限/);assert.deepEqual(r.sent,[]);
});
test('ordinary questions and commands are not mistaken for progress, a greeting, or machine access',()=>{
  const {wantsMemory,progressQuery,greeting}=require('../src/pi/conversation.cjs');
  for(const input of ['Please implement the Work status page','hi @lead check this','how do I check my memory usage?',
    '帮我写个看内存占比的脚本','请解释进度条','@work 请核对“进度如何”','\x60status\x60','Work 结束了吗，没做就继续',
    'STOP','@Lead 各自检查','review the progress report','别查电脑的内存占比','hello, please start']){
    assert.equal(progressQuery(input),undefined,input);
    assert.equal(greeting(input),false,input);assert.equal(wantsMemory(input),false,input);
  }
});


test('#77 desktop preserves scoped multi-turn payload and rechecks local blockers',async t=>{
  const r=setup('scoped77',{answers:[{action:'lead'},{action:'chat',reply:'给出源码，尚未运行'}],
    work:()=>JSON.stringify({s:'BLOCKED',result:'工作区为空，缺少编译器'})});
  const w=desktop(r);t.after(w.win.close);
  await w.send('我要做一个松果计数器，上限为七。禁止联网。暂不派单。');
  await w.send('补充：负数按零处理，交付函数源码，等我说开始。');
  assert.equal(r.sent.length,0);
  await w.send('确认，开始吧。请安排成员完成，不实际写文件。');
  for(let i=0;i<100&&!r.sent.some(x=>x.step==='summary');i++){
    w.win.refresh(true);await new Promise(ok=>setTimeout(ok,20));
  }
  assert.deepEqual(roles(r),['triage','lead','triage']);
  for(const s of ['松果计数器','上限为七','禁止联网','按零处理','交付函数源码','不实际写文件','授权边界'])
    assert.ok(r.sent[1].prompt.includes(s),s);
  assert.match(r.sent[2].prompt,/子步骤未完成/);
});
test('#77 user-confirmed decision stays with the task, incidental chat stays out',()=>{
  const {context}=require('../src/pi/conversation.cjs');
  const goal=context([['周末天气','无关闲聊','chat'],['制作画板','使用矢量格式','clarify'],
    ['确认采用，交付源码','成员评价','chat']],'开始吧');
  assert.match(goal,/制作画板[\s\S]*使用矢量格式[\s\S]*交付源码/);
  assert.doesNotMatch(goal,/天气|闲聊|成员评价/);
});


test('#77 real controller keeps the task beyond four chat turns and excludes old conversation',async t=>{
  const chat={action:'chat',reply:'记下了'};
  const r=setup('long77',{answers:[chat,{action:'clarify',reply:'哪种语言？'},chat,chat,chat,chat,{action:'lead'},chat],
    work:()=> '代码正文'});
  const w=desktop(r);t.after(w.win.close);
  for(const line of ['周末去爬山','做一个分数计算器，禁止联网','用 JavaScript','补充：整数','另外，遇到负数归零','交付函数正文','确认，请安排执行']){
    await w.send(line);
  }
  const job=r.sent.find(x=>x.position==='lead');
  assert.ok(job);
  for(const s of ['分数计算器','禁止联网','JavaScript','整数','负数归零','函数正文'])assert.ok(job.prompt.includes(s),s);
  assert.doesNotMatch(job.prompt,/爬山|哪种语言|记下了/);
});
