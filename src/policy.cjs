'use strict';
const {tx,hash,check,root}=require('./store.cjs');
const {assess,normalize,limits}=require('./capacity.cjs');
const fs=require('node:fs'),path=require('node:path');
const reasons=['local_files','local_runtime','hardware','local_session','offline_only'];
function allocation(q){
  if(q.allocation===undefined)return undefined;
  const value=normalize(q.target,q.allocation);
  return Object.keys(value).length?value:undefined;
}
const isCapacity=e=>/^(invalid_allocation|claude_(?:goal_|team_)?limit|agy_(?:goal_|swarm_)?limit)$/.test(e?.message);
function local(q){
  if(q.lookup_only===true)return null;
  const error=q.remote || !reasons.includes(q.local_reason)?'cloud_required':
    q.no_extra_cost_confirmed!==true || (q.target==='claude' && q.credits_off_confirmed!==true)?'billing_unverified':null;
  if(error)return {state:'blocked',error,local:'not_started',next:'dispatch',target:q.target};
  try{allocation(q)}catch{return {state:'blocked',error:'invalid_allocation',local:'not_started',target:q.target}}
  return null;
}
// One slot per actual dispatch. The monitor is a projection, never a second slot.
// Read in the caller's transaction so local reservations and cloud launches serialize.
function occupancy(db,target,requested){
  const rows=[];
  if(fs.existsSync(root))for(const name of fs.readdirSync(root)){
    const m=/^once-(claude|agy)-([01])([01])-([a-f0-9]{64})[.]slot$/.exec(name);
    if(m&&m[1]===target)rows.push({target,allocation:{
      goal:m[2]==='1',team:m[3]==='1'?(target==='claude'?'agent_teams':'swarm'):undefined
    }});
  }
  if(!db)return assess(rows,target,requested);
  const find=db.prepare('SELECT v FROM records WHERE k=?');
  const iter=db.prepare("SELECT k,v FROM records WHERE (k GLOB ? OR k GLOB ?) AND coalesce(json_extract(v,'$.closed'),0)=0");
  const remote=target==='claude'?'cloud':'dispatch';
  for(const {k,v} of iter.iterate(remote+':*',target+'-local:*')){
    const local=k.startsWith(target+'-local:');
    const r=JSON.parse(v);
    if(!local && remote==='dispatch' && r.target!==target)continue;
    const key=r.id && 'telemetry:'+(local?'monitor':remote)+':'+hash(r.id);
    const profile=key?JSON.parse(find.get(key)?.v||'null'):undefined;
    rows.push({target,allocation:r.allocation,profile:{goal:profile?.heldGoal??profile?.goal,team:profile?.heldTeam??profile?.team},closed:r.closed});
  }
  return assess(rows,target,requested);
}
function capacity(db,target='claude',requested){
  const result=occupancy(db,target,requested);
  check(result.ok,result.error);
  return result;
}
function plan(q){
  if(!Object.hasOwn(limits,q.target))return;
  if(!fs.existsSync(path.join(root,'room.sqlite')))return occupancy(null,q.target,q.allocation);
  return tx((get,put,del,db)=>occupancy(db,q.target,q.allocation),true);
}
// A new root can start with a DB-free disposable and a first DB writer
// racing one another. Serialize that transition before publishing any slot.
// Once the ledger exists its BEGIN IMMEDIATE is the only lock required.
function admit(target,fn){
  if(!Object.hasOwn(limits,target))return fn();
  const mutex=path.join(root,'once-'+target+'.lock');
  if(fs.existsSync(path.join(root,'room.sqlite'))&&!fs.existsSync(mutex))return fn();
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const delay=new Int32Array(new SharedArrayBuffer(4));
  const end=performance.now()+5000;
  for(;;){
    try{fs.mkdirSync(mutex);break}
    catch(e){
      if(e.code!=='EEXIST')throw e;
      check(performance.now()<end,'reservation_busy');
      Atomics.wait(delay,0,0,10);
    }
  }
  try{return fn()}finally{fs.rmdirSync(mutex)}
}
async function limited(q,run){
  if(!Object.hasOwn(limits,q.target))return run();
  const nonce=hash(require('node:crypto').randomUUID());
  const requested=allocation(q);
  const release=admit(q.target,()=>{
    if(q.id===undefined&&q.disposable===true&&!fs.existsSync(path.join(root,'room.sqlite'))){
      capacity(null,q.target,requested);
      const name='once-'+q.target+'-'+(requested?.goal?1:0)+(requested?.team?1:0)+'-'+nonce+'.slot';
      const file=path.join(root,name);
      fs.writeFileSync(file,'',{flag:'wx',mode:0o600});
      return ()=>fs.unlinkSync(file);
    }
    const k=q.target+'-local:'+nonce;
    tx((get,put,del,db)=>{
      capacity(db,q.target,requested);
      put(k,{pid:process.pid,id:q.id,target:q.target,allocation:requested});
    });
    return ()=>tx((get,put,del)=>del(k));
  });
  try{return await run()}finally{release()}
}
module.exports={admit,local,capacity,limited,reasons,allocation,isCapacity,occupancy,plan};
