'use strict';
// Only the native desktop can mint a live capability. A string, a chat
// command, an RPC payload or a previously stored ticket cannot reconstruct it.
const {check,hash}=require('../store.cjs');
const {randomUUID}=require('node:crypto');
const {prepare}=require('./approval.cjs');
const {changed}=require('./session-codex.cjs');
const refs=new WeakMap();
// A GUI can disappear without taking the controller or its one running
// task with it. A new GUI may STOP our own turn, never a foreign turn.
const running=new WeakMap();
function stopOwned(c,jobs){
  const active=running.get(c);
  if(!active)return;
  for(const row of jobs)if(row.stopRequested)active.get(row.number)?.stop();
}
const unknown='原会话结果待核实 · 禁止重发';
const equal=(a,b)=>a.mode===b.mode&&a.turn===b.turn&&a.marker===b.marker;
const key=(entry,turn)=>hash(JSON.stringify([entry.control,turn]));
function approved(q,route){
  const record=refs.get(q.sessionRef);
  if(!record)return false;
  const {entry,prompt,group,position}=record;
  return entry.valid()&&entry.route===route.id&&entry.seal===route.cli.seal&&
    q.position===position&&q.uiApproval?.group===group&&q.prompt===prompt&&
    !q.retry&&!q.parent&&!q.background&&!q.turn&&q.phase===(position.startsWith('review')?'review':'execute');
}
async function verify(entry,first,valid){
  valid();check(entry.valid(),changed);
  const next=await entry.api.plan();
  valid();entry.check();
  check(equal(first,next),changed);
  entry.api.validate(next);
}
function receipt(c,job,entry,state,ack){
  const turn=key(entry,ack.turn);
  c.sessionAck(job.id,job.sessionControl,turn,ack.method,ack.index);
  job.ack=ack;
  if(ack.method==='turn/start'){
    job.owned=ack.turn;
    if(job.stopping)job.stop();
  }
  if(state.mode==='steer')job.count++;
}
function complete(c,job,entry,result){
  const ack=job.ack;
  check(ack&&!c.job(job.id).sessionPending&&result.turn===ack.turn&&result.index>=ack.index&&
    (ack.method!=='turn/steer'||result.index>ack.index),changed);
  const note=job.count?'同轮插话已接收 × '+job.count+' · ':'原会话续聊 · ';
  const state=result.status==='completed'?'returned':result.status==='interrupted'?'cancelled':'failed';
  const order=ack.method==='--resume'?'同一会话 ID 已核对':
    '确认事件 '+ack.index+' → 结束事件 '+result.index;
  entry.anchor={mode:'resume',turn:result.turn,marker:result.marker};
  c.receive(job.id,{state,source:'native-session',output:note+'已完成 · '+order,
    ...(state!=='returned'?{reason:note+(state==='cancelled'?'原轮已中断':'原轮失败')}:{})});
}
function uncertain(c,job){
  try{c.receive(job.id,{state:'unknown',source:'native-session',reason:unknown})}catch{}
  job.uncertain=true;
}
function dispatch(c,j,q,route){
  const record=refs.get(q.sessionRef);
  refs.delete(q.sessionRef);
  const result=()=>({number:j.number,id:j.id,position:j.position,route:j.route,state:c.job(j.id).state});
  if(!c.claim(j.id))return result();
  let permitted=false;
  const job={id:j.id,number:j.number,sessionControl:j.sessionControl,count:0};
  try{
    const {entry,state,prompt}=record;
    check(entry.valid()&&entry.seal===route.cli.seal&&!entry.job&&prompt===j.prompt&&
      job.sessionControl===entry.control,changed);
    entry.check();entry.api.validate(state);
    check(c.permit(j.id),'授权或预算发生变化');
    permitted=true;
    entry.job=job;
    if(!running.has(c))running.set(c,new Map());
    running.get(c).set(job.number,job);
    const halt=new AbortController();
    job.stop=()=>{
      halt.abort();
      job.stopping=true;
      if(!job.owned||job.interrupting||!entry.api.interrupt)return;
      job.interrupting=true;
      entry.api.plan().then(next=>{
        if(next.mode==='steer'&&job.owned===next.turn&&job===entry.job)return entry.api.interrupt(next);
      }).catch(()=>{});
    };
    // The job belongs to the controller. GUI detach revokes future writes
    // but cannot close a transport needed to observe this receipt.
    entry.api.send(state,prompt,ack=>receipt(c,job,entry,state,ack),halt.signal)
      .then(end=>complete(c,job,entry,end),()=>uncertain(c,job))
      .catch(()=>uncertain(c,job))
      .finally(()=>{
        running.get(c).delete(job.number);
        if(entry.job===job)entry.job=null;
        if(job.uncertain)entry.revoke();
        entry.dispose();
      });
  }catch{
    if(permitted){
      running.get(c)?.delete(job.number);
      uncertain(c,job);
      record.entry.job=null;record.entry.revoke();
    }
    else c.receive(j.id,{state:'blocked',reason:'会话已改变，未发送'});
  }
  return result();
}
async function send(runtime,entry,prompt,confirm,valid,auth,steerOnly=false){
  const {c}=runtime;
  check(entry,'请先在「会话」中选择原生实例并授权绑定');
  entry.check();
  const {api,position,group}=entry;
  const state=await api.plan();
  valid();entry.check();
  check(!steerOnly||state.mode==='steer','该会话没有可插话的原轮。若要继续，请用普通发送并确认空闲续聊。');
  // A new writer, a completed external turn or a changed transcript between
  // selection and the very first @ cannot silently change the operation.
  if(!entry.job){
    const {anchor}=entry;
    check(anchor.mode===state.mode&&anchor.turn===state.turn&&
      (typeof anchor.marker!=='string'||anchor.marker===state.marker),changed);
  }
  const op=state.mode==='steer'?'实时插话 · 仅当前回合':'空闲续聊 · 在原会话开始下一轮';
  const title=op+'\n'+entry.label+'\n'+entry.origin+' · '+entry.id+
    (state.turn?'\n'+(state.mode==='steer'?'当前':'上一')+'回合 '+state.turn:'')+
    '\n原生客户端会使用现有历史，可能消耗订阅。不会排队或重发。';
  const job=entry.job;
  if(job){
    check(state.mode==='steer'&&job.ack?.turn===state.turn&&!job.sending,'原单尚未确认回合，不能插话。');
    const turn=key(entry,state.turn);
    c.supplement(job.id,entry.control,turn,auth);
    check(await confirm(title+'\n追加到本群原单 #'+job.number,prompt),'已拒绝插话');
    await verify(entry,state,valid);
    check(entry.job===job&&!job.sending,changed);
    c.supplement(job.id,entry.control,turn,auth,true);
    job.sending=true;
    try{
      await api.send({...state,supplement:true},prompt,ack=>receipt(c,job,entry,state,ack));
      return '原单 #'+job.number+' · 同轮已接收 · 事件 '+job.ack.index;
    }catch{
      // No retries on a broken connection or a racing turn transition.
      entry.revoke();throw Error(unknown);
    }finally{job.sending=false}
  }
  const ref=Object.freeze({digest:entry.control,mode:state.mode,nonce:randomUUID()});
  refs.set(ref,{entry,state,prompt,position,group});
  try{
    const p=prepare(runtime,{position,prompt,phase:position.startsWith('review')?'review':'execute',sessionRef:ref},undefined,auth);
    check(await confirm(title,p.details),'已拒绝，未写入会话');
    await verify(entry,state,valid);
    const result=await runtime.submit(p.q);
    return position+' · #'+result.number+' · '+result.state;
  }finally{refs.delete(ref)}
}
module.exports={approved,dispatch,send,stopOwned};
