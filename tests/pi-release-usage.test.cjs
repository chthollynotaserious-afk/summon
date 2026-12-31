'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-usage-release-'));
const {query,record}=require('../src/pi/usage.cjs'),go=require('../src/pi/go.cjs');
const {controller}=require('../src/pi/control.cjs');
const midnight=Date.UTC(2026,11,26);
const put=(project,props={})=>record({project,task:'root',target:'codex',session:'session',
  account:'fixture',callId:'main',phase:'execute',source:'summon',tokens:{total_tokens:70},
  at:midnight+1000,...props});
const report=(project,opts={})=>query({project,scope:'project',timezone:'UTC',now:midnight+60000,details:true,...opts});
test('a reliable finish outranks a late receipt even if the latter supplies a native model or a correction',()=>{
  for(const reverse of [true,false]){
    const project='time-'+reverse;
    const before={timeBasis:'completion',at:midnight-1000};
    const after={timeBasis:'receipt',at:midnight+1100,source:'native',model:'actual'};
    for(const v of reverse?[before,after]:[after,before])put(project,v);
    assert.equal(report(project,{scope:'today'}).calls,0);
    const r=report(project);assert.equal(r.receiptTimes,0);assert.equal(r.models[0].model,'actual');
    assert.equal(r.details[0].at,'2026-12-25T23:59:59.000Z');assert.equal(r.metrics.total.full,70);
    put(project,{...after,revision:1,tokens:{total_tokens:79}});
    assert.equal(report(project,{scope:'today'}).calls,0);assert.equal(report(project).metrics.total.full,79);
  }
});
test('contradictory completion times are pending until corrected explicitly',()=>{
  put('day',{timeBasis:'completion',at:midnight-500});
  put('day',{timeBasis:'completion',at:midnight+500,source:'native'});
  assert.equal(report('day').pending,1);assert.equal(report('day',{scope:'today'}).pending,1);
  put('day',{revision:1,timeBasis:'completion',at:midnight-500});
  assert.equal(report('day').pending,0);assert.equal(report('day',{scope:'today'}).calls,0);
});
test('disputed reset, sequence or stream cannot inflate this or downstream deltas',()=>{
  for(const [i,extra] of [{reset:true},{sequence:9},{stream:'unrelated'}].entries()){
    const project='cumulative-'+i;
    const add=(sequence,total,patch={})=>put(project,{mode:'cumulative',sequence,stream:'meter',
      callId:'call'+sequence,tokens:{total},...patch});
    for(const [index,v] of [10,40,100,130].entries())add(index+1,v);
    assert.equal(report(project).metrics.total.full,130);
    add(3,100,{source:'native',...extra});
    const r=report(project);assert.ok(r.pending>=2);assert.equal(r.metrics.total.known,40);
    assert.equal(r.metrics.total.full,'UNKNOWN');assert.equal(r.coordination.percent,'UNKNOWN');
    add(3,100,{revision:1});assert.equal(report(project).metrics.total.full,130);
  }
});
test('task, parent, session, phase and terminal state conflicts are order independent, evidence remains',()=>{
  for(const [n,patch] of [{task:'other',root:'other',phase:'plan'},{root:'another'},{parent:'second'},
    {phase:'discuss'},{state:'cancelled'},{session:'else'},{background:true}].entries()){
    for(const reverse of [false,true]){
      const project='conflict'+n+reverse;
      const a={root:'root',parent:'one',localId:'local'},b={...a,source:'native',localId:'different',...patch};
      for(const row of reverse?[a,b]:[b,a])put(project,row);
      const r=report(project);assert.equal(r.pending,1,project);assert.equal(r.metrics.total.full,'UNKNOWN');
      assert.equal(r.details.length,1);assert.equal(r.details[0].native.length,2);
      for(const task of new Set(['root',patch.task,patch.root,patch.parent].filter(Boolean))){
        const sub=report(project,{scope:'overhead',task});
        assert.equal(sub.pending,1,task);assert.equal(sub.coordination.percent,'UNKNOWN');
      }
      if(patch.session)assert.equal(report(project,{scope:'session',session:patch.session}).pending,1);
      put(project,{...a,revision:1});
      assert.equal(report(project).pending,0);assert.equal(report(project).metrics.total.full,70);
    }
  }
});
test('authoritative initiating metadata wins, conflicting starts cannot silently redefine stages',()=>{
  const start={state:'running',at:midnight-1,phase:'handoff',localId:'linked',tokens:{}};
  put('origin',start);put('origin',{phase:'review',localId:'linked'});
  assert.equal(report('origin').coordination.percent,100);
  put('origin',{...start,phase:'execute',source:'pi'});
  assert.equal(report('origin').pending,1);
});
test('a derived parent rollup and an official parent Total detect the same missing calls',()=>{
  for(const [i,tokens] of [{input_tokens:900,output_tokens:100},{total_tokens:1000}].entries()){
    const project='rollup-'+i;
    put(project,{mode:'aggregate',tokens,callId:'parent'});
    put(project,{task:'child',parent:'root',callId:'child',phase:'plan',tokens:{input_tokens:80,output_tokens:20}});
    const q=()=>report(project,{scope:'overhead',task:'root'});
    const x=q();assert.equal(x.metrics.total.known,100);assert.equal(x.unverifiedAggregates,1);
    assert.equal(x.metrics.total.full,'UNKNOWN');assert.equal(x.coordination.percent,'UNKNOWN');
    put(project,{task:'more',parent:'child',callId:'leaf',tokens:{input_tokens:820,output_tokens:80}});
    const y=q();assert.equal(y.metrics.total.full,1000);assert.equal(y.coordination.percent,10);
  }
});
const ds={id:'ds',target:'ds',online:true,location:'local',billing:'subscription',authorized:true,noExtraCost:true,pool:'go',
  balanceOff:true,pinnedOnly:true,expiresAt:Date.now()+300000,effort:'default',model:'opencode-go/deepseek-v4.1-flash',tools:['text']};
