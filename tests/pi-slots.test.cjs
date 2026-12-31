'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {test}=require('node:test'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const base=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'slots-'));
const {controller}=require('../src/pi/control.cjs');
const {command,ask}=require('../src/pi/commands.cjs');
const {configure}=require('../src/pi/config.cjs');
const yes=async()=>true;
const ds='opencode-go/deepseek-v4.1-flash',kimi='opencode-go/kimi-k3.2-flash';
function config(project){
  const common={readOnlyVerified:true,authorized:true,online:true,billing:'subscription',tools:['text']};
  const local={...common,location:'local',pool:'go',expiresAt:Date.now()+3600000,pinnedOnly:true};
  const routes=['A','B','C'].map(id=>({...common,id,location:'cloud',target:'codex',model:'test',effort:'medium',
    remote:{model:'test',effort:'medium',verified:true,environment:'fixture'+id,branch:'test'}}));
  routes.push({...local,target:'ds',model:ds,effort:'low',id:'cheap'},
    {...local,target:'kimi',model:kimi,effort:'high',id:'desk'},
    {...local,target:'kimi',model:kimi,effort:'low',id:'wrong'});
  return configure({project,routes},{SUMMON_PI_ENABLE:routes.map(r=>r.id).join(','),SUMMON_PI_SUBSCRIPTION:'no-overage',
    SUMMON_PI_GO:'balance-off',SUMMON_PI_LEVELS:JSON.stringify({test:['medium'],[ds]:['low','high'],[kimi]:['low','high']})});
}
function setup(name){
  const cfg=config(name),c=controller(cfg);
  return {config:cfg,c,submit:(q,prior)=>c.reserve({...q,viaPi:true},prior)};
}
const run=(r,s)=>command(r,s,yes);
test('single authorization, local Neon lead, bounded handoff and fail closed',async()=>{
  for(const mode of ['guest','fake','limited','pass','hold','deny','direct','bad','paused','unknown','swapped','chat']){
    const project='loop-'+mode,cfg=config(project);
    const local={id:'neon',model:'gemini-4-neon-medium',effort:'medium',target:'agy',location:'local',
      readOnlyVerified:true,authorized:true,online:true,billing:'subscription',tools:['text']};
    const env={SUMMON_PI_ENABLE:'neon',SUMMON_PI_SUBSCRIPTION:'no-overage'};
    assert.equal(configure({project,routes:[local]},env).routes[0].online,false);
    cfg.routes.push(configure({project,routes:[local]},{...env,SUMMON_PI_LOCAL_AGY:project}).routes[0]);
    cfg.triage=true;
    const c=controller(cfg),seen=[],r={config:cfg,c,submit:q=>{
      const j=c.reserve({...q,viaPi:true});start(c,j);seen.push(j.position);
      if(j.position==='triage'&&mode==='swapped')c.positions('lead','B');
      if(j.position.startsWith('work')){
        if(mode!=='direct')assert.throws(()=>c.positions('lead','B'),/busy/);
        if(mode==='paused')c.pause(true,j.id);
        if(mode==='unknown')return c.receive(j.id,{state:'unknown'});
      }
      if(j.phase==='handoff')assert.match(j.prompt,/"receipt":"42"/);
      const output=j.position==='triage'?JSON.stringify({limits:mode==='limited'?{independent:true}:undefined,action:mode==='direct'?'dispatch':mode==='chat'?'chat':'lead'}):
        j.position.startsWith('work')?'42':j.phase==='handoff'?JSON.stringify({verdict:mode==='hold'?'HOLD':'PASS',proof:'checked',result:'42'}):
        ['guest','fake'].includes(mode)?JSON.stringify({criteria:'math',work:'compute',worker:'work.codex'}):
        mode==='bad'?'{"work":"oops","target":"other"}':'{"criteria":"math","work":"compute"}';
      return c.receive(j.id,{state:'returned',output});
    }};
    c.positions('triage','desk');c.positions('lead','neon');c.positions('work','cheap');
    if(mode==='guest')await run(r,'slot grant A next');
    let approvals=0;
    const call=command(r,'once synthetic',async()=>{approvals++;return mode!=='deny'});
    if(['fake','deny','bad','paused','unknown','swapped'].includes(mode)){
      await assert.rejects(call,/confirmation|invalid lead plan|paused|inspect original|binding changed/);
      assert.equal(seen.length,{fake:2,deny:0,bad:2,paused:3,unknown:3,swapped:1}[mode]);
    }else{
      const out=JSON.parse(await call);
      if(mode==='limited'){assert.deepEqual(seen,['triage']);assert.ok(out.hold&&out.limits.independent)}
      else if(mode==='direct'||mode==='chat')assert.deepEqual(seen,['triage',mode==='chat'?'lead':'work']);
      else{
        assert.deepEqual(seen,['triage','lead',mode==='guest'?'work.codex':'work','lead']);
        assert.equal(out.verdict,mode==='guest'?'PASS':mode.toUpperCase());
        assert.equal(Boolean(c.job(2).closed),mode!=='hold');assert.ok(!c.job(2).accepted);
        assert.equal(c.job(2).task,c.job(4).task);
        assert.throws(()=>c.stage(c.job(2).id,c.job(2)));
      }
    }
    if(mode==='unknown')c.receive(c.job(3).id,{state:'cancelled'});
    assert.equal(approvals,1);
  }
});

