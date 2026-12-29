'use strict';
const {check,tx}=require('./store.cjs');
const work=require('./work.cjs');

// A deadline is not evidence of process exit. Only the owner or an explicit
// verified-idle reconciliation may release an outstanding reservation.
function assertSettled(record){
  check(record?.state!=='running'&&record?.state!=='unknown','offline check still running or unconfirmed');
}

function view(record,now=Date.now()){
  if(!record)return record;
  if(record.state==='running'){
    if(!(now<record.deadline))return {...record,state:'unknown',reason:'exit_unconfirmed'};
  }else if(record.state!=='unknown'){
    if(record.revoked)return {...record,state:'revoked',reason:'approval_revoked'};
    if(['approved','passed'].includes(record.state)&&!(now<record.expiresAt))
      return {...record,state:'expired',reason:'approval_expired'};
  }
  return {...record};
}

function reserve({key,checkId,precheck,read,signal},backend){
  return tx((get,put)=>{
    const approval=get(key);
    check(approval?.state==='approved'&&approval.checkId===checkId&&!approval.revoked,
      'offline approval required or already used');
    precheck?.(get);
    const stop=(state,reason)=>{
      const record={...approval,state,reason,finishedAt:Date.now()};
      put(key,record);
      return {record};
    };
    if(signal?.aborted)return stop('stopped','cancelled_before_start');
    if(view(approval).state==='expired')return stop('expired','approval_expired');
    let snapshot;
    try{snapshot=read(get);}
    catch{return stop('stale','candidate_or_scope_changed');}
    const {files,binding}=snapshot;
    check(binding&&work.current(get,binding),'inactive work');
    let probe;
    try{probe=backend.probe();}catch{/* No capability evidence. */}
    const startedAt=Date.now();
    if(startedAt>=approval.expiresAt)return stop('expired','approval_expired');
    if(probe?.available!==true)return stop('unavailable',probe?.reason||'capability_unknown');
    const wallMs=backend.policy?.wallMs;
    if(!Number.isSafeInteger(wallMs)||wallMs<=0||wallMs>5000)return stop('unavailable','invalid_wall_limit');
    const deadline=Math.min(startedAt+wallMs,approval.expiresAt);
    work.begin(get,put,binding,checkId);
    const record={...approval,state:'running',binding,startedAt,deadline};
    put(key,record);
    return {record,files};
  });
}

// No execution, including a retry, is inferred from discovering a reservation.
async function run(request,backend=require('./offline-linux.cjs')){
  const {key,checkId,read,signal}=request;
  const {record,files}=reserve(request,backend);
  // Commit invalidation before rejecting, even if the original bytes return.
  check(record.state!=='stale'&&record.state!=='expired','offline approval required after change or expiry');
  if(record.state!=='running')return record;

  const allowed=()=>tx(get=>{
    const current=get(key);
    if(current?.checkId!==checkId||current.state!=='running'||current.revoked)return false;
    read(get,true);
    return work.current(get,record.binding)&&Date.now()<record.deadline;
  },true);

  const timer=AbortSignal.timeout(Math.max(0,record.deadline-Date.now()));
  const cancel=signal?AbortSignal.any([timer,signal]):timer;
  let childSignal,result;
  try{
    result=await work.watch(cancel,allowed,child=>{
      childSignal=child;
      // Recheck approval when the platform is ready to consume input, even
      // if the regular work cancellation poll has not fired yet.
      return backend.execute({files,signal:child,allowed});
    });
  }catch{/* A missing receipt cannot prove that the child stopped. */}

  return tx((get,put)=>{
    const current=get(key);
    check(current?.checkId===checkId&&current.state==='running','offline check superseded');
    const finish=(state,reason)=>{
      const updated={...current,state,reason,evidence:result?.evidence,finishedAt:Date.now()};
      const local=result?.local==='not_started'?'not_started':'validator_closed';
      work.end(get,put,current.binding,checkId,state,local);
      put(key,updated);
      return updated;
    };
    if(!['passed','failed','stopped','timeout','output_limit','unavailable','start_failed'].includes(result?.state))
      return finish('unknown',result?.reason||'exit_unconfirmed');
    if(current.revoked)return finish('revoked','approval_revoked');
    if(signal?.aborted||!work.current(get,current.binding))return finish('stopped','cancelled');
    if(result.state==='passed'){
      try{read(get);}
      catch{return finish('stale','candidate_or_scope_changed');}
    }
    const now=Date.now();
    if(now>=current.expiresAt)return finish('expired','approval_expired');
    if(timer.aborted||now>=current.deadline)return finish('timeout','deadline_reached');
    if(!childSignal||childSignal.aborted)return finish('stopped','authorization_lost');
    if(result.state==='passed'&&result.evidence?.kind!=='real'){
      const reason=result.evidence?.kind==='simulated'?'simulated_only':'unconfirmed_pass';
      return finish('failed',reason);
    }
    return finish(result.state,result.reason);
  });
}

module.exports={run,view,assertSettled};