const raw=(reason,extra={})=>[{type:'step_start'},{type:'text',part:{text:'do not adopt'}},
  {type:'step_finish',part:{reason,tokens:{input:12,output:7,reasoning:0,total:19,cache:{read:0,write:0}},...extra}}]
  .map(x=>JSON.stringify({...x,sessionID:'ses_synthetic'})).join('\n');
test('verified failed single Go step keeps usage with no adoption, no reissue, no raw errors',async()=>{
  for(const reason of ['length','error']){
    const project='go'+reason,c=controller({project,budget:1,routes:[ds]});
    const request={task:'one',prompt:'test',target:'ds',location:'local',general:true,reason:'local-cli'};
    const j=c.reserve(request);assert.ok(c.claim(j.id));let calls=0;
    const receipt=await go.send(ds,{...request,permit:()=>c.permit(j.id)},async()=>{calls++;return raw(reason)});
    assert.equal(calls,1);assert.equal(receipt.state,'failed');
    assert.equal(receipt.tokens.total,19);assert.ok(!JSON.stringify(receipt).includes('do not adopt'));
    c.receive(j.id,receipt);assert.throws(()=>c.candidate(j.id));assert.throws(()=>c.reserve({...request,retry:true}));
    const r=query({project,scope:'project'});assert.equal(r.metrics.total.full,19);assert.equal(r.calls,1);
  }
});
test('unconfirmed Go process exit retains only validated terminal counts for reconciliation',async()=>{
  const q={prompt:'test',permit:()=>true};
  const run=partial=>go.send(ds,q,async()=>{throw Object.assign(Error('private'),{partial})});
  const ok=await run(raw('stop'));
  assert.equal(ok.state,'unknown');assert.equal(ok.tokens.total,19);assert.ok(!ok.output);
  for(const data of [raw('error',{modelID:'different'}),raw('error')+'\n'+raw('error'),raw('error')+'\nmalformed']){
    const rejected=await run(data);assert.equal(rejected.state,'unknown');assert.ok(!rejected.tokens);
  }
});

