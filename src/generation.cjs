'use strict';
// Paid generation and provider room tools are not part of this build.
// Core modules reach them only through this exact sibling file. Every entry
// point that could approve, start or retry provider work refuses here.
// Records written by an earlier build stay readable and revocable. A pending
// record keeps blocking its room and is never adopted or resubmitted.
const {check,tx}=require('./store.cjs');
const work=require('./work.cjs');
const unavailable='paid generation unavailable in this build';
const key=room=>'generation:'+room;
const now=()=>new Date().toISOString();
// No foreground room tools and no tool bridge: grants with ops are refused.
const tools=Object.freeze([]);
const bridge=null;
const toolsAllowed=()=>false;
function simulation(q){check(q.simulation===undefined,'simulation unavailable in this build');}
function operation(){check(false,'denied');}
function summary(op){
  if(!op)return undefined;
  const {operation_id,state,id,kind,model,max_credits,ceiling_credits,digest,expires,
    approved,issued,updated,revoked_at,task_id,count,result_ref_digest,error}=op;
  return {operation_id,state,id,kind,model,max_credits,ceiling_credits,digest,expires,
    approved,issued,updated,revoked_at,task_id,count,result_ref_digest,error};
}
function status(get,room){
  const op=get(key(room));
  if(op?.state==='ready'){
    if(!work.current(get,op.binding))op.state='stale';
    else if(Date.now()>=op.expires)op.state='expired';
  }
  return summary(op);
}
// Only an unused approval changes state. A handed-off record keeps its state
// and pending slot: revoking it locally proves nothing about the provider.
function revoke(get,put,room,id){
  const op=get(key(room));
  if(!op||id&&op.id!==id)return;
  if(!op.revoked_at){
    op.revoked_at=now();
    if(op.state==='ready')op.state='revoked';
    delete op.plan;
    put(key(room),op);
  }
  return summary(op);
}
function local(action,q){
  check(q.authorized===true&&['preview','approve','revoke','refresh'].includes(action));
  check(action==='revoke'||action==='refresh',unavailable);
  return tx((get,put)=>{
    const op=get(key(q.room));
    check(op&&op.revision===q.revision&&op.operation_id===q.operation_id,'wrong operation');
    // No provider query here. Unconfirmed stays unconfirmed; nothing is linked.
    if(action==='refresh')return {...status(get,q.room),refresh:'unavailable'};
    const roomKey='background:'+q.room,r=get(roomKey);
    if(r&&!op.revoked_at&&get('job:'+op.id)?.generation===op.operation_id){
      r.events.push({type:'grant_revoked',id:op.id,at:now()});
      put(roomKey,r);
    }
    return revoke(get,put,q.room);
  },action==='refresh');
}
function bind(){check(false,unavailable);}
function consume(){check(false,unavailable);}
function completed(get,room,id){
  const op=status(get,room);
  return op?.id===id&&op.state==='completed'&&!op.revoked_at&&op.count===1;
}
module.exports={tools,toolsAllowed,simulation,operation,bridge,local,bind,consume,status,completed,revoke};
