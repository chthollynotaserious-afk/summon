'use strict';
// Free discussion, driven through the real controller, ledger and scheduler.
// Only the last step, the client program itself, is replaced: every request
// that would have reached a model is captured here.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict');
const base=process.env.SUMMON_ROOM_HOME=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'meet-')));
// This fixture exercises Windows-only pinned seats with mocked programs.
// Scope the platform adapter to this isolated test file, before config imports it.
if(process.platform!=='win32'){
  const clients=require('../src/pi/clients.cjs');
  require('node:test').mock.method(clients,'windowsReview',r=>
    r?.location==='local'&&r.pinnedOnly===true&&['claude','codex'].includes(r.target));
}
const summon=require('../src/summon.cjs');
const pin=require('../src/pi/windows-pin.cjs');
const D=require('../src/pi/workspace-discussion.cjs'),T=require('../src/pi/workspace-tier.cjs');
const {runtime}=require('../src/pi/runtime.cjs');
const {configure}=require('../src/pi/config.cjs');

// Three clients, three different names for their levels; one of them has five.
const LADDERS={claude:['low','medium','high','xhigh','max'],codex:['minimal','light','standard','deep'],agy:['low','medium','high','xhigh']};
const catalogOf=async route=>LADDERS[route.target]&&{levels:LADDERS[route.target],source:{zh:'测试清单',en:'test list'},
  ...(route.target==='agy'?{model:level=>'gemini-4-neon-'+level}:{})};
const CHOSEN={claude:'low',codex:'high',agy:'medium'};
const SEAT={claude:'review',codex:'review.b',agy:'lead'};
const ALL=['review','review.b','lead'];

let serial=0,calls=[],script=null,held=[];
beforeEach(t=>{
  calls=[];held=[];script=null;
  t.mock.method(pin,'approved',()=>true);
  t.mock.method(summon,'relay',async(q,signal)=>{
    const call={target:q.target,model:q.model,effort:q.effort,prompt:q.prompt,n:calls.filter(x=>x.target===q.target).length+1};
    calls.push(call);
    const out=await script(call,signal);
    if(out&&out.state)return out;
    return {state:'returned',output:typeof out==='string'?out:JSON.stringify(out),provider:{model:q.model,effort:null},tokens:{input_tokens:10,output_tokens:5}};
  });
});
const say=(text,more={})=>({action:'say',text,...more});
const pass={action:'pass'};
// A reply that waits until the test lets it go.
const hold=(value)=>(call,signal)=>new Promise(resolve=>{
  held.push({call,release:v=>resolve(v??value)});
  signal?.addEventListener('abort',()=>resolve({state:'unknown'}),{once:true});
});
const until=async cond=>{for(let i=0;i<500&&!cond();i++)await new Promise(r=>setImmediate(r));assert.ok(cond(),'condition not reached')};

function setup({budget=24,levels,agyModel='gemini-4-neon-medium',demo=false,go=false}={}){
  const name='summon-desktop-opt-in',workspace=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'meet-work'+(++serial)+'-')));
  const common={readOnlyVerified:true,authorized:true,online:true,billing:'subscription',tools:['text'],location:'local',pinnedOnly:true};
  const routes=[
    {...common,id:'opus',target:'claude',model:'opus',effort:'low'},
    {...common,id:'astra',target:'codex',model:'gpt-6.3-astra',effort:'high'},
    {...common,id:'neon',target:'agy',model:agyModel,effort:'medium'},
  ];
  if(go)routes.push({...common,id:'desk-kimi',target:'kimi',model:'opencode-go/kimi-k3.2-flash',effort:'high',pool:'go',expiresAt:Date.now()+864e5},
    {...common,id:'work-ds',target:'ds',model:'opencode-go/deepseek-v4.1-flash',effort:'low',pool:'go',expiresAt:Date.now()+864e5});
  process.env.SUMMON_ROOM_HOME=base;
  const config=configure({project:name,routes,budget},{SUMMON_PI_ENABLE:'opus,astra,neon'+(go?',desk-kimi,work-ds':''),SUMMON_PI_SUBSCRIPTION:'no-overage',
    SUMMON_PI_CLAUDE:'credits-and-recharge-off',SUMMON_PI_WINDOWS:name,SUMMON_PI_LOCAL_AGY:name,
    SUMMON_PI_PIN_FILE:path.join(workspace,'pins.json'),...(levels?{SUMMON_PI_LEVELS:JSON.stringify(levels)}:{})});
  config.projectRoot=workspace;
  const r=runtime(config);
  for(const [route,seat] of [['opus','review'],['astra','review.b'],['neon','lead'],...(go?[['desk-kimi','triage'],['work-ds','work']]:[])])r.c.positions(seat,route);
  // One room per test: the ledger is shared, so each gets its own chat.
  const room=r.c.createGroup('t'+serial).id;
  const engine=D.launch(r,{catalogOf});
  return {r,config,engine,room,workspace,m:()=>engine.current(room)};
}
const go=async(f,extra={})=>{const id=await f.engine.start(f.room,{seats:ALL,topic:'角色为何会提出目标',...extra});return id};
const everyTier=()=>{for(const c of calls)assert.equal(c.effort,CHOSEN[c.target],c.target+' changed effort')};
const spoken=m=>m.messages.filter(x=>x.kind==='say'&&x.from!=='user');

test('every discussion call keeps its own member selection',async()=>{
  const f=setup();
  script=call=>call.prompt.includes('讨论收束')?say('共识与分歧归纳'):call.n===1?say(call.target+' 的首轮看法：'+call.target.repeat(6)):pass;
  const before=JSON.stringify(f.config.routes);
  await go(f,{moderator:'review'});
  await f.engine.idle();
  everyTier();
  assert.equal(calls.filter(c=>c.effort==='max').length,0);
  assert.deepEqual([...new Set(calls.map(c=>c.target+':'+c.model+':'+c.effort))].sort(),
    ['agy:gemini-4-neon-medium:medium','claude:opus:low','codex:gpt-6.3-astra:high']);
  assert.equal(JSON.stringify(f.config.routes),before,'ordinary routes keep their own effort');
  assert.deepEqual(f.r.c.positions().map(p=>p.effort),['low','high','medium']);
  const m=f.m();
  assert.equal(m.state,'ended');assert.equal(m.reason,'settled');
  assert.ok(m.summary,'a member wrote the summary');
  assert.equal(calls.at(-1).target,'claude','the moderator summarises');
  assert.equal(m.spent,calls.length);
  assert.ok(m.calls.every(c=>c.requested.tier===null&&c.confirmed===null));
  assert.match(f.engine.markdown(m),/沿用设置 low \| 未回报/);
});

