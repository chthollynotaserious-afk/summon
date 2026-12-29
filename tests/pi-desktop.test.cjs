'use strict';
// No display or native dependencies needed to exercise the production bridge.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {fixture,until,settle}=require('./fixtures/pi-clients.cjs');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-gui-'));
const {runtime}=require('../src/pi/runtime.cjs');
const {readConfig}=require('../src/pi/config.cjs');
const {attach,instance}=require('../src/pi/desktop.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));

test('one desktop owner per ledger and project, lock released on close or abrupt process exit',()=>{
  const config={project:'owner',demo:true};
  const {address,release}=instance(config);
  const probe=`
    const lock=require('./src/pi/desktop.cjs').instance({project:'owner',demo:true});
    process.stdout.write(JSON.stringify([lock.address,!!lock.release]));
    // Exit without explicitly releasing the handle.
  `;
  const check=()=>JSON.parse(require('node:child_process').execFileSync(process.execPath,['-e',probe],
    {cwd:path.join(__dirname,'..'),timeout:15000,encoding:'utf8'}));
  try{
    assert.deepEqual(check(),[address,false]);
    const other=instance({...config,project:'another'});
    assert.notEqual(other.address,address);
    other.release();
  }finally{release()}
  assert.deepEqual(check(),[address,true]);
  assert.deepEqual(check(),[address,true]);
});

function setup(t){
  const f=fixture();t.after(f.cleanup);
  Object.assign(process.env,f.env,{SUMMON_ROOM_HOME:home});
  f.approve([f.a,f.b,f.other]);
  const r=runtime(readConfig()),{c}=r;
  function connect(host=r,updates){
    const log=[];
    let stopped=0,seq=0,group;
    const win=attach(host,evt=>{log.push(evt);if(evt.kind==='state')group=evt.group},()=>{stopped++},updates);
    t.after(win.close);
    win.refresh(true);
    const last=kind=>log.findLast(x=>x.kind===kind);
    const act=(action,fields={})=>win.receive({action,seq:++seq,group,...fields});
    const send=(line,options)=>act('send',{line,...options});
    const answer=(q,yes=true)=>act('answer',{id:q.id,yes});
    async function preview(line,options){
      const before=log.length;
      await send(line,options);
      const q=log.slice(before).find(x=>x.kind==='question');
      assert.ok(q,line+' / '+last('note')?.body);
      return q;
    }
    const agree=async line=>answer(await preview(line));
    const bind=(name,cli,variant='entry')=>agree('/summon slot set '+name+' '+cli.id+'.'+variant);
    return {log,act,send,answer,preview,agree,bind,last,stopped:()=>stopped,close:win.close,
      view:()=>last('state'),questions:()=>log.filter(x=>x.kind==='question').length};
  }
  return {...f,c,r,connect};
}

test('native disconnect never replays a question, validated receipt belongs to the first group across restart',async t=>{
  const f=setup(t),a=f.connect();
  assert.ok(a.view().quotas.every(q=>q.tag==='未知'));
  assert.equal(a.view().choices.lead.length,4);
  await a.bind('lead',f.a);
  await a.act('create',{name:'桌面一组'});
  await a.act('theme');
  const group=a.view().group;
  const q=await a.preview('@Lead 检查原始材料');
  assert.match(q.message,/桌面一组.*\n.*Paper Crane.*profile blue.*\n.*原始材料/);
  a.close();
  const w=f.connect();
  assert.equal(w.view().group,group);
  assert.ok(w.view().dark);
  await w.answer(q);
  assert.deepEqual(f.c.board().jobs,[]);
  const p=await w.preview('@Lead 检查原始材料 __hold__');
  await Promise.all([w.answer(p),w.answer(p)]);
  await until(()=>f.calls(f.a).length===1);
  await w.act('shutdown',{confirmed:true});
  assert.equal(w.stopped(),0);
  assert.equal(f.c.job(1).state,'running');
  assert.equal(w.view().jobs[0].origin,'@Lead 检查原始材料 __hold__');
  assert.equal(w.view().running,1);
  assert.equal(w.view().unresolved,0);
  w.close();
  const j=await settle(f.c,1);
  assert.equal(j.state,'returned');
  const v=f.connect(runtime(readConfig()));
  assert.equal(v.view().group,group);
  assert.equal(v.view().jobs.length,1);
  assert.match(v.view().jobs[0].body,/plain blue/);
  assert.match(v.view().jobs[0].subtitle,/Paper Crane \/ blue.*leaf.*low/);
  assert.equal(v.view().jobs[0].origin,'');
  assert.deepEqual(f.c.jobDetails([1],group),[f.c.job(1)]);
  assert.throws(()=>f.c.jobDetails([1],'default'),/wrong group/);
  assert.throws(()=>f.c.jobDetails(Array(25).fill(1),group),/invalid job page/);
  assert.equal(v.view().members[0].busy,true);
  await v.answer(p);
  await v.act('switch',{group:'default'});
  assert.equal(v.view().jobs.length,0);
  await v.send('/summon show 1');
  assert.match(v.last('note').body,/原群/);
  await v.act('switch',{group});
  await v.agree('/summon close 1');
  await v.bind('lead',f.b,'plus');
  assert.equal(v.view().members[0].provider,f.b.id);
  assert.equal(v.view().jobs[0].provider,f.a.id);
  assert.match(v.view().members[0].body,/stone-v2.*high/);
  await v.agree('@Lead 核实第二项');
  assert.equal((await settle(f.c,2)).state,'returned');
  await until(()=>v.view().jobs.some(j=>/json green/.test(j.body)));
  assert.equal(v.view().jobs[0].origin,'@Lead 核实第二项');
  assert.match(v.view().jobs[1].subtitle,/Paper Crane \/ blue/);
  await v.act('switch',{group:'default'});
  await v.act('switch',{group});
  assert.equal(v.view().jobs[0].origin,'');
  assert.deepEqual([f.a,f.b,f.other].map(x=>f.calls(x).length),[1,1,0]);
  await v.act('shutdown');
  assert.equal(v.stopped(),0);
  await v.act('shutdown',{confirmed:true});
  assert.equal(v.stopped(),1);
});

test('typed negative mentions, duplicate sequences, expired, switched, rotated or refused approvals never dispatch',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.a);
  await w.bind('review',f.b);
  const count=w.questions();
  for(const line of [
    '@Lead 和 @Review 不要并行，按顺序处理','@Lead 各自检查，失败才交给 @Review','只让 @Lead 看，不要发给 @Review',
    '@Lead and @Review do not work independently','他说 “@Lead 和 @Review 各自检查”',
  ])await w.send(line);
  assert.equal(w.questions(),count);
  await w.send('@Lead 测试',{seq:1});
  assert.equal(w.questions(),count);
  const rejected=await w.preview('@Lead 和 @Review 各自检查');
  assert.match(rejected.message,/各自独立处理/);
  await w.answer(rejected,false);
  await w.answer(rejected);
  const expired=await w.preview('@Lead 测试');
  const now=Date.now;
  try{Date.now=()=>expired.expires+1;await w.answer(expired)}finally{Date.now=now}
  const old=await w.preview('@Lead 检查');
  await w.act('create',{name:'隔离'});
  await w.answer(old);
  const grant=await w.preview('@Lead 检查');
  f.c.positions('lead',f.other.id+'.entry');
  f.c.positions('lead',f.a.id+'.entry');
  await w.answer(grant);
  const stop=await w.preview('@Lead 测试');
  await w.send('STOP');
  await w.answer(stop);
  assert.ok(f.c.status().paused);
  assert.equal(f.c.board().jobs.length,0);
  assert.deepEqual([f.a,f.b,f.other].map(x=>f.calls(x).length),[0,0,0]);
});

