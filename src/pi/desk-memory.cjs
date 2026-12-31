'use strict';
// room.sqlite already stores the original local receipt. Index it in place,
// never copy provider transcripts or accept a path from a model.
const {hash,check}=require('../store.cjs');
const {chatReply}=require('./chat-view.cjs');
const cut=(s,n)=>s.length<=n?s:s.slice(0,n-1).toWellFormed()+'…';
function index(p,x,j){
  const answer=chatReply(j),digest=hash(answer.trim());
  if(!p.got.some(y=>y.digest===digest))p.progress=true;
  p.got.push({number:x.number,seat:x.seat,ask:x.ask,round:p.round,digest,
    excerpt:cut(answer,180),size:answer.length});
}
function read(c,p,x){
  const [j]=c.jobDetails([x.number],p.group);
  check(j.task===p.root.task&&j.position===x.seat&&j.state==='returned'&&j.output,'回件不属于该任务或已失效');
  const output=chatReply(j);
  check(!x.digest||hash(output.trim())===x.digest,'回件已变化');
  return {...x,output};
}
function snapshot(p){
  if(p.lastRound===p.round)return;
  p.lastRound=p.round;
  if(p.round>0)p.stalled=p.progress?0:(p.stalled||0)+1;
  p.progress=false;
  if(p.stalled>=2){
    p.last=true;
    p.problem='连续两轮未取得新回件内容，请明确阻塞点并收尾。';
    if(!p.missing.includes(p.problem))p.missing.push(p.problem);
  }
  p.memo={进度:p.got.length+' 份回件，第 '+p.round+' 轮',
    上轮判断:p.assessment||'尚未评估',待核对:p.missing.slice(-10),本轮问题:p.problem};
}
function context(c,p){
  const extra=p.readNext&&p.got.find(x=>x.number===p.readNext);
  const current=p.managed?p.got.filter(x=>!x.replaced):p.got;
  const latest=current.filter(x=>x.round===p.round).slice(-6);
  const selected=extra?[extra]:latest;
  const bodies=selected.map(x=>read(c,p,x));
  const start=p.offset||0;
  return {memo:p.memo,canRead:!p.last&&p.spent+1<p.budget&&(!p.limits||p.wakes+1<p.limits.kimi),
    got:current.map(x=>({number:x.number,seat:x.seat,ask:cut(x.ask,32),size:x.size,
      excerpt:cut(x.excerpt||x.output||'',56)})),
    bodies:bodies.map(x=>({单号:x.number,起点:extra?start:0,回答:cut(extra?x.output.slice(start):x.output,extra?16000:Math.min(4000,Math.floor(16000/bodies.length)))}))};
}
module.exports={index,read,snapshot,context};
