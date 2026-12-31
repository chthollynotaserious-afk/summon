'use strict';
// Real selection storage and approval flow. All catalog responses come from
// disposable child processes or a controlled response, never a live account.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const test=require('node:test'),assert=require('node:assert/strict');
const f=require('./fixtures/pi-clients.cjs').fixture();
Object.assign(process.env,f.env,{TEMP:f.root,TMP:f.root,TMPDIR:f.root});
delete process.env.SUMMON_PI_CLIENTS;
const script=path.join(f.root,'catalog.cjs'),log=path.join(f.root,'queries');
const ds='opencode-go/deepseek-v4.1-flash',kimi='opencode-go/kimi-k3.2-flash';
const agyLines=['gemini-4-neon-low Neon (Low)','gemini-4-neon-high Neon (High)',
  'claude-opus-5-5-low Claude Opus 5.5 (Low)','claude-opus-5-5-high Claude Opus 5.5 (High)',
  'family-2 Test family effort: low, high','plain-1-high Plain high','bad;name Unknown'].join('\n');
const claudeRows=[{value:'opus',resolvedModel:'claude-opus-5-5',supportedEffortLevels:['low','high']},
  {value:'claude-opus-5-6',supportedEffortLevels:['high','max']},{value:'sonnet',resolvedModel:'claude-sonnet-5-5',supportsEffort:false}];
const providerRows=[{providerID:'opencode-go',modelID:ds.split('/')[1],variants:[{id:'low'},{id:'high'},{id:'fake',enabled:false}]},
  {providerID:'opencode-go',modelID:kimi.split('/')[1],variants:[{id:'low'},{id:'high'}]},
  {providerID:'direct',modelID:ds.split('/')[1],variants:[]},{providerID:'direct',modelID:'alpha',variants:[{id:'fast'}]}];
function cli(agy,claude,providers){
  const [name,...args]=process.argv.slice(2);
  const out=o=>console.log(JSON.stringify(o));
  require('fs').appendFileSync(require('path').join(__dirname,'queries'),JSON.stringify([name,...args])+'\n');
  if(name==='codex'){
    require('readline').createInterface({input:process.stdin}).on('line',s=>{
      const o=JSON.parse(s);
      if(o.method==='initialize')out({id:o.id,result:{}});
      else if(o.method==='model/list'){
        const other=!!o.params.cursor;
        out({id:o.id,result:{data:[{model:other?'c2':'c1',supportedReasoningEfforts:other?[]:[{reasoningEffort:'low'},{reasoningEffort:'ultra'}],defaultReasoningEffort:other?undefined:'low'}],nextCursor:other?null:'next-page'}});
      }else if(o.method!=='initialized')process.exit(88);
    });
  }else if(name==='claude'){
    const o=JSON.parse(require('fs').readFileSync(0,'utf8'));
    if(o.type!=='control_request'||o.request.subtype!=='initialize')process.exit(81);
    out({type:'control_response',response:{request_id:o.request_id,response:{models:claude}}});
  }else if(name==='agy')console.log(args[0]==='models'?agy:'--effort <level> (low, medium, high, xhigh)');
  else if(name==='ds'){
    if(args[0]==='models')return console.log('global/same');
    out({data:args.at(-1)==='model.list'?providers:[{id:'direct',activation:'disabled'},{id:'opencode-go'}]});
  }else process.exit(89);
}
f.write(script,'('+cli.toString()+')('+[agyLines,claudeRows,providerRows].map(x=>JSON.stringify(x)).join(',')+')');
const originals={spawn:cp.spawn,execFile:cp.execFile};
for(const key of Object.keys(originals))cp[key]=(exe,args,...rest)=>{
  if(!['codex','claude','agy','ds'].includes(exe))throw Error('unexpected program');
  return originals[key](process.execPath,[script,exe,...args],...rest);
};
const C=require('../src/pi/model-catalog.cjs');
Object.assign(cp,originals);
const {menu,editor}=require('../src/pi/desktop-models.cjs');
const {controller}=require('../src/pi/control.cjs'),A=require('../src/pi/approval.cjs');
const project='summon-desktop-opt-in',shared={location:'local',authorized:true,online:true,billing:'subscription',readOnlyVerified:true,pinnedOnly:true,tools:['text']};
const routes=[{id:'desk',target:'kimi',pool:'go',expiresAt:Date.now()+36e5,model:kimi,effort:'high'},
  {id:'work',target:'ds',pool:'go',expiresAt:Date.now()+36e5,model:ds,effort:'low'},
  {id:'neon',target:'agy',model:'gemini-4-neon-low',effort:'low'},
  {id:'opus',target:'claude',model:'opus',effort:'high',account:'test-a'},
  {id:'astra',target:'codex',model:'c1',effort:'low'}].map(x=>({...shared,...x}));