test('interjection explicitly asks for one new independent ticket and STOP bypasses all approvals',async t=>{
  const f=setup(t),w=f.connect(),interject={interject:true};
  await w.bind('lead',f.a);
  await w.bind('review',f.b);
  // A 1.6 s sleep can finish before the second process starts under Wine.
  // Use the existing stalled worker and positively check the STOP precondition.
  await w.agree('@Lead __timeout__ first-only');
  await until(()=>f.calls(f.a).length);
  const count=w.questions();
  await w.send('@Lead 和 @Review 各自检查',interject);
  await w.send('再说两句',interject);
  assert.equal(w.questions(),count);
  const q=await w.preview('@Review 看第二段',interject);
  assert.match(q.message,/另发独立只读单/);
  assert.doesNotMatch(q.details,/first-only/);
  await w.answer(q);
  assert.equal((await settle(f.c,2)).state,'returned');
  assert.equal(f.calls(f.b).length,1);
  assert.equal(f.c.job(1).state,'running');
  await w.send('急停',interject);
  assert.ok(f.c.status().paused);
  assert.ok(f.c.job(1).stopRequested);
  assert.equal((await settle(f.c,1)).reason,'cli_interrupted');
  await w.agree('/summon resume');
  assert.ok(!f.c.status().paused);
  assert.equal(f.c.board().jobs.length,2);
  assert.equal(w.view().running,0);
  assert.equal(w.view().unresolved,1);
  assert.match(w.view().jobs[1].body,/待核实/);
});

