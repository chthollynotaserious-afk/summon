'use strict';
// Exercise the actual desktop bridge and SQLite guards without launching a client.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-chat-guard-'));
const {runtime}=require('../src/pi/runtime.cjs'),{configure}=require('../src/pi/config.cjs');
const {attach}=require('../src/pi/desktop.cjs'),{scope,prepare}=require('../src/pi/approval.cjs');
const {tx,hash}=require('../src/store.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));

function windowFor(t,project,route='demo-codex'){
  const r=runtime(configure({project,demo:true},{})),{c}=r;
  r.submit=()=>assert.fail('chat management must not dispatch');
  c.positions('lead',route);
  const log=[],view=()=>log.findLast(x=>x.kind==='state');
  const win=attach(r,e=>log.push(e),()=>{});
  t.after(win.close);win.refresh(true);
  let seq=0;
  const act=(action,fields={})=>win.receive({action,group:view().group,seq:++seq,...fields});
  async function edit(id,op){
    const start=log.length;
    await act('group-edit',{id,op});
    return log.slice(start).findLast(x=>x.kind==='note');
  }
  function reserve(group,position='lead'){
    const auth=scope(group,c.board().generation);
    auth.seatOnly=true;
    const {q}=prepare(r,{position,prompt:'private-test-prompt',viaPi:true},null,auth);
    return c.reserve(q);
  }
  return {c,log,view,act,edit,reserve,route:id=>view().groups.find(g=>g.key===id)?.route};
}

test('unknown Lead blocks removal from another chat and keeps the original ticket and seat',async t=>{
  const w=windowFor(t,'guard-unknown','demo-agy'),{c}=w;
  c.positions('work','demo-claude');
  const {id}=c.createGroup('原会话');
  // A non-initial ticket number catches hardcoded row indexes and renumbering.
  const key='pi:project:'+hash(JSON.stringify(['guard-unknown']));
  tx((get,put)=>put(key,{...get(key),lastNumber:61}));
  const j=w.reserve(id);
  assert.equal(j.number,62);assert.ok(c.claim(j.id)&&c.permit(j.id));
  c.receive(j.id,{state:'unknown',reason:'worker_missing',source:'offline'});
  await w.act('refresh');
  const before=c.job(62);
  for(const op of ['archive','delete']){
    const note=await w.edit(id,op);
    assert.equal(note.panel,true);
    assert.match(note.body,/未结任务 #62.*Lead.*待核实/);
    assert.match(note.body,/再查一次/);
    assert.match(note.body,/不要重发|勿重发/);
    assert.doesNotMatch(note.body,/private-test-prompt|worker_missing|不等了/);
    assert.equal(w.view().group,'default');
    assert.equal(w.route(id),'recent');
    assert.equal(c.positions().find(x=>x.name==='lead').number,62);
    assert.deepEqual(c.job(62),before);
  }
  assert.equal(c.board().jobs.length,1);
  const extra=w.reserve(id,'work');
  assert.ok(c.claim(extra.id)&&c.permit(extra.id));
  const both=await w.edit(id,'archive');
  assert.match(both.body,/#62.*待核实/);
  assert.match(both.body,/共有 2 张未结任务/);
  assert.equal(c.job(extra.id).state,'running');
  assert.deepEqual(c.job(62),before);
});

test('a returned ticket remains open until an explicit decision, even after failed delete',async t=>{
  const w=windowFor(t,'guard-returned'),{c}=w;
  await w.act('create',{name:'回件'});
  const id=w.view().group,j=w.reserve(id);
  assert.ok(c.claim(j.id)&&c.permit(j.id));
  const running=await w.edit(id,'archive');
  assert.equal(running.panel,true);
  assert.match(running.body,/#1.*处理中/);
  c.receive(j.id,{state:'returned',output:'private-receipt',source:'offline'});
  const note=await w.edit(id,'delete');
  assert.equal(note.panel,true);
  assert.match(note.body,/#1.*已回件/);
  assert.doesNotMatch(note.body,/private-receipt/);
  assert.ok(!c.job(1).closed&&!c.job(1).accepted);
  assert.equal(w.view().group,id);
  c.closePosition(j.id);
  await w.edit(id,'archive');
  assert.equal(w.route(id),'archive');
  assert.equal(c.job(1).output,'private-receipt');
});

test('successful moves report the destination after switching chats and can be reversed',async t=>{
  const w=windowFor(t,'guard-moves');
  await w.act('create',{name:'普通会话'});
  const id=w.view().group;
  await w.edit(id,'pin');
  assert.equal(w.route(id),'pin');
  for(const [op,route,body] of [['archive','archive',/已归档.*恢复/],['restore','recent',/恢复.*最近/],
    ['delete','trash',/回收站.*恢复/],['restore','recent',/恢复.*最近/]]){
    const note=await w.edit(id,op);
    assert.equal(w.route(id),route);
    assert.equal(w.view().group,'default');
    assert.ok(w.log.lastIndexOf(note)>w.log.lastIndexOf(w.view()));
    assert.match(note.body,body);
  }
  await w.act('switch',{group:id});
  assert.equal(w.view().group,id);
});

test('default chat remains protected with an actionable explanation',async t=>{
  const w=windowFor(t,'guard-default');
  for(const op of ['archive','delete']){
    const note=await w.edit('default',op);
    assert.equal(note.panel,true);
    assert.match(note.body,/默认会话.*终端.*新会话/);
    assert.equal(w.route('default'),'recent');
  }
});

test('a stale display label cannot hide a ticket that still blocks a chat move',async t=>{
  const w=windowFor(t,'guard-stale'),{c}=w;
  await w.act('create',{name:'旧版回件'});
  const id=w.view().group,j=w.reserve(id);
  assert.ok(c.claim(j.id)&&c.permit(j.id));
  c.receive(j.id,{state:'returned',output:'earlier version',source:'offline'});
  require('../src/pi/memory.cjs').run('guard-stale',{action:'add',kind:'decision',topic:'plan',
    source:'native',text:'changed',evidence:['ref']},{confirmed:true});
  await w.act('refresh');
  assert.equal(c.board().jobs[0].state,'stale');
  assert.equal(w.view().groups.find(g=>g.key===id).tag,'1');
  assert.match((await w.edit(id,'archive')).body,/#1.*已回件/);
  assert.equal(w.route(id),'recent');
});

test('an edit from a previous chat cannot move the latest selection',async t=>{
  const w=windowFor(t,'guard-switched');
  await w.act('create',{name:'当前选择'});
  const id=w.view().group;
  await w.act('group-edit',{group:'default',op:'delete',id});
  const note=w.log.findLast(x=>x.kind==='note');
  assert.ok(note.panel);
  assert.match(note.body,/会话已切换.*重新选择/);
  assert.equal(w.route(id),'recent');
  assert.equal(w.c.board().groups.find(g=>g.id===id).deleted,undefined);
});
