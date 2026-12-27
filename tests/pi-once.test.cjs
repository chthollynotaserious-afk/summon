'use strict';
// Exercise the real SQLite controller, worker and Go stream parser. Only the
// provider endpoints are scripted. A reservation alone is never a model call.
const {test,after,beforeEach}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-once-'));
const {controller}=require('../src/pi/control.cjs');
const {configure}=require('../src/pi/config.cjs');
const {command}=require('../src/pi/commands.cjs');
const {execute}=require('../src/pi/ui.cjs');
const {worker}=require('../src/pi/runtime.cjs');
const {poolPolicy}=require('../src/pi/routing.cjs');
const go=require('../src/pi/go.cjs'),send=go.send;
beforeEach(()=>fs.rmSync(path.join(home,'room.sqlite'),{force:true}));
after(()=>fs.rmSync(home,{recursive:true,force:true}));

const project='synthetic-once',line='只读核算 6 × 7';
const kimi='opencode-go/kimi-k3.2-flash',ds='opencode-go/deepseek-v4.1-flash';
function fixture(t){
  const base={location:'local',authorized:true,online:true,readOnlyVerified:true,billing:'subscription',tools:['text']};
  const local={...base,pinnedOnly:true,pool:'go',expiresAt:Date.now()+3600000};
  const routes=[{...local,id:'desk',target:'kimi',model:kimi,effort:'high'},
    {...base,id:'neon',target:'agy',model:'gemini-4-neon-medium',effort:'medium'},
    {...local,id:'ds',target:'ds',model:ds,effort:'low'},
    {...base,id:'other',target:'codex',location:'cloud',model:'sample',effort:'low',
      remote:{model:'sample',effort:'low',environment:'fixture',branch:'test',verified:true}}];
  const config=configure({project,routes},{SUMMON_PI_ENABLE:routes.map(x=>x.id).join(','),
    SUMMON_PI_LOCAL_AGY:project,SUMMON_PI_TRIAGE:project,SUMMON_PI_SUBSCRIPTION:'no-overage',
    SUMMON_PI_GO:'balance-off',SUMMON_PI_LEVELS:JSON.stringify({[kimi]:['low','high'],[ds]:['low','high'],sample:['low']})});
  const c=controller(config),questions=[],calls=[],requests=[];
  c.positions('triage','desk');c.positions('lead','neon');c.positions('work','ds');
  const f={config,c,questions,calls,requests,triage:{action:'lead'},plan:{answer:'42'},
    approve:()=>true,
    async submit(q){
      requests.push(q);
      const j=c.reserve({...q,viaPi:true}),route=config.routes.find(x=>x.id===j.route);
      await worker({project,id:j.id,prompt:j.prompt,route,poolPolicy:poolPolicy(config.routes,route)});
      return c.job(j.id);
    },
    async run(ui=false){
      const confirm=async msg=>{questions.push(msg);return f.approve(msg)};
      const args='once '+line;
      try{
        return JSON.parse(await (ui?execute(f,'default','/summon '+args,confirm,()=>true):command(f,args,confirm)));
      }finally{
        t.diagnostic('previews='+questions.length+' calls='+calls.length+' targets='+calls.join(','));
      }
    },
    occupy(position,state='running',background=false){
      const j=c.reserve({position,background,prompt:'different earlier order',viaPi:true});
      assert.ok(c.claim(j.id)&&c.permit(j.id));
      if(state!=='running')c.receive(j.id,{state,output:'earlier reply'});
      return c.job(j.id);
    }
  };
  t.mock.method(go,'send',(route,q)=>send(route,q,async(_args,_options,prompt)=>{
    calls.push(route.target);
    const reply=route.target==='kimi'?JSON.stringify(f.triage):'42';
    return [{type:'step_start'},{type:'text',part:{text:reply}},{type:'step_finish',part:{reason:'stop'}}]
      .map(e=>JSON.stringify({...e,sessionID:'ses_'+q.id})).join('\n');
  }));
  t.mock.method(require('../src/summon.cjs'),'relay',async q=>{
    calls.push(q.target);
    return {state:'returned',provider:{model:q.model,effort:q.effort},output:JSON.stringify(f.plan)};
  });
  t.mock.method(require('../src/pi/cloud.cjs'),'send',async (route,q)=>{
    if(!q.permit())return {state:'blocked'};
    calls.push(route.target);
    return {state:'returned',output:'42'};
  });
  return f;
}

for(const [busy,state,background,ui] of [['lead','running',false,false],['work','running',false,true],
  ['lead','returned',false,true],['work','waiting',true,false]]){
  test('once while '+busy+' is '+state+' uses only the authorized free path',async t=>{
    const f=fixture(t),{c}=f,old=f.occupy(busy,state,background);
    if(busy==='lead')f.triage={action:'dispatch'};
    const result=await f.run(ui);
    assert.deepEqual(f.calls,['kimi',busy==='lead'?'ds':'agy']);
    assert.equal(f.questions.length,1);
    assert.match(f.questions[0],new RegExp(busy+'.*#1'));
    assert.ok(f.questions[0].includes(line));
    assert.equal(result.result,'42');
    assert.deepEqual(result.tickets,[2,3]);
    assert.deepEqual(c.job(1),old);
    for(const id of result.tickets){
      assert.ok(c.job(id).dispatched&&c.job(id).closed&&!c.job(id).accepted);
      assert.notEqual(c.job(id).task,old.task);
    }
    if(state==='running')assert.equal(c.preferences().task,old.task);
    if(state!=='returned')c.receive(old.id,{state:'returned',output:'late original'});
    assert.ok(c.closePosition(old.id).closed);
    assert.equal(c.job(3).state,'returned');
  });
}

for(const busy of ['lead','work'])test('once reports HOLD when '+busy+' is required',async t=>{
  const f=fixture(t),{c}=f,old=f.occupy(busy,'returned');
  f.plan={criteria:'check',work:'multiply'};
  const result=await f.run();
  assert.equal(result.verdict,'HOLD');
  assert.match(result.hold,new RegExp(busy+'.*#1'));
  assert.deepEqual(f.calls,busy==='lead'?['kimi']:['kimi','agy']);
  assert.equal(f.requests.length,f.calls.length);
  assert.deepEqual(c.job(1),old);
  if(busy==='work'){
    const lead=c.job(3);
    assert.ok(!lead.closed&&!lead.accepted);
    assert.match(await command(f,'show 3'),/multiply/);
    assert.equal(c.closePosition(lead.id).accepted,false);
  }
  c.closePosition(old.id);
  assert.equal(c.status().pending.length,0);
});