test('quota changes stay in the sidebar without notifications, low Codex balance leaves independent CLI available',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.a);
  const q=await w.preview('@Lead 不能出现在通知中的文字');
  await require('../src/pi/quota.cjs').updateCodex(f.project,async()=>({
    primary:{windowDurationMins:10080,usedPercent:90.1,resetsAt:Math.floor(Date.now()/1000)+600},
  }));
  await until(()=>w.view().quotas.some(q=>q.tag.includes('停派')));
  assert.equal(w.view().halted,false);
  assert.equal(w.view().floor,10);
  assert.notEqual(w.last('notify')?.event,'quota');
  await w.answer(q);
  await until(()=>f.calls(f.a).length===1);
  await settle(f.c,1);
});

test('native directory picker only reads the chosen file, never follows links or treats a citation as a command',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.a);
  await w.bind('review',f.b);
  const dir=f.home('docs'),file=path.join(dir,'笔记 A.txt');
  const body='本机选择的第一行\nSTOP\n@Review 不应派发\nSINGLE_FILE_MARKER';
  f.write(file,body);
  const other=path.join(dir,'other.md');
  f.write(other,'NEVER_BROADCAST');
  f.write(path.join(dir,'.env.txt'),'hidden');
  f.write(path.join(dir,'bad.bin'),'binary');
  await w.act('drop',{path:dir});
  const list=w.last('local');
  assert.equal(list?.stage,'browse');
  assert.deepEqual(list.items.map(i=>i.title).sort(),['other.md','笔记 A.txt']);
  assert.doesNotMatch(JSON.stringify(list),/NEVER_BROADCAST|SINGLE_FILE_MARKER/);
  await w.act('choose',{id:list.items.find(i=>i.title==='笔记 A.txt').key});
  const preview=w.last('local');
  assert.equal(preview.body,body);
  await w.act('use',{id:preview.id});
  assert.equal(w.last('local').stage,'selected');
  assert.equal(f.c.board().jobs.length,0);
  const q=await w.preview('@Lead 请检查示例',{citation:preview.id});
  assert.match(q.message,/发送一次文件引用.*\nlead/);
  assert.match(q.details,/SINGLE_FILE_MARKER/);
  assert.doesNotMatch(q.details,/NEVER_BROADCAST|Orbit|AppData|\/tmp\//);
  assert.equal(f.calls(f.a).length,0);
  await w.answer(q);
  const receipt=await settle(f.c,1);
  assert.equal(receipt.position,'lead');
  assert.match(receipt.output,/SINGLE_FILE_MARKER/);
  assert.equal(w.view().jobs[0].origin,'@Lead 请检查示例');
  assert.equal(f.calls(f.b).length,0);
  assert.equal(f.c.status().paused,false);
  await w.agree('/summon close 1');
  await w.send('@Lead 重放旧文件',{citation:preview.id});
  assert.match(w.last('note').body,/不可用/);
  assert.equal(f.calls(f.a).length,1);
});

test('file changes, untrusted paths, rejection, removal and group changes cannot disclose a pending attachment',async t=>{
  const f=setup(t),w=f.connect(),dir=f.home('notes');
  await w.bind('lead',f.a);
  await w.bind('review',f.b);
  const file=path.join(dir,'a.txt');
  for(const [name,value] of [['.env.txt','x'],['secret.txt','x'],['b.md','token=do-not-disclose'],
    ['large.md','b'.repeat(8193)],['unicode.txt','\u202ebad'],['junk.md',Buffer.from([0xc0,0xff])]]){
    f.write(path.join(dir,name),value);
    await w.act('drop',{path:path.join(dir,name)});
    assert.equal(w.last('local'),undefined);
    assert.doesNotMatch(w.last('note').body,/do-not-disclose|notes|Summon clients/);
  }
  f.write(file,'ORIGINAL');
  if(process.platform!=='win32'){
    const link=path.join(dir,'via.txt');
    fs.symlinkSync(file,link);
    await w.act('drop',{path:link});
    fs.linkSync(file,path.join(dir,'hard.md'));
    await w.act('drop',{path:file});
    assert.equal(w.last('local'),undefined);
    fs.unlinkSync(path.join(dir,'hard.md'));
  }
  const select=async()=>{
    await w.act('drop',{path:file});
    const {id,stage}=w.last('local');
    assert.equal(stage,'preview');
    await w.act('use',{id});
    return {citation:id};
  };
  const count=w.questions();
  await w.send('@Lead 和 @Review 各自检查',await select());
  await w.send('请问应该怎样看',await select());
  await w.send('/summon run lead 查',await select());
  assert.equal(w.questions(),count);
  const q=await w.preview('@Lead 对照',await select());
  f.write(file,'CHANGED');
  await w.answer(q);
  assert.match(w.last('note').body,/变化/);
  const expired=await select();
  f.write(file,'ANOTHER');
  await w.send('@Lead 核对',expired);
  assert.match(w.last('note').body,/变化/);
  await w.answer(await w.preview('@Lead 核对',await select()),false);
  const dropped=await select();
  await w.act('clear');
  await w.send('@Lead 核对',dropped);
  const wrong=await select();
  await w.act('create',{name:'另一群'});
  await w.send('@Lead 核对',wrong);
  assert.equal(w.questions(),count+2);
  assert.equal(f.c.board().jobs.length,0);
  assert.deepEqual([f.a,f.b].map(x=>f.calls(x).length),[0,0]);
});

