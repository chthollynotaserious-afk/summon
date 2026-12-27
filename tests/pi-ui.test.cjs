'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-ui-'));
const {controller}=require('../src/pi/control.cjs');
const {execute,listen}=require('../src/pi/ui.cjs');
const {mentions}=require('../src/pi/mentions.cjs');
const {ask,command}=require('../src/pi/commands.cjs');
const {updateCodex}=require('../src/pi/quota.cjs');
const {base}=require('./fixtures/pi-quota-clock.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
const yes=async()=>true;
function setup(project){
  const config={project,routes:[{...base,id:'A',pool:project},{...base,id:'B',pool:project+'b',target:'claude'}]};
  const c=controller(config),sent=[];
  c.positions('lead','A');
  return {c,config,sent,submit(q,prior){
    const j=c.reserve({...q,viaPi:true},prior);
    assert.ok(c.claim(j.id)&&c.permit(j.id));
    sent.push(j);
    return c.receive(j.id,{state:'returned',output:'@Lead @claude 重复 @Lead → @claude → @Lead'});
  }};
}
const run=(r,line,confirm=yes,group='default')=>execute(r,group,line,confirm,()=>true);

test('room isolation, approval rollback, ABA swap, expired replay, STOP and restart',async()=>{
  const r=setup('guard'),{c}=r;
  const group=c.createGroup('交付').id;
  for(const change of [
    ()=>{c.positions('lead','B');c.positions('lead','A')},
    ()=>{c.pause(true,undefined,true);c.pause(false)},
    ()=>c.control('codex','release',c.control('codex','take').epoch)
  ]){
    await assert.rejects(run(r,'请 @Lead 核对',async msg=>{
      assert.match(msg,/交付/);assert.match(msg,/A · codex/);
      assert.equal(c.board().jobs.length,0);change();return true;
    },group));
    assert.equal(r.sent.length,0);
  }
  assert.throws(()=>c.reserve({prompt:'x',uiApproval:{generation:c.board().generation,group,expires:0}}),/expired/);
  const next=setup('groups');
  const id=next.c.createGroup('one').id;
  await run(next,'请 ＠Lead 检查 @lead',yes,id);
  const c2=controller(next.config);
  assert.equal(c2.job(1).group,id);
  assert.equal(next.sent.length,1);
  await assert.rejects(run(next,'/summon show 1'),/原群/);
  await assert.rejects(run(next,'/summon close 1'),/原群/);
  assert.equal(c2.positions()[0].state,'busy');
  await run(next,'/summon close 1',yes,id);
  assert.equal(c2.positions()[0].state,'idle');
});
test('only user mentions select recipients, ordered work never fans out',async()=>{
  const r=setup('fan');
  r.c.positions('lead.b','B');
  const pins=r.c.positions();
  for(const line of ['foo@example.com','“@Lead”','`@Lead`','他说：@Lead','> @lead','```\n@Lead\n```'])
    assert.deepEqual(mentions(line,pins),[]);
  for(const line of ['@Lead password=hidden','@missing','@lead 先写 @claude 各自再审','@lead @claude'])await assert.rejects(run(r,line));
  assert.equal(r.sent.length,0);
  let previews=0;
  await run(r,'请 @Lead、＠claude 各自检查',async msg=>{
    previews++;assert.match(msg,/A · codex/);assert.match(msg,/B · claude/);return true;
  });
  assert.equal(previews,1);assert.equal(r.sent.length,2);
  await assert.rejects(run(r,'请 @Lead 接着做'),/busy/);
  assert.equal(r.sent.length,2);
});
test('negated parallelism never creates a dispatch question, even for an approving operator',async()=>{
  const r=setup('negated');
  r.c.positions('lead.b','B');
  const input='@Lead 和 @Claude 不要并行，按顺序处理',questions=[];
  let message;
  try{
    message=await run(r,input,async msg=>{questions.push(msg);return true});
  }catch(e){message=e.message}
  assert.deepEqual({input,questions,sent:r.sent.map(j=>j.route+'/'+j.target),jobs:r.c.board().jobs.length},
    {input,questions:[],sent:[],jobs:0});
  assert.match(message,/分步|澄清/);
});
test('weekly remaining boundary across preview, claim, final permit and fresh refill',async t=>{
  const r=setup('line'),{c}=r;
  let at=Date.now()-500;
  const read=pct=>updateCodex('line',async()=>({primary:{
    windowDurationMins:10080,usedPercent:100-pct,resetsAt:Math.floor(Date.now()/1000)+600
  }}),++at);
  for(const pct of [10.1,10]){
    await read(pct);assert.ok(c.preview({position:'lead',prompt:'x'}));
  }
  const j=c.reserve({position:'lead',prompt:'x'});
  assert.ok(c.claim(j.id));
  await read(9.9);assert.equal(c.permit(j.id),false);
  await updateCodex('line',async()=>({primary:{windowDurationMins:300,usedPercent:0,resetsAt:Math.floor(Date.now()/1000)+3600}}),++at);
  assert.equal(c.board().halted,false);
  assert.deepEqual(c.board().blockedTargets,['codex']);
  t.mock.method(require('../src/pi/autofresh.cjs'),'refresh',async()=>[]);
  const {state}=require('../src/pi/ui.cjs'),{projection}=require('../src/pi/desktop.cjs');
  const rows=()=>projection(r,state(r),'default',false).quotas;
  const held=rows().find(q=>q.title==='Codex · 周余量');
  assert.equal(held?.tag,'未知 · 停派');
  assert.equal(held.remaining,undefined);
  assert.match(held.subtitle,/上次低于停派线.*重置未知/);
  assert.equal(rows().find(q=>q.title==='Codex · 5 小时').held,false);
  assert.match(await command({...r,ui:true},'quota',yes),/Codex · 停派[\s\S]*周余量未知.*重置未知/);
  c.receive(j.id,{state:'blocked',reason:'not_permitted'});
  assert.throws(()=>controller(r.config).reserve({target:'codex',prompt:'x'}),/weekly/);
  await read(12);await command(r,'floor 15',yes);
  assert.throws(()=>c.reserve({target:'codex',prompt:'x'}),/weekly/);
  assert.ok(c.preview({target:'claude',prompt:'x'}));
  assert.ok(c.preview({target:'auto',prompt:'x'}));
  await read(98);assert.ok(c.preview({position:'lead',prompt:'x'}));
  assert.equal(rows().find(q=>q.title==='Codex · 周余量').held,false);
  assert.doesNotMatch(await command({...r,ui:true},'quota',yes),/Codex · 停派/);
});
test('a custom weekly floor blocks only below the line in the controller, report and desktop',async t=>{
  const r=setup('weekly-precision'),{c}=r;
  const {state}=require('../src/pi/ui.cjs'),{projection}=require('../src/pi/desktop.cjs');
  t.mock.method(require('../src/pi/autofresh.cjs'),'refresh',async()=>[]);
  await command(r,'floor 29',yes);
  const now=Date.now()-100,resetAt=now+3600000;
  for(const [i,remaining] of [.29,.28999,.29001].entries()){
    require('../src/pi/quota.cjs').save('codex',r.config.project,'sample',[{id:'weekly',remaining,resetAt}],now+i);
    const s=state(r),row=projection(r,s,'default',false).quotas.find(q=>q.title==='Codex · 周余量');
    const report=await command({...r,ui:true},'quota',yes);
    assert.match(report,/Codex/);
    const held=i===1;
    assert.deepEqual({core:s.blockedTargets.includes('codex'),report:report.includes('Codex · 停派'),desktop:row.held},
      {core:held,report:held,desktop:held});
    if(held){
      assert.equal(row.tag,(row.fresh?'':'上次 ')+'<29% 停派');
      assert.match(report,/周余量 <29%/);
      assert.throws(()=>c.preview({position:'lead',prompt:'x'}),/weekly/);
    }
    else assert.ok(c.preview({position:'lead',prompt:'x'}));
  }
  assert.deepEqual(r.sent,[]);
});
test('session exchange, host and origin, rejection, disconnect and one-shot confirmation',async t=>{
  const r=setup('http'),server=await listen(r);
  t.after(()=>server.close());
  const url=new URL(server.link()),origin=url.origin;
  let authorization='';
  const post=(data,extra={})=>fetch(origin+'/api',{method:'POST',headers:{origin,authorization,'content-type':'application/json',...extra},body:JSON.stringify(data)});
  const login={action:'login',token:url.hash.slice(1)};
  assert.equal((await post(login,{origin:'https://example.org'})).status,403);
  assert.equal((await post({action:'state'})).status,403);
  await new Promise((resolve,reject)=>require('node:http').get(origin,{headers:{Host:'other.test'}},res=>{
    res.resume();assert.equal(res.statusCode,403);resolve();
  }).on('error',reject));
  authorization=(await (await post(login)).json()).token;
  assert.equal((await post(login)).status,403);
  const send={action:'send',group:'default',line:'@lead hello'};
  assert.equal((await post(send,{origin:'null'})).status,403);
  const json=async data=>(await post(data)).json();
  for(const op of ['cancel','switch','swap','stop','reject']){
    const {id}=await json(send);assert.ok(id);
    const answer={action:'answer',id,yes:true,group:'default'};
    if(op==='swap')r.c.positions('lead','B');
    else if(op==='reject')await json({...answer,yes:false});
    else if(op==='stop'){await json({...send,line:'STOP'});r.c.pause(false)}
    else await json({action:op,group:'default'});
    assert.ok((await json(answer)).error);assert.equal(r.sent.length,0);
  }
  const {id}=await json(send);
  const res=await Promise.all([1,2].map(()=>json({action:'answer',id,group:'default',yes:true})));
  assert.equal(res.filter(x=>x.error).length,1);assert.equal(r.sent.length,1);
});

test('Work scope, versioned rework and terminal ownership share one ledger',async()=>{
  const r=setup('versions'),{c}=r;
  r.config.levels={sample:['low']};
  const group=c.createGroup('验证').id;
  await run(r,'/summon slot grant B next',yes,group);
  assert.equal(c.positions().find(p=>p.name==='work.claude').grant.scope,'next');
  await run(r,'/summon slot revoke work.claude',yes,group);
  await assert.rejects(run(r,'@work.claude test',yes,group));
  assert.equal(r.sent.length,0);
  await run(r,'@Lead versioned',yes,group);
  const original=c.job(1);
  let prompts=0;
  assert.match(await run(r,'/summon join 1 work.claude @Lead 先做，失败再给 @Claude',async()=>{prompts++;return true},group),/分步/);
  assert.equal(prompts,0);assert.equal(r.sent.length,1);
  assert.ok((await command(r,'show 1',yes)).includes(group));
  await run(r,'/summon revise #1 @Lead versioned',yes,group);
  const updated=c.job(2);
  assert.equal(updated.group,group);assert.equal(updated.version,2);
  assert.equal(updated.task,original.task);
  assert.equal(c.job(1).state,'stale');
  assert.equal(c.board().jobs.find(j=>j.number===1).state,'stale');
  assert.throws(()=>c.stage(original.id,original));
  assert.equal(r.sent.length,2);
});

test('two tasks contend for one pool unit, a failed preflight frees only that reservation',()=>{
  const now=Date.now(),quota={remaining:1,limit:2,resetAt:now+60000,source:'test',observedAt:now};
  const cfg={project:'pool-ui',routes:['one','two'].map(id=>({...base,id,pool:'last-unit',quota}))};
  const a=controller(cfg),b=controller(cfg);
  const j=a.reserve({background:true,prompt:'a',allow:['one']});
  const q={background:true,prompt:'b',allow:['two']};
  assert.throws(()=>b.reserve(q));
  assert.ok(a.claim(j.id));a.receive(j.id,{state:'blocked',reason:'not_started'});
  const second=b.reserve(q);
  assert.ok(b.claim(second.id)&&b.permit(second.id));
  assert.equal(a.permit(second.id),false);
  b.receive(second.id,{state:'returned',output:'@one'});
  assert.equal(a.receive(second.id,{state:'returned',output:'@two'}).output,'@one');
  assert.equal(a.board().jobs.length,2);
});

test('exact STOP paths skip desk, no resend after unknown or restart',async()=>{
  const r=setup('interrupt'),{c}=r;
  for(const line of ['解释 STOP','"STOP"','`STOP`','> STOP']){
    await ask(r,line,yes);assert.equal(c.preferences().paused,false);
  }
  const j=c.reserve({position:'lead',prompt:'x'});
  assert.ok(c.claim(j.id)&&c.permit(j.id));
  const peer=controller(r.config);
  assert.equal(peer.claim(j.id),false);assert.equal(peer.permit(j.id),false);
  assert.throws(()=>peer.positions('lead','B'),/busy/);
  for(const line of ['STOP','急停','/summon stop']){
    await ask(r,line,()=>assert.fail());assert.equal(c.preferences().paused,true);
    c.pause(false);assert.equal(peer.permit(j.id),false);
  }
  peer.receive(j.id,{state:'unknown'});
  assert.throws(()=>peer.positions('lead','B'),/busy/);
  assert.equal(c.board().jobs.length,1);
});
test('Go weekly stop, recovery, rolling exhaustion and Claude are independent',async()=>{
  const {go,claude}=require('../src/pi/autofresh.cjs');
  const project='go-line',c=controller({project,routes:['ds','kimi','claude','codex'].map(target=>({...base,target,id:'test-'+target,pool:['ds','kimi'].includes(target)?'go':target}))});
  const t=Date.now()-2000,resetsAt=t+3600000;
  const window=percent=>({percent,limited:percent===100,resetsAt});
  const read=(at,n,h=0)=>go(project,async()=>({weekly:window(n),rolling:window(h),monthly:window(7)}),at);
  await read(t,91);
  assert.deepEqual(c.board().blockedTargets,['ds','kimi']);
  assert.ok(c.preview({target:'codex',prompt:'x'}));
  await assert.rejects(read(t+1,101));
  assert.deepEqual(c.board().blockedTargets,['ds','kimi']);
  await read(t+2,90);
  assert.deepEqual(c.board().blockedTargets,[]);
  await read(t+3,30,100);
  assert.deepEqual(c.board().blockedTargets,['ds','kimi']);
  await read(t+4,30);
  const j=c.reserve({target:'claude',prompt:'x'});
  const obs=(at,used)=>claude(project,async()=>({at,generated:at,row:{status:'ok',bars:[{label:'本周',used,reset:new Date(resetsAt).toISOString()},{label:'5 小时',used:0,reset:null}]}}));
  await obs(t+5,92);
  assert.equal(c.claim(j.id),false);
  assert.deepEqual(c.board().blockedTargets,['claude']);
  assert.equal((await obs(t-1000000,1)).ignored,'expired');
  assert.deepEqual(c.board().blockedTargets,['claude']);
  await obs(t+6,90);
  assert.deepEqual(c.board().blockedTargets,[]);
});

test('Desk output and details describe intent without exposing protocol or offering acceptance',async()=>{
  const {deskSummary,show}=require('../src/pi/commands.cjs');
  const output='{"action":"chat"}';
  assert.match(deskSummary(output),/没有保存回答/);
  assert.match(deskSummary('not-json'),/没能读懂/);
  const detail=show({position:'triage',number:1,state:'returned',output,model:'sample',effort:'low'});
  assert.match(detail,/Kimi #1/);
  assert.equal(deskSummary(JSON.stringify({action:'chat',reply:'你好！'})),'你好！');
  assert.doesNotMatch(detail,/action|--work/);
});
test('Claude pending publication keeps the previous hold without refreshing its age',async()=>{
  const {claude}=require('../src/pi/autofresh.cjs'),t=Date.now()-50;
  const r=setup('pending-publication');
  const row={status:'ok',bars:[{label:'本周',reset:new Date(t+900000).toISOString(),used:95}]};
  await claude(r.config.project,async()=>({at:t-60000,generated:t-60000,row}));
  const result=await claude(r.config.project,async()=>({at:t,generated:t-60000,row}));
  assert.ok(result.pending);
  assert.equal(r.c.status().claudeQuota.at,t-60000);
  assert.deepEqual(r.c.board().blockedTargets,['claude']);
});
