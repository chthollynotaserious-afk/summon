'use strict';
// Bounded local hints. A match cannot authorize, forward a reply, or substitute
// for a turn. Share descriptors only within one material and authority scope.
const {hash,check}=require('./store.cjs');
const {describe,compare}=require('./similar.cjs');
function prepare(q,ref,aliases,feedback){
  check(q.blind===undefined||typeof q.blind==='boolean','invalid blind flag');
  const form=describe(q.prompt);
  if(!form)return null;
  const tail=[q.mode,[...aliases].sort(),feedback];
  if(q.parent!=null||q.resume!=null)tail.push([q.room,q.parent??null,q.resume??null]);
  // Keep the original 0.7 key so old adopted items still surface locally.
  const scope=[ref,q.revision,q.target,q.model,q.effort,...tail];
  const peerKey='peerHints:'+hash(JSON.stringify([ref,q.revision,...tail]));
  return {key:'hints:'+hash(JSON.stringify(scope)),peerKey,form};
}
function find(get,hint,q,r,staleIds,key){
  for(const item of get(key)||[]){
    const match=compare(hint.form,item.form);
    if(!match.suggest)continue;
    const prior=q.room===item.room?r:get('background:'+item.room);
    let previous,origin;
    if(prior){
      const job=get('job:'+item.id);
      if(!job||job.cancelled||job.request.room!==item.room||job.request.revision!==r.revision||
        Date.now()>=job.expires||staleIds(prior,get).has(item.id))continue;
      origin=job.request;
      const reply=prior.events.find(e=>e.id===item.id&&e.type==='receipt')?.result;
      previous=reply?.state??job.state;
      if(!['queued','running','returned'].includes(previous))continue;
    }else{
      const trace=get('trace:'+item.room);
      if(trace?.revision!==r.revision||!trace.decision.adopted.includes(item.id))continue;
      origin=trace.turns.find(t=>t.id===item.id&&t.state==='returned');
      if(!origin)continue;
      previous='adopted';
    }
    const {target,model,effort}=origin;
    const cross_model=target!==q.target||model!==q.model||effort!==q.effort;
    if(cross_model!==(key===hint.peerKey))continue;
    return {room:item.room,id:item.id,revision:r.revision,previous,reason:match.reason,
      score:match.score,cross_model,source:{target,model,effort}};
  }
  return null;
}
function review(get,q,r,hint,staleIds,lookup){
  const candidate=hint&&(find(get,hint,q,r,staleIds,hint.key)||
    (!q.blind&&find(get,hint,q,r,staleIds,hint.peerKey)));
  if(lookup)return candidate?{state:'review',candidate}:{state:'miss'};
  if(!q.reviewed)return candidate?{state:'review',candidate}:null;
  check(candidate&&candidate.room===q.reviewed.room&&candidate.id===q.reviewed.id&&
    candidate.previous===q.reviewed.previous,'candidate changed, check again');
  return null;
}
function add(get,put,hint,room,id){
  if(!hint)return;
  for(const key of [hint.key,hint.peerKey]){
    const list=get(key)||[];
    put(key,[{room,id,form:hint.form},...list.slice(0,31)]);
  }
}
function drop(get,put,del,job,id){
  for(const key of [job.hintKey,job.peerHintKey]){
    if(!key)continue;
    const keep=(get(key)||[]).filter(e=>e.id!==id);
    if(keep.length)put(key,keep);
    else del(key);
  }
}
module.exports={prepare,review,add,drop};