test('Kimi cannot choose between two efforts; only a uniquely confirmed route joins and DS stays default',async t=>{
  const r=setup('grant-natural'),{c,config:cfg}=r;
  cfg.triage=true;
  for(const effort of ['medium','low']){
    const model='gemini-4-neon-'+effort;
    const route={id:'neon-'+effort,target:'agy',model,effort,location:'local',authorized:true,
      online:true,readOnlyVerified:true,billing:'subscription',tools:['text']};
    cfg.routes.push(configure({project:cfg.project,routes:[route]},{SUMMON_PI_ENABLE:route.id,
      SUMMON_PI_SUBSCRIPTION:'no-overage',SUMMON_PI_LOCAL_AGY:cfg.project}).routes[0]);
    cfg.levels[model]=['low','medium','high'];
  }
  c.positions('triage','desk');c.positions('work','cheap');
  const proposed={action:'grant',member:'agy',scope:'next'};
  let reply=proposed,previews=[];
  r.submit=q=>{
    assert.equal(q.position,'triage');
    const j=c.reserve(q);start(c,j);
    return c.receive(j.id,{state:'returned',output:JSON.stringify(reply)});
  };
  await ask(r,'AGY 五小时后 reset',async msg=>msg.includes('仅交 Kimi'));
  assert.equal(c.positions().length,2);
  reply={...proposed,target:'other'};
  assert.match(await ask(r,'injection',yes),/未转交/);
  reply=proposed;
  await ask(r,'授权 AGY 加入 Work，仅本次',async msg=>{previews.push(msg);return true});
  assert.equal(previews.length,1);
  assert(!c.positions().some(x=>x.name==='work.agy'));
  cfg.routes.find(x=>x.id==='neon-low').online=false;
  previews=[];
  await ask(r,'授权 AGY 加入 Work，仅本次',async msg=>{previews.push(msg);return true});
  assert.equal(previews.length,2);assert.match(previews[1],/neon-medium.*medium/);
  assert.equal(c.positions().find(x=>x.name==='work').route,'cheap');
  assert.equal(c.positions().find(x=>x.name==='work.agy').grant.scope,'next');
  assert.throws(()=>c.positions('work.bypass','neon-medium'));
  const restarted=controller(cfg),j=restarted.reserve({position:'work.agy',prompt:'sample'});
  assert.equal(j.effort,'medium');
  const relay=t.mock.method(require('../src/summon.cjs'),'relay',async q=>{
    assert.equal(q.target,'agy');assert.equal(q.effort,'medium');assert.equal(q.prompt,'sample');
    return {state:'returned',output:'ok',provider:{model:q.model,effort:q.effort}};
  });
  await require('../src/pi/runtime.cjs').worker({project:cfg.project,id:j.id,prompt:j.prompt,
    route:cfg.routes.find(x=>x.id===j.route)});
  assert.equal(relay.mock.callCount(),1);assert.equal(restarted.job(j.id).state,'returned');
  restarted.closePosition(j.id);
  assert.throws(()=>c.reserve({position:'work.agy',prompt:'different'}),/grant unavailable/);
  reply={action:'revoke',member:'agy'};
  await ask(r,'撤销 AGY 的 Work 授权',yes);
  assert.equal(c.positions().find(x=>x.name==='work.agy').grant.state,'revoked');
});

