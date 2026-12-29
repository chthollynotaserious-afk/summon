'use strict';
const {tx,hash,check}=require('../store.cjs');

// No route, provider or seat is part of the identity. Never infer an
// unrecorded effort from a current binding, including during migration.
function identity(member){
  return member?.model&&member.effort?hash(JSON.stringify([member.model,member.effort])):'';
}
function notes(key){
  const old=key+':impressions',current=old+':model-effort';
  const [legacy,items]=tx(get=>[get(old)||{},get(current)||{}]);
  const lookup=member=>{
    const value=items[identity(member)];
    return typeof value==='string'?value:value?.source==='用户'?value.text:undefined;
  };
  function previous(member){
    const value=legacy[member?.model];
    return typeof value==='string'&&value.trim()?value:undefined;
  }
  function save(member,value,importing){
    const id=identity(member);
    check(id&&typeof value==='string'&&value.isWellFormed()&&[...value].length<=160&&!/[\r\n\0]/.test(value),'备注最多 160 字，仅限一行');
    const entry={model:member.model,effort:member.effort,text:value,source:'用户'};
    tx((get,put,del)=>{
      const now=get(current)||{};
      check(JSON.stringify(now[id])===JSON.stringify(items[id]),'备注已变化，请重新打开成员卡');
      if(value)now[id]=entry;else delete now[id];
      if(Object.keys(now).length)put(current,now);else del(current);
      if(importing){
        const source=get(old)||{};
        check(value&&source[member.model]===value,'旧备注已变化，请重新确认');
        delete source[member.model];
        if(Object.keys(source).length)put(old,source);else del(old);
      }
    });
    if(value)items[id]=entry;else delete items[id];
    if(importing)delete legacy[member.model];
  }
  const aliasKey=p=>key+':nickname:'+hash(JSON.stringify([p.route,p.model,p.effort]));
  const alias=p=>tx(get=>get(aliasKey(p)),true);
  function rename(p,name){
    check(p?.model&&p?.route&&/^[\p{L}\p{N}_.-]{1,32}$/u.test(name),'昵称限 1 至 32 个字母、汉字、数字、点、横线或下划线');
    tx((get,put,del)=>name==='-'?del(aliasKey(p)):put(aliasKey(p),name));
  }
  return {lookup,previous,save,alias,rename};
}

// Twenty most recent settled attempts for this exact pair. Unknown/in-flight
// and never-dispatched assignments are not failures or duration samples.
function facts(rows,member){
  if(!rows||!identity(member))return '未知';
  const sample=rows.filter(j=>j.model===member.model&&j.effort===member.effort&&j.dispatched&&
    ['returned','failed','cancelled'].includes(j.state)).sort((a,b)=>b.number-a.number).slice(0,20);
  if(!sample.length)return {样本数:0,交回率:'未知',交回耗时中位秒:'未知',返工次数:'未知'};
  const replies=sample.filter(x=>x.state==='returned');
  const times=replies.filter(x=>Number.isFinite(x.started)&&x.finished>=x.started)
    .map(x=>x.finished-x.started).sort((a,b)=>a-b);
  const n=times.length;
  return {样本数:sample.length,交回率:replies.length+'/'+sample.length,耗时样本数:n,
    交回耗时中位秒:n?Math.round((times[(n-1)>>1]+times[n>>1])/200)/10:'未知',
    返工次数:sample.every(j=>j.phase)?sample.filter(j=>j.phase==='rework').length:'未知'};
}
module.exports={identity,notes,facts};