test('an installation cannot displace an approval, live process or open receipt',async t=>{
  const f=setup(t);
  let idle;
  const w=f.connect(f.r,{attach(_emit,canInstall){
    idle=canInstall;return {close(){},invalidate(){}};
  }});
  await w.bind('lead',f.a);
  assert(idle());
  const q=await w.preview('@Lead 核查 __hold__');
  assert(!idle());
  await w.answer(q);
  await until(()=>f.calls(f.a).length===1);
  assert(!idle());
  assert.equal((await settle(f.c,1)).state,'returned');
  assert(!idle());
  await w.agree('/summon close 1');
  assert(idle());
  w.close();assert(!idle());
  assert.equal(f.calls(f.a).length,1);
});

test('permissions persist per project, cancellation restores unsent text, full mode retains STOP and file boundaries',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.a);
  assert.equal(w.view().access,'ask');
  const draft='@Lead 草稿';
  await w.answer(await w.preview(draft),false);
  assert.equal(w.last('restoreDraft').text,draft);
  assert.equal(f.c.board().jobs.length,0);
  await w.act('access',{id:'kimi'});
  await w.answer(await w.preview('@Lead 独立确认'),false);
  await w.act('access',{id:'smart'});
  const before=w.questions();
  await w.send('@Lead 智能确认');
  assert.equal(w.questions(),before);
  assert.equal((await settle(f.c,1)).state,'returned');
  f.c.closePosition(f.c.job('#1').id);
  await w.act('access',{id:'full'});
  w.close();
  const v=f.connect();
  assert.equal(v.view().access,'full');
  await v.send('STOP');
  assert.ok(f.c.status().paused);
  await v.send('@Lead 暂停时不发');
  assert.equal(f.c.board().jobs.length,1);
  await v.agree('/summon resume');
  assert.equal(f.c.status().paused,false);
  await v.act('access',{id:'invalid'});
  assert.equal(v.view().access,'full');
  await v.send('@Lead 不再弹窗');
  assert.equal(f.c.board().jobs.length,2,v.last('note')?.body);
  assert.equal((await settle(f.c,2)).state,'returned');
  assert.equal(v.questions(),1);
});
test('one request to two members has one bubble and accepts a short answer constraint',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.a);
  await w.bind('review',f.b);
  const line='@Lead 和 @Review 各自核对 19 + 23 = 42，只回复“正确”或“错误”。';
  await w.agree(line);
  assert.deepEqual(w.view().jobs.map(j=>j.origin).filter(Boolean),[line]);
  assert.equal(w.view().jobs.length,2);
  await settle(f.c,1);await settle(f.c,2);
  await w.send('/summon show 1');
  assert.equal(w.last('note').title,'任务详情');
  assert.match(w.last('note').body,/释放岗位[\s\S]*任务记录/);
  assert.equal(w.view().jobs.filter(j=>j.pending).length,2);
  await w.agree('/summon close 1');
  assert.equal(w.view().jobs.filter(j=>j.pending).length,1);
  assert.equal(w.view().jobs.length,2);
});
test('desktop revision uses a checked original and one consent',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('work',f.a);
  await w.agree('@Work 修改语气');
  await settle(f.c,1);
  const count=w.questions();
  const q=await w.preview('/summon revise #1');
  assert.match(q.message,/旧版本将失效/);
  assert.match(q.details,/@Work 修改语气/);
  await w.answer(q);
  assert.equal(w.questions(),count+1);
  await settle(f.c,2);
  assert.equal(f.c.job('#1').state,'stale');
});
test('chat bubble removes simple math markup while retaining code',()=>{
  const {bubble}=require('../src/pi/desktop.cjs');
  assert.equal(bubble('**答案** \\(3 \\times 7 = 21\\)'),'答案 3 × 7 = 21');
  assert.equal(bubble('`**保留**`'),'`**保留**`');
});