function continued(n=3){
  const model={providerID:'opencode-go',id:'deepseek-v4.1-flash'},sid='ses_fixture';
  const events=[],messages=[{type:'user'}];
  for(let i=0;i<n;i++){
    const id='msg_'+i,tokens={input:[286,305,320,10][i],output:i===n-1?2:0,
      reasoning:[9,3,18,1][i],cache:{read:256,write:0}};
    const event=(type,part)=>events.push({type,sessionID:sid,part:{sessionID:sid,messageID:id,...part}});
    event('step_start',{});
    if(i===n-1)event('text',{text:'never adopt a continued answer'});
    event('step_finish',{reason:'stop',tokens});
    if(i)messages.push({type:'synthetic',text:'not retained'});
    messages.push({type:'assistant',id,agent:'summon-text',content:[{type:'reasoning'},...(i===n-1?[{type:'text'}]:[])],
      time:{completed:Date.now()},tokens:structuredClone(tokens),finish:'stop',model:{...model}});
  }
  messages.push({type:'idle'});
  return {events,doc:{info:{id:sid,model},messages}};
}
const continuedReceipt=({events,doc},version='opencode v2.6.7')=>go.continued(
  events.map(x=>JSON.stringify(x)).join('\n'),ds.model,version,JSON.stringify(doc));
test('a one-permit Go client continuation accounts for each original step, never accepting or replaying its reply',()=>{
  for(const n of [2,3]){
    const project='continued'+n,config={project,budget:1,routes:[ds]},c=controller(config);
    const q={task:'test',target:'ds',prompt:'fixture',viaPi:true,location:'local',general:true,reason:'local-cli'};
    const j=c.reserve(q);assert.ok(c.claim(j.id)&&c.permit(j.id));
    const proof=continued(n),receipt=continuedReceipt(proof);
    assert.equal(receipt.state,'failed');assert.equal(receipt.reason,'go_continued');
    assert.equal(receipt.continuations.length,n-1);
    assert.doesNotMatch(JSON.stringify(receipt),/never adopt|not retained|msg_|"content"/);
    for(let i=0;i<2;i++)c.receive(j.id,{...receipt,source:'opencode'});
    const cold=controller(config),item=cold.job(j.id);
    assert.equal(item.state,'failed');assert.equal(item.attempt,1);assert.equal(item.output,undefined);
    assert.throws(()=>cold.candidate(j.id));assert.throws(()=>cold.reserve({...q,retry:true}));
    assert.ok(require('../src/pi/commands.cjs').show(item).includes('自动续答 '+(n-1)+' 次'));
    const totals=query({project,scope:'project'});
    assert.equal(totals.calls,n);assert.equal(totals.inFlight,0);assert.equal(totals.pending,0);
    assert.equal(totals.metrics.total.full,n===3?1711:1117);
    assert.equal(totals.metrics.bytes.covered,1);
    const byTask=query({project,scope:'task',task:j.task});
    assert.equal(byTask.calls,n);assert.equal(byTask.metrics.total.full,totals.metrics.total.full);
    const extra=structuredClone(receipt);extra.continuations[0].tokens.input++;
    cold.receive(j.id,{...extra,source:'opencode'});
    const disputed=query({project,scope:'project'});
    assert.equal(disputed.calls,n-1);assert.equal(disputed.pending,1);assert.equal(disputed.countDisputes,1);
    assert.equal(disputed.metrics.total.full,'UNKNOWN');
    assert.equal(disputed.metrics.total.covered,n-1);
  }
});
test('nonzero output counters on a reasoning-only continuation are measured but never accepted',()=>{
  const x=continued(2);
  x.events[1].part.tokens.output=x.doc.messages[1].tokens.output=85;
  const receipt=continuedReceipt(x);
  assert.equal(receipt?.state,'failed');
  assert.equal(receipt.reason,'go_continued');
  assert.equal(receipt.tokens.output,85);assert.equal(receipt.continuations[0].tokens.output,2);
  assert(!receipt.output);
  for(const change of [
    t=>t.doc.messages[1].content.push({type:'text'}),
    t=>t.doc.messages[1].content=[],
    t=>t.doc.messages[1].tokens.output++,
    t=>t.doc.messages[1].content[0].type='tool'
  ]){
    const alt=structuredClone(x);change(alt);assert.equal(continuedReceipt(alt),undefined);
  }
});
test('client continuations require a terminal matching original, ordered message IDs and agreement on every counter',()=>{
  assert.equal(continuedReceipt(continued(),'opencode v2.6.8'),undefined);
  for(const n of [1,4])assert.equal(continuedReceipt(continued(n)),undefined);
  for(const change of [
    ({doc:d})=>d.info.id='ses_other',({doc:d})=>d.messages.pop(),
    ({doc:d})=>d.messages[1].model.id='wrong',({doc:d})=>d.messages[3].id='msg_0',
    ({doc:d})=>d.messages[1].tokens.input++,({doc:d})=>d.messages[2].type='user',
    ({doc:d})=>d.messages[3].agent='other',({doc:d})=>d.messages[1].content.push({type:'tool'}),
    ({doc:d})=>d.messages[3].content.push({type:'text'}),({doc:d})=>d.messages[3].finish='cancelled',
    ({events:e})=>e[0].sessionID='ses_other',({events:e})=>e[1].part.messageID='msg_other',
    ({events:e})=>e[1].part.tokens.reasoning=-1,({events:e})=>e[2].part.model='wrong',
    ({events:e})=>e.splice(1,0,{...e[0],type:'text',part:{...e[0].part,text:'not empty'}}),
    ({events:e})=>e.push(e[0]),({events:e})=>e.splice(2,1),
  ]){
    const x=continued();change(x);assert.equal(continuedReceipt(x),undefined,String(change));
  }
});

