'use strict';
// Only checked, isolated package directories. The older version is deliberately
// disabled: verify rollback with a cold snapshot, never import live history.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {client}=require('../../scripts/pi-lead.cjs');
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const project='transition';
const config={project,timezone:'UTC',routes:[]};
const codex={target:'codex',id:'first',location:'cloud',model:'sample',effort:'low',online:true,
  tools:['text'],authorized:true,billing:'subscription'};
const hand={...codex,id:'manual',target:'agy',manual:true,noExtraCost:true,model:'gemini-4-neon-low',
  remote:{project:'site',conversation:'thread',verified:true}};
const models={project,routes:[codex,hand]};
const tuple={target:'codex',task:'unfinished',prompt:'sample'};
const snapshot=(from,to)=>{
  fs.mkdirSync(to,{mode:0o700});
  const items=['room.sqlite','config.json'];
  const folder='pi-candidates',at=path.join(from,folder);
  if(fs.existsSync(at)){
    fs.mkdirSync(path.join(to,folder));
    items.push(...fs.readdirSync(at).map(n=>path.join(folder,n)));
  }
  for(const name of items){
    const f=path.join(from,name),g=path.join(to,name);
    fs.copyFileSync(f,g,fs.constants.COPYFILE_EXCL);assert.equal(sha(f),sha(g));
  }
};
function environment(home){
  const env={HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,TEMP:home,TMP:home,TMPDIR:home,
    SUMMON_ROOM_HOME:home,SUMMON_PI_CONFIG:path.join(home,'config.json'),PI_CODING_AGENT_DIR:path.join(home,'pi'),
    PI_OFFLINE:'1',TZ:'UTC',PATH:path.dirname(process.execPath)};
  if(process.platform==='win32')Object.assign(env,{SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot});
  return env;
}
function cli(install,home,program,...args){
  const p=spawnSync(process.execPath,[path.join(install,program),...args],{cwd:home,env:environment(home),
    timeout:30000,windowsHide:true,encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);return p.stdout;
}
const trace=(stage,data)=>console.log(JSON.stringify({stage,...data,externalCalls:0}));
async function checkHost(install,home,stage,paused,done,known){
  const pi=client(environment(home),install);
  try{
    const s=await pi.say('/summon status',/IDE 自动识别/);
    assert.equal(s.includes('暂停'),paused);assert.ok(s.includes('人工'));
    assert.ok(s.includes(done?'unfinished@1 main#1 execute codex returned':'unfinished@1 main#1 execute codex unknown'));
    const body=await pi.say('/summon show 1',/^agy · returned/);
    assert.ok(body.includes('retained answer'));
    const memory=await pi.say('/summon memory',/version/);assert.ok(memory.includes('v1 shared example'));
    const u=await pi.say('/usage project',/用量 project/);
    assert.ok(u.includes('Total '+known+' ['),u);
    const blocked=await pi.say('synthetic blocked',/paused|foreground pending|unavailable|route/);
    assert.equal(blocked,done?'paused':'foreground pending');
    const prevented=await pi.say('/summon work codex synthetic',/paused/);
    assert.equal(JSON.parse(prevented)[0].reason,'paused');
    const after=await pi.say('/summon status',/IDE 自动识别/);assert.equal(after,s);
    const raw=JSON.parse(cli(install,home,'src/pi/cli.cjs','usage','project','--json'));
    assert.equal(raw.metrics.total.known,known);assert.equal(raw.inFlight,done?0:1);
    assert.deepEqual(JSON.parse(cli(install,home,'src/background.cjs','list')),[]);
    trace(stage,{paused,pending:raw.inFlight,known,oldCli:'passed',memory:true,binding:true,host:'Pi RPC'});
  }finally{await pi.stop()}
}
function open(install,home){
  process.env.SUMMON_ROOM_HOME=home;
  for(const k of Object.keys(require.cache))if(k.startsWith(install+path.sep+'src'+path.sep))delete require.cache[k];
  const load=name=>require(path.join(install,'src',name+'.cjs'));
  const runtime=load('pi/runtime').runtime;
  return {r:runtime(models),memory:load('pi/memory'),u:load('pi/usage'),command:load('pi/commands').command,
    runtime,tx:load('store').tx};
}
async function run(){
  const legacy=fs.realpathSync(process.argv[2]),current=path.resolve(__dirname,'../..');
  const fresh=process.argv[3]?fs.realpathSync(process.argv[3]):current;
  const control=where=>sha(path.join(where,'src/pi/control.cjs'));
  assert.equal(control(legacy),'47b3364333bcf65ce699c6a2e6555824905326a64c4e76c695c8884880813867','need LF archive at 0f23ee37');
  assert.equal(control(fresh),control(current));
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'pi-upgrade-')),old=path.join(base,'old');
  fs.mkdirSync(old);fs.writeFileSync(path.join(old,'config.json'),JSON.stringify(config));
  const using=open(legacy,old),a=using.r.c;
  using.memory.run(project,{action:'add',kind:'fact',topic:'summary',source:'pi',
    text:'v1 shared example',evidence:['v1']},{confirmed:true});
  const m=await using.r.submit({target:'agy',prompt:'prepared',handoff:true,phase:'handoff'});
  const record=n=>JSON.stringify({project:'site',conversation_id:'thread',status:'SUCCESS',response:'retained answer',
    model:hand.model,localId:m.id,usage:{total_tokens:n}});
  assert.equal(using.r.manual(m.id,record(12)).state,'returned');
  const legacyProject='legacy-scope',prior=using.runtime({project:legacyProject,routes:[codex]}).c;
  const product=require('./pi-lead-samples.cjs').sample('currency').fields.artifact;
  const original=require('./pi-lead-matrix.json').cases.find(x=>x.scenario==='currency').input;
  const hold='只讨论可行性，未经我确认不要实际改文件。';
  using.memory.run(legacyProject,{action:'add',kind:'fact',topic:'currency',source:'pi',
    text:'approved currency example',visibility:['codex'],evidence:['v1']},{confirmed:true});
  for(const prompt of [hold,original]){
    const j=prior.reserve({target:'codex',prompt});
    assert.ok(!('discussion' in j)&&j.prompt.includes('approved currency example'));
    assert.ok(prior.claim(j.id)&&prior.permit(j.id));
    prior.receive(j.id,{state:'returned',output:product});
  }
  // RC2 saved its acceptance on the root. An unaccepted twin has the
  // same content and staged bytes but must not inherit that decision.
  const archived=[];
  for(const accept of [true,false]){
    const j=prior.reserve({target:'codex',prompt:original,required:['run']});
    assert.ok(prior.claim(j.id)&&prior.permit(j.id));
    const item=prior.receive(j.id,{state:'returned',output:product});
    const saved=prior.stage(j.id,item);
    assert.equal(JSON.parse(fs.readFileSync(saved.file,'utf8')).currency,'GBP');
    if(accept)assert.ok(prior.review(j.id,{...item,tests:{run:'pass'}}).accepted);
    assert.ok(!prior.job(j.id).accepted);archived.push(item);
  }
  const pending=a.reserve(tuple);assert.ok(a.claim(pending.id)&&a.permit(pending.id));
  a.receive(pending.id,{state:'unknown',reason:'interrupted'});
  a.control('claude','take');a.pause(true);
  await checkHost(legacy,old,'seed',true,false,12);
  const initial=sha(path.join(old,'room.sqlite'));
  const upgraded=path.join(base,'upgrade'),rollback=path.join(base,'rollback');
  snapshot(old,upgraded);
  const b=open(current,upgraded),c=b.r.c;
  assert.throws(()=>c.reserve(tuple),/paused|pending/);
  const file=path.resolve(__dirname,'pi-lead-accept.cjs');
  const prev=b.runtime({project:legacyProject,routes:[],suite:{file,sha256:sha(file),profile:'currency'}});
  const local=s=>b.command(prev,s,async()=>true);
  await assert.rejects(local('verify 1'),/original request/);
  await assert.rejects(local('verify 1 '+original),/original request/);
  await assert.rejects(local('verify 1 '+hold),/discussion/);
  assert.ok(!prev.c.job('1').staged);
  assert.equal(JSON.parse(await local('verify 2 '+original)).state,'verified');
  assert.ok(JSON.parse(await local('review 2')).accepted);
  assert.ok(!JSON.stringify(prev.c.job('2')).includes(original));
  const [approved,twin]=archived;
  for(const action of ['show ','check ','ask 继续 #']){
    const history=await local(action+approved.number);
    assert.match(history,/曾验收.*未按当前口径验证/);assert.doesNotMatch(history,/验收前用|未验收/);
    assert.match(await local(action+twin.number),/未验收/);
  }
  assert.throws(()=>prev.c.candidate(approved.id));
  await assert.rejects(local('verify '+approved.number+' '+original));
  assert.equal(JSON.parse(await local('verify '+twin.number+' '+original)).state,'verified');
  trace('legacy-scope',{historicalViews:3,acceptedLegacyNotReopened:true,openTwinVerified:true,
    discussionStaged:false,changedOriginalRejected:true,approvedWork:true,
    reviewedContext:true,originalStored:false,redispatches:0});
  const other=()=>b.runtime({...models,project:'other'}).c;
  assert.throws(()=>other().control('agy','take'));
  await checkHost(current,upgraded,'upgrade',true,false,12);
  // Fail the second half of the first legacy -> versioned binding write.
  b.tx((get,put,del,db)=>db.exec("CREATE TRIGGER interrupt BEFORE INSERT ON records WHEN NEW.k GLOB 'pi:native-version:*' BEGIN SELECT RAISE(ABORT,'test interruption'); END"));
  assert.throws(()=>c.transfer('manual','other',0,true),/test interruption/);
  b.tx((get,put,del,db)=>db.exec('DROP TRIGGER interrupt'));
  assert.throws(()=>other().control('agy','take'));
  c.checkBinding(m.id);
  assert.equal(c.job(pending.id).state,'unknown');
  trace('atomic-interruption',{rolledBack:true,oldOwner:true,secondOwner:false});
  b.r.manual(m.id,record(80));assert.ok(c.job(m.id).countDispute);assert.ok(c.status().paused);
  assert.equal(b.u.query({project,scope:'project'}).metrics.total.full,'UNKNOWN');
  // Rollback is a new directory and pre-upgrade snapshot. Preserve disputed
  // receipts in the upgraded directory and never enable legacy dispatch.
  snapshot(old,rollback);
  assert.equal(sha(path.join(rollback,'room.sqlite')),initial);
  await checkHost(legacy,rollback,'rollback-snapshot',true,false,12);
  assert.ok(c.job(m.id).countDispute);
  const d=open(fresh,upgraded),r=d.r;
  const later=d.runtime({project:legacyProject,routes:[]});
  assert.match(await d.command(later,'show '+approved.number),/曾验收.*未按当前口径验证/);
  assert.ok(!later.c.job(approved.id).verification);
  assert.ok(r.c.status().paused&&r.c.job(m.id).countDispute);
  assert.equal(r.c.job(pending.id).state,'unknown');
  assert.equal(r.c.control('claude','release',1).manual,false);
  await d.command(r,'counts '+JSON.stringify({id:m.id,tokens:{total_tokens:9},revision:1}),async()=>true);
  assert.ok(!r.c.job(m.id).countDispute);
  r.c.reconcile(pending.id,{state:'returned',output:'collected',confirmed:true,evidence:'rechecked'});
  await d.command(r,'counts '+JSON.stringify({id:pending.id,tokens:{total_tokens:7},revision:1}),async()=>true);
  r.c.control('claude','take');
  assert.equal(r.c.status().pending.length,0);
  await checkHost(fresh,upgraded,'reinstall',true,true,16);
  const t=r.c.transfer('manual','other',0,true);
  const next=d.runtime({...models,project:'other'}).c;
  assert.equal(next.transfer('manual',undefined,t.bindingVersion,true).bindingVersion,2);
  assert.throws(()=>r.c.checkBinding(m.id));assert.equal(r.c.job(m.id).state,'stale');
  assert.equal(d.u.query({project,scope:'project'}).metrics.total.full,16);
  const v=open(fresh,rollback);
  assert.equal(v.r.c.job(pending.id).state,'unknown');v.r.c.checkBinding(m.id);
  await checkHost(fresh,rollback,'reopen-rollback',true,false,12);
  assert.equal(sha(path.join(old,'room.sqlite')),initial);
  trace('preserved',{snapshotUnchanged:true,distinctFreshInstall:fresh!==current,
    baseline:control(legacy),candidate:control(current),ledgerAfterReinstall:16,rollback:12,transferred:true});
}
run().catch(e=>{console.error(e);process.exitCode=1});