test('meeting transcript keeps an alias separate from a confirmed version and unreported levels',async()=>{
  const f=setup();
  script=call=>({state:'returned',output:JSON.stringify(pass),provider:call.target==='claude'?{model:'claude-opus-5-5',effort:'low'}:{}});
  await go(f);await f.engine.idle();
  const m=f.m(),claude=m.calls.find(c=>c.seat==='review');
  assert.equal(claude.requested.model,'opus');
  assert.equal(claude.actualModel,'claude-opus-5-5');
  assert.match(f.engine.markdown(m),/opus \| 沿用设置 low \| low \| claude-opus-5-5/);
  assert.ok(m.calls.some(c=>c.seat!=='review'&&c.actualModel===null&&c.confirmed===null));
});

test('two levels, fixed and CLI defaults need no fourth level',async()=>{
  for(const effort of ['default','fixed','high']){
    const result=await T.resolve({model:'x',effort},{levels:{x:['low','high']}});
    assert.equal(result.effort,effort);
  }
  const f=setup({levels:{opus:['low','high']}});script=()=>pass;
  const checked=await f.engine.preflight(f.room,ALL);
  assert.ok(checked.members.every(x=>x.ok),JSON.stringify(checked.members));
  await go(f);await f.engine.idle();
  everyTier();assert.equal(calls.length,3);
});

test('ordinary help text yields the client ladder in its own order',()=>{
  assert.deepEqual(T.helpLadder('  --effort <level>    Effort level for the current session\n                      (low, medium, high, xhigh, max)\n'),LADDERS.claude);
  assert.deepEqual(T.helpLadder('  --effort   Reasoning effort (none|low|medium|high|xhigh|max)'),['none','low','medium','high','xhigh','max']);
  assert.deepEqual(T.helpLadder('  --model x (a, b)'),[]);
});

test('independent first round, then members answer, quote and revise each other',async()=>{
  const f=setup();
  const id=(prompt,who)=>new RegExp('\\[(m\\d+)\\] '+who+'[^\\n]*').exec(prompt)?.[1];
  script=call=>{
    if(call.prompt.includes('讨论收束'))return say('仍有分歧：[m3] 与 [m5]');
    if(call.n===1)return say({claude:'甲：目标来自记忆提示，没有提示就不会出现',codex:'乙：这是持续动机，跨轮会自己回来',agy:'丙：更像模仿训练语料里的表达习惯'}[call.target]);
    if(call.target==='claude'&&call.n===2)return say('甲质疑乙：你怎么排除记忆提示的作用？请给出可核查的依据',{to:['codex'],reply_to:[id(call.prompt,'Codex')]});
    if(call.target==='codex'&&call.n===2)return say('乙引用甲：清掉提示后的对照里仍出现过一次',{reply_to:[id(call.prompt,'Claude')]});
    if(call.target==='agy'&&call.n===2)return say('丙补反例：换掉角色名后那一次也消失了',{reply_to:[id(call.prompt,'Codex')]});
    if(call.target==='claude'&&call.n===3)return say('甲修正：反例让我改为认为两者叠加，单靠提示解释不够',{basis:'丙给出的换名对照',reply_to:[id(call.prompt,'Gemini')]});
    return pass;
  };
  await go(f);await f.engine.idle();
  everyTier();
  const openings=calls.filter(c=>c.n===1);
  assert.equal(openings.length,3);
  for(const c of openings){
    assert.ok(c.prompt.includes('独立首轮'));
    assert.ok(!/甲：|乙：|丙：/.test(c.prompt),'a first draft was shown to another member');
  }
  const text=spoken(f.m()).map(x=>x.text).join('\n');
  for(const mark of ['甲质疑乙','乙引用甲','丙补反例','甲修正'])assert.ok(text.includes(mark),mark);
  const revised=spoken(f.m()).find(x=>x.text.startsWith('甲修正'));
  assert.equal(revised.basis,'丙给出的换名对照');assert.equal(revised.replyTo.length,1);
  assert.equal(f.m().state,'ended');
  assert.ok(f.m().messages.some(x=>x.kind==='pass'),'passing is recorded, silently');
  assert.ok(!spoken(f.m()).some(x=>x.text==='pass'));
});

test('a new topic and a mention during generation win; the old reply stays labelled',async()=>{
  const f=setup();
  script=(call,signal)=>calls.length<=2?hold(say(call.target+' 旧议题的回答内容'))(call,signal):
    call.prompt.includes('讨论收束')?say('归纳'):call.n===2?say(call.target+' 新议题看法 '+call.target.repeat(5)):pass;
  await go(f);await f.engine.tick();
  await until(()=>held.length===2);
  f.engine.topic(f.room,'如果取消记忆提示，你们的解释还成立吗？');
  f.engine.say(f.room,'@codex 先说');
  for(const h of held.splice(0))h.release();
  await f.engine.idle();
  const m=f.m();
  everyTier();
  const old=m.messages.filter(x=>x.text.includes('旧议题的回答'));
  assert.equal(old.length,2);assert.ok(old.every(x=>x.stale&&x.topic===1));
  const after=calls.slice(2);
  assert.ok(after.every(c=>c.prompt.includes('当前议题（第 2 版）：如果取消记忆提示')));
  assert.ok(after.every(c=>!c.prompt.includes('旧议题的回答')),'a stale reply did not re-enter the context');
  assert.equal(new Set(m.calls.map(c=>c.id)).size,m.calls.length);
  assert.equal(m.spent,calls.length);
  assert.throws(()=>f.engine.say(f.room,'@ds 在吗'),/不在本次讨论|讨论当前是/);
});