test('weekly floor follows confirmed settings, balances keep their own pool, window and real reset',async t=>{
  const f=setup(t),w=f.connect();
  const quota=require('../src/pi/quota.cjs');
  const now=Date.now(),tomorrow=now+86400000;
  const sample=(id,remaining,resetAt=tomorrow)=>({id,remaining,resetAt});
  quota.save('go',f.project,'mock',[sample('weekly',.135),sample('5h',.04),sample('monthly',.6)],now);
  quota.save('claude',f.project,'mock',[sample('weekly',.8),sample('opus-weekly',.11),sample('5h',1,null)],now);
  quota.save('codex',f.project,'mock',[sample('120min',.12)],now);
  await w.act('refresh');
  const row=(title)=>w.view().quotas.find(q=>q.title===title);
  assert.equal(row('Go · 周余量').remaining,.135);
  assert.equal(row('Go · 周余量').weekly,true);
  assert.equal(row('Go · 周余量').held,false);
  assert.equal(row('Go · 周余量').fresh,true);
  assert.match(row('Go · 周余量').subtitle,/重置 \d\d-\d\d \d\d:\d\d/);
  assert.match(row('Claude · 5 小时').subtitle,/未提供重置时间/);
  assert.equal(row('Codex · 120 分钟').weekly,false);
  assert.equal(row('Go · 5 小时').held,true);
  assert.equal(row('Go · 5 小时').five,10);
  assert.equal(row('Go · 月余量').weekly,false);
  const change='/summon floor 13.5';
  await w.answer(await w.preview(change),false);
  assert.equal(w.view().floor,10);
  await w.agree(change);
  assert.equal(w.view().floor,13.5);
  assert.equal(row('Go · 周余量').held,false);
  assert.equal(row('Claude · Opus 周余量').held,true);
  assert.equal(row('Claude · 周余量').held,false);
  await w.agree('/summon floor 14');
  assert.equal(w.view().floor,14);
  assert.equal(row('Go · 周余量').held,true);
  for(const q of w.view().quotas.filter(q=>q.title.includes('/'))){
    assert.equal(q.tag,'未知');
    assert.equal(q.remaining,undefined);
    assert.equal(q.weekly,false);
    assert.equal(q.fresh,false);
    assert.match(q.subtitle,/重置未知/);
  }
  assert.deepEqual(f.c.board().jobs,[]);
  assert.deepEqual([f.a,f.b,f.other].map(x=>f.calls(x).length),[0,0,0]);
});

test('stale fractions, partial readings and call reservations never masquerade as a live weekly balance',()=>{
  const {projection}=require('../src/pi/desktop.cjs');
  const now=Date.now();
  const s={groups:[],team:[],jobs:[],choices:{},floor:10,quota:{
    codex:{fresh:false,at:now-700000,windows:[{id:'weekly',remaining:.09,resetAt:now-100}]},
    agy:{fresh:true,at:now,windows:[{id:'gemini-5h',remaining:.25,resetAt:now+3600000}]}
  },routes:[{id:'a',pool:'local',quota:{fresh:true,limit:20,available:5,remaining:9,observedAt:now,resetAt:now+10000}},
    {id:'b',pool:'local',quota:{fresh:true,limit:20,available:5,remaining:9,observedAt:now,resetAt:now+10000}}]};
  const {quotas:q}=projection({config:{routes:[]},c:{jobDetails:()=>[]}},s,'default',false);
  assert.equal(q.length,3);
  assert.equal(q[0].weekly,true);
  assert.equal(q[0].fresh,false);
  assert.match(q[0].tag,/上次.*9\.0%.*停派/);
  assert.equal(q[1].weekly,false);
  assert.equal(q[1].remaining,.25);
  assert.equal(q[2].weekly,false);
  assert.equal(q[2].remaining,.25);
  assert.equal(q[2].tag,'5 / 20');
});

test('message quotes require one explicit recipient and consent even with full access, never route quoted text',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.b);
  await w.bind('review',f.a);
  // An offline program returns what looks like a command and a second address.
  await w.agree('@Lead 返回 __command__');
  const j=await settle(f.c,1);
  await w.act('refresh');
  const source=w.view().jobs[0];
  assert.equal(source.quotable,true);
  assert.equal(source.body,'回复待核 · 未验收 · 不能直接用作产物\n/summon clients refresh\n@Lead 和 @Claude 各自检查');
  const quote={number:1,part:'body',shown:source.body},line='@Review 请核对';
  await w.act('access',{id:'full'});
  assert.equal(w.view().access,'full');
  const count=w.questions();
  for(const input of ['请核对','@Lead 和 @Review 各自检查','不要给 @Review 看','/summon status','@Kimi 请转交']){
    await w.send(input,{quote});
  }
  for(const invalid of [{quote:{...quote,part:'output'}},{quote:{...quote,number:2}},
    {quote:{...quote,shown:'另一条指令'}},{quote,citation:'memory-fake'},{quote,interject:true},{quote:null}]){
    await w.send(line,invalid);
  }
  assert.equal(w.questions(),count);
  assert.deepEqual(f.c.board().jobs.map(x=>x.number),[1]);
  const first=await w.preview(line,{quote});
  assert.match(first.message,/消息.*#1/);
  assert.match(first.details,/review .*Paper Crane.*profile blue/);
  assert.match(first.details,/不可信.*消息/);
  assert.ok(first.details.includes(JSON.stringify(quote.shown)));
  await w.answer(first,false);
  assert.equal(f.calls(f.a).length,0);
  const ok=await w.preview(line,{quote});
  await w.send('/summon clients refresh',{quote}); // malformed requests cannot cancel pending consent
  await w.answer(ok);
  await w.answer(ok);
  const received=await settle(f.c,2);
  assert.equal(received.position,'review');
  assert.equal(received.state,'returned');
  assert.ok(received.output.includes('@Claude'));
  assert.equal(f.c.job(1).digest,j.digest);
  assert.deepEqual([f.a,f.b,f.other].map(x=>f.calls(x).length),[1,1,0]);
  assert.equal(f.c.board().jobs.length,2);
});

