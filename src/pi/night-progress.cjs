'use strict';
// Only host-owned state makes an item eligible for another attempt. Model
// output can signal missing work, never grant a tool, money, a seat or time.
const {toolFrame}=require('./receipts.cjs');
const {parseStrictJson}=require('../strict-json.cjs');
const active=p=>!!(p.until&&p.continuous);
const label=x=>x.slot||x.seat;
function event(p,kind,seat,number){
  if(!active(p))return;
  (p.events??=[]).push({time:Date.now(),round:p.round,kind,seat,number});
  if(p.events.length>640)p.events.shift();
}
function problem(output){
  const s=String(output||'').trim();
  if(!s)return '无正文';
  if(/^(?:OK|好(?:的)?|收到|已收到|已安排|明白(?:了)?|马上(?:处理|安排|开始)|我(?:这就|马上|现在)开始(?:处理|工作)?)[。！!\s]*$/i.test(s))return '仅确认接收';
  if(toolFrame(s))return '工具请求未执行';
  if(require('./desk-policy.cjs').partial(s))return 'PARTIAL';
  let report;
  try{report=parseStrictJson(s.replace(/^\x60{3}(?:json)?\s*([\s\S]+?)\s*\x60{3}$/i,'$1'))}catch{}
  const status=String(report?.s??report?.status??report?.state??'').trim().toUpperCase();
  if(['PARTIAL','BLOCKED','FAILED','INCOMPLETE','ERROR','REJECTED','NEEDS_WORK'].includes(status))return status;
  if(report?.pass===false||report?.verified===false)return '未完成';
  const flag=/(?:^|\n)[ \t>#*_~\x60\-【\[]*(?:(?:状态|结论|status|result|s)[ \t*]*[：:=][ \t*_【\[]*)?(PARTIAL|BLOCKED|INCOMPLETE|FAILED|REJECTED|NEEDS_WORK)\b/i.exec(s);
  if(flag)return flag[1].toUpperCase();
  if(/^(?:【|\[|#|\*|\s)*(?:任务|结论|状态|本次|当前|仍然|目前|此项|本单|结果|[:： *])*(?:未完成|部分完成|未执行|未交付|无法执行|已阻塞|阻塞|未能完成|无法交付|未开工|无法完成|尚未执行|尚未完成)/u.test(s))return '未完成';
}
function missing(s){
  return !!problem(s)||/(?:缺少|没有|缺乏|无有效|欠缺)(?:关联)?(?:证据|回件|依据|交付物|材料|数据|结果)|证据不足|未完成|未做完|未达标|未落实|尚未(?:交付|完成|执行)|未(?:交付|执行|运行|开始|通过验收)|部分完成|没做到|无法(?:交付|完成|执行|核实)|(?:还|暂|尚|仍)?不(?:能|可).{0,20}(?:交付|收口|收尾|验收|算完成)|待(?:补交|执行|验证)|\b(?:partial|blocked|incomplete|not (?:done|delivered|executed))\b/i.test(s);
}
function needsExecution(req){
  const text=String(req).replace(/(?:不需要|无需|不要|不用|禁止|不必|别|未授权)(?:实际|真的|再|去)?(?:实测|执行测试|运行测试|部署|安装|写文件|重启|修改文件)/g,'');
  return /(?:实际(?:运行|执行|写入|修改|验证)|实测|跑(?:一遍|一下|完|通)?测试|运行测试|执行测试|执行命令|写入(?:文件|磁盘)|写文件|修改(?:文件|源码)|提交代码|上传(?:到|文件)|部署到|重启服务|安装软件|run (?:the )?tests?\b)/i.test(text);
}
function assess(p,row,req){
  const refs=[...row.matchAll(/#(\d+)/g)].map(m=>Number(m[1]));
  const linked=refs.map(n=>p.got.find(x=>x.number===n));
  const reason=row.replace(/^R\d+\s+/, '').replace(/#\d+|(?:部分|已|未)?完成/g,'').replace(/[\s，。,.、:：;；\-|]+/g,'');
  if(!row||!reason)return '缺少逐项依据';
  if(needsExecution(req))return '本单只读，未执行测试或操作';
  if(!refs.length||linked.some(x=>!x||x.blocked||x.issue))return '没有可用的交付依据';
  if(linked.some(x=>x.superseded||x.replaced))return '须引用补交后的回件';
  if(missing(row)||/缺少|待核|不足|未核/.test(row))return '逐项依据仍有缺口';
}
function assessAll(p,d,rows,reqs){
  const reasons=[];
  const refs=new Set([...rows.matchAll(/#(\d+)/g)].map(m=>Number(m[1])));
  for(const [i,req] of reqs.entries()){
    const issue=assess(p,rows.split('\n').find(s=>s.startsWith('R'+(i+1)+' '))||'',req);
    if(issue)reasons.push('R'+(i+1)+' '+issue);
  }
  const headline=d.reply.split(/\r?\n/).filter(s=>!/^R\d+ |^(?:建议|未核实|待决定)[：:]/.test(s)).join('\n');
  if(require('./desk-quality.cjs').claimedExecution(d.reply+'\n'+rows))reasons.push('只读任务出现未经证实的执行结论');
  if(headline&&missing(headline))reasons.push('Desk 说明工作尚未完成');
  if(p.fixed)for(const x of p.fixed.parts){
    const latest=p.got.findLast(a=>(a.slot||a.seat)===x.seat);
    if(!latest||latest.issue||!refs.has(latest.number))reasons.push(x.seat+' 缺少最新有效依据');
  }
  if(p.closing&&p.missing.length)reasons.push('收尾时仍有待办');
  if(p.stalled>=2)reasons.push('连续两轮没有新进展');
  for(const x of p.pending||[])reasons.push(x.seat+' '+x.issue);
  return [...new Set(reasons)];
}
function fail(p,x,issue,retry=false){
  if(!active(p))return;
  const slot=label(x);
  p.pending=(p.pending||[]).filter(y=>label(y)!==slot);
  if(p.completedParts)delete p.completedParts[slot];
  p.pending.push({...x,issue,retry});
  event(p,issue,x.seat,x.number);
}
function received(p,x,entry,issue,j){
  if(issue){entry.issue=issue;entry.blocked=true}
  if(!active(p))return;
  if(x.slot)entry.slot=x.slot;
  if(issue)return fail(p,x,issue,!j.funds);
  const slot=label(x);
  for(const prior of p.got)if(prior!==entry&&(prior.slot||prior.seat)===slot&&prior.issue)prior.superseded=true;
  p.pending=(p.pending||[]).filter(y=>label(y)!==slot);
  (p.completedParts??={})[slot]=entry.number;
  event(p,'已收到文本',x.seat,x.number);
}
function failed(p,x,j){
  const reason=j.state==='unknown'||j.reason==='desk_unknown_expired'?'状态未知，核对原单，未重发':
    j.reason==='go_continued'?'客户端自动续答，未采纳，未重发':
    j.reason==='tool_request_unexecuted'?'工具请求未执行':
    j.reason==='desk_timeout'?'超时已封存':j.state==='blocked'?'未发出':'未交回';
  const retry=!j.funds&&!j.stopRequested&&j.reason!=='go_continued'&&(j.state==='failed'||j.state==='blocked'&&['not_started','launch_failed','verified_not_sent'].includes(j.reason)||j.reason==='desk_timeout');
  fail(p,{...x,backupOK:retry&&j.reason!=='tool_request_unexecuted'},reason,retry);
  return reason;
}
function freeCalls(p){
  return Math.max(0,Math.min(p.limits.members-p.workers,p.budget-p.spent-1));
}
function prior(p,deps){
  return deps.map(seat=>p.got.find(a=>a.number===p.completedParts?.[seat]&&!a.issue&&!a.blocked)).filter(Boolean);
}
function backup(p,x,list){
  const standby=p.backups?.[x.seat];
  const seat=standby&&list.find(a=>a.name===standby);
  if(!active(p)||!seat?.free||seat.meter||x.slot||!p.cast.includes(x.seat)||
    p.parts.concat(p.queue).some(a=>a.seat===standby))return false;
  event(p,'备用席接手 '+x.seat,standby);
  x.slot=x.seat;x.seat=standby;
  return true;
}
function repair(p,list){
  if(!active(p)||!p.pending?.length||p.initial||p.last||p.closing||p.stopReason||
    p.source||p.proposalId||p.wakes>=p.limits.kimi||Date.now()>=p.wrapAt||!freeCalls(p))return;
  const parts=[];
  for(const x of p.pending){
    if(!x.retry||(x.attempt||0)>=2||parts.length>=freeCalls(p))continue;
    const selected={...x};
    if(x.backupOK)backup(p,selected,list);
    const seat=list.find(y=>y.name===selected.seat);
    if(!seat||seat.meter||!seat.free&&!seat.waitable&&seat.why!=='额度不足')continue;
    const deps=x.after||[];
    if(deps.some(d=>!p.completedParts?.[d]&&!parts.some(a=>label(a)===d)))continue;
    const {number,issue,retry,backupOK,...part}=selected;
    if(number)part.repairsTicket=number;
    if(!x.deferred){
      part.attempt=(x.attempt||0)+1;
      part.repair=issue;
    }
    delete part.deferred;
    parts.push(part);
  }
  if(!parts.length)return;
  p.queue=parts;p.round++;
  delete p.problem;
  for(const x of parts)event(p,x.repair?'补交':'恢复依赖',x.seat);
  return true;
}
function ask(x){
  return x.repair?x.ask+'\n补交原职责范围内的缺口。上次状态为 '+x.repair+'。请直接交付可核对的正文，写清未做项。不要输出工具请求或声称已执行操作。':x.ask;
}
function canReview(p){
  return p.wakes<p.limits.kimi&&p.spent<p.budget&&!p.closing&&!p.stopReason&&Date.now()<p.wrapAt;
}
module.exports={active,event,problem,missing,needsExecution,assess,assessAll,fail,failed,received,repair,prior,label,ask,canReview,freeCalls,backup};
