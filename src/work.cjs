'use strict';
// Cooperative control of explicitly related work. No scheduling, process search
// or PID kills: only the process that owns the child may signal it.
const {hash, check, tx} = require('./store.cjs');
const key = id => 'work:' + hash(id);
const original=id=>({key:key(id),epoch:0});
const read = (get, k) => get(k) || {owner:'lead', epoch:0, active:{}};
const members = w => Object.values(w.active);
function control({id,action='status',expected,authorized,verified_idle}) {
  check(typeof id==='string' && id.trim(), 'missing work id');
  return tx((get,put)=>{
    const k=key(id), w=read(get,k);
    if(action!=='status'){
      check(authorized===true && expected===w.epoch,'authorization or work version mismatch');
      if(action==='takeover') {
        check(w.owner==='lead','already held');
        w.owner='user';
      } else if(action==='handback'){
        check(w.owner==='user','not held');
        check(!members(w).length || verified_idle===true,'verify remaining work before handback');
        if(members(w).length) {
          // Only after explicit external inspection, e.g. following a crash.
          w.reconciled=w.epoch;
          w.active={};
        }
        w.owner='lead';
      } else check(action==='revise' && w.owner==='lead','invalid transition');
      w.epoch++;
      put(k,w);
    }
    const active=members(w);
    return {id, owner:w.owner, epoch:w.epoch, pending:active.length,
      running:active.filter(a=>a.epoch===w.epoch && !a.uncertain).length,
      stopping:active.filter(a=>a.epoch!==w.epoch && !a.uncertain).length,
      unconfirmed:active.filter(a=>a.uncertain).length,
      ...(w.reconciled!==undefined?{reconciled_at:w.reconciled}:{}),
      ...(w.last?{last:w.last}:{}),
      ...(w.owner==='lead' && active.every(a=>a.epoch===w.epoch && !a.uncertain)
          ?{work:{id,epoch:w.epoch}}:{})};
  });
}
function bind(get,q) {
  const {id,epoch}=q.work===undefined?{id:q.id,epoch:0}:q.work;
  check(typeof id==='string' && id.trim() && Number.isSafeInteger(epoch) && epoch>=0, 'invalid work reference');
  const ref={key:key(id),epoch};
  check(current(get,ref),'work taken over or superseded');
  return ref;
}
function current(get,ref){
  if(!ref)return true;
  const w=read(get,ref.key);
  return w.owner==='lead' && w.epoch===ref.epoch;
}
function begin(get,put,ref,id){
  if(!ref)return;
  const w=read(get,ref.key);
  check(w.owner==='lead' && w.epoch===ref.epoch,'work taken over or superseded');
  check(members(w).every(a=>a.epoch===w.epoch && !a.uncertain),'previous execution not settled');
  w.active[hash(id)]={epoch:ref.epoch};
  put(ref.key,w);
}
function end(get,put,ref,id,state,local){
  if(!ref)return;
  const w=read(get,ref.key), k=hash(id);
  if(!w.active[k] || w.active[k].epoch!==ref.epoch)return;
  if(state==='unknown')w.active[k].uncertain=true;
  else delete w.active[k];
  w.last={epoch:ref.epoch,state,at:new Date().toISOString(),
    ...(state==='stopped'?{local:local??'cli_closed',remote:'unknown'}:{})};
  put(ref.key,w);
}

// One lightweight read while a child exists. A revoked scope cannot issue any
// further controlled operations even before its owner observes cancellation.
async function watch(signal, allowed, run){
  const controller=new AbortController();
  const abort=()=>controller.abort();
  const poll=()=>{
    try{if(!allowed())abort();}catch{abort();}
  };
  if(signal?.aborted)abort();
  signal?.addEventListener('abort',abort,{once:true});
  const timer=setInterval(poll,600);
  timer.unref();
  try{
    poll();
    if(controller.signal.aborted)return {state:'stopped',local:'not_started'};
    return await run(controller.signal);
  }finally{
    clearInterval(timer);
    signal?.removeEventListener('abort',abort);
  }
}
module.exports={control,original,bind,current,begin,end,watch};
if(require.main===module){
  try{console.log(JSON.stringify(control(JSON.parse(require('node:fs').readFileSync(0,'utf8').replace(/^\uFEFF/,'')))));}
  catch(e){console.error(e.message);process.exitCode=1;}
}
