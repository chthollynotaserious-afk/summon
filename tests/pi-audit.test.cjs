'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-audit-'));
const {controller}=require('../src/pi/control.cjs');
const {worker}=require('../src/pi/runtime.cjs');
const quota=require('../src/pi/quota.cjs'),memory=require('../src/pi/memory.cjs');
const usage=require('../src/pi/usage.cjs'),go=require('../src/pi/go.cjs');
const route=(target,opts={})=>({id:'review-'+target,target,model:'offline',effort:'low',location:'cloud',
  authorized:true,billing:'subscription',online:true,tools:['text'],...opts});
const finish=(c,j)=>{
  assert.ok(c.claim(j.id));assert.ok(c.permit(j.id));c.receive(j.id,{state:'returned',output:'done'});
};
test('fresh official relative headroom affects auto routing only while current, never fakes call counts',async()=>{
  const project='balanced';
  const routes=[route('codex'),route('agy')],c=controller({project,routes});
  const now=Date.now()-1000;
  const reset=now+3600000;
  const limits=usedPercent=>async()=>({primary:{windowDurationMins:300,usedPercent,resetsAt:Math.floor(reset/1000)}});
  await quota.updateCodex(project,limits(98),now);
  const agy=async()=>JSON.stringify({command:{data:{groups:[{buckets:['gemini-5h','gemini-weekly'].map(
    id=>({id,remaining_fraction:.6,reset_time:new Date(reset).toISOString()}))}]}}});
  await quota.update(project,agy,now);
  const a=c.reserve({prompt:'first'});
  assert.equal(a.target,'agy');finish(c,a);
  assert.ok(c.status().routes.every(r=>r.quota.available==='UNKNOWN'));
  await quota.updateCodex(project,limits(1),now+1);
  const b=c.reserve({prompt:'continue'});
  assert.equal(b.target,'agy');finish(c,b);
  const next=c.reserve({prompt:'independent',background:true});assert.equal(next.target,'codex');finish(c,next);
  const named=c.reserve({prompt:'pinned',target:'agy',background:true});assert.equal(named.target,'agy');finish(c,named);
  await quota.update('stale',agy,now-600000);
  const other=controller({project:'stale',routes}),last=other.reserve({prompt:'no evidence'});
  assert.equal(last.target,'codex');finish(other,last);
});
test('a finished reply loses current status in history and inbox after a newer decision',()=>{
  const project='inbox',c=controller({project,routes:[route('agy')]});
  const j=c.reserve({background:true,prompt:'old data'});finish(c,j);
  assert.equal(c.status().unread[0].state,'returned');
  memory.run(project,{action:'add',kind:'decision',topic:'scope',text:'change',source:'pi',evidence:['ok']},{confirmed:true});
  const s=c.status();
  assert.equal(s.recent[0].state,'stale');assert.equal(s.unread[0].state,'stale');
  assert.equal(c.open(j.id).state,'stale');assert.equal(c.status().unread.length,0);
  assert.equal(c.status().recent[0].state,'stale');
});
test('alias of an occupied destination does not present as idle in another Pi project',()=>{
  const a=route('codex',{id:'owner-cloud',remote:{environment:'unit',branch:'main'}});
  const b={...a,id:'alias'};
  const c=controller({project:'owner',routes:[a]}),other=controller({project:'guest',routes:[b]});
  const j=c.reserve({prompt:'pending',target:'codex'});
  assert.equal(other.status().routes[0].state,'waiting');
  assert.equal(other.status().recent.length,0);
  assert.throws(()=>other.reserve({prompt:'work',target:'codex'}));
  finish(c,j);
  assert.equal(other.status().routes[0].state,'idle');
});
test('external counts wake only the right project and replay does not duplicate the change',()=>{
  const project='meter',c=controller({project,routes:[]});
  const before=c.status();
  const e={project,target:'agy',task:'test',at:Date.now(),localId:'work',tokens:{total_tokens:7}};
  usage.record({...e,project:'other'});
  assert.deepEqual(c.status(),before);
  usage.record(e);
  const after=c.status();assert.notDeepEqual(after,before);
  usage.record(e);assert.deepEqual(c.status(),after);
  assert.ok(!JSON.stringify(after).includes('total_tokens'));
});
test('worker rechecks an expiring sibling quota in its pool at send time',async()=>{
  const project='expire',chosen=route('codex',{id:'joint-one',pool:'joint'}),sibling=route('agy',{id:'joint-two',pool:'joint',expiresAt:Date.now()+60000});
  const c=controller({project,routes:[chosen,sibling],demo:true});
  const j=c.reserve({prompt:'stop',target:'codex'});
  const poolPolicy=[{id:sibling.id,target:sibling.target,pool:'joint',expiresAt:Date.now()-1}];
  await worker({project,id:j.id,prompt:j.prompt,route:chosen,poolPolicy,demo:true});
  const v=c.job(j.id);
  assert.equal(v.state,'blocked');assert.ok(!v.dispatched);
});
test('OpenCode model attribution requires an actual matching model field, not just a request',()=>{
  const model='opencode-go/kimi-k3.2-flash';
  const raw=part=>[{type:'step_start'},{type:'text',part:{text:'ok'}},{type:'step_finish',part:{reason:'stop',...part}}]
    .map(r=>JSON.stringify({...r,sessionID:'ses_review'})).join('\n');
  assert.equal(go.decode(raw({}),model).provider?.model,undefined);
  assert.equal(go.decode(raw({providerID:'opencode-go',modelID:'kimi-k3.2-flash'}),model).provider?.model,model);
  assert.equal(go.decode(raw({model}),model).provider?.model,model);
  assert.throws(()=>go.decode(raw({model:'opencode-go/kimi-k3'}),model));
});

