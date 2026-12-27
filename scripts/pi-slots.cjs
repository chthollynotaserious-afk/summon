'use strict';
// Windows only. Real Pi RPC, detached workers and one isolated fake CLI.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'pi-slot-'));
process.env.SUMMON_ROOM_HOME=home;
const {fixture,client,wire}=require('./pi-lead.cjs');
const {ask,command}=require('../src/pi/commands.cjs');
const {runtime}=require('../src/pi/runtime.cjs');
const {configure}=require('../src/pi/config.cjs');
async function main(){
  assert.equal(process.platform,'win32');
  const env=fixture(home),file=env.SUMMON_PI_CONFIG;
  const data=JSON.parse(fs.readFileSync(file,'utf8')),ds=data.routes[0];
  ds.effort='low';
  const desk={...ds,id:'desk',target:'kimi',model:'opencode-go/kimi-k3.2-flash',effort:'high'};
  data.routes.push(desk,...['A','B'].map(id=>({id,target:'codex',location:'cloud',model:'test',effort:'medium',
    tools:['text'],authorized:true,online:true,readOnlyVerified:true,billing:'subscription',
    remote:{environment:'fixture'+id,branch:'test',model:'test',effort:'medium',verified:true}})));
  env.SUMMON_PI_ENABLE='A,B,isolate,desk';env.CODEX_CLI=env.SUMMON_PI_OPENCODE;env.CODEX_HOME=home;
  assert.equal(env.CODEX_CLI,path.join(home,'offline.exe'));
  env.SUMMON_PI_LEVELS=JSON.stringify({[ds.model]:['low','high'],[desk.model]:['low','high']});
  fs.writeFileSync(file,JSON.stringify(data));
  fs.writeFileSync(path.join(home,'slot-enabled'),'1');
  Object.assign(process.env,env);
  const r=runtime({...configure(data,env),triage:true}),{c}=r,yes=async()=>true;
  async function wait(id,state){
    for(let n=0;n<400;n++){
      const j=c.job(id);if(j.state===state)return j;
      if(!['reserved','running'].includes(j.state))throw Error(j.state+' '+j.reason);
      await delay(50);
    }
    throw Error('timeout');
  }
  const pi=client(env),rows=[];
  try{
    for(const alias of ['A','B']){
      const binding=await pi.say('/summon slot set lead '+alias,/"route"/);
      assert.equal(JSON.parse(binding)[0].route,alias);
      const line='synthetic-'+alias;
      const j=JSON.parse(await pi.say('/summon run lead '+line,/"id"/));
      const rec=await wait(j.id,'waiting');
      const observed=fs.readFileSync(path.join(home,alias+'-'+rec.remoteId.slice(5)+'.received'),'utf8');
      assert.ok(observed.endsWith('\n'+line)&&observed.includes('Summon Lead'));
      assert.equal(fs.readdirSync(home).filter(x=>x.endsWith('.received')).length,rows.length+1);
      assert.match(await pi.say('/summon slot set lead '+(alias==='A'?'B':'A'),/busy ticket/),/busy ticket/);
      c.reconcile(j.id,{confirmed:true,evidence:'offline',remoteId:rec.remoteId,state:'returned',output:'receipt-'+alias});
      assert.throws(()=>c.positions('lead','-'),/busy/);
      await command(r,'close '+j.number,yes);
      rows.push({position:rec.position,route:rec.route,number:j.number,requested:rec.model,received:observed.split("\n").at(-1),output:c.job(j.id).output});
    }
    assert.equal(c.job(1).route,'A');assert.equal(c.job(1).output,'receipt-A');
    c.positions('work','isolate');c.positions('triage','desk');
    wire(home,'{"action":"dispatch"}');
    fs.renameSync(path.join(home,'lead-packet.jsonl'),path.join(home,'classification.jsonl'));
    wire(home,'done');
    const line='synthetic direct work';
    const decision=await ask(r,line,yes);assert.match(decision,/dispatch/);
    const last=await wait(4,'returned');
    assert.equal(last.route,'isolate');
    assert.equal(fs.readFileSync(path.join(home,'work-low.received'),'utf8'),line);
    assert.ok(fs.readFileSync(path.join(home,'desk-high.received'),'utf8').includes(line));
    assert.equal(fs.readdirSync(home).filter(x=>x.endsWith('.received')).length,4);
    await command(r,'close 4',yes);
    const blocked=await r.submit({position:'work',prompt:'stop-test'});
    for(let n=0;n<100&&!fs.existsSync(path.join(home,'blocking'));n++)await delay(50);
    assert.ok(fs.existsSync(path.join(home,'blocking')));
    const stop=JSON.parse(await pi.say('/summon stop 5',/"requested"/));
    assert.deepEqual(stop.requested,[5]);
    await wait(blocked.id,'unknown');
    assert.throws(()=>c.positions('work','-'),/busy/);
    assert.ok(!fs.existsSync(path.join(home,'escaped')));
    console.log(JSON.stringify({rows,received:4,stop:'local interrupted, original unresolved',triage:'high',work:'low',hostModelCalls:0,providerCalls:0}));
  }finally{await pi.stop()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
