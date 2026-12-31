'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const {spawn}=require('node:child_process'),{setTimeout:delay}=require('node:timers/promises');
const guard=require('../src/pi/night-guard.cjs');
test('guard never passes arbitrary secrets, preload hooks or profile text on the command line',()=>{
  const saved=[process.env.TEST_OAUTH_TOKEN,process.env.NODE_OPTIONS];
  try{
    process.env.TEST_OAUTH_TOKEN='must-not-leave-owner';
    process.env.NODE_OPTIONS='--no-warnings';
    assert.equal(guard.environment().TEST_OAUTH_TOKEN,undefined);
    assert.equal(guard.environment().NODE_OPTIONS,undefined);
  }finally{
    for(const [i,k] of ['TEST_OAUTH_TOKEN','NODE_OPTIONS'].entries()){
      if(saved[i]===undefined)delete process.env[k];else process.env[k]=saved[i];
    }
  }
});
async function exercise(t,mode,event){
  const base=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'night-guard-')));
  const ledger=path.join(base,'ledger'),config=path.join(base,'config.json');
  fs.writeFileSync(config,JSON.stringify({project:'test-night-guard',demo:true}));
  const env={...require('../src/summon.cjs').systemEnv(),HOME:base,USERPROFILE:base,SUMMON_ROOM_HOME:ledger,
    SUMMON_PI_CONFIG:config,SUMMON_DESKTOP_BIN:process.execPath,SUMMON_DESKTOP_OFFLINE:'1'};
  const child=spawn(process.execPath,[path.join(__dirname,'fixtures/night-owner.cjs'),mode],
    {stdio:['ignore','ignore','pipe'],windowsHide:true,shell:false,env});
  let errors='';child.stderr.on('data',b=>errors+=b);
  const code=await new Promise((ok,bad)=>{child.once('error',bad);child.once('exit',ok)});
  const dir=path.join(ledger,'night-logs');
  const journal=()=>fs.existsSync(dir)?fs.readdirSync(dir).map(f=>fs.readFileSync(path.join(dir,f),'utf8')).join(''):'';
  assert.equal(code,['clean','cycles'].includes(mode)?0:47,errors+' '+journal());
  for(let i=0;i<160&&!journal().includes('"'+event+'"');i++)await delay(100);
  const log=journal();
  if(mode==='cycles'){
    assert.equal(log.match(/"observing"/g)?.length,4);
    assert.equal(log.match(/"settled"/g)?.length,4);
  }
  assert.match(log,new RegExp('"'+event+'"'),log);
  assert.doesNotMatch(log,/secret-fixture-prompt|safe test ending|must-not-leave-owner|[A-Z]:\\/);
  const files=path.join(base,'.summon','desk-handoffs');
  if(mode==='hosted'){
    const events=log.trim().split('\n').map(row=>JSON.parse(row));
    assert.equal(events.filter(x=>x.code==='recovered').length,1,log);
    assert.equal(events.filter(x=>x.code==='observing'&&x.depth===1).length,1,log);
    const local=path.join(ledger,'watch-host');
    const files=fs.readdirSync(local,{recursive:true}).filter(n=>n.endsWith('.json'));
    assert.equal(files.length,2);
    const data=files.map(name=>JSON.parse(fs.readFileSync(path.join(local,name),'utf8')));
    assert.deepEqual(data[0],data[1]);
    assert.equal(data[0].status,'partial');
    assert.equal(data[0].items[0].state,'unknown');
    assert.deepEqual(data[0].calls,[{number:1,item:'pending',state:'spent'}]);
    assert.equal(fs.existsSync(path.join(ledger,'watch11')),false);
    await delay(350);
  }else if(mode==='crash'){
    for(let i=0;i<60&&!fs.existsSync(files);i++)await delay(100);
    assert.equal(fs.readdirSync(files).filter(f=>f.endsWith('.md')).length,1);
    assert.match(fs.readFileSync(path.join(files,fs.readdirSync(files)[0]),'utf8'),/safe test ending/);
    assert.equal(log.match(/"recovered"/g).length,1);
    // The headless core releases its singleton after publishing the file.
    await delay(3400);
  }else{
    assert.doesNotMatch(log,/"recovered"/);
    assert.equal(fs.existsSync(files),false);
  }
  t.diagnostic(mode+' '+log.trim().split('\n').map(line=>JSON.parse(line).code).join(' -> '));
  fs.rmSync(base,{recursive:true,force:true,maxRetries:10,retryDelay:100});
}
for(const [mode,event] of [['crash','recovered'],['clean','owner-closed'],['stop','settled'],['changed','recovery-withheld'],['exhausted','recovery-withheld'],['hosted','settled']]){
  test('independent child follows real owner exit / '+mode,{timeout:35000},t=>exercise(t,mode,event));
}
test('a long-lived desktop guards every later approved shift after a clean end',{timeout:35000},t=>exercise(t,'cycles','settled'));
