'use strict';
// Optional, time-boxed observation of the batch itself. No timer is installed
// on the machine. The desktop ticks this reducer while the batch is live.
const {tx,check,hash}=require('../store.cjs');
const iso=t=>new Date(t).toISOString();
const key=id=>'pi:watch11:'+id;
function preview(d,until){
  if(!d.observe)return;
  const {seconds,streams}=d.observe;
  check(Object.keys(d.observe).every(k=>['seconds','streams'].includes(k))&&
    Number.isSafeInteger(seconds)&&seconds>=15&&seconds<=600&&
    Array.isArray(streams)&&streams.length>0&&streams.length<=8&&new Set(streams).size===streams.length&&
    streams.every(s=>typeof s==='string'&&/^[a-z][a-z0-9-]{0,23}$/.test(s))&&
    until-Date.now()<=25*3600000&&until-Date.now()>=seconds*1000,'请指定 15 至 600 秒采样间隔、观测分组及本次截止时间。');
  return {seconds,streams,samples:0,gaps:0,maxGapMs:0,probes:[]};
}
function prepare(x,a,o,until){
  if(a.notBefore!==undefined){
    const start=Date.parse(a.notBefore);
    check(o&&typeof a.notBefore==='string'&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(a.notBefore)&&start<until,'请核对本次观测取样时间');
    x.notBefore=start;
  }
  if(a.audit!==undefined){
    check(o&&a.audit===true&&!x.reviewer&&x.requirement==='text','观测摘要仅可用于确认过的单席文本任务');
    x.audit=true;
  }
}
function sample(run,now,final=false){
  const o=run.observation;
  if(!o||run.end)return;
  const start=Date.parse(run.start),step=o.seconds*1000;
  const slot=Math.floor((Math.min(run.until,now)-start)/step);
  if(slot<0||slot<=(o.slot??-1)&&!final)return;
  if(slot>(o.slot??-1)){
    o.gaps+=slot-(o.slot??-1)-1;
    o.samples++;o.slot=slot;
  }
  o.maxGapMs=Math.max(o.maxGapMs,now-(o.last||start));o.last=now;
  o.next=Math.min(run.until,start+(o.slot+1)*step);
  const counts={};
  for(const x of run.items)counts[x.state]=(counts[x.state]||0)+1;
  o.lastCounts=counts;
  if(final)o.closed=iso(now);
}
function due(run,now){
  const o=run.observation;
  return !!o&&!run.end&&(!o.last||now>=o.next);
}
// Local test runners may supply numeric checks and one content digest per
// approved stream and checkpoint. Neither file bodies nor commands are read.
function record(runtime,id,entry){
  const {stream,sequence,passed,failed,digest}=entry;
  check(Object.keys(entry).length===5&&typeof stream==='string'&&Number.isSafeInteger(sequence)&&sequence>=1&&sequence<=120&&
    [passed,failed].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10000)&&passed+failed>0&&
    typeof digest==='string'&&/^[0-9a-f]{64}$/.test(digest),'无效本机观测记录');
  return tx((get,put)=>{
    const v=get(key(id)),o=v?.observation;
    check(o&&v.project===JSON.stringify([runtime.config.project,!!runtime.config.demo])&&o.streams.includes(stream)&&
      !v.end&&Date.now()<v.until,'未获本次观测授权或已截止');
    const old=o.probes.findLast(e=>e.stream===stream);
    if(old?.sequence===sequence&&old.digest===digest&&old.passed===passed&&old.failed===failed)return old;
    check(sequence===(old?.sequence||0)+1,'观测记录重复或顺序不符');
    const data={stream,sequence,passed,failed,digest,at:iso(Date.now())};
    o.probes.push(data);
    put(key(id),v);return data;
  });
}
function metrics(run,now=Date.now()){
  const o=run.observation;
  const jobs=run.calls.filter(c=>c.state!=='released');
  return {elapsedSeconds:Math.max(0,Math.floor((now-Date.parse(run.start))/1000)),
    intervalSeconds:o.seconds,samples:o.samples,missingSamples:o.gaps,maxGapMs:o.maxGapMs,
    state:o.lastCounts||{},calls:jobs.length,budget:run.budget,
    uniqueTickets:new Set(jobs.map(j=>j.number)).size,
    rework:run.items.reduce((acc,x)=>acc+(x.repairs||0),0),
    streams:o.streams.map(stream=>{
      const a=o.probes.filter(e=>e.stream===stream);
      return {stream,checkpoints:a.length,passed:a.reduce((n,e)=>n+e.passed,0),failed:a.reduce((n,e)=>n+e.failed,0),
        last:a.length?{at:a.at(-1).at,passed:a.at(-1).passed,failed:a.at(-1).failed,digest:a.at(-1).digest}:null};
    })};
}
function prompt(x){
  if(!x.audit)return x.goal;
  check(x.measurement&&hash(JSON.stringify(x.measurement))===x.measurementHash,'观测摘要已变化');
  return x.goal+'\n以下是程序采集的本次去标识计数。samples 是时间采样数，state 是最近一次采样时各状态的任务数，两组分母无关。'+
    'calls 是截至本单发出前占用的调用预算，uniqueTickets 只按单号去重，rework 是补交次数。返工另开原单，同一事项可能占多个单号。'+
    '检查点是宿主提供的独立合成检查结果，重复检查不代表新问题，不能推断生产效果或未采样时段。禁止执行命令或请求私人数据。\n'+JSON.stringify(x.measurement);
}
function capture(run,x){
  if(!x.audit)return;
  x.measurement=metrics(run);x.measurementHash=hash(JSON.stringify(x.measurement));
}
function completed(run){
  return run.items.every(x=>x.state==='accepted')&&(!run.observation||(!run.observation.gaps&&
    run.observation.streams.every(s=>run.observation.probes.some(p=>p.stream===s))&&
    !run.observation.probes.some(p=>p.failed)));
}
module.exports={preview,prepare,record,sample,due,metrics,prompt,capture,completed};