test('the three ways a meeting stops are told apart',async()=>{
  let f=setup();script=()=>pass;
  await go(f);await f.engine.idle();
  assert.equal(f.m().state,'ended');assert.equal(f.m().reason,'settled');
  assert.equal(calls.length,3,'nobody had anything to say, so no summary call');

  calls.length=0;f=setup();
  script=call=>call.prompt.includes('讨论收束')?say('没有共识'):say(call.target==='agy'?'看法一：我认为这是提示造成的结果，没有别的原因':'看法二：我认为这是动机造成的结果，并不依赖提示');
  await go(f);await f.engine.idle();
  assert.equal(f.m().state,'ended');assert.equal(f.m().reason,'no_progress');
  assert.ok(calls.length<=6,'repeats do not run to the cap: '+calls.length);

  calls.length=0;f=setup();
  script=call=>call.target==='agy'?{state:'unknown',error:'timeout'}:call.n===1?say(call.target+' 首轮'+call.target.repeat(6)):pass;
  await go(f);await f.engine.idle();
  assert.equal(f.m().state,'paused');assert.equal(f.m().reason,'member_failed');
  assert.equal(calls.filter(c=>c.target==='agy').length,1,'an unknown outcome is not retried');
  assert.equal(f.m().spent,calls.length,'and it still counts');
  assert.ok(!f.m().summary);
});

test('one call left, a double start, a pause and an end',async()=>{
  let f=setup();script=call=>say(call.target+' 只有一次额度');
  await go(f,{limit:1});await f.engine.idle();
  assert.equal(calls.length,1);assert.equal(f.m().spent,1);assert.equal(f.m().reason,'budget');assert.equal(f.m().state,'ended');
  assert.ok(!f.m().summary,'no model call to summarise once the budget is gone');
  assert.match(f.engine.markdown(f.m()),/本地汇总（未调用模型）/);

  calls.length=0;f=setup();
  script=(call,signal)=>hold(say(call.target+' 迟到的话'))(call,signal);
  const [a,b]=await Promise.all([go(f,{token:'one'}),go(f,{token:'one'})]);
  assert.equal(a,b);
  await f.engine.tick();
  await until(()=>held.length===2);
  await Promise.all([f.engine.tick(),f.engine.tick()]);
  assert.equal(calls.length,2,'two in flight, one each');
  f.engine.pause(f.room);
  for(const h of held.splice(0))h.release();
  await f.engine.idle();
  assert.equal(calls.length,2,'nothing new while paused');
  assert.equal(f.m().state,'paused');assert.equal(spoken(f.m()).length,2,'replies already paid for are kept');
  script=(call,signal)=>hold(say('结束后才到'))(call,signal);
  await f.engine.resume(f.room);await f.engine.tick();
  await until(()=>held.length>=1);
  const before=calls.length;
  f.engine.end(f.room);await f.engine.idle();
  assert.equal(f.m().state,'ended');assert.equal(f.m().reason,'user');
  assert.equal(calls.length,before);
  assert.ok(!spoken(f.m()).some(x=>x.text==='结束后才到'&&!x.stale));
  await assert.rejects(f.engine.resume(f.room),/不能这样做|状态/);
});

test('joining and leaving keep the agreed history scope; expired material is not sent',async()=>{
  const f=setup();
  fs.writeFileSync(path.join(f.workspace,'note.md'),'公开合成材料：角色设定摘要');
  script=(call,signal)=>hold(say(call.target+' 早先的话 '+call.target.repeat(5)))(call,signal);
  await f.engine.start(f.room,{seats:['review','review.b'],topic:'议题甲',files:['note.md']});
  await f.engine.tick();await until(()=>held.length===2);
  assert.ok(calls.every(c=>c.prompt.includes('公开合成材料')));
  for(const h of held.splice(0))h.release();
  await until(()=>held.length>=1);
  f.engine.leave(f.room,'review.b');
  script=call=>call.prompt.includes('讨论收束')?say('归纳'):call.target==='agy'?say('新成员：我只看到加入之后的内容'):pass;
  await f.engine.join(f.room,'lead','from-join');
  for(const h of held.splice(0))h.release();
  const left=calls.filter(c=>c.target==='codex').length;
  await f.engine.idle();
  const joined=calls.find(c=>c.target==='agy');
  assert.ok(joined&&!joined.prompt.includes('claude 早先的话')&&!joined.prompt.includes('公开合成材料'),'only what follows joining');
  assert.equal(calls.filter(c=>c.target==='codex').length,left,'no calls after leaving');

  calls.length=0;const g=setup();
  fs.writeFileSync(path.join(g.workspace,'note.md'),'公开合成材料：第二份');
  script=call=>pass;
  await g.engine.start(g.room,{seats:['review','review.b'],topic:'议题乙',files:['note.md']});
  fs.writeFileSync(path.join(g.workspace,'note.md'),'公开合成材料：授权之后被改过');
  await g.engine.idle();
  assert.ok(calls.every(c=>!c.prompt.includes('公开合成材料')));
  assert.ok(g.m().messages.some(x=>/资料授权已到期或文件已变化/.test(x.text)));
});

test('a swapped or unsupported model pauses instead of falling back',async()=>{
  const f=setup();
  script=(call,signal)=>hold(say(call.target+' 首轮内容 '+call.target.repeat(4)))(call,signal);
  await go(f);await f.engine.tick();await until(()=>held.length===2);
  f.engine.pause(f.room);
  for(const h of held.splice(0))h.release();
  await f.engine.idle();
  const sent=calls.length;
  f.config.routes[1].model='replaced';
  try{
    await assert.rejects(f.engine.resume(f.room),/没有可用|绑定|成员/);
    assert.equal(calls.length,sent);assert.equal(f.m().state,'paused');
  }finally{f.config.routes[1].model='gpt-6.3-astra'}
  script=call=>pass;
  await f.engine.resume(f.room);await f.engine.idle();
  everyTier();
});

test('a mapping that changes between calls stops the meeting before the request',async()=>{
  const f=setup();
  script=(call,signal)=>hold(say(call.target+' 首轮内容 '+call.target.repeat(4)))(call,signal);
  await go(f);await f.engine.tick();await until(()=>held.length===2);
  f.config.routes[2].online=false;
  try{
    for(const h of held.splice(0))h.release();
    await f.engine.idle();
    assert.ok(!calls.some(c=>c.target==='agy'),'the unavailable member was never called');
    assert.equal(f.m().state,'paused');assert.equal(f.m().reason,'changed');
  }finally{f.config.routes[2].online=true}
});

test('after a restart the meeting waits, and lost calls are not repeated',async()=>{
  const f=setup();
  script=(call,signal)=>hold(say('不会到达'))(call,signal);
  await go(f);await f.engine.tick();await until(()=>held.length===2);
  // A second engine on the same ledger stands for the restarted app.
  const id=f.m().id;
  const {tx}=require('../src/store.cjs');
  tx((get,put)=>{const m=get('pi:meet01:'+id);for(const c of m.calls)c.pid=2**22+12345;put('pi:meet01:'+id,m)});
  const next=D.launch(f.r,{catalogOf});
  const m=next.current(f.room);
  assert.equal(m.state,'paused');assert.equal(m.reason,'unknown');
  assert.ok(m.calls.every(c=>c.state==='unknown'));assert.equal(m.spent,2);
  const before=calls.length;await next.idle();
  assert.equal(calls.length,before,'nothing is sent until the user resumes');
  f.engine.close();
});