test('worker policy includes only peer quota constraints and no destination, path or message',()=>{
  const {poolPolicy}=require('../src/pi/routing.cjs');
  const ds=route('ds',{pool:'go'}),other=route('kimi',{pool:'Go',expiresAt:555,quota:{remaining:8},
    remote:{environment:'private'},materials:[{file:'private'}]});
  assert.deepEqual(poolPolicy([ds,other,route('agy',{expiresAt:123})],ds),[
    {id:other.id,target:'kimi',pool:'go',expiresAt:555,quota:{remaining:8}}]);
  const c=controller({project:'record-time',routes:[route('codex')]});
  const j=c.reserve({prompt:'hello'});
  assert.equal(c.status().pending[0].at,j.started);finish(c,j);
  assert.equal(c.status().recent[0].at,c.job(j.id).finished);
});

test('Go uses verified independent counts, client reported zeros and one total for two observations',()=>{
  const project='go-totals',task='review',model='opencode-go/deepseek-v4.1-flash';
  const c=controller({project,routes:[route('ds',{location:'local',model,pool:'go'})]});
  const j=c.reserve({target:'ds',location:'local',task,reason:'local-cli',general:true,prompt:'test'});
  c.claim(j.id);assert.ok(c.permit(j.id));
  const tokens={input:210,output:174,reasoning:3663,cacheRead:0,cacheWrite:768};
  const r={state:'returned',source:'opencode',provider:{model},tokens,output:'ok',
    semantics:{read:'separate',write:'separate',reasoning:'separate'}};
  c.receive(j.id,r);c.receive(j.id,r);
  const a=usage.query({project,task,scope:'task'});
  assert.equal(a.calls,1);assert.equal(a.metrics.input.full,978);assert.equal(a.metrics.output.full,3837);
  assert.equal(a.metrics.total.full,4815);assert.equal(a.hit.percent,0);assert.equal(a.models[0].model,model);
});