const config=require('../src/pi/config.cjs').configure({project,routes},{...process.env,SUMMON_PI_SUBSCRIPTION:'no-overage',
  SUMMON_PI_LOCAL_AGY:project,SUMMON_PI_AGY_MODELS:project,SUMMON_PI_WINDOWS:project,SUMMON_PI_GO:'balance-off',
  SUMMON_PI_CLAUDE:'credits-and-recharge-off',SUMMON_PI_PIN_FILE:path.join(f.root,'not-live'),
  SUMMON_PI_ENABLE:routes.map(r=>r.id).join(','),SUMMON_PI_TRIAGE:project});
const listings={};
test.after(()=>f.cleanup());
test('catalog protocols use read-only child processes, pagination and no model requests',async()=>{
  for(const key of ['codex','claude','agy','ds'])listings[key]=await C.read(key,key,{SystemRoot:process.env.SystemRoot||''});
  listings.kimi=listings.ds;
  const calls=fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(calls.length,7);
  assert(!calls.some(row=>row.includes('run')||row.includes('exec')));
  assert.deepEqual(listings.codex.map(x=>x.model),['c1','c2']);
  assert.equal(listings.codex[0].recommend,'low');
  assert.deepEqual(listings.claude.map(x=>x.model),['opus','claude-opus-5-5','claude-opus-5-6','sonnet','claude-sonnet-5-5']);
  assert.deepEqual(listings.agy.map(x=>x.model),['gemini-4-neon','claude-opus-5-5','family-2','plain-1-high']);
  assert.equal(listings.agy[3].known,false);
  assert.equal(listings.ds.filter(x=>x.model.endsWith(ds.split('/')[1])).length,2);
  assert.deepEqual(listings.ds[0].levels,['low','high']);
  assert.equal(listings.ds[2].restricted,true);
  assert.equal(listings.ds.at(-1).global,true);
  console.log('08 fixture discovery argv',JSON.stringify(calls));
});
const c=controller(config);
const load=async r=>listings[r.target];
function host(discover=load){
  const events=[];let pending=false;
  const run=editor({config,c},e=>events.push(e),()=>!pending,()=>{},discover);
  async function send(op,id,fields={}){
    await run({id,op,token:events.at(-1)?.token,group:'default',request:events.length+1,...fields});
    return events.at(-1);
  }
  return {events,send,pending:value=>{pending=value},async pick(name,model,effort){
    const x=await send('open',name);assert(x.token,x.info);
    const y=await send('apply',name,{model,effort});assert(y.done,y.info);
  }};
}
const enabled=process.platform==='win32';
const route=name=>c.memberRoute(name);
const prepare=name=>A.prepare({config,c},{position:name,task:require('crypto').randomUUID(),prompt:'short task',phase:'discuss'},undefined,
  {...A.scope('default',c.board().generation),seatOnly:true}).q;