test('the installed client boundary exports only the original continued session without resubmitting',async t=>{
  if(process.platform!=='win32')return;
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'go-measure-'));
  const {fixture}=require('../scripts/pi-lead.cjs'),env=fixture(work),previous=process.env.SUMMON_PI_OPENCODE;
  process.env.SUMMON_PI_OPENCODE=env.SUMMON_PI_OPENCODE;
  t.after(()=>{
    if(previous===undefined)delete process.env.SUMMON_PI_OPENCODE;else process.env.SUMMON_PI_OPENCODE=previous;
  });
  const count=tag=>fs.readdirSync(work).filter(s=>s.startsWith(tag+'-')&&s.endsWith('.event')).length;
  let calls=0;
  for(const kind of ['confirmed','counter','wrong-session','truncated','split']){
    const x=continued();
    if(kind==='counter')x.doc.messages[1].tokens.reasoning++;
    if(kind==='wrong-session')x.doc.info.id='ses_another';
    if(kind==='truncated')x.events.pop();
    if(kind==='split')x.events.at(-1).sessionID='ses_unknown';
    fs.writeFileSync(path.join(work,'lead-packet.jsonl'),x.events.map(x=>JSON.stringify(x)).join('\n'));
    fs.writeFileSync(path.join(work,'continued-metadata.json'),JSON.stringify(x.doc));
    const r=await go.send(ds,{prompt:'single isolated check',permit:()=>{calls++;return true}});
    assert.equal(r.state,kind==='confirmed'?'failed':'unknown',kind);
    assert.equal(r.continuations?.length,kind==='confirmed'?2:undefined,kind);
    assert.equal(r.output,undefined);assert.equal(count('ds'),calls);
    assert.equal(count('metadata'),calls-(kind==='split'?1:0));
  }
  assert.equal(calls,5);
});