test('expiry prevents both reservation and a late send, while allowing a dispatched reply',async t=>{
  const r=setup('grant-expiry'),{c}=r;
  const now=Date.now();t.mock.method(Date,'now',()=>now);
  for(const sent of [false,true]){
    const until=Date.now()+60000;
    const pin=JSON.parse(await run(r,'slot grant A '+new Date(until).toISOString()));
    const q={position:pin.name,prompt:'sample'},j=c.reserve(q);
    assert.ok(c.claim(j.id));
    if(sent)assert.ok(c.permit(j.id));
    Date.now.mock.mockImplementation(()=>until);
    if(sent){
      assert.equal(c.receive(j.id,{state:'returned',output:'after expiry'}).state,'returned');
      c.closePosition(j.id);
    }else{
      assert.equal(c.permit(j.id),false);
      c.receive(j.id,{state:'blocked',reason:'not_permitted'});
    }
    assert.throws(()=>c.reserve(q),/grant unavailable/);
    assert.equal(c.positions()[0].state,'expired');
    await run(r,'slot drop '+pin.name);
  }
});
test('manual revoke blocks reserved work and cannot revive an earlier approval',async()=>{
  const r=setup('grant-manual'),{c}=r;
  await assert.rejects(run(r,'slot grant A yesterday'));
  assert.match(await command(r,'slot grant A manual',async()=>false),/未授权/);
  const route=r.config.routes[0];
  await assert.rejects(command(r,'slot grant A manual',async()=>{route.remote.environment='changed';return true}),/route changed/);
  route.remote.environment='fixtureA';
  const pin=JSON.parse(await run(r,'slot grant A manual'));
  const q={position:pin.name,prompt:'sample',expectGrant:pin.grant.id};
  const j=c.reserve(q);
  await run(r,'slot revoke '+pin.name);
  assert.equal(c.claim(j.id),false);
  await run(r,'slot drop '+pin.name);
  await run(r,'slot grant A manual');
  assert.throws(()=>c.reserve(q),/grant changed/);
  const another=c.reserve({...q,expectGrant:undefined});start(c,another);
  await run(r,'slot revoke '+pin.name);
  assert.equal(c.receive(another.id,{state:'returned',output:'done'}).state,'returned');
});
test('a named Lead grant is bound to its task and cannot run standalone',async()=>{
  const r=setup('grant-ticket'),{c}=r;c.positions('lead','B');
  const j=c.reserve({position:'lead',prompt:'root'});start(c,j);
  c.receive(j.id,{state:'returned',output:'plan'});
  const pin=JSON.parse(await run(r,'slot grant A #'+j.number));
  assert.equal(pin.grant.task,j.task);
  assert.throws(()=>c.reserve({position:pin.name,prompt:'other'}),/grant unavailable/);
  const w=JSON.parse(await run(r,'join '+j.number+' '+pin.name+' run'));start(c,w);
  assert.equal(c.job(w.id).task,j.task);
  c.receive(w.id,{state:'returned',output:'done'});c.closePosition(j.id);
});