test('persist exact versions per seat and profile, rollback stale approval even after A→B→A',{skip:!enabled},async()=>{
  for(const [seat,id] of [['triage','desk'],['work','work'],['lead','neon'],['review','opus'],['review.b','astra']])c.positions(seat,id);
  const original=JSON.stringify(config.routes);
  const h=host(),old=prepare('review');
  const start=await h.send('open','review');
  assert(start.items[0].alias);
  assert.equal(start.items[1].alias,false);
  await h.pick('review','claude-opus-5-5','low');
  await h.pick('review','claude-opus-5-6','max');
  assert.equal(controller(config).memberRoute('review').effort,'max');
  await h.pick('review','sonnet','');
  assert.equal(route('review').effort,'default');
  const refreshed=await h.send('refresh','review');
  assert.equal(refreshed.items.find(x=>x.model==='claude-opus-5-5').saved,'low');
  assert.equal(refreshed.items.find(x=>x.model==='opus').saved,'high');
  assert.equal(refreshed.items.find(x=>x.model==='sonnet').known,true);
  assert.match((await h.send('apply','review',{model:'sonnet',effort:'high'})).info,/显式/);
  await h.pick('review','opus','high');
  assert.throws(()=>c.reserve({...old,viaPi:true}),/confirmation changed/);
  assert.equal(JSON.stringify(config.routes),original);
  const base=config.routes.find(r=>r.id==='opus');base.account='test-b';
  assert.throws(()=>route('review'),/profile/);
  assert.match((await h.send('open','review')).info,/账号/);
  base.account='test-a';
  assert.equal(route('review').model,'opus');
});
test('AGY maintains origin and exact ID, single encoding, no fabricated fourth level or silent reset',{skip:!enabled},async()=>{
  const h=host();
  await h.pick('lead','claude-opus-5-5','high');
  assert.equal(route('lead').target,'agy');
  assert.equal(route('lead').model,'claude-opus-5-5-high');
  assert.equal(route('lead').effortMode,'encoded');
  await h.send('open','lead');
  assert.match((await h.send('reset','lead')).info,/明确/);
  const legacy={...route('lead'),agyCatalog:false,model:'gemini-4-neon-low',effort:'low'};
  assert.throws(()=>menu(config,legacy,{},listings.agy).choose('claude-opus-5-5','high'),/Neon/);
  await h.pick('lead','family-2','low');
  assert.equal(route('lead').effortMode,'flag');
  assert.equal(route('lead').model,'family-2');
  await h.send('open','lead');assert((await h.send('reset','lead')).done);
  assert.equal(route('lead').effort,'default');
});
test('Go seats have independent variant history and cannot spend on alternate providers',{skip:!enabled},async()=>{
  const h=host();
  await h.pick('work',ds,'high');await h.pick('triage',kimi,'low');
  await h.send('open','work');
  assert.match((await h.send('apply','work',{model:'direct/'+ds.split('/')[1],effort:''})).info,/不可用|授权/);
  assert((await h.send('reset','work')).done);
  assert.equal(route('work').effort,'default');assert.equal(route('triage').effort,'low');
  await h.send('open','triage');
  assert((await h.send('reset','triage')).done);
  assert.equal(route('triage').effort,'default');
});
test('delisting and changed levels block dispatch, cache, offline and stale responses do not rebind',{skip:!enabled},async()=>{
  const h=host(async()=>listings.claude.slice(1));
  const before=JSON.stringify(c.modelSnapshot());
  assert.match((await h.send('open','review')).info,/已无此模型/);
  assert.throws(()=>prepare('review'),/已无此模型/);
  const offline=host(async()=>[]);assert((await offline.send('open','review')).manual);
  assert.throws(()=>prepare('review'),/已无此模型/);
  const cached=host(async()=>[{...listings.claude[0],cache:true}]);
  assert.match((await cached.send('open','review')).items[0].source,/缓存/);
  assert.equal(JSON.stringify(c.modelSnapshot()),before);
  const stale=host(async()=>[{...listings.claude[0],levels:['low']}]);
  assert.match((await stale.send('open','review')).info,/档位已下架/);
  let release;
  const slow=host(r=>r.target==='claude'?new Promise(done=>{release=done}):load(r));
  const previous=slow.send('open','review');
  await slow.pick('review.b','c1','ultra');
  release(listings.claude);await previous;
  assert.equal(slow.events.at(-1).id,'review.b');
  assert.throws(()=>prepare('review'),/档位已下架/);
  const current=host();
  await current.send('open','review');assert(prepare('review').uiApproval);
  await current.send('open','review.b');
  current.pending(true);
  assert.match((await current.send('apply','review.b',{model:'c2',effort:''})).info,/待决/);
  current.pending(false);
  assert.equal(route('review.b').effort,'ultra');
  const b=Date.now;try{
    const t=b();Date.now=()=>t+130000;
    assert.match((await current.send('apply','review.b',{model:'c2',effort:''})).info,/过期/);
  }finally{Date.now=b}
  const manual=host(async()=>[]);
  await manual.send('open','review.b');
  assert(!(await manual.send('apply','review.b',{model:'bad;id',effort:''})).done);
  assert((await manual.send('apply','review.b',{model:'manually-approved',effort:''})).done);
  assert.equal(route('review.b').model,'manually-approved');
});
test('reserved or running seat refuses edits, unrelated choices do not cancel an approved task',{skip:!enabled},async()=>{
  const h=host(),q=prepare('review'),j=c.reserve({...q,viaPi:true});
  await h.send('open','review');
  assert.match((await h.send('apply','review',{model:'sonnet',effort:''})).info,/请先结束/);
  const generation=c.board().generation;
  assert(c.claim(j.id,process.pid));await h.pick('work',ds,'low');
  assert.equal(c.board().generation,generation);
  assert(c.permit(j.id));
  await h.send('refresh','review');
  assert.match((await h.send('reset','review')).info,/请先结束/);
  c.receive(j.id,{state:'returned',output:'done',source:'windows-cli'});
  assert.equal(c.job(j.id).state,'returned');
  if(!c.job(j.id).closed)c.closePosition(j.id);
});

