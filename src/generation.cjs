'use strict';
// One local approval, one exact Neon turn and at most one paid CLI invocation.
// preview / approve / revoke / refresh belong to the local Lead. Only a live
// grant-bound MCP worker can invoke consume(). No timer, retries or fallback.
const {randomUUID}=require('node:crypto');
const {hash,check,tx}=require('./store.cjs');
const work=require('./work.cjs'),provider=require('./updream.cjs');
const key=room=>'generation:'+room;
const terminal=state=>['failed','completed','revoked'].includes(state);
const now=()=>new Date().toISOString();
const slot=op=>'pending-node:'+hash(JSON.stringify([op.project,op.node]));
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
function fingerprint(op){
  return hash(JSON.stringify(['updream-single-v1',op.room,op.revision,op.binding.key,op.binding.epoch,
    op.id,op.neon,op.effort,provider.normalize(op.plan)]));
}
function prepare(q,r){
  check(typeof q.id==='string'&&/^[\w-]{1,80}$/.test(q.id)&&typeof q.neon==='string'&&
    /^gemini-4-neon-[a-z0-9-]+$/.test(q.neon)&&typeof q.effort==='string'&&/^[a-z]{1,12}$/.test(q.effort),'need one named Neon turn');
  const plan=provider.normalize(q.plan);
  const {project,node,model,kind,max_credits,ceiling_credits}=plan;
  const op={room:q.room,revision:r.revision,binding:r.binding,id:q.id,neon:q.neon,effort:q.effort,
    plan,project,node,kind,model,max_credits,ceiling_credits};
  op.digest=fingerprint(op);
  return op;
}
function confirm(get,put,op,a){
  check(a&&typeof a.id==='string'&&/^[a-zA-Z0-9_-]{8,100}$/.test(a.id)&&a.digest===op.digest&&
    a.authorize_charge===true&&a.public_prompt===true&&a.one_output_verified===true&&
    a.ceiling_verified===true,'explicit single charge approval required');
  const grant='charge:'+hash(a.id),prior=get(key(op.room));
  if(prior){
    check(prior.grant===grant&&prior.digest===op.digest,'room allowance already used');
    return status(get,op.room);
  }
  check(!get(grant)&&!get(slot(op))&&!get('job:'+op.id)&&!get('spent:'+hash(op.id))&&!get('text:'+hash(op.id)),'spent approval, pending node or used turn');
  const ts=Date.now();
  check(Number.isSafeInteger(a.expires)&&ts<a.expires&&a.expires-ts<=900000,'approval expiry must be within 15 minutes');
  Object.assign(op,{grant,state:'ready',operation_id:randomUUID(),approved:now(),expires:a.expires});
  put(grant,op.operation_id);
  put(key(op.room),op);
  return summary(op);
}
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
  if(action==='refresh'){
    const op=tx(get=>get(key(q.room)),true);
    check(op&&op.revision===q.revision&&q.operation_id===op.operation_id&&op.issued,'submitted operation required');
    const link=!op.task_id;
    // If the POST receipt was lost, a manually located task may only be linked
    // by an independent GET returning BOTH the exact task and idempotency key.
    if(link){
      check(op.state==='unconfirmed'&&q.verify_task_id&&q.reconcile===true,'need manually located task');
      op.task_id=q.verify_task_id;
    }else check(q.verify_task_id===undefined||op.task_id===q.verify_task_id,'unrelated task');
    if(terminal(op.state))return summary(op);
    let result;
    try{result=provider.refresh(op,link);}catch{
      if(link)delete op.task_id;
      return {...summary(op),refresh:'unconfirmed'};
    }
    return record(op,result);
  }
  return tx((get,put)=>{
    if(action==='revoke'){
      const op=get(key(q.room));
      check(op&&op.revision===q.revision&&op.operation_id===q.operation_id,'wrong operation');
      const roomKey='background:'+q.room,r=get(roomKey);
      if(r&&!op.revoked_at&&get('job:'+op.id)?.generation===op.operation_id){
        r.events.push({type:'grant_revoked',id:op.id,at:now()});
        put(roomKey,r);
      }
      return revoke(get,put,q.room);
    }
    const r=get('background:'+q.room);
    check(r&&r.revision===q.revision&&work.current(get,r.binding),'invalid work scope');
    const op=prepare(q,r);
    if(action==='preview')return {state:'preview',digest:op.digest,count:1,submitted:false,
      ceiling_credits:op.ceiling_credits,max_credits:op.max_credits};
    return confirm(get,put,op,q.approval);
  },action==='preview');
}
function bind(get,q,r){
  const op=get(key(q.room));
  check(op?.state==='ready'&&op.operation_id===q.generation&&op.revision===q.revision&&
    op.id===q.id&&q.target==='agy'&&q.model===op.neon&&q.effort===op.effort&&
    Date.now()<op.expires&&!q.include?.length&&!q.feedback?.length&&!q.reviewed&&
    op.binding.key===r.binding.key&&op.binding.epoch===r.binding.epoch&&fingerprint(op)===op.digest,'unavailable single-use approval');
}
function record(op,result){
  return tx((get,put,del)=>{
    const saved=get(key(op.room));
    check(saved?.operation_id===op.operation_id,'unknown operation');
    if(!terminal(saved.state)){
      if(saved.task_id)check(saved.task_id===result.task_id);
      delete saved.error;
      Object.assign(saved,result,{updated:now()});
      if(terminal(saved.state)&&get(slot(saved))===op.operation_id)del(slot(saved));
      put(key(op.room),saved);
    }
    return summary(saved);
  });
}
function consume(token){
  const db=require('./room.cjs');
  const reply=db.job(token,(j,r,get,log,put)=>{
    const op=get(key(token.room));
    check(op&&op.operation_id===j.generation&&op.id===token.id&&op.revision===token.revision&&
      j.ops.length===1&&j.ops[0]==='generate_one'&&j.state==='running'&&!j.cancelled&&!r.closed&&
      !db.staleIds(r,get).has(token.id)&&!op.revoked_at&&j.expires>Date.now(),'no live permission');
    if(op.state!=='ready')return {cached:summary(op)};
    bind(get,{...j.request,generation:j.generation},r);
    check(!get(slot(op))&&get(op.grant)===op.operation_id,'operation unavailable');
    // An irreversible handoff is journaled BEFORE crossing the process boundary.
    // A crash from here onwards means unknown, never permission to resubmit.
    put(slot(op),op.operation_id);
    op.state='unconfirmed';
    op.issued=now();
    const {plan,...safe}=op;
    put(key(op.room),safe);
    log({type:'single_handoff',id:op.id,operation_id:op.operation_id});
    return {op};
  },true);
  if(reply.cached)return reply.cached;
  let result;
  try{result=provider.submit(reply.op);}
  catch{result={state:'unconfirmed',error:'submission_not_confirmed'};}
  return record(reply.op,result);
}
function completed(get,room,id){
  const op=status(get,room);
  return op?.id===id&&op.state==='completed'&&!op.revoked_at&&op.count===1;
}
module.exports={local,bind,consume,status,completed,revoke};