test('emergency stop and project pause halt dispatch; asking to change the repo writes nothing',async()=>{
  const f=setup();
  fs.writeFileSync(path.join(f.workspace,'app.js'),'original');
  script=call=>call.prompt.includes('讨论收束')?say('建议：另开普通任务改 app.js'):call.n===1?say(call.target+' 认为应该直接改仓库 '+call.target.repeat(4)):pass;
  await go(f);await f.engine.idle();
  assert.deepEqual(fs.readdirSync(f.workspace),['app.js']);
  assert.equal(fs.readFileSync(path.join(f.workspace,'app.js'),'utf8'),'original');
  assert.equal(f.r.c.board().jobs.length,0,'no ordinary task was created');

  calls.length=0;const g=setup();
  script=(call,signal)=>hold(say('x'))(call,signal);
  await go(g);await g.engine.tick();await until(()=>held.length===2);
  g.engine.stop();await g.engine.idle();
  assert.equal(g.m().state,'paused');assert.equal(g.m().reason,'stop');assert.equal(calls.length,2);
  g.r.c.pause(true);
  await assert.rejects(g.engine.resume(g.room),/任务已暂停/);
  g.r.c.pause(false);
});

test('a seat busy with ordinary work is waited for, not skipped as agreement',async()=>{
  const f=setup();let busy=true;
  const engine=D.launch(f.r,{catalogOf,skip:seat=>busy&&seat==='lead'});
  script=()=>pass;
  await engine.start(f.room,{seats:ALL,topic:'忙碌成员'});
  await engine.idle();
  assert.equal(engine.current(f.room).state,'running');assert.equal(calls.length,2);
  busy=false;await engine.idle();
  assert.equal(engine.current(f.room).state,'ended');assert.equal(calls.length,3);
});

test('secrets and private paths never enter the meeting',async()=>{
  const f=setup();
  script=call=>call.n===1&&call.target==='claude'?say('路径是 C:\\Users\\someone\\secret.txt'):pass;
  await assert.rejects(f.engine.start(f.room,{seats:ALL,topic:'看看 C:\\Users\\me\\x'}),/议题/);
  await go(f);await f.engine.idle();
  assert.ok(!f.m().messages.some(x=>x.text.includes('secret.txt')));
  assert.throws(()=>f.engine.say(f.room,'password=abcdef123456'),/.+/);
});

// --- regressions found in review --------------------------------------------
const openings=call=>call.prompt.includes('独立首轮');
const wrapUp=call=>call.prompt.includes('讨论收束');

test('switching to ordinary work while members are still being checked starts nothing',async()=>{
  const f=setup();let release;
  const gate=new Promise(r=>release=r);
  const engine=D.launch(f.r,{catalogOf:async route=>{await gate;return catalogOf(route)}});
  script=()=>pass;
  engine.mode(f.room,'discussion');
  const starting=engine.start(f.room,{seats:ALL,topic:'题'});
  engine.mode(f.room,'work');release();
  await assert.rejects(starting,/刚才有别的操作/);
  await engine.idle();
  assert.equal(calls.length,0);assert.equal(engine.current(f.room),undefined);
});

test('a wrap-up that lands while paused is kept: resume ends without paying for another',async()=>{
  const f=setup();
  script=call=>wrapUp(call)?hold(say('归纳'))(call):openings(call)?say(call.target+' 看法 '+call.target.repeat(8)):pass;
  await go(f);
  void f.engine.tick();
  await until(()=>held.length===1);
  f.engine.pause(f.room);
  held[0].release();await f.engine.idle();
  const before=calls.length;
  await f.engine.resume(f.room);await f.engine.idle();
  assert.equal(calls.length,before,'no second wrap-up');
  assert.equal(f.m().state,'ended');
});

test('a line typed while the wrap-up is out is answered before anything closes',async()=>{
  const f=setup();let answered=0;
  script=call=>{
    if(wrapUp(call))return calls.filter(wrapUp).length===1?hold(say('旧归纳'))(call):say('新归纳');
    if(openings(call))return say(call.target+' 看法 '+call.target.repeat(8));
    if(call.prompt.includes('还有一问'))answered++;
    return pass;
  };
  await go(f);
  void f.engine.tick();
  await until(()=>held.length===1);
  f.engine.say(f.room,'还有一问');
  held[0].release();await f.engine.idle();
  assert.ok(answered>=1,'the new line reached a member');
});

test('resume gives a member whose call failed one new turn instead of calling it settled',async()=>{
  const f=setup();let broken=true;
  script=call=>broken?{state:'failed'}:wrapUp(call)?say('归纳'):openings(call)?say(call.target+' 看法 '+call.target.repeat(8)):pass;
  await go(f);await f.engine.idle();
  assert.equal(f.m().state,'paused');
  const before=calls.length;broken=false;
  await f.engine.resume(f.room);await f.engine.idle();
  assert.ok(calls.length>=before+3,'every member spoke again');
  assert.equal(spoken(f.m()).filter(x=>!x.summary).length,3);
});

// --- chair and secretary ----------------------------------------------------
function chaired(t,{budget=24,search='completed'}={}){
  const go=require('../src/pi/go.cjs');
  const sent=[];
  t.mock.method(go,'validate',()=>true);
  t.mock.method(go,'send',async(route,q)=>{
    assert.equal(q.permit(),true);
    sent.push({target:route.target,effort:route.effort,web:q.web===true,prompt:q.prompt});
    const text=route.target==='kimi'?'分歧在于提示是否足够，请 Gemini 给出可检验的反例':q.prompt.includes('讨论收束')?'纪要：共识、争议、下一步':'查到的公开资料 https://example.org/a';
    return {state:'returned',output:JSON.stringify(say(text)),provider:{model:route.model},...(q.web?{searchEvidence:search}:{})};
  });
  const three=['low','high','max'];
  const f=setup({budget,go:true,levels:{'opencode-go/kimi-k3.2-flash':three,'opencode-go/deepseek-v4.1-flash':three}});
  return {...f,sent};
}
const EVERYONE=['triage','work',...ALL];