test('reset all checks other AGY seats, fails atomically if an encoded level is required',{skip:!enabled},async()=>{
  const h=host();
  await h.pick('lead','claude-opus-5-5','high');
  await h.pick('work',ds,'high');
  await h.send('open','work');
  const before=JSON.stringify(c.modelSnapshot());
  assert.match((await h.send('reset','*')).info,/AGY/);
  assert.equal(JSON.stringify(c.modelSnapshot()),before);
  await h.pick('lead','family-2','low');
  await h.send('open','work');
  const snap=c.positions().map(p=>[p.route,p.model]);
  const result=await h.send('reset','*');
  assert(result.done,result.info);
  assert.deepEqual(c.positions().map(p=>[p.route,p.model]),snap);
  assert(c.positions().every(p=>p.effort==='default'));
});

test('terminal selection follows the member even without a level table and Gemini cannot address Claude on AGY',{skip:!enabled},async()=>{
  const h=host(),M=require('../src/pi/mentions.cjs'),{ask}=require('../src/pi/commands.cjs');
  await h.pick('lead','claude-opus-5-5','high');
  assert.equal(M.resolve({name:'gemini'},c.positions()),undefined);
  assert.equal(M.resolve({name:'agy'},c.positions()),'lead');
  const calls=[],r={config,c,submit:q=>{calls.push(q);return {state:'returned'}}};
  await ask(r,'@Gemini 请检查');
  assert.equal(calls.length,0);
  await ask(r,'@AGY 请检查');
  await ask(r,'@DS 请检查');
  await ask(r,'写一个函数',undefined,'work');
  assert.deepEqual(calls.map(q=>q.position),['lead','work','work']);
});

test('AGY uses explicit model declarations, even for names without a version, and keeps opaque suffixes',()=>{
  const rows=C.agy('Available models\nID Label\nalpha Alpha efforts: low | high; default effort: low\nomega-high Omega (Effort: high)\nopaque-low Opaque Low','--effort (low, high, xhigh)');
  assert.deepEqual(rows.map(x=>x.model),['alpha','omega','opaque-low']);
  assert.equal(rows[0].recommend,'low');assert.deepEqual(rows[0].levels,['low','high']);
  assert.equal(rows[1].ids.high,'omega-high');
  assert.equal(rows[2].known,false);
  assert.deepEqual(C.agy('native-high Native (Effort: high)','')[0].levels,['high']);
});

test('Windows catalog worker accepts uppercase SYSTEMROOT and keeps the restricted path',{skip:!enabled},async()=>{
  const {Worker}=require('node:worker_threads');
  const system=process.env.SystemRoot;
  const worker=new Worker("const t=require('node:worker_threads');t.parentPort.postMessage(require(t.workerData).systemEnv().Path)",
    {workerData:require.resolve('../src/summon.cjs'),eval:true,env:{SYSTEMROOT:system,PATH:'unused'}});
  const [actual]=await require('node:events').once(worker,'message');
  assert.equal(actual,[path.join(system,'System32'),system].join(';'));
});

test('the isolated Go list enables supported DS models, never another provider or a guessed level',{skip:!enabled},async()=>{
  const other='opencode-go/deepseek-v4-pro',elsewhere='paid/deepseek-v4-pro';
  const global=C.opencode([],[],[ds,other,elsewhere]);
  const view=list=>menu(config,route('work'),{},list);
  assert.throws(()=>view(global).choose(other,''));
  assert.throws(()=>view(C.goCatalog(global,[other,elsewhere])).choose(other,''));
  const allowed=view(C.goCatalog(global,[ds,other]));
  assert.equal(allowed.choose(other,'').effort,'default');
  assert.throws(()=>allowed.choose(other,'high'));
  assert.throws(()=>allowed.choose(elsewhere,''));
  assert.equal(allowed.items.find(x=>x.model===other).known,false);
  assert(view(C.goCatalog(global,[other])).issue);
});
