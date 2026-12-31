'use strict';
// The window's buttons and editor, through the production desktop bridge.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const test=require('node:test'),assert=require('node:assert/strict');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'meet-gui-'));
const {runtime}=require('../src/pi/runtime.cjs');
const {configure}=require('../src/pi/config.cjs');
const {attach}=require('../src/pi/desktop.cjs');
// The window reads the ledger read-only first, so it has to exist.
require('../src/store.cjs').tx(()=>{});

const until=async cond=>{for(let i=0;i<600&&!cond();i++)await new Promise(r=>setTimeout(r,5));assert.ok(cond(),'condition not reached')};

function open(t){
  // The same offline setup the launcher uses for --demo.
  const config=configure({project:'meet-window',demo:true},{});
  const r=runtime(config),log=[];
  if(!r.c.positions().length){r.c.positions('lead','demo-codex');r.c.positions('review','demo-claude')}let group,seq=0;
  const win=attach(r,evt=>{log.push(evt);if(evt.kind==='state')group=evt.group},()=>{});
  t.after(win.close);win.refresh(true);
  const view=()=>log.findLast(x=>x.kind==='state');
  const act=(action,fields={})=>win.receive({action,seq:++seq,group,...fields});
  return {r,log,view,act,op:(op,more={})=>act('discussion',{op,...more})};
}

test('mode, preparation, start, interjection, end: nothing is called before start and Desk never receives meeting lines',async t=>{
  const w=open(t);
  assert.equal(w.view().discussion.on,false,'old chats stay in ordinary work');
  await w.op('discuss');
  let d=w.view().discussion;
  assert.ok(d.on&&d.setup,JSON.stringify(w.log.findLast(x=>x.kind==='note')));
  assert.ok(d.checks.length>=2);
  assert.ok(d.checks.filter(x=>x.ok).every(x=>/请求档位 none/.test(x.detail)&&/requested level: none/.test(x.detail_en)));
  assert.equal(w.r.c.board().jobs.length,0,'checking calls nobody');
  await w.op('start',{topic:'角色为何会提出目标、决定等待或放弃？',files:''});
  await until(()=>w.view().discussion.state!=='idle'&&!w.view().discussion.setup);
  await w.act('send',{line:'如果取消记忆提示，你们的解释还成立吗？'});
  assert.equal(w.r.c.board().jobs.length,0,'no ordinary task was created by talking in the meeting');
  await until(()=>w.view().discussion.rows.some(x=>x.origin==='如果取消记忆提示，你们的解释还成立吗？'));
  await until(()=>w.view().discussion.rows.some(x=>x.tag==='meet'));
  d=w.view().discussion;
  const spoken=d.rows.filter(x=>x.tag==='meet');
    assert.ok(spoken.length>=1&&spoken.every(x=>x.actual.startsWith('m')&&x.subtitle.length>0&&!x.subtitle.includes('第 4 档')));
  assert.ok(!spoken[0].subtitle_en.includes('tier 4'));
  if(w.view().discussion.state!=='ended'){await w.op('end');}
  await until(()=>w.view().discussion.state==='ended');
  await w.op('work');
  assert.equal(w.view().discussion.on,false);
});

// Before the STOP test, which leaves the project paused.
test('a dropped file waits on the preparation page or goes into the open meeting, never into the editor',async t=>{
  const w=open(t);
  const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'meet-ui-drop-')));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const one=path.join(dir,'one.md'),two=path.join(dir,'two.md');
  fs.writeFileSync(one,'第一份资料');fs.writeFileSync(two,'第二份资料');
  await w.act('create',{name:'dropped'});
  await w.op('discuss');
  await w.act('drop',{path:one});
  assert.equal(w.view().discussion.topic,'one.md');
  await w.op('clearfiles');
  assert.equal(w.view().discussion.topic,'');
  await w.act('drop',{path:one});
  assert.equal(w.log.findLast(x=>x.kind==='local').stage,'clear','the window is told the drop is over');
  await w.op('check');
  assert.equal(w.view().discussion.topic,'one.md','checking again keeps the file');
  await w.op('start',{topic:'带文件的题'});
  assert.ok(w.view().discussion.buttons.some(x=>x.key==='addfile'));
  await w.act('drop',{path:two});
  const said=w.view().discussion.rows.map(x=>x.body).join('\n');
  assert.match(said,/开场带入文件：one\.md/);assert.match(said,/你加入了文件：two\.md/);
  assert.ok(!w.log.some(x=>x.kind==='local'&&x.stage==='preview'),'nothing was staged for the editor');
});