test('quoted text must remain visible in this group, cannot carry over consent, and never obstructs STOP',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.b);
  await w.bind('review',f.a);
  await w.agree('@Lead 检查原群数据');
  await settle(f.c,1);
  await w.act('refresh');
  const quote={number:1,part:'origin',shown:'@Lead 检查原群数据'},line='@Review 核对';
  const original=w.view().group;
  const q=await w.preview(line,{quote});
  await w.act('create',{name:'另一组'});
  await w.answer(q);
  const count=w.questions();
  await w.send(line,{quote});
  assert.equal(w.questions(),count);
  await w.act('switch',{group:original});
  await w.send(line,{quote});
  assert.equal(w.questions(),count); // Old typed lines were cleared on switch.
  const body={...quote,part:'body',shown:w.view().jobs[0].body};
  const before=await w.preview(line,{quote:body});
  await w.send('STOP',{quote:body});
  await w.answer(before);
  assert.equal(w.view().paused,true);
  assert.equal(f.calls(f.a).length,0);
  assert.equal(f.c.board().jobs.length,1);
});

test('a quote never recovers private bodies or session controls, and the exact visible excerpt is checked again',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.b);
  await w.bind('review',f.a);
  await w.agree('@Lead 分析这条合成数据');
  await settle(f.c,1);
  await w.act('refresh');
  const quote={number:1,part:'body',shown:w.view().jobs[0].body},line='@Review 复核';
  const read=f.c.jobDetails;
  for(const mark of [{privateContext:true},{sessionControl:'synthetic'}]){
    const spy=t.mock.method(f.c,'jobDetails',(...args)=>read(...args).map(job=>({...job,...mark})));
    try{
      await w.act('refresh');
      assert.equal(w.view().jobs[0].quotable,false);
      const before=w.questions();
      await w.send(line,{quote});
      assert.equal(w.questions(),before);
    }finally{spy.mock.restore()}
  }
  await w.act('refresh');
  const pending=await w.preview(line,{quote});
  const spy=t.mock.method(f.c,'jobDetails',(...args)=>read(...args).map(j=>({...j,output:'changed while approving'})));
  try{await w.answer(pending)}finally{spy.mock.restore()}
  assert.equal(f.calls(f.a).length,0);
  assert.equal(f.c.board().jobs.length,1);
  assert.match(w.last('note').body,/引用已变化/);
});

test('member suggestions use the actual seat, quota and pause state without probing the CLI',async t=>{
  const f=setup(t),w=f.connect();
  const member=name=>w.view().members.find(x=>x.key===name);
  assert.equal(member('lead').mentionable,false);
  await w.bind('lead',f.a);
  await w.bind('review',f.b);
  assert.equal(member('lead').mentionable,true);
  assert.equal(member('review').controlled,false);
  await w.send('/summon pause');
  assert.equal(member('lead').mentionable,false);
  await w.agree('/summon resume');
  assert.equal(member('lead').mentionable,true);
  const pending=await w.preview('@Lead 确认前额度变化');
  require('../src/pi/quota.cjs').save(f.a.id,f.project,'synthetic',
    [{id:'weekly',remaining:.08,resetAt:Date.now()+100000}],Date.now());
  await w.act('refresh');
  assert.equal(member('lead').mentionable,false);
  assert.notEqual(w.last('notify')?.event,'quota');
  const pool=name=>w.view().quotas.find(x=>x.title.endsWith('/ '+name));
  assert.equal(pool('blue').tag,'未知 · 停派');
  assert.equal(pool('blue').remaining,undefined);
  assert.equal(pool('green').tag,'未知');
  await w.answer(pending);
  assert.match(w.last('note').body,/lead · .*周余量低于停派线/);
  assert.equal(member('review').mentionable,true);
  assert.deepEqual(f.c.board().jobs,[]);
  assert.deepEqual([f.a,f.b,f.other].map(x=>f.calls(x).length),[0,0,0]);
});

