#!/usr/bin/env node
'use strict';
// End-to-end Windows process check. Use a newly compiled, network-free
// executable at every provider path. Do not inherit a signed-in user home.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const root=path.resolve(__dirname,'..');
async function run(){
  assert.equal(process.platform,'win32','requires Windows and the .NET Framework C# compiler');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pi-fixture-'));
  const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  const exe=path.join(dir,'offline.exe');
  const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot,Path:path.join(process.env.SystemRoot,'System32'),
    USERPROFILE:dir,HOME:dir,APPDATA:dir,LOCALAPPDATA:dir,TEMP:dir,TMP:dir,TMPDIR:dir,PI_OFFLINE:'1'};
  const opts={env,cwd:dir,encoding:'utf8',timeout:20000,windowsHide:true};
  const compile=spawnSync(compiler,['/nologo','/target:exe','/out:'+exe,path.join(root,'tests/fixtures/pi-offline-client.cs')],opts);
  assert.equal(compile.status,0,'install the local .NET Framework compiler for this optional test');
  assert.ok(fs.statSync(exe).isFile());
  const config=path.join(dir,'fixture.json'),local=path.join(dir,'paths.json');
  Object.assign(env,{SUMMON_ROOM_HOME:dir,SUMMON_PI_CONFIG:config,PI_FIXTURE_PRIVATE:'not-for-provider',
    CODEX_CLI:exe,CODEX_HOME:dir,SUMMON_LOCAL_CONFIG:local,SUMMON_PI_OPENCODE:exe,
    SUMMON_PI_ENABLE:'synthetic-codex,synthetic-claude,synthetic-ds',SUMMON_PI_SUBSCRIPTION:'no-overage',
    SUMMON_PI_CLAUDE:'credits-and-recharge-off',SUMMON_PI_GO:'balance-off'});
  fs.writeFileSync(local,JSON.stringify({claude:{executable:exe,config_dir:dir}}));
  const route=(target,model,remote)=>({id:'synthetic-'+target,target,model,effort:'medium',location:'cloud',
    online:true,readOnlyVerified:true,authorized:true,billing:'subscription',tools:['text'],
    remote:{verified:true,effort:'medium',model,...remote}});
  const expiresAt=Date.now()+120000;
  fs.writeFileSync(config,JSON.stringify({project:'synthetic',routes:[
    route('codex','test',{environment:'fixture',branch:'test'}),
    route('claude','opus',{session:'session_abcdefghijklmnop'}),
    {...route('ds','opencode-go/deepseek-v4.1-flash'),location:'local',pool:'go',remote:undefined,
      effort:'default',expiresAt,pinnedOnly:true}
  ]}));
  function cli(...args){
    const p=spawnSync(process.execPath,[path.join(root,'src/pi/cli.cjs'),...args],opts);
    assert.equal(p.status,0,p.stderr);return p.stdout;
  }
  // Observe all three real worker processes before any fixture can
  // complete. No timing estimate or scheduling order proves overlap.
  fs.writeFileSync(path.join(dir,'hold'),'offline');
  const jobs=JSON.parse(cli('work','codex,claude,ds','SYNTHETIC\n核对'));
  assert.equal(jobs.length,3);assert.equal(new Set(jobs.map(j=>j.task)).size,1);
  try{
    const arrived=()=>fs.readdirSync(dir).filter(f=>f.endsWith('.event')&&/^(?:codex|claude|ds)-/.test(f));
    // A cold first event can take over 42s on Windows. As in pi-lead,
    // bound startup separately from overlap. The first client still
    // waits at most 35s for release, and all three must be in flight.
    // Reserve the original 25s for all arrivals within the route TTL.
    const start=performance.now(),spread=25000;
    const startup=Math.max(0,expiresAt-Date.now()-spread);
    while(!arrived().length&&performance.now()-start<startup)await delay(50);
    assert.ok(arrived().length,'no offline client started');
    const first=performance.now();
    while(arrived().length<3&&performance.now()-first<spread)await delay(50);
    console.log('Observed ms before first client / remaining arrivals:',Math.round(first-start),Math.round(performance.now()-first));
    assert.deepEqual(arrived().map(f=>f.split('-')[0]).sort(),['claude','codex','ds']);
    const running=JSON.parse(cli('usage','task',jobs[0].task,'--json'));
    assert.equal(running.calls,0);assert.equal(running.inFlight,3);
    console.log('PASS overlap: 3 offline clients entered before release, 3 in flight, 0 completed');
  }finally{fs.writeFileSync(path.join(dir,'release'),'done')}
  for(const [i,who] of ['codex','claude','ds'].entries()){
    const j=jobs[i];assert.equal(j.target,who);assert.ok(j.id);
    let text;
    for(let n=0;n<80;n++){
      text=cli('show',j.id);
      if(!/ · (running|reserved) · /.test(text))break;
      await delay(75);
    }
    if(who==='ds'){
      assert.match(text,/ds · returned/);assert.match(text,/DS_OK_42/);
      assert.match(text,/实际 opencode-go\/deepseek-v4\.1-flash/);
    }else assert.match(text,/ · waiting · /);
  }
  const check=cli('check',jobs[0].id);
  assert.match(check,/codex_diff_only/);assert.match(check,/task_123456789abcdef/);
  assert.doesNotMatch(check,/SYNTHETIC_DIFF/);
  assert.match(cli('check',jobs[1].id),/manual_observation_required/);
  const report=JSON.parse(cli('usage','task',jobs[0].task,'--json'));
  assert.equal(report.calls,1);assert.equal(report.inFlight,2);
  assert.equal(report.metrics.total.full,25);assert.equal(report.metrics.input.full,15);
  assert.equal(report.metrics.output.full,10);
  const calls=fs.readdirSync(dir).filter(s=>s.endsWith('.event')).map(s=>s.split('-')[0]).sort();
  assert.deepEqual(calls,['auth','catalog','claude','codex','diff','ds','login','login','metadata','status','version']);
  console.log('PASS Windows synthetic subprocesses: 3 distinct workers, 2 waiting, 1 returned, 25 tokens, 1 original status + diff, no redispatch, provider calls 0');
}
run().catch(e=>{console.error(e);process.exitCode=1});
