'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-readiness-'));
const cfg=path.join(home,'cfg.json'),db=path.join(home,'room.sqlite');
const root=path.resolve(__dirname,'..');
const installed=fs.existsSync(path.join(root,'pi-host/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js'));
const project='diagnostic-only';
const route={id:'remote',target:'agy',location:'cloud',manual:true,model:'gemini-4-neon-low',effort:'low',
  authorized:true,readOnlyVerified:true,online:true,billing:'subscription',tools:['text'],
  remote:{verified:true,project:'PRIVATE_project',conversation:'PRIVATE_conversation'}};
const enabled={SUMMON_PI_ENABLE:'remote',SUMMON_PI_SUBSCRIPTION:'no-overage'};
const env={...process.env,SUMMON_PI_CONFIG:cfg,SUMMON_PI_ENABLE:'',SUMMON_PI_SUBSCRIPTION:'',
  SUMMON_PI_GO:'',SUMMON_PI_CLAUDE:'',HOME:home,USERPROFILE:home};
function run(data,extra={},args=[]){
  fs.writeFileSync(cfg,JSON.stringify(data));
  const p=spawnSync(process.execPath,[path.join(root,'scripts/pi-doctor.cjs'),'--json',...args],
    {cwd:home,env:{...env,...extra},encoding:'utf8',timeout:10000});
  // Node 22 emits this runtime banner when loading node:sqlite. Keep all
  // application diagnostics, paths and unexpected warnings out of the CLI.
  const sqlite=/^\(node:\d+\) ExperimentalWarning: SQLite is an experimental feature and might change at any time\r?\n\(Use `node(?:\.exe)? --trace-warnings \.\.\.` to show where the warning was created\)\r?\n$/;
  assert.equal(p.stderr.replace(sqlite,''),'');
  assert.doesNotMatch(p.stdout+p.stderr,/PRIVATE_|diagnostic-only|[a-z]:\\/i);
  return {code:p.status,...JSON.parse(p.stdout)};
}
test('read-only readiness never initiates a turn, enrolls a snapshot, or opens a host',()=>{
  const closed=run({project,routes:[route]});
  assert.notEqual(closed.code,0);assert.equal(closed.routes[0].reason,'not_enabled');
  assert.equal(closed.externalCalls,0);assert.equal(closed.liveAcceptance,'NOT_RUN');
  const m=run({project,routes:[route]},enabled);
  assert.equal(m.routes[0].mode,'manual');assert.equal(m.code===0,installed);
  const d=run({},enabled,['--demo']);assert.equal(d.demo,true);assert.equal(d.code===0,installed);
  assert.ok(!fs.existsSync(db));assert.ok(!fs.existsSync(path.join(home,'.summon')));
  assert.notEqual(run({project,budget:0,routes:[route]},enabled).code,0);
  assert.notEqual(run({project,routes:[route]},enabled,['--require','other']).code,0);
});
test('missing OpenCode client is offline for the actual config reader and doctor, without executing a shim',()=>{
  const model='opencode-go/deepseek-v4.1-flash';
  const ds={...route,id:'ds',target:'ds',location:'local',pool:'go',manual:false,remote:undefined,
    effort:'default',model,pinnedOnly:true,expiresAt:Date.now()+60000};
  const vars={...enabled,SUMMON_PI_ENABLE:'ds',SUMMON_PI_GO:'balance-off',
    SUMMON_PI_OPENCODE:path.join(home,'PRIVATE_missing.exe')};
  const data={project,routes:[ds]},r=run(data,vars);
  assert.notEqual(r.code,0);assert.equal(r.routes[0].reason,'client_missing');
  const script="process.stdout.write(String(require('./src/pi/config.cjs').readConfig().routes[0].online))";
  const x=spawnSync(process.execPath,['-e',script],{cwd:root,env:{...env,...vars},encoding:'utf8'});
  assert.equal(x.stdout,'false');
});
test('doctor reads pause and held slots but cannot change SQLite, even when a quota is configured',()=>{
  const {controller}=require('../src/pi/control.cjs');
  const c=controller({project,routes:[route]});c.pause(true);
  const snapshot=fs.readFileSync(db),now=Date.now()-10;
  const r=run({project,routes:[{...route,quota:{limit:1,remaining:1,source:'sample',observedAt:now,resetAt:now+60000}}]},enabled);
  assert.notEqual(r.code,0);assert.ok(r.blockers.includes('paused'));assert.ok(c.preferences().paused);
  assert.deepEqual(fs.readFileSync(db),snapshot);
});