test('Kimi only chairs and DS only keeps the meeting; neither is passed off as tier 4',async t=>{
  script=c=>c.prompt.includes('讨论收束')?say('不该由发言成员整理'):c.n===1?say(c.target+' 的首轮看法：'+c.target.repeat(6)):pass;
  const f=chaired(t);
  await go(f,{seats:EVERYONE});
  await f.engine.idle();
  everyTier();
  const m=f.m();
  assert.equal(m.state,'ended');
  assert.equal(m.moderator,'triage');
  assert.equal(m.calls[0].purpose,'research','the secretary looks things up before anyone speaks');
  assert.ok(calls.filter(c=>c.prompt.includes('独立首轮')).every(c=>c.prompt.includes('https://example.org/a')),'every opening can use it');
  assert.equal(m.summary.by,'work','the secretary writes the minutes');
  assert.ok(m.calls.filter(c=>c.seat==='triage').every(c=>c.purpose==='host'),'the chair never argues or summarises');
  assert.ok(m.calls.filter(c=>c.seat==='work').every(c=>['research','summary'].includes(c.purpose)));
  assert.deepEqual([...new Set(f.sent.map(x=>x.target+':'+x.effort))].sort(),['ds:low','kimi:high']);
  assert.ok(m.calls.filter(c=>c.seat==='work'||c.seat==='triage').every(c=>c.requested.tier===null));
  assert.deepEqual(f.sent.filter(x=>x.web).map(x=>x.target),['ds'],'only the lookup can search');
  assert.match(f.engine.markdown(m),/（秘书） \| [^|]+ \| 沿用设置 low/);
});

test('a chair and a secretary do not count as two members who discuss',async t=>{
  script=()=>pass;
  const f=chaired(t);
  await assert.rejects(go(f,{seats:['triage','work','review']}),/至少选两位发言成员/);
  assert.equal(calls.length+f.sent.length,0);
});

test('a tight budget keeps its last call for the minutes',async t=>{
  script=c=>say(c.target+' 看法 '+c.n+'：'+c.target.repeat(4+c.n),{to:['Gemini']});
  const f=chaired(t,{budget:6});
  await go(f,{seats:EVERYONE,limit:6});
  await f.engine.idle();
  const m=f.m();
  assert.equal(m.spent,6);
  assert.equal(m.calls.at(-1).purpose,'summary');
  assert.equal(m.summary.by,'work');
});

test('a lookup that found nothing is marked so, to people and to the other models',async t=>{
  script=()=>pass;
  const f=chaired(t,{search:'absent'});
  await go(f,{seats:EVERYONE});
  await f.engine.idle();
  assert.equal(f.m().messages.find(x=>x.research).searched,'absent');
  assert.ok(calls.some(c=>c.prompt.includes('没有搜到结果，数据未经核实')));
});

test('with shared files nothing searches, so a quoted line cannot reach a query',async t=>{
  script=c=>c.n===1?say('文件里写着 PRIVATE-NOTE-7731，请 @work 核对 '+c.target,{to:['DS']}):pass;
  const f=chaired(t);
  fs.writeFileSync(path.join(f.workspace,'notes.md'),'PRIVATE-NOTE-7731');
  await go(f,{seats:EVERYONE,files:['notes.md']});
  await f.engine.idle();
  assert.ok(f.sent.some(x=>x.target==='ds'));
  assert.ok(f.sent.every(x=>!x.web));
  assert.match(f.engine.markdown(f.m()),/本次没有联网，数据未经核实/);
});

test('a secretary whose lookup failed leaves the minutes to someone who can write them',()=>{
  const member=(seat,role='',more={})=>({seat,role,active:true,failed:0,seen:9,turns:1,lastTurn:1,joinedSeq:0,...more});
  const m={state:'running',topic:{v:1},closing:1,calls:[],messages:[],moderator:'triage',
    members:[member('triage','host'),member('work','secretary',{failed:1}),member('review')]};
  assert.notEqual(D.plan(m).seat,'work');
});

test('the first lookup is skipped when it would take the call meant for the minutes',async t=>{
  script=c=>say(c.target+' 看法：'+c.target.repeat(5));
  const f=chaired(t,{budget:4});
  await go(f,{seats:['triage','work','review','review.b'],limit:3});
  await f.engine.idle();
  const m=f.m();
  assert.ok(m.calls.every(c=>c.purpose!=='research'));
  assert.ok(m.summary);
});

test('a client file that no longer matches its approval blocks the start and says so',async t=>{
  script=()=>pass;
  const f=setup();
  pin.approved.mock.mockImplementation(target=>target!=='agy');
  // The installed app sets this; the send checks pins when it is there.
  process.env.SUMMON_PI_PIN_FILE=path.join(f.workspace,'pins.json');t.after(()=>delete process.env.SUMMON_PI_PIN_FILE);
  await assert.rejects(go(f),/客户端程序和登记时不一致/);
  assert.equal(calls.length,0);
});

