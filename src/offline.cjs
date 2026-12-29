'use strict';
// Only the local background CLI can opt in. A model reply never supplies the
// verifier, policy, output directory, command line or an adoption decision.
const {randomUUID}=require('node:crypto');
const {check,hash,tx}=require('./store.cjs');
const draft=require('./implementation.cjs');
const sandbox=require('./sandbox.cjs');
const work=require('./work.cjs');
const lifecycle=require('./offline-run.cjs');
const backend=require('./offline-linux.cjs');

const {validator}=backend.policy;
const key=candidate=>'offline:'+candidate;
const fields={
  offline_status:['details','lang'],
  offline_approve:['project','hash','validator','scope','expiresAt'],
  offline_run:['checkId'],
  offline_revoke:['checkId'],
  offline_resolve:['checkId','verified_idle']
};

function validate(action,q){
  check(Object.hasOwn(fields,action)&&q?.authorized===true,'local approval required');
  const common=['room','revision','id','candidate'];
  check(common.every(name=>typeof q[name]==='string'&&q[name]),'missing draft reference');
  const allowed=new Set([...common,'authorized',...fields[action]]);
  check(Object.keys(q).every(name=>allowed.has(name)),'unexpected offline option');
  if(fields[action].includes('checkId'))check(typeof q.checkId==='string'&&q.checkId,'missing check id');
  check(q.details===undefined||typeof q.details==='boolean','invalid details');
  check(q.lang===undefined||['zh','en'].includes(q.lang),'invalid language');
}

// Each new confirmation must use the current preview. The previous check ID
// invalidates duplicate clicks, including an old approval replayed after STOP.
function scope(q,project,digest,previous){
  return hash(JSON.stringify([q.room,q.revision,q.id,q.candidate,project,digest,validator,backend.policy,previous]));
}

function read(get,q,record,light=false){
  const item=draft.offlineDraft(get,q);
  const job=get('job:'+q.id);
  check(job?.state==='finished'&&!job.cancelled&&job.request.room===q.room,'inactive turn');
  const room=get('background:'+q.room);
  check(room&&work.current(get,room.binding),'inactive work');
  const receipt=require('./scope.cjs').receipt(room,q.id);
  check(receipt?.state==='returned','missing producer receipt');
  const digest=hash(receipt.output);
  draft.valid(get,{...q,digest});
  if(record){
    check(record.candidate===q.candidate&&record.hash===item.hash&&record.digest===digest&&
      record.validator===validator&&record.scope===scope(q,record.project,item.hash,record.previous),
      'offline scope changed');
  }
  if(light)return;
  const snapshot=sandbox.snapshot(item.record);
  check(item.hash===hash(JSON.stringify(item.record.files)),'candidate changed');
  if(record)check(record.project===snapshot.project,'project changed');
  return {...snapshot,binding:room.binding,hash:item.hash,digest};
}

function approve(get,put,q,prior){
  lifecycle.assertSettled(prior);
  const {project,hash,digest}=read(get,q);
  const previous=prior?.checkId;
  check(q.project===project&&q.hash===hash&&q.validator===validator&&
    q.scope===scope(q,project,hash,previous),'confirm current offline scope');
  const now=Date.now();
  check(Number.isSafeInteger(q.expiresAt)&&q.expiresAt>now&&q.expiresAt<=now+900000,'invalid approval expiry');
  const record={state:'approved',project,hash,digest,validator,policy:backend.policy,scope:q.scope,previous,
    candidate:q.candidate,checkId:'offline:'+randomUUID(),approvedAt:now,expiresAt:q.expiresAt};
  put(key(q.candidate),record);
  return record;
}

function assertIdle(get,candidate){
  lifecycle.assertSettled(get(key(candidate)));
}

function checkClose(get,room,id,item,adopt){
  const record=get(key(item.record.id));
  lifecycle.assertSettled(record);
  if(!adopt)return;
  if(!record)return sandbox.verify(item.record);
  const q={room,id,revision:item.revision,candidate:item.record.id};
  read(get,q,record);
  check(lifecycle.view(record).state==='passed'&&record.evidence?.kind==='real','current offline pass required');
}