function beforeAndAfter(first,second,eligible){
  for(const swap of [false,true]){
    const isolated=fs.mkdtempSync(path.join(home,'cold-'));
    const file=path.join(isolated,'room.sqlite');
    const items=[first,second].map((e,i)=>({...route,...e,id:'tier'+i,pool:'test-only',
      remote:{...route.remote,conversation:'PRIVATE_thread'+i}}));
    const data={project,routes:swap?items.reverse():items};
    const vars={...enabled,SUMMON_ROOM_HOME:isolated,SUMMON_PI_ENABLE:'tier0,tier1'};
    const inspect=()=>run(data,vars,['--require','tier1']);
    const cold=inspect();
    assert.equal(cold.externalCalls,0);assert.equal(cold.ledger,'ABSENT');
    assert.ok(!fs.existsSync(file));
    const script="const config=require('./src/pi/config.cjs').readConfig();"+
      "const c=require('./src/pi/control.cjs').controller(config);"+
      "const preview=c.status({readOnly:true});"+
      "require('node:assert/strict').ok(!require('node:fs').existsSync(require('node:path').join(process.env.SUMMON_ROOM_HOME,'room.sqlite')));"+
      "const settled=c.status();require('node:assert/strict').deepEqual(preview.routes,settled.routes);"+
      "console.log(JSON.stringify(settled.routes.find(r=>r.id==='tier1').state))";
    // Assert the expected result before opening the controller.
    assert.equal(cold.routes[Number(!swap)].reason==='eligible',eligible,cold.routes[Number(!swap)].reason);
    const actual=spawnSync(process.execPath,['-e',script],{cwd:root,env:{...env,...vars},encoding:'utf8',windowsHide:true,timeout:10000});
    assert.equal(actual.status,0,actual.stderr);
    assert.equal(JSON.parse(actual.stdout)==='idle',eligible);
    const bytes=fs.readFileSync(file),warm=inspect();
    assert.equal(warm.ledger,'READ_ONLY');assert.deepEqual(warm.routes,cold.routes);
    assert.deepEqual(warm.blockers,cold.blockers);assert.equal(warm.code,cold.code);
    assert.equal(warm.code===0,eligible&&installed);
    assert.deepEqual(fs.readFileSync(file),bytes);
  }
}
test('cold doctor honors a newer subscription after a shared deadline in either order without creating SQLite',()=>{
  const t=Date.now();
  beforeAndAfter({subscriptionObservedAt:t-30000,expiresAt:t-20000},{subscriptionObservedAt:t-1000,expiresAt:t+600000},true);
});
test('cold doctor honors an invalid same-pool counter when another route provides plausible capacity',()=>{
  const t=Date.now(),q=(count,age)=>({quota:{observedAt:t-age,remaining:count,limit:7,resetAt:t+600000,source:'test'}});
  beforeAndAfter(q(8,30000),q(6,1000),false);
});
test('cold doctor preserves shared ties and never presents an invalid or incomplete ledger as empty',()=>{
  const t=Date.now(),q=remaining=>({quota:{observedAt:t-1000,remaining,limit:7,resetAt:t+600000,source:'test'}});
  beforeAndAfter(q(0),q(6),false);
  for(const body of ['','invalid synthetic ledger']){
    const dir=fs.mkdtempSync(path.join(home,'broken-')),file=path.join(dir,'room.sqlite');
    fs.writeFileSync(file,body);
    const r=run({project,routes:[route]},{...enabled,SUMMON_ROOM_HOME:dir});
    assert.equal(r.code,2);assert.notEqual(r.ledger,'ABSENT');assert.equal(r.routes.length,0);
    assert.ok(r.blockers.includes('check_arguments_configuration_or_ledger'));
    assert.equal(fs.readFileSync(file,'utf8'),body);
  }
});
