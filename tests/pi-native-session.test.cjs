'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fixture,until,settle}=require('./fixtures/pi-clients.cjs');
const home=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'summon-sessions-')));
Object.assign(process.env,{SUMMON_ROOM_HOME:path.join(home,'ledger'),HOME:home,USERPROFILE:home});
const {runtime}=require('../src/pi/runtime.cjs');
const {readConfig}=require('../src/pi/config.cjs');
const {attach}=require('../src/pi/desktop.cjs');
const sid='11223344-aaaa-7abc-9000-123456789abc';
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
function setup(t,mode='live',protocol='codex-proxy'){
  const f=fixture();
  const root=f.home('Reading Club'),sessionRoot=f.home('Private profile');
  const program={...f.a,protocol,args:[],sessionRoot,timeoutMs:15000,variants:[{id:'native',model:'leaf',effort:'low',tier:1}]};
  const change=x=>f.write(path.join(program.home,'mode'),x);
  f.write(program.script,fs.readFileSync(path.join(__dirname,'fixtures','session-peer.cjs')));
  f.write(path.join(program.home,'summon-synthetic-only'),'test');change(mode);
  if(protocol==='claude-resume'){
    const slug=require('../src/pi/native-memory.cjs').slug(root);
    f.write(path.join(f.home(path.join('Private profile','projects',slug)),sid+'.jsonl'),
      JSON.stringify({sessionId:sid,type:'user',cwd:root,content:'PRIVATE TRANSCRIPT'}));
  }
  f.approve([program,f.b]);
  Object.assign(process.env,f.env,{SUMMON_ROOM_HOME:path.join(home,'ledger')});
  const config=readConfig();config.projectRoot=root;
  const r=runtime(config),{c}=r;
  c.positions('lead',program.id+'.native');
  c.positions('work',f.b.id+'.entry');
  const frames=[];
  let seq=0,group;
  const win=attach(r,m=>{frames.push(m);if(m.kind==='state')group=m.group},()=>{});
  win.refresh(true);
  t.after(async()=>{
    win.close();
    // Windows holds a child's working directory until the stdio peer exits.
    await until(()=>{
      try{f.cleanup();return true}
      catch(e){if(!['EBUSY','EPERM','ENOTEMPTY'].includes(e.code))throw e}
    });
  });
  const last=kind=>frames.findLast(x=>x.kind===kind);
  const act=(action,fields={})=>win.receive({action,group,seq:++seq,...fields});
  const sess=async(op,id)=>{await act('sessions',{op,id});return last('sessions')};
  const send=async line=>{const n=frames.length;await act('send',{line});return frames.slice(n).find(x=>x.kind==='question')};
  const answer=(yes=true,q=last('question'))=>act('answer',{id:q.id,yes});
  async function discover(ok=true){
    const info=await sess('open');
    assert.equal(info.items.length,1);
    await sess('discover',info.items[0].key);
    assert.match(last('question').message,/Reading Club/);
    await answer(ok);
    return last('sessions');
  }
  async function bind(ok=true){
    const pick=await discover();
    assert.equal(pick.stage,'select',pick.info);
    assert.equal(pick.items.length,1);
    await sess('bind',pick.items[0].key);
    assert.match(last('question').message,new RegExp(sid));
    await answer(ok);
    return last('sessions');
  }
  return {r,c,frames,last,sess,act,send,answer,discover,bind,program,f,change,win,calls:()=>f.calls(program)};
}

test('same-turn receipt before completion, clean idle continuation, revoked controls never fall back',async t=>{
  const a=setup(t);
  const seat=()=>a.last('state').members.find(m=>m.key==='lead');
  assert.equal(seat().controlled,false);
  assert.equal(seat().mentionable,false);
  const state=await a.bind();
  assert.equal(state.items[0].tag,'已绑定',state.info);
  assert.equal(seat().controlled,true);
  assert.equal(seat().mentionable,true);
  assert.deepEqual(a.calls(),[]);
  const q=await a.send('@Lead 优先检查松木');
  assert.match(q.message,/实时插话/);
  assert.match(q.details,/优先检查松木/);
  assert.doesNotMatch(q.details,/DO NOT STORE|SHOULD NOT DISPLAY/);
  await a.answer(false);
  assert.deepEqual(a.calls(),[]);
  await a.send('@Lead 优先检查松木');await a.answer();
  const done=await settle(a.c,1);
  assert.equal(done.state,'returned',JSON.stringify(a.last('note')));
  assert.match(done.output,/同轮插话已接收 × 1/);
  assert.doesNotMatch(JSON.stringify(done),/优先检查松木|DO NOT STORE|SHOULD NOT DISPLAY/);
  assert.equal(a.calls().length,1);
  assert.match(a.calls()[0],/^turn\/steer/);
  await a.send('/summon close 1');await a.answer();
  const idle=await a.send('@Lead 续聊');
  assert.ok(idle,JSON.stringify(a.last('note')));assert.match(idle.message,/空闲续聊/);
  await a.answer();
  assert.match((await settle(a.c,2)).output,/原会话续聊/);
  assert.match(a.calls()[1],/^turn\/start/);
  const menu=await a.sess('open');
  await a.sess('revoke',menu.items[0].key);
  await a.send('/summon close 2');await a.answer();
  assert.equal(seat().controlled,false);
  assert.equal(seat().mentionable,false);
  assert.equal(await a.send('@Lead 解绑后不要另开'),undefined);
  assert.equal(a.calls().length,2);
});

