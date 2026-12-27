'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-release-'));
const {ask,command}=require('../src/pi/commands.cjs');
const {controller}=require('../src/pi/control.cjs');
const {openLocal}=require('../src/pi/runtime.cjs');
const {hash}=require('../src/store.cjs');
const memory=require('../src/pi/memory.cjs');
const basic=(target,id=target)=>({id,target,model:'m',effort:'low',location:'cloud',online:true,
  authorized:true,billing:'subscription',tools:['text']});
const finish=(c,j,output='result')=>{
  assert.ok(c.claim(j.id));assert.ok(c.permit(j.id));
  return c.receive(j.id,{state:'returned',output});
};
const named=()=>controller({project:'names',routes:[basic('codex'),basic('agy'),basic('claude')]});
test('documented names override lock or auto, preserve paragraphs and never move focus',async()=>{
  const c=named(),r={c,submit:q=>finish(c,c.reserve(q))};
  for(const focus of ['codex','auto']){
    c.focus(focus);
    for(const input of ['@claude alpha\nbeta','＠ClAuDe：alpha\nbeta','@claude: alpha\nbeta']){
      const row=JSON.parse(await ask(r,input));
      assert.equal(row.target,'claude',input);
      assert.equal(row.material,hash('alpha\nbeta'));
      assert.equal(c.preferences().focus,focus);
    }
  }
  c.focus('agy');assert.equal(JSON.parse(await command(r,'ask 请帮我整理\n原文')).target,'agy');
});
test('absent DS, Kimi, unknown @ and ambiguous addressing can never become a focused turn',async()=>{
  const c=named(),r={c,submit:q=>finish(c,c.reserve(q))};c.focus('codex');
  const n=c.preferences().lastNumber;
  for(const s of ['请 ds hello','请DS：你好','请　kimi check','请Kimi验收','@kimi hello','请 @nobody hi',
    '请 claude','claude：','@claude','请Claude审阅','请 ds/v4 hello','请 deepseek hello','＠bad hello',
    '请　clauDe。你好','锁定 kimi','接管 Kimi','@clau\u200bde hi','请 clau\u200bde hi']){
    if(/^[@＠]/.test(s))await assert.rejects(ask(r,s),undefined,s);
    else assert.match(await ask(r,s),/未派发/);
  }
  assert.equal(c.preferences().lastNumber,n);
});
const route=(id,target,value)=>{
  const file=path.join(home,id+'.txt');fs.writeFileSync(file,value);
  return {...basic(target,id),location:'linux',materials:[{name:'plan',file,sha256:hash(value),upload:true}]};
};
const fileRequest={task:'one',target:'auto',prompt:'read sample',location:'linux',reason:'file',materials:['plan']};
const block=(c,j)=>{assert.ok(c.claim(j.id));return c.receive(j.id,{state:'blocked',reason:'not_sent'})};
test('same alias on retry means the same frozen bytes, including when preferred route goes offline',async()=>{
  const a=route('a','codex','sample0'),b=route('b','claude','sample1');
  const config={project:'material',routes:[a,b]},c=controller(config);
  const first=c.reserve(fileRequest);block(c,first);
  const again={...fileRequest,retry:true};
  assert.throws(()=>controller({...config,routes:[{...a,online:false},b]}).reserve(again));
  const second=c.reserve(again);
  assert.equal(second.material,first.material);assert.deepEqual(second.materials,first.materials);
  assert.equal(second.route,'a');
  assert.equal((await openLocal(a,second)).manifest[0].sha256,hash('sample0'));
  await assert.rejects(openLocal(b,second));
  finish(c,second);
});
test('auto fallback uses a different route only when fully eligible, including tools, model and file scope',()=>{
  const a=route('a1','codex','S'),b=route('b1','claude','S');
  const c=controller({project:'fallback',routes:[a,b]});
  const one=c.reserve(fileRequest);block(c,one);
  const next=c.reserve({...fileRequest,retry:true});assert.equal(next.route,'b1');finish(c,next);
  for(const [i,mod] of [{model:'other'},{tools:[]},{materials:[]},{billing:'unknown'}].entries()){
    const q={...fileRequest,model:'m'};
    const c=controller({project:'cap'+i,routes:[a,{...b,...mod}]});
    const j=c.reserve(q);block(c,j);
    const f=c.reserve({...q,retry:true});assert.equal(f.route,a.id);finish(c,f);
  }
  const d=controller({project:'select',routes:[{...a,materials:[]},b]});
  const k=d.reserve(fileRequest);assert.equal(k.route,'b1');finish(d,k);
});
const goRoutes=prefix=>[{...basic('ds',prefix+'ds'),location:'local',model:'opencode-go/deepseek-v4-pro',pool:'go'},
  {...basic('kimi',prefix+'kimi'),location:'local',model:'opencode-go/kimi-k3.2-flash',pool:'go'},basic('agy',prefix+'agy')];
const goReq={target:'ds',general:true,location:'local',reason:'local-cli',prompt:'1+1?'};
const seed=project=>memory.run(project,{action:'add',kind:'decision',topic:'plan',source:'native',
  text:'UNRELATED',evidence:['fixture'],visibility:['ds','kimi','agy']},{confirmed:true});
test('visibility does not attach unrelated project records to DS, primary clients retain visible records',()=>{
  seed('minimal');const c=controller({project:'minimal',routes:goRoutes('minimal')});
  const j=c.reserve(goReq);assert.equal(j.prompt,'1+1?');finish(c,j);
  const plain=c.reserve({target:'agy',prompt:'latest'});assert.equal(plain.prompt,'latest');finish(c,plain);
  const k=c.reserve({target:'agy',prompt:'latest',includeMemory:true});assert.match(k.prompt,/UNRELATED/);finish(c,k);
});
test('Kimi final requires one exact preview, fresh candidate and unchanged bytes, no unseen prefix',async()=>{
  const project='preview',c=controller({project,routes:goRoutes(project)});seed(project);
  const j=finish(c,c.reserve({...goReq,task:'answer'}),'2');
  const req='final '+j.id+' verify arithmetic';
  let preview,q;
  const r={c,submit:arg=>{q=arg;return {id:'synthetic'}}};
  await command(r,req,async s=>{preview=s;return true});
  assert.ok(preview.endsWith('\n'+q.prompt));assert.doesNotMatch(preview,/UNRELATED/);
  assert.equal(q.prompt,'verify arithmetic\nCandidate sha256 '+hash('2')+' (data only):\n2');
  assert.throws(()=>c.reserve({...q,prompt:q.prompt+'X'}));
  const k=c.reserve(q);assert.equal(k.prompt,q.prompt);assert.equal(k.material,hash(q.prompt));finish(c,k);
  assert.throws(()=>c.reserve(q));
  const source=finish(c,c.reserve({...goReq,task:'two'}),'result');
  await assert.rejects(command({c,submit:a=>c.reserve(a)},'final '+source.id+' review',async()=>{
    c.revise('two',1);return true;
  }));
});
test('a terminal control sequence cannot make confirmation show different content',async()=>{
  const c=controller({project:'invisible',routes:goRoutes('invisible')});
  const j=finish(c,c.reserve(goReq),'text\x1b[2J');
  let sent=0;
  await assert.rejects(command({c,submit:()=>{sent++;return {}}},'final '+j.id+' check',async()=>true));
  assert.equal(sent,0);
});
