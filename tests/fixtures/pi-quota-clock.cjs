'use strict';
// Callers set SUMMON_ROOM_HOME before loading the SQLite store.
// Child probes share the caller's ledger and explicit synthetic clock.
const assert=require('node:assert/strict');
const cp=require('node:child_process'),{promisify}=require('node:util');
const {controller}=require('../../src/pi/control.cjs');
const base={id:'cloud',target:'codex',model:'sample',effort:'low',location:'cloud',
  authorized:true,billing:'subscription',online:true,tools:['text']};
const now=Date.UTC(2026,5,5),req={prompt:'offline'};
const make=(pool,extra={},project=pool)=>controller({project,routes:[{...base,id:'cloud-'+pool,pool,...extra}]});
const read=c=>c.status().routes[0];
const subscription=(until,at)=>({expiresAt:now+until,...(at===undefined?{}:{subscriptionObservedAt:now+at})});
const cap=(at,n=1)=>({quota:{source:'fixture',observedAt:at===undefined?undefined:now+at,
  remaining:n,limit:3,resetAt:now+200000,maxAgeMs:5000}});
function clock(t){
  let ms=now;
  t.mock.method(Date,'now',()=>ms);
  return offset=>{ms=now+offset};
}
function roundTrip(c){
  const j=c.reserve(req);assert.ok(c.claim(j.id));assert.ok(c.permit(j.id));
  assert.equal(c.receive(j.id,{state:'returned',output:'ok'}).state,'returned');
}
const file=require.resolve('../../src/pi/control.cjs');
const worker=`const {controller}=require(process.argv[1]);
 const [route,stamp]=JSON.parse(process.argv[2]); Date.now=()=>stamp;
 const c=controller({project:'child',routes:[route]});console.log(JSON.stringify(c.status().routes[0]))`;
const restart=async(pool,extra,at=0)=>{
  const {stdout}=await promisify(cp.execFile)(process.execPath,['-e',worker,file,JSON.stringify([{...base,id:'cloud-'+pool,pool,...extra},now+at])],
    {timeout:30000,windowsHide:true});
  return JSON.parse(stdout);
};
module.exports={controller,base,now,req,make,read,subscription,cap,clock,roundTrip,file,worker,restart};