test('a file added mid-meeting reaches later turns, earns a reply and stops web lookups',async t=>{
  script=hold(say('开场看法，和别人的都不一样'));
  const f=setup();
  const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'meet-drop-')));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'evidence.md');fs.writeFileSync(file,'证据编号甲七');
  await go(f);void f.engine.tick();await until(()=>held.length===2);
  assert.ok(calls.every(c=>!c.prompt.includes('证据编号甲七')));
  f.engine.share(f.room,file);
  assert.throws(()=>f.engine.share(f.room,file),/已经在会场里/);
  assert.match(f.m().messages.at(-1).text,/你加入了文件：evidence\.md/);
  fs.writeFileSync(file,'后来改过的内容'); // The record keeps the copy taken when it was added.
  const before=calls.length;
  script=()=>pass;
  for(const h of held.splice(0))h.release();
  await f.engine.idle();
  const later=calls.slice(before);
  assert.ok(later.length>=3,'the third opening and a turn for those who had already spoken');
  assert.ok(later.every(c=>c.prompt.includes('证据编号甲七')&&!c.prompt.includes('后来改过的内容')));
  assert.ok(later.some(c=>c.prompt.includes('新加入的文件 evidence.md')),'a later turn is told the file is new');
  assert.match(f.engine.markdown(f.m()),/evidence\.md/);
  assert.throws(()=>f.engine.share(f.room,file),/不能这样做/);
});
test('files are copied into the record from anywhere, and private ones are refused',t=>{
  const f=setup();
  const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'meet-file-')));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const write=(name,text)=>{const p=path.join(dir,name);fs.writeFileSync(p,text);return p};
  assert.deepEqual(f.engine.readShared(write('note.md','\uFEFF事实一')),{name:'note.md',text:'事实一'});
  for(const bad of [write('pins.json','{}'),write('a.txt','password: hunter2222'),write('b.txt',''),write('c.bin',Buffer.from([0,1,2])),write('big.md','x '.repeat(210000)),dir,'note.md',
    write('app.conf','AWS_SECRET_ACCESS_KEY=abcdefgh12345678'),write('settings.py',"SECRET_KEY = 'zq8!kd92mfl'"),write('.netrc','x'),
    write('net.txt','machine h login u password p4ssw0rd'),write('pat.md','github_pat_11AAAAAAA0aaaaaaaaaaaa'),write('db.ini','DB_PASS=hunter2222'),
    write('conn.txt','Server=a;User Id=b;Pwd=hunter2222;'),write('az.txt','AccountKey=abc123def456=='),write('x.html','<password>hunter2222</password>'),
    write('d.json','{"auth": "dXNlcjpwYXNzd29yZA9="}'),write('cli.md','run --password hunter2222'),write('curl.md','curl -u admin:hunter2222 host'),write('zh.md','密码：hunter2222')])
    assert.throws(()=>f.engine.readShared(bad),/不能加入/);
  for(const [i,fine] of ['secretary: deepseek-v4','const secretary=members.find(x=>x.role)','tokenizer = AutoTokenizer.from_pretrained(name)',
    'max_tokens: 100000','tokens: 128000 context','Authorization: required for admins'].entries())
    assert.equal(f.engine.readShared(write('fine'+i+'.md',fine)).text,fine);
  const one=f.engine.fit([],{name:'note.md',text:'一'});
  assert.throws(()=>f.engine.fit([one],{name:'note.md',text:'一'}),/已经在会场里/);
  assert.equal(f.engine.fit([one],{name:'note.md',text:'二'}).name,'note.md (2)');
  assert.throws(()=>f.engine.fit([{name:'x',text:'y'.repeat(30000)}],{name:'z',text:'y'.repeat(20000)}),/太多或太大/);
});

test('project files that changed do not freeze the meeting when another file is added, and a spent meeting takes none',async t=>{
  script=hold(say('一个看法'));
  const f=setup();
  fs.writeFileSync(path.join(f.workspace,'notes.md'),'原始材料');
  await go(f,{files:['notes.md']});void f.engine.tick();await until(()=>held.length===2);
  f.engine.pause(f.room);
  fs.writeFileSync(path.join(f.workspace,'notes.md'),'材料被改过了');
  const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'meet-late-')));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'late.md');fs.writeFileSync(file,'补充');
  const started=Date.now();
  f.engine.share(f.room,file);
  assert.ok(Date.now()-started<5000);
  assert.equal(f.m().added.length,1);assert.equal(f.m().materialExpired,true);
  const g=setup();script=()=>pass;
  await go(g,{limit:1});await g.engine.idle();
  assert.throws(()=>g.engine.share(g.room,file),/不能这样做|调用次数已用完/);
});

// A stored (uncompressed) zip is enough to drive the reader.
function zipOf(dir,name,entries){
  const parts=[],central=[];let at=0;
  for(const [entry,text] of entries){
    const n=Buffer.from(entry),body=Buffer.from(text),local=Buffer.alloc(30),head=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50,0);local.writeUInt32LE(body.length,18);local.writeUInt32LE(body.length,22);local.writeUInt16LE(n.length,26);
    head.writeUInt32LE(0x02014b50,0);head.writeUInt32LE(body.length,20);head.writeUInt32LE(body.length,24);head.writeUInt16LE(n.length,28);head.writeUInt32LE(at,42);
    parts.push(local,n,body);central.push(head,n);at+=30+n.length+body.length;
  }
  const size=central.reduce((a,b)=>a+b.length,0),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(size,12);end.writeUInt32LE(at,16);
  const file=path.join(dir,name);fs.writeFileSync(file,Buffer.concat([...parts,...central,end]));return file;
}
const bundleDir=t=>{const d=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'meet-zip-')));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d};

test('a zip is unpacked locally; host, archive, private and binary entries stay out',t=>{
  const f=setup(),dir=bundleDir(t);
  const z=zipOf(dir,'pack.zip',[['01/q.md','问题'],['HOST/s.md','主持人'],['ARCHIVE/old.md','旧'],['02/k.txt','password: hunter2222'],['02/a.bin','x'],['.git/c.md','x']]);
  const got=f.engine.readShared(z);
  assert.deepEqual(got.entries.map(x=>x.name),['01/q.md']);assert.equal(got.skipped.length,5);
  assert.deepEqual(f.engine.stage([],undefined,got).added,[{name:'01/q.md',text:'问题'}],'a small bundle goes in whole');
  fs.writeFileSync(path.join(dir,'bad.zip'),'not a zip');
  assert.throws(()=>f.engine.readShared(path.join(dir,'bad.zip')),/打不开/);
});

test('a big bundle is read by the secretary first; speakers get its digest, not the originals',async t=>{
  const f=chaired(t),dir=bundleDir(t);
  const z=zipOf(dir,'big.zip',[['a.md','原文独有甲 '+'资料内容。'.repeat(8000)],['b.md','原文独有乙 '+'另一份内容。'.repeat(3000)]]);
  const bundle=f.engine.readShared(z);
  await assert.rejects(go(f,{seats:ALL,bundle}),/勾选会议秘书/);
  script=call=>call.prompt.includes('资料包「')?say('摘要'):call.prompt.includes('讨论收束')?say('归纳'):call.prompt.includes('独立首轮')?say('看法 '+call.target.repeat(6)):pass;
  await go(f,{seats:[...ALL,'triage','work'],bundle});await f.engine.idle();
  const digests=f.sent.filter(c=>c.prompt.includes('资料包「'));
  assert.equal(digests.length,2);assert.ok(digests.every(c=>c.target==='ds'&&!c.web));
  assert.deepEqual(f.m().calls.slice(0,2).map(c=>c.purpose),['digest','digest'],'the whole bundle is read before anything else');
  assert.ok(calls.length>=3&&calls.every(c=>c.prompt.includes('example.org/a')&&!c.prompt.includes('原文独有')));
  assert.match(f.engine.markdown(f.m()),/资料包摘要 2\/2/);
});