test('refusal at discovery or bind never dispatches, ambiguous mentions and stale grants are inert',async t=>{
  const a=setup(t);
  assert.equal((await a.discover(false)).stage,'seats');
  assert.equal((await a.bind(false)).items[0].enabled,false);
  assert.equal((await a.bind()).items[0].enabled,true);
  for(const line of ['@Lead 和 @Work 不要并行，按顺序处理','只让 @Lead 看，不要发给 @Work',
    '@Lead 先查，失败才交给 @Work','@Lead and @Work do not execute separately',
    '@Lead 和 @Work 各自检查','引用「@Lead 检查」','\x60@Lead 检查\x60'])
    assert.equal(await a.send(line),undefined,line);
  const group=a.c.createGroup('other').id;
  const q=await a.send('@Lead 追加一条');
  assert(q);
  await a.act('switch',{group});
  await a.answer(true,q);
  assert.equal(await a.send('@Lead 追加一条'),undefined);
  assert.equal(a.c.board().jobs.length,0);
  assert.deepEqual([...a.calls(),...a.f.calls(a.f.b)],[]);
});
test('round switch, wrong profile, wider permissions and manifest drift fail before the first write',async t=>{
  const a=setup(t,'profile');
  assert.match((await a.discover()).info,/profile/);
  a.change('unsafe');
  assert.match((await a.bind()).info,/只读/);
  a.change('live');
  assert.equal((await a.bind()).items[0].tag,'已绑定');
  const old=await a.send('@Lead 更改目标');
  assert.ok(old);a.change('switch');await a.answer(true,old);
  assert.deepEqual(a.calls(),[]);
  assert.equal(a.c.board().jobs.length,0);
  a.change('live');
  const next=await a.send('@Lead 再检查');
  assert.ok(next);
  a.f.manifest([{...a.program,profile:'different'}]);
  await a.answer(true,next);
  assert.deepEqual(a.calls(),[]);
  assert.equal(a.c.board().jobs.length,0);
});
for(const failure of ['late','mismatch','disconnect'])test('never retry or credit an ambiguous control write: '+failure,async t=>{
  const a=setup(t,failure);
  await a.bind();
  const q=await a.send('@Lead 补一条');
  assert(q);
  await a.answer();
  assert.equal((await settle(a.c,1)).state,'unknown');
  await a.answer(true,q);
  assert.equal(await a.send('@Lead 再来一条'),undefined);
  assert.equal(a.calls().length,1);
  assert.equal(a.c.board().jobs.length,1);
});
test('managed stdio resumes idle, a supplement stays on one job, interruption checks the active id',async t=>{
  const a=setup(t,'hold','codex-stdio');
  await a.bind();
  assert.match((await a.send('@Lead 原会话继续')).message,/空闲续聊/);
  await a.answer();
  await until(()=>a.c.job(1).sessionTurn);
  assert.equal(a.c.job(1).state,'running');
  const q=await a.send('@Lead 优先检查预算');
  assert.match(q.message,/追加到本群原单 #1/);
  await a.answer();
  assert.equal(a.c.job(1).steerCount,1);
  assert.equal(a.c.board().jobs.length,1);
  assert.throws(()=>a.c.positions('lead',a.f.b.id+'.entry'),/busy/);
  const menu=await a.sess('open');
  await a.sess('interrupt',menu.items[0].key);
  assert.match(a.last('question').message,/中断原生回合/);
  await a.answer();
  assert.equal((await settle(a.c,1)).state,'cancelled');
  assert.deepEqual(a.calls().map(x=>x.split(' ')[0]),['turn/start','turn/steer','turn/interrupt']);
});
test('Claude refuses an open writer then checks the idle session id without keeping private output',async t=>{
  const a=setup(t,'busy','claude-resume');
  const rows=await a.discover();
  assert.equal(rows.items.length,1);
  assert(rows.items[0].busy&&rows.items[0].body.includes('原客户端'));
  a.change('idle');
  assert.equal((await a.bind()).items[0].tag,'已绑定');
  const q=await a.send('@Lead 接着处理');
  assert.match(q.message,/空闲续聊/);
  a.change('busy');
  await a.answer();
  assert.equal(a.calls().length,0);
  a.change('idle');
  await a.send('@Lead 接着处理');await a.answer();
  const j=await settle(a.c,1);
  assert.equal(j.state,'returned');
  assert.match(j.output,/同一会话 ID/);
  assert.deepEqual(a.calls(),['--resume '+sid]);
  assert.doesNotMatch(JSON.stringify([a.frames,j]),/PRIVATE TRANSCRIPT|PRIVATE PROVIDER/);
});
test('AGY exposes authentication failure, then project-filtered discovery without invented controls',async t=>{
  const a=setup(t,'anonymous','agy-acp');
  const denied=await a.discover();
  assert.match(denied.info,/认证/);
  a.change('idle');
  const ok=await a.discover();
  assert.equal(ok.items.length,1);
  assert.equal(ok.items[0].subtitle,sid);
  assert.match(ok.items[0].body,/仅可发现/);
  assert.equal(ok.items[0].busy,true);
  await a.sess('bind',ok.items[0].key);
  assert.equal(await a.send('@Lead 尝试'),undefined);
  assert.deepEqual(a.calls(),[]);
});

test('a selected turn cannot change before typing and explicit steer refuses an idle conversation',async t=>{
  const a=setup(t);
  await a.bind();
  a.change('switch');
  assert.equal(await a.send('@Lead 继续核对'),undefined);
  const menu=await a.sess('open');
  await a.sess('revoke',menu.items[0].key);
  a.change('idle');
  await a.bind();
  const start=a.frames.length;
  await a.act('send',{interject:true,line:'@Lead 只插话'});
  assert(!a.frames.slice(start).some(x=>x.kind==='question'));
  assert.match(a.last('note').body,/普通发送/);
  assert.match((await a.send('@Lead 选择新一轮')).message,/空闲续聊/);
  await a.answer(false);
  assert.deepEqual(a.calls(),[]);
});
test('GUI revocation does not kill a foreign task and a late original completion stays on its one ticket',async t=>{
  const a=setup(t);
  await a.bind();
  await a.send('@Lead 验证原轮');await a.answer();
  const seats=await a.sess('open');
  await a.sess('revoke',seats.items[0].key);
  assert.equal((await settle(a.c,1)).state,'returned');
  assert.equal(a.c.board().jobs.length,1);
  assert.match(a.calls()[0],/^turn\/steer /);
  assert.equal(a.calls().length,1);
  assert.equal(await a.send('@Lead 再试'),undefined);
});
test('STOP after GUI reattach interrupts only the Summon-started turn, never retries and preserves the ticket',async t=>{
  const a=setup(t,'hold','codex-stdio');
  await a.bind();
  await a.send('@Lead 续聊');await a.answer();
  await until(()=>a.c.job(1).sessionTurn);
  a.win.close();
  const win=attach(a.r,()=>{},()=>{});
  t.after(win.close);
  win.refresh(true);
  assert.equal(a.c.job(1).state,'running');
  await win.receive({action:'send',seq:1,group:'default',line:'STOP'});
  assert.equal((await settle(a.c,1)).state,'cancelled');
  const calls=a.calls().map(x=>x.split(' '));
  assert.deepEqual(calls.map(x=>x[0]),['turn/start','turn/interrupt']);
  assert.equal(calls[1][1],sid);
  assert.equal(a.c.board().jobs.length,1);
});
test('a different window must obtain its own consent and cannot take the same live session lock',async t=>{
  const a=setup(t),b=setup(t);
  // Each setup uses its own external inventory, both with this synthetic ID.
  Object.assign(process.env,a.f.env,{SUMMON_ROOM_HOME:path.join(home,'ledger')});
  assert.equal((await a.bind()).items[0].tag,'已绑定');
  Object.assign(process.env,b.f.env,{SUMMON_ROOM_HOME:path.join(home,'ledger')});
  const other=await b.bind();
  assert.match(other.info,/无法独占/);
  assert.equal(await b.send('@Lead 测试'),undefined);
  assert.deepEqual([...a.calls(),...b.calls()],[]);
});