test('a result read after midnight belongs to its original completion day; unconfirmed times are marked',async t=>{
  const project='overnight',routes=[route('codex',{id:'overnight-check'})],c=controller({project,routes});
  const before=Date.UTC(2026,5,20,23,59,0),end=before+30000,after=end+60000;
  t.mock.timers.enable({apis:['Date'],now:before});
  const a=c.reserve({task:'one',prompt:'before midnight'});
  c.claim(a.id);c.permit(a.id);c.receive(a.id,{state:'waiting',remoteId:'task_calendar'});
  t.mock.timers.setTime(after);
  const observe={confirmed:true,evidence:'verified',remoteId:'task_calendar',state:'returned',output:'text'};
  assert.throws(()=>c.reconcile(a.id,{...observe,completedAt:before-1}));
  assert.throws(()=>c.reconcile(a.id,{...observe,completedAt:after+1}));
  c.reconcile(a.id,{...observe,completedAt:end});
  const q=scope=>usage.query({project,scope,timezone:'UTC',details:true});
  assert.equal(q('today').calls,0);
  const all=q('project');assert.equal(all.calls,1);
  assert.equal(all.details[0].at,new Date(end).toISOString());assert.equal(all.receiptTimes,0);
  const b=c.reserve({task:'two',prompt:'new'});finish(c,b);
  assert.equal(q('today').calls,1);assert.equal(q('today').receiptTimes,1);
  assert.match(usage.format(q('today')),/到件时间/);
});
test('observed client completion is forwarded into usage for asynchronous receipt and later counts',async()=>{
  const project='usage-timing',routes=[route('codex',{id:'time-codex'})],c=controller({project,routes});
  const j=c.reserve({task:'original',prompt:'timestamp'});c.claim(j.id);c.permit(j.id);
  const at=Date.now();await new Promise(resolve=>setTimeout(resolve,15));
  c.receive(j.id,{state:'returned',output:'done',completedAt:at});
  const counts={id:j.id,model:'confirmed',tokens:{input_tokens:15,output_tokens:10}};
  await require('../src/pi/commands.cjs').command({c,config:{project,routes}},'counts '+JSON.stringify(counts),async()=>true);
  const a=usage.query({project,task:'original',scope:'task',details:true});
  assert.equal(a.details[0].at,new Date(at).toISOString());assert.equal(a.receiptTimes,0);
  assert.equal(a.metrics.total.full,25);
});

test('a busy destination and its aliases report occupancy without expanding task scope',()=>{
  for(const demo of [false,true]){
    const x=demo?'sample':'test',a=route('codex',{id:x+'1',remote:{environment:'same-'+x,branch:'test'}});
    const b={...a,id:x+'2'},config={project:'same-busy-'+x,demo,routes:[a,b]};
    const c=controller(config),other=controller({...config,project:'alias-'+x,routes:[b]});
    const q={prompt:'short title',target:'codex'};
    const j=c.reserve({...q,background:true,allow:[a.id]});
    for(const op of [c,other]){
      assert.throws(()=>op.reserve(q),/unavailable: waiting/);
      assert.throws(()=>op.reserve({...q,allow:[]}),/outside_scope/);
    }
    assert.ok(c.claim(j.id)&&c.permit(j.id));
    for(const op of [controller(config),other]){
      const state=op.status();
      assert.ok(state.routes.every(row=>row.state==='running'));
      for(const target of ['auto','codex'])assert.throws(()=>op.reserve({...q,target}),/unavailable: running/);
      assert.equal(op.status().recent.length,state.recent.length);
    }
    const fallback=controller({...config,routes:[b,{...a,id:x+'3',remote:{environment:'free-'+x,branch:'test'}}]});
    const picked=fallback.reserve(q);
    assert.equal(picked.route,x+'3');finish(fallback,picked);
    c.receive(j.id,{state:'returned',output:'ready'});
    const resumed=other.reserve(q);assert.equal(resumed.route,b.id);finish(other,resumed);
  }
});