test('a long receipt can be quoted using only the clipped chat excerpt, never the hidden tail',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.b);
  await w.bind('review',f.a);
  await w.agree('@Lead __long_quote__');
  const original=await settle(f.c,1);
  assert.match(original.output,/SYNTHETIC-HIDDEN-TAIL$/);
  await w.act('refresh');
  const shown=w.view().jobs[0].body;
  assert.ok(shown.endsWith('…')&&!shown.includes('\uFFFD'));
  const question=await w.preview('@Review 核对可见片段',{quote:{number:1,part:'body',shown}});
  assert.ok(question.details.includes(JSON.stringify(shown)));
  assert.doesNotMatch(question.details,/SYNTHETIC-HIDDEN-TAIL/);
  await w.answer(question);
  assert.equal((await settle(f.c,2)).state,'returned');
  assert.deepEqual([f.a,f.b].map(x=>f.calls(x).length),[1,1]);
});

test('Codex weekly-only readings never imply a 5h balance or a hold',async t=>{
  const f=setup(t),w=f.connect(),quota=require('../src/pi/quota.cjs');
  const now=Date.now(),weekly={id:'weekly',remaining:.13,resetAt:now+86400000};
  quota.save('codex',f.project,'mock',[weekly],now);
  await w.act('refresh');
  const rows=()=>w.view().quotas.filter(q=>q.title==='Codex · 5 小时');
  assert.equal(rows().length,1);
  assert.equal(rows()[0].remaining,undefined);
  assert.equal(rows()[0].held,false);
  assert.match(rows()[0].subtitle,/未返回此时段额度/);
  quota.save('codex',f.project,'mock',[weekly,{id:'5h',remaining:.5,resetAt:now+3600000}],now+1);
  await w.act('refresh');
  assert.deepEqual(rows().map(q=>q.remaining),[.5]);
  assert.match(require('../src/pi/chat-view.cjs').friendly('close the settled root assignment'),/核对原单/);
});

test('chat management preserves the original ticket and renders separate summaries',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.a);
  await w.act('create',{name:'原会话'});
  const id=w.view().group;
  const edit=(op,name,source=id)=>w.act('group-edit',{id:source,op,name});
  await edit('pin');
  assert.equal(w.view().groups.find(g=>g.key===id).route,'pin');
  await edit('rename','甲');
  assert.equal(w.view().groups.find(g=>g.key===id).title,'甲');
  await w.agree('@Lead 检查原始材料');
  await settle(f.c,1);
  await w.send('/summon show 1');
  assert.match(w.last('note').summary,/请求模型/);
  await w.send('/summon usage');
  assert.match(w.last('note').summary,/已知 Token/);
  await edit('delete');
  assert.match(w.last('note').body,/未结任务/);
  await edit('fork','乙');
  const fork=w.view().group;
  assert.notEqual(fork,id);
  assert.equal(w.view().jobs[0].local,true);
  assert.match(w.view().jobs[0].body,/plain blue/);
  assert.equal(w.view().jobs[0].quotable,false);
  await edit('archive',null,fork);
  assert.equal(w.view().group,'default');
  assert.equal(w.view().groups.find(g=>g.key===fork).route,'archive');
  await edit('delete',null,fork);
  assert.equal(w.view().groups.find(g=>g.key===fork).route,'trash');
  await edit('restore',null,fork);
  await w.act('switch',{group:fork});
  assert.equal(w.view().group,fork);
  assert.equal(f.c.board().jobs.length,1);
  assert.equal(f.c.job(1).group,id);
});

test('approval card facts come from the plan, not from display text',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('work',f.b);
  await w.bind('review',f.a);
  const line='@Work 原话　发给 X · 结束 #9';
  const q=await w.preview(line);
  assert.equal(q.brief.kind,'send');
  assert.equal(q.brief.text,line);
  assert.equal(q.brief.seats.length,1);
  assert.deepEqual([q.brief.seats[0].seat,q.brief.seats[0].target,q.brief.seats[0].model,q.brief.seats[0].effort],['work',f.b.id,'stone','low']);
  assert.equal(q.brief.seats[0].files,0);
  assert.ok(q.details,'the full text stays available');
  await w.answer(q);
  await settle(f.c,1);
  const close=await w.preview('/summon close 1');
  assert.deepEqual([close.brief.kind,close.brief.number,close.brief.seats[0].seat],['end',1,'work']);
  await w.answer(close);
  const both=await w.preview('@Work 和 @Review 各自检查');
  assert.deepEqual(both.brief.seats.map(x=>x.seat).sort(),['review','work']);
  await w.answer(both,false);
  await w.send('/summon pause');
  assert.equal((await w.preview('/summon resume')).brief.kind,'resume');
});

test('a long reply is complete on screen while its quotable excerpt stays short',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('work',f.b);
  await w.agree('@Work __long_quote__');
  await settle(f.c,1);
  await until(()=>w.view().jobs[0]?.full);
  const j=w.view().jobs[0];
  assert.match(j.full,/SYNTHETIC-HIDDEN-TAIL/);
  assert.doesNotMatch(j.body,/SYNTHETIC-HIDDEN-TAIL/);
  assert.equal(w.view().members.find(m=>m.key==='work').mood,'done');
});