test('STOP pauses the meeting and a slash command still reaches ordinary handling',async t=>{
  const w=open(t);
  await w.act('create',{name:'second'});
  await w.op('discuss');
  await w.op('start',{topic:'另一题'});
  await w.act('send',{line:'STOP'});
  assert.notEqual(w.view().discussion.state,'running');
  const before=w.r.c.board().jobs.length;
  await w.act('send',{line:'/summon help'});
  assert.equal(w.r.c.board().jobs.length,before);
  assert.ok(!w.view().discussion.rows.some(x=>x.origin==='/summon help'));
});

test('a line with a file or quote is refused in a meeting, stays in the editor, and reaches nobody',async t=>{
  const w=open(t);
  await w.act('create',{name:'third'});
  await w.op('discuss');
  await w.op('start',{topic:'第三题'});
  await w.act('send',{line:'看看这份材料',citation:'file-x',english:true});
  assert.equal(w.r.c.board().jobs.length,0);
  assert.ok(!w.view().discussion.rows.some(x=>x.origin==='看看这份材料'));
  assert.match(w.log.findLast(x=>x.kind==='note').body,/cannot carry a file/);
  assert.equal(w.log.findLast(x=>x.kind==='restoreDraft').text,'看看这份材料');
});

test('the meeting shows up as a task with its own timeline and member states',async t=>{
  const {ui}=require('../src/pi/workspace-discussion-view.cjs');
  const members=[{seat:'triage',title:'Kimi',role:'host',active:true,target:'kimi',tier:{model:'k'}},{seat:'review',title:'Claude',active:true,target:'claude',tier:{model:'opus'}}];
  const m={state:'running',topic:{v:1,text:'议题：如何形成偏好\n细节'},members,invites:[],spent:2,limit:8,
    messages:[{id:'m1',at:1,kind:'system',from:'system',text:'开始讨论。',replyTo:[]},{id:'m2',at:2,kind:'say',from:'review',text:'**一、** 看法',replyTo:[],call:'c1'}],
    calls:[{id:'c1',seat:'review',purpose:'opening',state:'done',at:2},{id:'c2',seat:'triage',purpose:'host',state:'sent',at:3}]};
  const view=ui({mode:()=>'discussion',current:()=>m});
  const flow=view.timeline('r');
  assert.equal(flow.task.title,'如何形成偏好');assert.equal(flow.task.tag,'进行中');
  assert.deepEqual(flow.events.map(x=>[x.title,x.route,x.mood]),[['Summon','开场','ok'],['Claude','独立首轮发言','ok'],['Kimi','正在主持','busy']]);
  assert.ok(flow.events.every(x=>x.origin==='meet-flow'));
  assert.equal(flow.events[1].body,'一、 看法');
  assert.deepEqual(view.roster('r').map(x=>[x.seat,x.speaking]),[['triage',true],['review',false]]);

  const m2={...m,
    messages:[...m.messages,{id:'m3',at:4,kind:'say',from:'triage',text:'最终复核结论',replyTo:[],call:'c3'}],
    calls:[{...m.calls[0],requested:{model:'opus'}},{id:'c3',seat:'triage',purpose:'host',final:true,state:'returned',at:4,requested:{model:'k'}},{id:'c4',seat:'triage',purpose:'host',final:true,state:'sent',at:5,requested:{model:'k'}}]};
  const view2=ui({mode:()=>'discussion',current:()=>m2,seats:()=>[],reasons:{}});
  const flow2=view2.timeline('r');
  assert.equal(flow2.events[2].route,'主持：最终复核');
  assert.equal(flow2.events[3].route,'正在最终复核');
  assert.equal(view2.view('r').rows.at(-1).body,'正在做最终复核…');
});