function revoke(get,put,candidate){
  const record=get(key(candidate));
  if(!record)return;
  record.revoked=true;
  if(!['running','unknown'].includes(record.state))record.state='revoked';
  put(key(candidate),record);
  return record;
}

function resolve(get,put,q,record){
  check(q.verified_idle===true&&lifecycle.view(record).state==='unknown','verify unknown check is idle');
  work.end(get,put,record.binding,record.checkId,'stopped','verified_idle');
  const stopped={...record,state:'stopped',reason:'verified_idle',finishedAt:Date.now()};
  put(key(q.candidate),stopped);
  return stopped;
}

function current(get,q,record){
  const result=lifecycle.view(record);
  if(['approved','passed'].includes(result.state)){
    try{read(get,q,record);}
    catch{return {...result,state:'stale',reason:'candidate_or_scope_changed'};}
  }
  return lifecycle.view(result);
}

function summary(get,q){
  const record=get(key(q.candidate));
  if(!record)return;
  const {state,checkId,reason,expiresAt,finishedAt,revoked}=current(get,q,record);
  return {state,checkId,reason,expiresAt,finishedAt,revoked};
}

function next(state,lang){
  let message;
  switch(state){
    case 'passed': message=['Review the diff before adoption.','核对差异后再决定是否采纳。'];break;
    case 'approved': message=['Run once or revoke.','执行一次，或撤销授权。'];break;
    case 'running': message=['Check this ID or revoke.','按原号查询或撤销。'];break;
    case 'unknown': message=['Verify exit before resolving. Do not retry.','先核实原进程已退出，再解除待核状态。请勿重投。'];break;
    case 'unavailable': case 'start_failed':
      message=['Keep the draft. Check backend support.','保留候选，核对后端支持。'];break;
    case 'stale': case 'failed':
      message=['Inspect the draft and baseline.','核对候选和基线。'];break;
    default: message=['Review the draft before a new approval.','检查候选后再授权。'];
  }
  return message[lang==='zh'?1:0];
}

function present(q,record){
  const {state,project,hash,checkId,expiresAt,reason,finishedAt,evidence,deadline,revoked}=record;
  const result={state,project,hash,id:q.id,candidate:q.candidate,validator,checkId,expiresAt,
    scope:scope(q,project,hash,checkId),backend:backend.policy.backend,reason,finishedAt,deadline,revoked,
    confirmation:state==='unknown'?'unknown':evidence?.kind??'declared',next:next(state,q.lang)};
  if(!checkId)result.availability=backend.probe();
  if(q.details)Object.assign(result,{requested:record.policy??backend.policy,approvedScope:record.scope,
    approvedAt:record.approvedAt,startedAt:record.startedAt,availability:backend.probe(),evidence});
  return result;
}

async function run(action,q,signal){
  validate(action,q);
  const k=key(q.candidate);
  if(action==='offline_run'){
    const record=await lifecycle.run({key:k,checkId:q.checkId,signal,
      precheck:get=>draft.offlineDraft(get,q),
      read:(get,light)=>read(get,q,get(k),light)});
    return present(q,lifecycle.view(record));
  }
  return tx((get,put)=>{
    draft.offlineDraft(get,q);
    const record=get(k);
    if(action==='offline_status'){
      if(record){
        const result=current(get,q,record);
        if(result.state!==record.state&&['expired','stale'].includes(result.state))put(k,result);
        return present(q,result);
      }
      const {project,hash}=read(get,q);
      return present(q,{state:'not_run',project,hash});
    }
    if(action==='offline_approve')return present(q,approve(get,put,q,record));
    check(record?.checkId===q.checkId,'wrong check id');
    const updated=action==='offline_revoke'?revoke(get,put,q.candidate):resolve(get,put,q,record);
    return present(q,lifecycle.view(updated));
  });
}

module.exports={run,summary,checkClose,assertIdle,revoke};
