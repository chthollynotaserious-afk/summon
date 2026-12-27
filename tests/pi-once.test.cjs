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
const {worker,runtime}=require('../src/pi/runtime.cjs');
const {poolPolicy}=require('../src/pi/routing.cjs');
const go=require('../src/pi/go.cjs'),send=go.send;
beforeEach(()=>fs.rmSync(path.join(home,'room.sqlite'),{force:true}));
after(()=>fs.rmSync(home,{recursive:true,force:true}));

const project='synthetic-once',line='只读核算 6 × 7';
const kimi='opencode-go/kimi-k3.2-flash',ds='opencode-go/deepseek-v4.1-flash';
function fixture(t,budget){
  const base={location:'local',authorized:true,online:true,readOnlyVerified:true,billing:'subscription',tools:['text']};
  const local={...base,pinnedOnly:true,pool:'go',expiresAt:Date.now()+3600000};
  const routes=[{...local,id:'desk',target:'kimi',model:kimi,effort:'high'},
    {...base,id:'neon',target:'agy',model:'gemini-4-neon-medium',effort:'medium'},
    {...local,id:'ds',target:'ds',model:ds,effort:'low'},
    {...base,id:'other',target:'codex',location:'cloud',model:'sample',effort:'low',
      remote:{model:'sample',effort:'low',environment:'fixture',branch:'test',verified:true}}];
  const config=configure({project,budget,routes},{SUMMON_PI_ENABLE:routes.map(x=>x.id).join(','),
    SUMMON_PI_LOCAL_AGY:project,SUMMON_PI_TRIAGE:project,SUMMON_PI_SUBSCRIPTION:'no-overage',
    SUMMON_PI_GO:'balance-off',SUMMON_PI_LEVELS:JSON.stringify({[kimi]:['low','high'],[ds]:['low','high'],sample:['low']})});
  const c=controller(config),questions=[],calls=[],requests=[];
  c.positions('triage','desk');c.positions('lead','neon');c.positions('work','ds');
  const f={config,c,questions,calls,requests,triage:{action:'lead'},plan:{answer:'42'},
    approve:()=>true,
    async submit(q){
      requests.push(q);
      await f.before?.(q);
      const j=c.reserve({...q,viaPi:true}),route=config.routes.find(x=>x.id===j.route);
      await f.reserved?.(j);
      await worker({project,id:j.id,prompt:j.prompt,route,poolPolicy:poolPolicy(config.routes,route)});
      const original=c.job(j.id);
      await f.after?.(original);
      return f.replace?.(original)??original;
    },
    async run(ui=false){
      const confirm=async msg=>{questions.push(msg);return f.approve(msg)};
      const args='once '+line;
      try{
        return JSON.parse(await (ui?execute(f,'default','/summon '+args,confirm,()=>true,{access:'full'}):command(f,args,confirm)));
      }finally{
        t.diagnostic('previews='+questions.length+' calls='+calls.length+' targets='+calls.join(','));
      }
    },
    occupy(position,state='running',background=false){
      const j=c.reserve({position,background,phase:position==='triage'?'plan':'execute',prompt:'different earlier order',viaPi:true});
      assert.ok(c.claim(j.id)&&c.permit(j.id));
      if(state!=='running')c.receive(j.id,{state,output:'earlier reply'});
      return c.job(j.id);
    }
  };
  t.mock.method(go,'send',(route,q)=>send(route,{...q,permit(){f.preflight?.(route);return q.permit()}},async()=>{
    calls.push(route.target);
    const reply=route.target==='kimi'?JSON.stringify(f.triage):'42';
    return [{type:'step_start'},{type:'text',part:{text:reply}},{type:'step_finish',part:{reason:'stop'}}]
      .map(e=>JSON.stringify({...e,sessionID:'ses_'+q.id+(f.invalid===route.target&&e.type==='text'?'bad':'')})).join('\n');
  }));
  t.mock.method(require('../src/summon.cjs'),'relay',async q=>{
    calls.push(q.target);
    const decision={verdict:'PASS',proof:'6 × 7 = 42',result:'42'};
    return {state:'returned',provider:{model:f.invalid===q.target?'other':q.model,effort:q.effort},
      output:JSON.stringify(f.requests.at(-1).phase==='handoff'?decision:f.plan)};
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
    if(state==='running'){
      assert.equal(c.preferences().task,old.task);
      assert.match(f.questions[0],/独立后台/);
      assert.ok(result.tickets.every(id=>c.job(id).background));
    }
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

const yes=async()=>true,plan={criteria:'check',work:'multiply'};
const weekly=(percent,at=Date.now()-1000)=>{
  const bar=p=>({percent:p,limited:false,resetsAt:at+3600000});
  return require('../src/pi/autofresh.cjs').go(project,async()=>({weekly:bar(percent),rolling:bar(2),monthly:bar(3)}),at);
};
for(const [name,setup] of [
  ['both occupied',f=>{f.occupy('work','returned');f.occupy('lead')}],
  ['Kimi in flight',f=>f.occupy('triage','running',true)],
  ['unrelated foreground',f=>{f.c.positions('lead.other','other');f.occupy('lead.other');f.occupy('work','returned',true)}],
  ['two active background jobs',f=>{f.c.positions('lead.other','other');f.occupy('lead','running',true);f.occupy('lead.other','waiting',true)}],
  ['two active jobs',f=>{f.c.positions('lead.other','other');f.occupy('lead');f.occupy('lead.other','waiting',true)}],
  ['alias occupies DS session',f=>{f.c.positions('work.other','ds');f.occupy('lead','returned');f.occupy('work.other','running',true)}],
  ['one known call left in shared pool',f=>{
    f.occupy('lead','returned');
    f.config.routes.find(r=>r.id==='ds').quota={source:'stub',limit:10,remaining:1,observedAt:Date.now(),resetAt:Date.now()+60000};
  }],
  ['weekly stop',()=>weekly(91)]
])test('once no path, no preview, no dispatch: '+name,async t=>{
  const f=fixture(t);
  await setup(f);
  const before=f.c.board().jobs;
  assert.equal((await f.run()).verdict,'HOLD');
  assert.deepEqual(f.c.board().jobs,before);
  assert.deepEqual([f.questions.length,f.requests.length,f.calls.length],[0,0,0]);
});

for(const [name,setup,reason] of [
  ['Kimi disabled',f=>{f.config.triage=false},/configure/],
  ['Lead not configured',f=>f.c.positions('lead','-'),/configure/],
  ['Work not configured',f=>f.c.positions('work','-'),/configure/],
  ['wrong role',f=>f.c.positions('lead','other'),/configure/],
  ['same name with a changed model',f=>{f.config.routes.find(x=>x.id==='neon').model='gemini-4-neon-high'},/configure/],
  ['declined',f=>{f.approve=()=>false},/confirmation/],
  ['expired',(f,t)=>{const until=Date.now()+61000;f.approve=()=>{t.mock.method(Date,'now',()=>until);return true}},/expired/],
  ['terminal ABA',f=>{f.approve=()=>{f.c.positions('work','-');f.c.positions('work','ds');return true}},/binding changed/],
  ['UI ABA',f=>{f.approve=()=>{f.c.positions('lead','-');f.c.positions('lead','neon');return true}},/重新确认/],
  ['another order at preview',f=>{f.approve=()=>{f.occupy('work','returned',true);return true}},/stale once/],
  ['STOP then resume',f=>{f.approve=()=>{f.c.pause(true,undefined,true);f.c.pause(false);return true}},/binding changed/]
])test('once cannot start: '+name,async t=>{
  const f=fixture(t);
  setup(f,t);
  await assert.rejects(f.run(['UI ABA','declined'].includes(name)),reason);
  assert.deepEqual(f.calls,[]);
  assert.equal(f.questions.length,/configure/.test(reason.source)?0:1);
});

for(const change of ['release','recover quota'])test('preview never gains Work after '+change,async t=>{
  const f=fixture(t),{c}=f;
  f.triage={action:'dispatch'};
  if(change==='release'){
    const old=f.occupy('work','returned');
    f.approve=()=>{c.closePosition(old.id);return true};
  }else{
    const route=f.config.routes.find(x=>x.id==='ds');
    const at=Date.now()-2000;
    route.quota={source:'stub',limit:10,remaining:1,observedAt:at,resetAt:at+60000};
    f.approve=()=>{route.quota={...route.quota,remaining:10,observedAt:at+1000};return true};
  }
  const result=await f.run();
  assert.equal(result.verdict,'HOLD');
  assert.match(result.hold,/work/);
  assert.deepEqual(f.calls,['kimi']);
  assert.equal(f.requests.length,1);
  assert.doesNotMatch(f.questions[0],/work ds /);
});

test('Kimi direct response does not need a handoff',async t=>{
  const f=fixture(t);
  f.occupy('lead','returned');
  f.triage={action:'chat',reply:'你好！'};
  const outcome=await f.run();
  assert.equal(outcome.result,'你好！');
  assert.deepEqual(f.calls,['kimi']);
  assert.ok(f.c.job(2).closed);
});
test('all free: the original Lead checks the exact Work output and closes without accepting',async t=>{
  const f=fixture(t),{c}=f;
  f.plan=plan;
  const result=await f.run(true);
  assert.deepEqual(f.calls,['kimi','agy','ds','agy']);
  assert.deepEqual(result.tickets,[1,2,3,4]);
  assert.equal(result.verdict,'PASS');
  assert.match(f.requests[3].prompt,/"receipt":"42"/);
  assert.equal(c.job(2).task,c.job(4).task);
  assert.ok(result.tickets.every(n=>c.job(n).closed&&!c.job(n).accepted));
  assert.throws(()=>c.review(2,{}));
});

test('a new order after Kimi still invalidates the triage authorization',async t=>{
  const f=fixture(t);
  f.c.positions('review','other');
  f.before=q=>{if(q.position==='lead')f.occupy('review','returned',true)};
  await assert.rejects(f.run(),/stale triage confirmation/);
  assert.deepEqual(f.calls,['kimi']);
  assert.deepEqual(f.c.board().jobs.map(j=>j.position),['review','triage']);
});
test('an interleaved order after Work cannot trigger the Lead verdict',async t=>{
  const f=fixture(t);
  f.plan=plan;f.c.positions('review','other');
  f.after=j=>{if(j.position==='work')f.occupy('review','returned',true)};
  await assert.rejects(f.run(),/stale once/);
  assert.deepEqual(f.calls,['kimi','agy','ds']);
  const c=controller(f.config);
  assert.ok(!c.job(2).closed&&!c.job(2).accepted);
  assert.equal(c.job(3).task,c.job(2).task);
  assert.equal(c.closePosition(2).accepted,false);
  assert.ok(!c.job(4).closed);
});
for(const change of ['before claim','before permit'])test('reservation changes '+change+' prevent the call',async t=>{
  const f=fixture(t);
  f.c.positions('review','other');
  const occupy=()=>f.occupy('review','returned',true);
  if(change==='before claim')f.reserved=occupy;
  else f.preflight=occupy;
  await assert.rejects(f.run(),/inspect original ticket 1 blocked/);
  assert.deepEqual(f.calls,[]);
  assert.equal(f.c.job(1).state,'blocked');
  assert.equal(f.c.job(2).position,'review');
});

test('Work consent cannot be revoked and silently renewed for a different grant',async t=>{
  const f=fixture(t),{c}=f;
  await command(f,'slot grant other next',yes);
  f.plan={...plan,worker:'work.codex'};
  f.after=async j=>{
    if(j.position!=='lead')return;
    await command(f,'slot revoke work.codex',yes);
    await command(f,'slot drop work.codex',yes);
    await command(f,'slot grant other next',yes);
  };
  await assert.rejects(f.run(),/grant changed/);
  assert.deepEqual(f.calls,['kimi','agy']);
  assert.match(f.questions[0],/work.codex other sample low next/);
  assert.equal(c.positions().find(p=>p.name==='work.codex').grant.state,'active');
  assert.equal(c.closePosition(2).accepted,false);
});
test('a shared weekly stop after triage blocks Work and a refill never resends',async t=>{
  const f=fixture(t),at=Date.now()-1000;
  f.triage={action:'dispatch'};
  f.after=()=>weekly(91,at);
  await assert.rejects(f.run(),/weekly quota/);
  assert.deepEqual(f.calls,['kimi']);
  await weekly(10,at+1);
  assert.deepEqual(await runtime(f.config).recover(),[]);
  assert.equal(f.c.board().jobs.length,1);
  assert.deepEqual(f.calls,['kimi']);
});

for(const target of ['kimi','agy','ds'])test('wrong receipt from '+target+' cannot advance or replay',async t=>{
  const f=fixture(t);
  f.plan=plan;f.invalid=target;
  const expected=['kimi','agy','ds'].slice(0,['kimi','agy','ds'].indexOf(target)+1);
  await assert.rejects(f.run(),/inspect original ticket .* unknown/);
  const restart=runtime(f.config);
  assert.deepEqual(await restart.recover(),[]);
  assert.deepEqual(f.calls,expected);
  assert.equal(restart.c.job(expected.length).state,'unknown');
  assert.ok(restart.c.board().jobs.every(j=>!j.accepted));
});
test('an earlier valid reply is not a receipt for the new turn',async t=>{
  const f=fixture(t),{c}=f;
  const prev=f.occupy('work','returned');c.closePosition(prev.id);
  f.triage={action:'dispatch'};
  f.replace=j=>j.position==='work'?prev:j;
  await assert.rejects(f.run(),/inspect original ticket 3/);
  assert.deepEqual(f.calls,['kimi','ds']);
  assert.ok(c.job(1).closed&&!c.job(3).closed);
  assert.equal(c.job(3).output,'42');
  c.closePosition(3);
});

for(const budget of [1,2])test('once handles a spent root budget of '+budget+' without a new task',async t=>{
  const f=fixture(t,budget);
  f.plan=plan;
  await assert.rejects(f.run(),/budget spent/);
  assert.deepEqual(f.calls,budget===1?['kimi','agy']:['kimi','agy','ds']);
  assert.equal(f.c.job(2).task,f.c.job(budget+1).task);
  assert.equal(f.c.closePosition(2).accepted,false);
});

test('Work preflight catches a weekly stop even after reservation',async t=>{
  const f=fixture(t);
  f.triage={action:'dispatch'};
  f.reserved=j=>j.position==='work'&&weekly(91);
  await assert.rejects(f.run(),/inspect original ticket 2 blocked/);
  assert.deepEqual(f.calls,['kimi']);
  assert.ok(!f.c.job(2).dispatched);
});
test('a temporary Work grant is still required at permit time',async t=>{
  const f=fixture(t);
  const pin=JSON.parse(await command(f,'slot grant other next',yes));
  f.plan={...plan,worker:pin.name};
  t.mock.method(require('../src/pi/cloud.cjs'),'send',async (_route,q)=>{
    await command(f,'slot revoke '+pin.name,yes);
    if(q.permit())f.calls.push('codex');
    return {state:'blocked'};
  });
  await assert.rejects(f.run(),/inspect original ticket 3 blocked/);
  assert.deepEqual(f.calls,['kimi','agy']);
  assert.equal(f.c.job(3).grantId,pin.grant.id);
  assert.equal(f.c.closePosition(2).accepted,false);
});
test('direct mention bypasses optional triage, never the foreground lock',async t=>{
  const f=fixture(t);
  f.config.triage=false;
  const direct=s=>execute(f,'default',s,yes,()=>true);
  assert.match(await direct('普通问题'),/未开启 Kimi/);
  await direct('@Work 只读核算');
  assert.deepEqual(f.calls,['ds']);
  f.c.closePosition(1);
  const old=f.occupy('lead');
  await assert.rejects(direct('@Work 只读核算'),/foreground pending/);
  assert.deepEqual(f.calls,['ds']);
  assert.deepEqual(f.c.job(2),old);
});
test('a partial path cannot silently substitute an extra Work seat',async t=>{
  const f=fixture(t);
  await command(f,'slot grant other next',yes);
  f.occupy('work','returned');
  f.plan={...plan,worker:'work.codex'};
  await assert.rejects(f.run(),/invalid lead plan/);
  assert.deepEqual(f.calls,['kimi','agy']);
  assert.doesNotMatch(f.questions[0],/work.codex/);
  assert.equal(f.c.positions().find(p=>p.name==='work.codex').grant.state,'active');
  f.c.closePosition(3);
});

test('Kimi requesting a busy Work does not downgrade to Lead',async t=>{
  const f=fixture(t),old=f.occupy('work');
  f.triage={action:'dispatch'};
  const result=await f.run(true);
  assert.equal(result.verdict,'HOLD');
  assert.match(result.hold,/work.*#1/);
  assert.deepEqual(f.calls,['kimi']);
  assert.deepEqual(f.c.job(1),old);
  assert.ok(f.c.job(2).closed);
});
test('all free: the explicitly approved temporary seat is allowed and consumes its grant once',async t=>{
  const f=fixture(t),pin=JSON.parse(await command(f,'slot grant other next',yes));
  f.plan={...plan,worker:pin.name};
  const result=await f.run();
  assert.equal(result.verdict,'PASS');
  assert.deepEqual(f.calls,['kimi','agy','codex','agy']);
  assert.equal(f.c.job(3).grantId,pin.grant.id);
  assert.equal(f.c.job(3).task,f.c.job(2).task);
  assert.equal(f.c.positions().find(p=>p.name===pin.name).grant.state,'bound');
  assert.ok(f.c.job(2).closed&&!f.c.job(2).accepted);
});
test('even with all three seats idle two background jobs do not allow a third job',async t=>{
  const f=fixture(t),{c,config}=f;
  const other=config.routes.find(x=>x.id==='other');
  config.routes.push({...other,id:'second',remote:{...other.remote,environment:'separate'}});
  c.positions('lead.one','other');c.positions('lead.two','second');
  f.occupy('lead.one','running',true);f.occupy('lead.two','running',true);
  assert.equal((await f.run()).verdict,'HOLD');
  assert.deepEqual([f.questions.length,f.requests.length,f.calls.length],[0,0,0]);
});
test('a destination drifting after preview cannot spend even the first call',async t=>{
  const f=fixture(t);
  f.approve=()=>{f.config.routes.find(x=>x.id==='neon').model='gemini-4-neon-high';return true};
  const result=await f.run();
  assert.equal(result.verdict,'HOLD');
  assert.deepEqual([f.questions.length,f.requests.length,f.calls.length],[1,0,0]);
});
test('STOP after Kimi, recovery and resuming do not drain a stale handoff',async t=>{
  const f=fixture(t);
  f.after=()=>f.c.pause(true,undefined,true);
  await assert.rejects(f.run(),/paused/);
  assert.deepEqual(f.calls,['kimi']);
  const restart=runtime(f.config);
  restart.c.pause(false);
  assert.deepEqual(await restart.recover(),[]);
  assert.deepEqual(f.calls,['kimi']);
  assert.equal(restart.c.board().jobs.length,1);
});

test('native once completion requires the configured handoff roles without asking a provider',t=>{
  const f=fixture(t);
  const {state}=require('../src/pi/ui.cjs');
  const {projection}=require('../src/pi/desktop.cjs');
  const view=()=>projection(f,state(f),'default',false);
  assert.equal(view().canOnce,true);
  f.c.positions('work','-');
  assert.equal(view().canOnce,false);
  f.c.positions('work','ds');
  f.occupy('work');
  assert.equal(view().canOnce,true,'busy Work does not block a Lead answer');
  f.config.triage=false;
  assert.equal(view().canOnce,false);
  assert.deepEqual(f.calls,[]);
});

test('once preview reads committed seats while another writer holds a reservation, without creating a missing ledger',async t=>{
  const empty=controller({project:'empty',routes:[],demo:true});
  assert.deepEqual(empty.onceScope().pins,{});
  assert.equal(fs.existsSync(path.join(home,'room.sqlite')),false);
  const f=fixture(t);
  const db=new (require('node:sqlite').DatabaseSync)(path.join(home,'room.sqlite'));
  try{
    db.exec('BEGIN IMMEDIATE');
    f.approve=()=>false;
    await assert.rejects(f.run(),/local user confirmation/);
    assert.equal(f.questions.length,1);
    assert.deepEqual(f.calls,[]);
  }finally{db.close()}
});