function emptyStop(){
  // Counter profile from the isolated all-empty client event. The fixture
  // has synthetic message IDs and no raw provider payload or content.
  const x=continued(),m=x.doc.messages;
  x.events.splice(-2,1);
  for(let i=0;i<3;i++){
    const a=m[i*2+1],t={input:[727,230,249][i],output:0,reasoning:[1,88,658][i],cache:{read:i?768:256,write:0}};
    a.content=i?[{type:'reasoning'}]:[];a.tokens=t;x.events[2*i+1].part.tokens=structuredClone(t);
  }
  const error={type:'empty-response',message:'transient detail'};
  m[m.length-1]={type:'idle',outcome:'failed',error};
  x.events.push({type:'error',sessionID:x.doc.info.id,error:{...error}});
  return x;
}
test('three empty client responses count once per measured step and produce no output',()=>{
  const x=emptyStop(),receipt=continuedReceipt(x);
  assert.equal(receipt?.state,'failed');assert.equal(receipt.reason,'go_continued');
  assert.equal(receipt.continuations.length,2);assert.doesNotMatch(JSON.stringify(receipt),/transient|msg_|content|not retained/);
  const project='empty-steps',config={project,budget:1,routes:[ds]},c=controller(config);
  const q={task:'empty',target:'ds',prompt:'fixture',viaPi:true,location:'local',general:true,reason:'local-cli'};
  const j=c.reserve(q);assert.ok(c.claim(j.id)&&c.permit(j.id));
  for(let k=0;k<2;k++)c.receive(j.id,{...receipt,source:'opencode'});
  const cold=controller(config);assert.equal(cold.job(j.id).state,'failed');
  assert.equal(cold.job(j.id).output,undefined);assert.throws(()=>cold.candidate(j.id));
  assert.throws(()=>cold.reserve({...q,retry:true}));
  for(const scope of ['project','task']){
    const v=query({scope,project,...(scope==='task'?{task:j.task}:{})});
    assert.equal(v.calls,3);assert.equal(v.metrics.total.full,3745);
    assert.equal(v.metrics.total.covered,3);assert.equal(v.pending,0);
  }
  for(const change of [
    x=>x.events.pop(),x=>x.events.at(-1).sessionID='ses_alt',x=>x.events.at(-1).error.type='network',
    x=>x.doc.messages.at(-1).outcome='succeeded',x=>x.doc.messages.at(-1).error.type='other',
    x=>x.events.at(-1).part={messageID:'msg_0'},x=>x.events.push(x.events.at(-1)),
    x=>x.doc.messages[3].content.push({type:'tool'}),x=>x.events[5].part.tokens.input++,
    x=>x.doc.messages[5].content.push({type:'text'}),x=>x.events.at(-1).modelID='other',
    x=>x.events.splice(4,0,{...x.events[4],type:'text',part:{...x.events[4].part,text:'bad'}}),
  ]){
    const y=emptyStop();change(y);assert.equal(continuedReceipt(y),undefined,String(change));
  }
});
test('empty client failure at the process boundary needs an exact terminal error and the original archive',async t=>{
  if(process.platform!=='win32')return;
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'go-empty-'));
  const {fixture}=require('../scripts/pi-lead.cjs'),env=fixture(work),previous=process.env.SUMMON_PI_OPENCODE;
  process.env.SUMMON_PI_OPENCODE=env.SUMMON_PI_OPENCODE;
  t.after(()=>{if(previous===undefined)delete process.env.SUMMON_PI_OPENCODE;else process.env.SUMMON_PI_OPENCODE=previous});
  const count=tag=>fs.readdirSync(work).filter(s=>s.startsWith(tag+'-')&&s.endsWith('.event')).length;
  fs.writeFileSync(path.join(work,'fail-after-packet'),'');
  let calls=0;
  for(const kind of ['confirmed','wrong-counter','wrong-terminal','cut-off','continued-output']){
    const x=kind==='continued-output'?continued():emptyStop();
    if(kind==='wrong-counter')x.doc.messages[3].tokens.input++;
    if(kind==='wrong-terminal')x.doc.messages.at(-1).error.type='interrupted';
    if(kind==='cut-off')x.events.pop();
    fs.writeFileSync(path.join(work,'lead-packet.jsonl'),x.events.map(x=>JSON.stringify(x)).join('\n'));
    fs.writeFileSync(path.join(work,'continued-metadata.json'),JSON.stringify(x.doc));
    const r=await go.send(ds,{prompt:'one isolated empty check',permit:()=>{calls++;return true}});
    assert.equal(r.state,kind==='confirmed'?'failed':'unknown',kind);
    assert.equal(r.continuations?.length,kind==='confirmed'?2:undefined,kind);assert.equal(r.output,undefined);
    assert.equal(count('ds'),calls);
  }
  assert.equal(calls,5);assert.equal(count('metadata'),3);
});