test('hostile or oddly named entries are dealt with quickly and kept out',t=>{
  const f=setup(),dir=bundleDir(t);
  const z=zipOf(dir,'h.zip',[['ok.md','内容'],['long.txt','a'.repeat(390000)],['secrets/prod.txt','Xk29fLq8vZ1p']]);
  const started=Date.now(),got=f.engine.readShared(z);
  assert.ok(Date.now()-started<3000);
  assert.deepEqual(got.entries.map(x=>x.name),['ok.md','long.txt']);
  // A credential inside a long run is still found, on either side of the cuts.
  const late=path.join(dir,'late.md');
  fs.writeFileSync(late,'x'.repeat(599)+'\n'+'.'.repeat(990)+';password=Xk29fLq8vZ1pQw;'+'.'.repeat(1500));
  assert.throws(()=>f.engine.readShared(late),/不能加入/);
  for(const at of [200,995,1495]){
    const file=path.join(dir,'k'+at+'.md');
    fs.writeFileSync(file,'a'.repeat(at)+';password=Xk29fLq8vZ1pQw;'+'b'.repeat(3000));
    assert.throws(()=>f.engine.readShared(file),/不能加入/,'at '+at);
  }
});

test('a bundle needs enough calls, leaves no originals behind, and dropping the secretary says what was not read',async t=>{
  const f=chaired(t),dir=bundleDir(t);
  const z=zipOf(dir,'big.zip',[['a.md','原文独有甲 '+'资料内容。'.repeat(8000)],['b.md','原文独有乙 '+'另一份内容。'.repeat(3000)]]);
  const bundle=f.engine.readShared(z),seats=[...ALL,'triage','work'];
  await assert.rejects(go(f,{seats,bundle,limit:4}),/调用上限太小/);
  script=call=>call.prompt.includes('独立首轮')?say('看法 '+call.target.repeat(6)):pass;
  await go(f,{seats,bundle});await f.engine.idle();
  assert.ok(f.m().bundle.chunks.every(x=>x===''),'originals are gone once read');
  const g=chaired(t);script=hold(pass);
  await go(g,{seats,bundle});g.engine.pause(g.room);g.engine.leave(g.room,'work');
  assert.ok(g.m().messages.some(x=>/批没读，已放弃/.test(x.text)));
  assert.ok(g.m().bundle.chunks.every(x=>x===''));
});

test('one long text file goes to the secretary like a bundle, and AGY reads as Gemini',t=>{
  const f=setup(),dir=bundleDir(t),file=path.join(dir,'long.md');
  fs.writeFileSync(file,'一段资料。\n'.repeat(5000));
  const got=f.engine.readShared(file);
  assert.equal(got.entries.length,1);
  assert.ok(f.engine.stage([],undefined,got).bundle);
});

test('long minutes are kept whole, filed when the meeting ends, and read in plain numbers',async()=>{
  const f=setup(),tail='最小下一步：先核对 m3 的原件';
  script=call=>call.prompt.includes('讨论收束')?say('纪要'.repeat(3000)+tail):
    call.prompt.includes('独立首轮')?say('看法 '+call.target.repeat(6)):pass;
  await go(f);await f.engine.idle();await f.engine.tick();
  const m=f.m();
  assert.equal(m.state,'ended');
  assert.ok(m.summary.text.endsWith(tail),'minutes were cut');
  const filed=fs.readFileSync(m.minutes,'utf8');
  assert.ok(filed.includes('先核对 第3条 的原件'));
  assert.ok(m.messages.some(x=>x.text.includes(m.minutes)));
  const {spelled}=require('../src/pi/workspace-discussion.cjs');
  assert.equal(spelled('Claude m38、m41/m99，占地 80 m2，Qwen-m3',60),'Claude 第38条、第41条/m99，占地 80 第2条，Qwen-m3');
});

test('a 50-call budget reserves a turn for the chair final review before the minutes',async t=>{
  let seq=0;
  const words=['甲','乙','丙','丁','戊','己','庚','辛','壬','癸'];
  script=c=>{
    const k=++seq;
    const tag=words[k%words.length]+words[Math.floor(k/words.length)%words.length];
    return say('第'+k+'论点('+tag+')：'+c.target+' 提出全新证据编号 '+k+' 与视角 '+tag+'，请大家核对。',{to:['Claude','Codex','Gemini']});
  };
  const f=chaired(t,{budget:50});
  await go(f,{seats:EVERYONE,limit:50});
  await f.engine.idle();
  await f.engine.tick();
  const m=f.m();
  assert.equal(m.state,'ended');
  assert.equal(m.reason,'budget');
  assert.equal(m.spent,50);
  const finalReview=m.calls.at(-2),summaryCall=m.calls.at(-1);
  assert.equal(finalReview.seat,'triage','penultimate call is the chair final review');
  assert.equal(finalReview.purpose,'host');
  assert.equal(finalReview.final,true);
  assert.equal(summaryCall.seat,'work','last call is the secretary minutes');
  assert.equal(summaryCall.purpose,'summary');
  assert.ok(f.sent.some(x=>x.target==='kimi'&&x.prompt.includes('最终复核')),'chair receives the final-review prompt');
  assert.equal(m.summary.by,'work');
  assert.ok(m.minutes&&fs.existsSync(m.minutes),'minutes file is saved');
});

