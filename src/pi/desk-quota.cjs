'use strict';
const {bucket}=require('./quota.cjs');
const hour=3600000;
function classify({holds},until,now=Date.now()){
  if(!holds.length)return;
  const hard=holds.filter(h=>!h.reserve);
  if(!hard.length)return {reason:'达到周额度收尾线，保留余量汇总',reserve:true};
  const reset=Math.max(...hard.map(h=>h.reset||0));
  const label=[...new Set(hard.map(h=>h.kind))].join('、')+'额度';
  if(hard.some(h=>!Number.isSafeInteger(h.reset)))return {reason:label+'重置时间未知'};
  const time=new Date(reset).toLocaleString();
  if(hard.some(h=>h.kind!=='五小时'&&h.reset-now>8*hour)||reset>=until)
    return {reason:label+'重置过晚，'+time+' 重置'};
  if(reset<=now)return {reason:label+'到点未确认恢复，原定 '+time};
  return {reason:'额度不足，等'+label+'恢复，'+time+' 重置',reset};
}
// An alarm can only request fresh metadata. Wall time alone never grants quota.
async function gate(runtime,p,target,failed=false,desk=false){
  const pool=bucket(target);
  const read=()=>runtime.c.pressure(target,desk||!p.continuous&&pool!==bucket(p.deskTarget)?0:p.limits?.finish);
  const waits=p.waits??={},old=waits[pool],now=Date.now();
  let data=read();
  const due=old&&old.reset<=now;
  if(failed||due||data.holds.some(h=>h.reset&&h.reset<=now)){
    if(runtime.refreshQuota)await runtime.refreshQuota(pool).catch(()=>{});
    data=read();
  }
  const result=classify(data,p.until||0);
  if(result?.reset)waits[pool]={reset:result.reset,at:data.at};
  else delete waits[pool];
  if(!result&&old&&(!data.fresh||data.at<=old.at))return {reason:'未能确认额度恢复'};
  return result;
}
module.exports={gate,classify};