function disputedContinuation(project,n,steps,reverse=false){
  const config={project,budget:1,routes:[ds]},c=controller(config);
  const j=c.reserve({task:'test',target:'ds',prompt:'fixture',viaPi:true,location:'local',general:true,reason:'local-cli'});
  assert.ok(c.claim(j.id)&&c.permit(j.id));
  const proof={...continuedReceipt(continued(n)),source:'opencode'},other=structuredClone(proof);
  for(const step of steps)[other,...other.continuations][step-1].tokens.input++;
  for(const r of reverse?[other,proof]:[proof,other])c.receive(j.id,r);
  const cold=controller(config),{command,show}=require('../src/pi/commands.cjs');
  let confirms=0;
  const correct=(step,input=305)=>command({config,c:cold},'counts '+JSON.stringify({
    id:j.id,step,tokens:{input},revision:3}),async()=>{confirms++;return true});
  const inspect=()=>{
    const read=controller(config),job=read.job(j.id),state=read.status();
    return {job,view:show(job),recent:state.recent[0],state,confirms,
      totals:query({project,scope:'task',task:j.task})};
  };
  return {correct,inspect,replay:()=>cold.receive(j.id,other)};
}
test('disputes on a later step appear on the same job, latest and recent from a cold start',()=>{
  for(const [i,steps] of [[2],[3],[1,3]].entries()){
    const {job,view,recent,state,totals}=disputedContinuation('later'+i,3,steps).inspect();
    assert.equal(totals.countDisputes,steps.length);assert.equal(totals.metrics.total.full,'UNKNOWN');
    for(const item of [job,recent,state.latest]){
      assert.equal(item.countDispute,true);assert.deepEqual(item.disputedSteps,steps);
    }
    assert.match(view,/用量待核/);assert.ok(view.includes('step '+steps.join(',')));
  }
});
test('a multi-step correction requires the exact original step before confirmation',async()=>{
  for(const n of [2,3]){
    const {inspect,correct}=disputedContinuation('noGuess'+n,n,[2]);
    for(const bad of [undefined,0,-1,1.5,n+1,'2',null,true])
      await assert.rejects(correct(bad),/step/);
    const current=inspect();assert.equal(current.confirms,0);
    assert.equal(current.totals.countDisputes,1);assert.equal(current.totals.metrics.total.full,'UNKNOWN');
  }
});
test('conflicting continued receipts resolve by step in either order without reopening or new calls',async()=>{
  for(const step of [1,2,3])for(const reverse of [true,false]){
    const {inspect,correct,replay}=disputedContinuation('fixStep'+step+reverse,3,[step],reverse);
    await correct(step,[286,305,320][step-1]);replay();
    const {job,view,totals,confirms}=inspect();
    assert.equal(confirms,1);assert.equal(totals.countDisputes,0);
    assert.equal(totals.calls,3);assert.equal(totals.metrics.total.full,1711);
    assert.equal(totals.metrics.bytes.covered,1);
    assert.equal(job.state,'failed');assert.ok(!job.countDispute&&!job.output&&!job.accepted);
    assert.doesNotMatch(view,/用量待核/);
  }
  const {inspect,correct}=disputedContinuation('independentSteps',3,[1,2]);
  await correct(2);assert.deepEqual(inspect().job.disputedSteps,[1]);
  assert.equal(inspect().totals.metrics.total.full,'UNKNOWN');
  await correct(1,286);assert.equal(inspect().totals.metrics.total.full,1711);
});