test('budget reservation handles chair-without-secretary, parallel boundary, and failed final review',async t=>{
  // Parallel boundary at 48/50 with one call already in flight: must wait instead of launching a second reply.
  const member=(seat,role='',more={})=>({seat,role,active:true,failed:0,seen:1,turns:2,lastTurn:2,joinedSeq:0,...more});
  const base={state:'running',topic:{v:1},closing:0,limit:50,spent:48,stall:0,moderator:'triage',
    members:[member('triage','host',{seen:5}),member('work','secretary',{seen:5}),member('review'),member('review.b')],
    messages:[{id:'m1',seq:1,kind:'say',from:'review',text:'一',to:[],replyTo:[],topic:1},{id:'m2',seq:2,kind:'say',from:'review.b',text:'二',to:['review'],replyTo:['m1'],topic:1}],
    calls:[{id:'c1',seat:'review',purpose:'opening',topic:1,state:'returned'},{id:'c2',seat:'review.b',purpose:'opening',topic:1,state:'returned'},{id:'c3',seat:'review',purpose:'reply',topic:1,state:'sent'}]};
  assert.deepEqual(D.plan(base),{kind:'wait'},'waits for in-flight call once reserve threshold is reached');
  assert.deepEqual(D.plan({...base,calls:base.calls.slice(0,2)}),{kind:'close',reason:'budget'},'enters closing when 2 calls remain for chair review + minutes');

  // Chair present without secretary: reserves penultimate call for chair final review and last call for a speaker summary.
  let seq=0;
  script=c=>{
    if(c.prompt.includes('讨论收束'))return say('发言成员整理的最终纪要');
    const k=++seq;
    return say('无秘书论点 '+k+'：'+c.target+' 的独立证据编号 '+k,{to:['Claude','Codex','Gemini']});
  };
  const f=chaired(t,{budget:8});
  await go(f,{seats:['triage',...ALL],limit:8});
  await f.engine.idle();
  const m=f.m();
  assert.equal(m.state,'ended');assert.equal(m.reason,'budget');assert.equal(m.spent,8);
  assert.equal(m.calls.at(-2).seat,'triage');assert.equal(m.calls.at(-2).final,true);
  assert.equal(m.calls.at(-1).purpose,'summary');assert.ok(m.summary);

  // If the chair final review fails, the meeting still uses the last call for the minutes and concludes cleanly.
  const goMod=require('../src/pi/go.cjs');
  const g=chaired(t,{budget:8});
  goMod.send.mock.mockImplementation(async(route,q)=>{
    assert.equal(q.permit(),true);
    if(route.target==='kimi'&&q.prompt.includes('最终复核'))return {state:'failed',error:'boom'};
    const text=route.target==='kimi'?'中期主持意见':q.prompt.includes('讨论收束')?'复核失败后仍正常生成的纪要':'资料';
    return {state:'returned',output:JSON.stringify(say(text)),provider:{model:route.model}};
  });
  await go(g,{seats:EVERYONE,limit:8});
  await g.engine.idle();
  const gm=g.m();
  assert.equal(gm.state,'ended');assert.equal(gm.reason,'budget');assert.equal(gm.spent,8);
  assert.equal(gm.calls.at(-2).seat,'triage');assert.equal(gm.calls.at(-2).final,true);assert.equal(gm.calls.at(-2).state,'failed');
  assert.equal(gm.calls.at(-1).seat,'work');assert.equal(gm.calls.at(-1).purpose,'summary');
  assert.equal(gm.summary.by,'work');
});

test('ending a meeting automatically saves both minutes and full transcript once, including without minutes or on manual end',async()=>{
  // 1. Normal end with summary: saves both minutes and full transcript, idempotent across repeated ticks, and exportFile reuses it.
  const f=setup();
  script=call=>call.prompt.includes('讨论收束')?say('完整纪要正文'):
    call.prompt.includes('独立首轮')?say(call.target+' 的首轮全文内容 '+call.target.repeat(6)):pass;
  await go(f);await f.engine.idle();await f.engine.tick();
  const m=f.m();
  assert.equal(m.state,'ended');
  assert.ok(m.minutes&&fs.existsSync(m.minutes),'minutes file auto-saved');
  assert.ok(m.transcript&&fs.existsSync(m.transcript),'full transcript auto-saved');
  const full=fs.readFileSync(m.transcript,'utf8');
  assert.ok(full.includes('# 自由讨论记录')&&full.includes('完整纪要正文')&&full.includes('的首轮全文内容'));
  const noticeCount=m.messages.filter(x=>x.kind==='system'&&x.text.includes(m.transcript)).length;
  assert.equal(noticeCount,1,'saved notice posted once');
  assert.ok(m.messages.some(x=>x.kind==='system'&&x.text.includes(m.minutes)&&x.text.includes(m.transcript)));
  assert.equal(f.engine.exportFile(f.room),m.transcript,'export reuses auto-saved transcript');
  await f.engine.tick();await f.engine.tick();
  assert.equal(f.m().messages.filter(x=>x.kind==='system'&&x.text.includes(m.transcript)).length,1,'repeated ticks do not duplicate notice');

  // 2. Budget-exhausted end without summary (limit=1): still auto-saves full transcript and posts its path.
  const g=setup();
  script=call=>say(call.target+' 唯一发言全文');
  await go(g,{limit:1});await g.engine.idle();await g.engine.tick();
  const gm=g.m();
  assert.equal(gm.state,'ended');assert.equal(gm.reason,'budget');assert.equal(gm.summary,null);
  assert.ok(!gm.minutes,'no minutes file without summary');
  assert.ok(gm.transcript&&fs.existsSync(gm.transcript),'transcript auto-saved even without summary');
  assert.ok(fs.readFileSync(gm.transcript,'utf8').includes('唯一发言全文'));
  assert.equal(gm.messages.filter(x=>x.kind==='system'&&x.text.includes(gm.transcript)).length,1);

  // 3. Manual end: auto-saves full transcript immediately without requiring an extra tick.
  const h=setup();
  script=(call,signal)=>hold(say('在途'))(call,signal);
  await go(h);await h.engine.tick();await until(()=>held.length===2);
  h.engine.end(h.room);
  const hm=h.m();
  assert.equal(hm.state,'ended');assert.equal(hm.reason,'user');
  assert.ok(hm.transcript&&fs.existsSync(hm.transcript),'manual end auto-saves transcript immediately');
  assert.equal(hm.messages.filter(x=>x.kind==='system'&&x.text.includes(hm.transcript)).length,1);
  await h.engine.idle();
  assert.equal(h.m().messages.filter(x=>x.kind==='system'&&x.text.includes(hm.transcript)).length,1,'idempotent after idle');
});

test('a meeting rechecks the selected snapshot between reservation and CLI launch',async()=>{
  const f=setup(),src=path.join(f.workspace,'source.js'),seen=[];
  fs.writeFileSync(src,'source-fixture-first');
  const engine=D.launch(f.r,{catalogOf,send:async q=>{
    if(q.text.includes('source-fixture-first')){
      fs.writeFileSync(src,'source-fixture-later');
      seen.push(q.permit());
      engine.close();
    }
    return {state:'blocked',reason:'not_permitted'};
  }});
  await engine.start(f.room,{seats:['review','review.b'],topic:'检查源码',files:['source.js']});
  await engine.tick();await until(()=>seen.length>0);
  assert.ok(seen.every(x=>!x),'stale material reached the send boundary');
  engine.close();
});
