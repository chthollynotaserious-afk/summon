'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-launch-'));
const config=path.join(dir,'PRIVATE_config.json'),home=path.join(dir,'rooms');
const root=path.resolve(__dirname,'..');
const script=path.join(root,'scripts/pi-start.cjs');
const fixture=path.join(dir,'check.cjs');
// The synthetic config cannot contact any service. Stub host start as an
// additional guard, and to exercise the launcher without a Pi installation.
fs.writeFileSync(config,JSON.stringify({project:'private',routes:[]}));
fs.writeFileSync(fixture,String.raw`
  const cp=require('node:child_process'),fs=require('node:fs');
  const exists=fs.existsSync;
  fs.existsSync=p=>String(p).endsWith('cli.js')||exists(p);
  cp.spawnSync=(cmd,args,opts)=>{
    if(opts.env.SUMMON_PI_ENABLE==='PRIVATE_MARKER'){
      if(opts.env.SUMMON_PI_CONTEXT!=='context-test'||opts.env.SUMMON_PI_LEVELS!=='{}'||opts.env.SUMMON_PI_LOCAL_AGY!=='private'||opts.env.SUMMON_PI_TRIAGE!=='private')throw Error();
      console.log('started-live');
    }
    else if(opts.env.SUMMON_PI_CONTEXT||opts.env.SUMMON_PI_LEVELS||opts.env.SUMMON_PI_LOCAL_AGY||opts.env.SUMMON_PI_TRIAGE)throw Error();
    else console.log('started-demo');
    return {status:0};
  };`);
function run(...args){
  const p=spawnSync(process.execPath,['-r',fixture,script,...args],{cwd:dir,timeout:5000,encoding:'utf8',
    env:{...process.env,SUMMON_ROOM_HOME:home,SUMMON_PI_CONFIG:config,SUMMON_PI_ENABLE:'PRIVATE_MARKER',
      SUMMON_PI_CONTEXT:'context-test',SUMMON_PI_LEVELS:'{}',SUMMON_PI_LOCAL_AGY:'private',SUMMON_PI_TRIAGE:'private',
      HOME:dir,USERPROFILE:dir,PI_OFFLINE:'1'}});
  assert.doesNotMatch(p.stdout+p.stderr,/PRIVATE_|node:internal|\.cjs:\d+/);
  return p;
}
test('typos and help never start a live host, malformed configs cannot create a ledger or leak paths',()=>{
  for(const args of [['--dmeo'],['--demo','--more'],['help'],['--offline']]){
    const p=run(...args);
    assert.notEqual(p.status,0);
    assert.doesNotMatch(p.stdout,/started-/);
  }
  const help=run('--help');assert.equal(help.status,0);assert.match(help.stdout,/--demo/);
  assert.doesNotMatch(help.stdout,/started/);
  fs.writeFileSync(config,'{"private":');
  assert.notEqual(run().status,0);assert.ok(!fs.existsSync(home));
  fs.writeFileSync(config,JSON.stringify({project:'private',routes:[]}));
  assert.match(run().stdout,/started-live/);assert.match(run('--demo').stdout,/started-demo/);
});