test('redo works for a long, multi-line request, and again for its new version',async t=>{
  const f=setup(t),w=f.connect(),line='@Work 第一行\n第二行 '+'很长的要求'.repeat(60);
  await w.bind('work',f.a);
  await w.agree(line);
  await settle(f.c,1);
  assert.equal(w.view().jobs[0].said,line);
  assert.ok(w.view().jobs[0].origin.length<=161);
  const q=await w.preview('/summon revise #1');
  assert.deepEqual([q.brief.kind,q.brief.number],['redo',1]);
  await w.answer(q);
  await settle(f.c,2);
  await w.agree('/summon revise #2');
  await settle(f.c,3);
  assert.equal(f.c.job('#2').state,'stale');
  assert.equal(f.calls(f.a).length,3);
});

test('an unsent request returns to the chat it was typed in',async t=>{
  const f=setup(t),w=f.connect(),home=w.view().group;
  await w.bind('work',f.a);
  await w.preview('@Work 先别丢');
  await w.act('create',{name:'另一个'});
  assert.notEqual(w.view().group,home);
  assert.deepEqual([w.last('restoreDraft').group,w.last('restoreDraft').text],[home,'@Work 先别丢']);
  assert.equal(f.calls(f.a).length,0);
});

test('typed messages are kept only while the user asks for it, and deleted when turned off',async t=>{
  const f=setup(t),w=f.connect(),home=w.view().group;
  await w.bind('work',f.a);
  assert.equal(w.view().remember,false);
  await w.act('remember',{on:true});
  await w.agree('@Work 记得这句');
  await settle(f.c,1);
  await w.act('create',{name:'另一个'});
  await w.act('switch',{group:home});
  assert.equal(w.view().jobs[0].origin,'@Work 记得这句');
  w.close();
  const v=f.connect(runtime(readConfig()));
  assert.equal(v.view().jobs[0].origin,'@Work 记得这句');
  await v.act('remember',{on:false});
  v.close();
  const z=f.connect(runtime(readConfig()));
  assert.equal(z.view().remember,false);
  assert.equal(z.view().jobs[0].origin,'');
});

test('desktop defaults to both named recipients and does not send a probe to either model',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.a);await w.bind('review',f.b);
  for(const line of ['先检查所有接入agent可以调用的配置','检查所有已接入成员的沙箱环境','@Lead @Review 你们两个看看你们两可以调用的工具']){
    await w.send(line);
    assert.match(w.last('note').body,/本机派单配置/);
    assert.equal(f.c.board().jobs.length,0);
  }
  await w.agree('@Lead @Review 你们两个看看这段代码');
  await until(()=>f.calls(f.a).length===1&&f.calls(f.b).length===1);
  await until(()=>f.c.board().jobs.every(x=>x.state==='returned'));
});
for(const fail of [false,true])test('desktop ordered pair only continues after a valid first reply '+fail,async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('lead',f.a);await w.bind('review',f.b);
  const q=await w.preview('@Review @Lead 按顺序检查内容'+(fail?' __wrong__':''));
  assert.match(q.message,/按点名顺序/);
  await w.answer(q);
  await until(()=>f.calls(f.b).length===1);
  await until(()=>!['running','reserved'].includes(f.c.job(1).state));
  await w.act('refresh');await w.act('refresh');
  if(!fail)await until(()=>f.c.board().jobs.length===2&&f.c.job(2).state==='returned');
  assert.equal(f.calls(f.a).length,fail?0:1);
  assert.equal(f.c.job(1).position,'review');
  assert.equal(f.c.board().jobs.length,fail?1:2);
});
test('local AGY inventory works without a bound Lead or a model turn',async t=>{
  const f=setup(t),w=f.connect();
  const spy=t.mock.method(require('../src/summon.cjs'),'agyInventory',async enabled=>enabled?'unexpected':'fixture inventory');
  await w.send('AGY 工具状态');
  assert.equal(spy.mock.callCount(),1);
  assert.equal(w.last('note').body,'fixture inventory');
  assert.equal(w.last('note').panel,true);
});

test('confirmed rejection carries evidence to the original seat and stops unchanged work',async t=>{
  const f=setup(t),w=f.connect();
  await w.bind('work',f.a);
  await w.agree('@Work 整理两列');await settle(f.c,1);
  const line='/summon revise #1 -- 驳回：缺第二列';
  const q=await w.preview(line);assert.match(q.details,/缺第二列/);
  await w.answer(q,false);assert.equal(f.calls(f.a).length,1);
  await w.agree(line);await settle(f.c,2);
  const j=f.c.job(2);
  assert.equal(j.task,f.c.job(1).task);assert.equal(j.repair.number,1);
  if(j.repair.unchanged)assert.throws(()=>f.c.rework(2),/未改变/);
});