function start(c,j){
  assert.ok(c.claim(j.id));assert.ok(c.permit(j.id));
}
test('one stable lead, restart, no-op and invalid change, immutable receipts',async()=>{
  const r=setup('ab'),{c}=r;
  await run(r,'slot set lead A');
  const first=JSON.parse(await run(r,'run lead first'));
  assert.equal(first.route,'A');assert.equal(first.position,'lead');
  for(const stage of ['reserved','running','waiting','unknown','returned']){
    if(stage==='running')start(c,first);
    else if(stage!=='reserved')c.receive(first.id,{state:stage,output:'one'});
    assert.throws(()=>c.positions('lead','B'),/busy ticket 1/);
    assert.throws(()=>c.positions('lead','-'),/busy/);
    assert.equal(c.positions('lead','A')[0].route,'A');
  }
  await assert.rejects(command(r,'close 1',async()=>false),/confirmation/);
  await run(r,'close 1');
  assert.throws(()=>c.positions('lead','unknown'),/unavailable/);
  assert.equal(c.positions()[0].route,'A');
  await run(r,'slot set lead B');
  const restart=setup('ab'),j=JSON.parse(await run(restart,'run lead second'));
  assert.equal(j.route,'B');assert.equal(j.position,first.position);
  assert.equal(restart.c.job(1).route,'A');assert.equal(restart.c.job(1).output,'one');
  start(restart.c,j);restart.c.receive(j.id,{state:'cancelled'});
  await run(restart,'slot drop lead');assert.deepEqual(c.positions(),[]);
});
test('lead awaiting worker, independent member changes and reviewer identity',async()=>{
  const r=setup('join'),{c}=r;
  c.positions('lead','A');c.positions('work.dev','B');c.positions('lead.two','C');
  const j=JSON.parse(await run(r,'run lead task'));start(c,j);
  c.receive(j.id,{state:'returned',output:'delegated'});
  const w=JSON.parse(await run(r,'join 1 work.dev child'));
  assert.equal(w.task,j.task);start(c,w);
  assert.throws(()=>c.positions('lead','C'),/busy/);
  assert.throws(()=>c.closePosition(j.id),/unsettled/);
  c.positions('lead.two','A');
  c.positions('review.one','A');
  await assert.rejects(run(r,'join 1 review.one check'),/independent/);
  c.positions('review.one','C');
  c.receive(w.id,{state:'returned',output:'done'});
  const x=JSON.parse(await run(r,'join 1 review.one check'));start(c,x);
  c.receive(x.id,{state:'returned',output:'ok'});
  assert.throws(()=>c.closePosition(w.id),/root/);
  c.closePosition(j.id);
  assert.equal(c.positions('lead','B')[0].route,'B');
  await assert.rejects(run(r,'join 1 work.dev late'),/closed/);
});
test('manual levels preserve route drift and global switch guards',()=>{
  const {config:cfg,c}=setup('pins');
  c.positions('work','cheap');c.positions('triage','desk');
  assert.equal(c.positions('triage','wrong').find(x=>x.name==='triage').effort,'low');
  assert.throws(()=>c.positions('lead','desk'),/invalid/);
  cfg.routes[1].globalSwitch=true;
  assert.throws(()=>c.positions('lead','B'),/global/);
  c.positions('lead','A');
  cfg.routes[0].remote.environment='moved';
  assert.throws(()=>c.reserve({position:'lead',prompt:'x'}),/binding changed/);
  assert.equal(c.positions().find(x=>x.name==='lead').state,'unavailable');
});
test('Claude classifier contract only accepts bounded decisions; no fallback on failure',async()=>{
  const r=setup('intake'),{c}=r;r.config.triage=true;
  c.positions('triage','desk');c.positions('work','cheap');
  let next,received=[];
  r.submit=async q=>{
    const j=c.reserve({...q,viaPi:true});start(c,j);received.push(j);
    return c.receive(j.id,{state:'returned',output:j.position==='triage'?next:'done'});
  };
  assert.match(await ask(r,'something',async()=>false),/未授权/);
  assert.equal(received.length,0);
  for(next of ['bad','{"action":"dispatch","limits":{"independent":true}}',
    '{"action":"lead","limits":{"reviewers":["unknown"]}}','{"action":"lead","limits":{"noBuild":false}}',
    '{"action":"lead","limits":{"reviewers":["agy","agy"]}}','{"action":"lead","limits":{"target":"agy"}}','{"action":"dispatch","target":"x"}','{"action":"resume","action":"dispatch"}',
    '{"action":"read"}','{"action":"deny"}','{"action":"clarify"}','{"action":"status"}']){
    await ask(r,'question',yes);assert.equal(received.at(-1).position,'triage');
  }
  assert.ok(!c.preferences().paused);
  c.positions('lead','A');
  for(const action of ['chat','clarify']){
    const n=received.length;
    next=JSON.stringify({action,reply:'是窗边那只橘猫吗？'});
    assert.equal(await ask(r,'猫呢',yes),'是窗边那只橘猫吗？');
    assert.equal(received.length,n+1);assert.equal(received.at(-1).position,'triage');
  }
  next='{"action":"dispatch","reply":"不要执行"}';
  assert.match(await ask(r,'hello',yes),/未转交/);
  assert.equal(received.at(-1).position,'triage');
  next='{"action":"chat"}';
  await ask(r,'chat?',yes);
  const chat=received.at(-1);
  assert.equal(chat.position,'lead');assert.equal(chat.phase,'discuss');
  assert.ok(c.job(chat.id).closed);
  await assert.rejects(run(r,'join '+chat.number+' work implement'),/inactive/);
  assert.match(await ask(r,'ask?',async m=>m.includes('仅交 Kimi')),/未转交/);
  assert.equal(received.at(-1).position,'triage');
  next='{"action":"dispatch"}';
  const n=received.length;
  const line='  plain question?  ';
  await ask(r,line,yes);assert.equal(received.length,n+2);
  assert.equal(received.at(-1).prompt,line);assert.equal(received.at(-1).effort,'low');
  assert.equal(received.at(-2).effort,'high');
  next=JSON.stringify({action:'read',number:received.at(-1).number});
  assert.match(await ask(r,'last answer',yes),/done/);
  c.closePosition(received.at(-2).id);
  next='{"action":"dispatch"}';
  await assert.rejects(ask(r,line,async m=>{
    if(m.includes('只读处理'))c.positions('work','B');
    return true;
  }),/binding changed/);
  assert.equal(received.at(-1).position,'triage');
});
test('two same-goal revisions, stop and late receipt never reset the limit',async()=>{
  const r=setup('bounded'),{c}=r;c.positions('work','cheap');
  let j=JSON.parse(await run(r,'lead work fixed'));
  for(let i=1;i<=3;i++){
    assert.equal(j.version,i);
    start(c,j);
    if(i===3){
      await run(r,'stop '+j.number);
      assert.equal(c.job(j.id).stopRequested,true);
      c.receive(j.id,{state:'unknown'});
      assert.throws(()=>c.positions('work','B'),/busy/);
    }
    c.receive(j.id,{state:'returned',output:'candidate'});
    if(i===3){
      await assert.rejects(run(r,'revise #3 fixed'),/paused/);
      await run(r,'resume 3');
      await assert.rejects(run(r,'revise #3 fixed'),/rework limit/);
      assert.equal(c.job(j.id).closed,undefined);
      c.closePosition(j.id);break;
    }
    await assert.rejects(run(r,'revise #'+j.number+' other'),/exact original/);
    j=JSON.parse(await run(r,'revise #'+j.number+' fixed'));
  }
});
test('independent processes serialize selection with reservation, without reissuing',async()=>{
  const project='slotRace',r=setup(project);
  const program=`
    const {controller}=require('./src/pi/control.cjs');
    const cfg=JSON.parse(process.argv[1]),c=controller(cfg);
    process.send('ready');
    process.once('message',()=>{
      try{
        const x=process.argv[2]==='close'?c.closePosition(5):
          process.argv[2]==='receipt'?c.receive(c.job(6).id,{state:'returned',output:'final-child'}):
          process.argv[2]==='bind'?c.positions('lead','B')[0]:c.reserve({position:'lead',prompt:'race'});
        process.send({route:x.route,id:x.id});
      }catch(e){process.send({error:e.message})}
      process.disconnect();
    });`;
  for(let i=0;i<=4;i++){
    r.c.positions('lead','A');
    if(i===4){
      const {c}=r;c.positions('work','B');c.positions('lead.two','C');c.positions('work.three','cheap');
      const j=c.reserve({position:'lead',prompt:'root'});start(c,j);c.receive(j.id,{state:'returned',output:'root'});
      const member=position=>c.reserve({task:j.task,parent:j.id,step:position,position,background:true,prompt:'child'});
      start(c,member('work'));const other=member('lead.two');start(c,other);
      assert.throws(()=>member('work.three'),/two child/);
      c.receive(other.id,{state:'returned',output:'advice'});
    }
    const jobs=(i===4?['close','receipt']:['bind','dispatch']).map(op=>{
      const child=spawn(process.execPath,['-e',program,JSON.stringify(r.config),op],{
        env:{SUMMON_ROOM_HOME:base,SystemRoot:process.env.SystemRoot},cwd:path.join(__dirname,'..'),
        stdio:['ignore','ignore','inherit','ipc'],windowsHide:true});
      const ready=new Promise((ok,fail)=>{child.once('message',ok);child.once('error',fail);child.once('exit',()=>fail(Error('early exit')))});
      return {child,ready};
    });
    await Promise.all(jobs.map(j=>j.ready));
    const replies=jobs.map(({child})=>new Promise((ok,fail)=>{
      child.once('message',ok);child.once('exit',()=>fail(Error('no reply')));child.send('go');
    }));
    const [bind,run]=await Promise.all(replies);
    if(i===4){
      assert.equal(run.error,undefined);
      if(bind.error){assert.match(bind.error,/unsettled/);r.c.closePosition(5)}
      assert.equal(r.c.job(6).output,'final-child');
      assert.ok(r.c.job(5).closed&&!r.c.job(5).accepted);
      break;
    }
    assert.equal(run.route,bind.error?'A':'B');
    if(bind.error)assert.match(bind.error,/busy/);
    assert.equal(r.c.job(run.id).number,i+1);
    start(r.c,r.c.job(run.id));r.c.receive(run.id,{state:'cancelled'});
  }
});

test('triage constraints are visible before consent and bound to the exact lead turn',async()=>{
  const r=setup('scoped-intake'),{c}=r;r.config.triage=true;
  c.positions('triage','desk');c.positions('lead','A');
  const limits={existingOnly:true,mixed:true,reviewers:['claude','agy']},sent=[];
  r.submit=async q=>{
    const j=c.reserve({...q,viaPi:true});start(c,j);sent.push(j);
    return c.receive(j.id,{state:'returned',output:j.position==='triage'?JSON.stringify({action:'lead',limits}):'plan only'});
  };
  const line='只用现成能力，先验证。';
  await ask(r,line,async m=>!m.includes('existingOnly'));assert.equal(sent.length,1);
  await ask(r,line,yes);
  const j=c.job(sent.at(-1).id);
  assert.equal(j.position,'lead');assert.equal(j.reviewers,'agy,claude');
  assert.ok(j.independent&&j.lead.noBuild&&j.lead.existingOnly);assert.equal(j.lead.mode,'mixed');
  assert.throws(()=>c.stage(j.id,j));
});
