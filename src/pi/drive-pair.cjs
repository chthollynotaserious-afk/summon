'use strict';
// The reviewer and Desk decide on immutable, individual versions. Only those
// products and a host-generated accounting report can enter the Drive outbox.
const {hash,check}=require('../store.cjs');
const Q=require('./desk-quality.cjs'),D=require('./desk-drive.cjs'),box=require('./desk-outbox.cjs');
function render(v,parts){
 const a=v.inbox,partial=v.state==='quota';
 check(a&&v.drive&&(v.state==='completed'||partial)&&parts.length&&
  parts.length===v.items.filter(x=>x.state==='accepted').length,'本次没有可回传的已验收成果');
 const heading=a.title.replace(/\.md$/i,'')+' · '+a.section;
 const scope=partial?'周额度触及保留线，仅交付已验收部分。':'本节所列条目已通过独立复核和 Desk 验收。';
 const result=['# '+heading,'',scope,'以下为离线设计与合成示例，未对生产环境实施或执行验证。'];
 const report=['# 执行报告 · '+heading,'',scope,'验收 '+parts.length+' / '+v.items.length+' 项。原待办未修改。','',
   '## 执行范围','批次 '+v.runId,'来源版本 SHA-256 '+v.revision,'开始 '+v.start,'结束 '+v.end,
   'Desk 分工 #'+a.plan.number+'，分工调用另计 1 次。',
   '批次调用占用 '+v.calls.filter(x=>x.state!=='released').length+' / '+v.budget+' 次，独立单号 '+new Set(v.calls.map(x=>x.number)).size+' 个。',
   '采样 '+v.observation.samples+' 次，漏采 '+v.observation.gaps+' 个时段，最大间隔 '+v.observation.maxGapMs+' 毫秒。',
   '预算保留线 '+v.floor+'%。金额未核实。','',
   '## 验收依据','逐项复读作者、复核人与 Desk 原单，核对候选版本和摘要。仅确认文字方案，未运行方案中的操作。'];
 for(const x of v.items){
  const item=parts.find(p=>p.item===x.id);
  const row=a.rows.find(e=>e.id===x.id);
  check(row&&row.sourceId===x.sourceId,'来源不匹配');
  const title=x.id+' · 原单第 '+row.line+' 行';
  report.push('','### '+title);
  if(!item){check(partial&&x.state!=='accepted');report.push('未纳入交付。状态 '+x.state+'。');continue}
  const {product,evidence}=item;
  check(x.state==='accepted'&&!x.pending&&Array.isArray(product)&&product.length&&
   product.every(p=>typeof p.body==='string'&&p.digest===hash(p.body)&&box.allowed(p.body)&&!Q.claimedExecution(p.body))&&
   evidence.digest===x.evidence.digest&&evidence.review&&evidence.accept,'成稿、范围或验收证据不符');
  result.push('','## '+title,'',product.map(p=>p.body.trim()).join('\n\n'));
  const tickets=v.calls.filter(c=>c.item===x.id&&c.state!=='released').map(c=>'#'+c.number);
  report.push('作者 '+v.seats[x.author].model+'，复核 '+v.seats[x.reviewer].model+'，验收 '+v.seats.triage.model+'。',
   '工单 '+tickets.join('、')+'。复核 #'+evidence.review+'，验收 #'+evidence.accept+'。',
   '版本 '+evidence.version+' · SHA-256 '+evidence.digest);
 }
 const body=result.join('\n');
 report.push('','## 交付核对','成果正文 SHA-256 '+hash(body),'归档状态以两份文件各自的 Drive 读回回执为准。');
 check(box.allowed(body)&&box.allowed(report.join('\n')),'成稿需本地复核');
 return {Result:body,Report:report.join('\n')};
}
function prepare(r,scope,v,parts){
 return Object.entries(render(v,parts)).map(([kind,body])=>box.prepare(r,{...scope,kind,digest:hash(JSON.stringify([scope.digest,kind,hash(body)]))},body));
}
function label(refs,read=D.archiveLabel){
 const rows=refs.map(read);
 const complete=rows.length===2&&new Set(refs.map(x=>x.key)).size===2&&new Set(rows).size===2&&rows.every(x=>x.startsWith('Drive 已核验 · '));
 const status=complete?'Drive 已核验 · 两份文件':rows.length!==2||rows.every(x=>x.startsWith('Drive 已核验'))?'Drive 未核验 · 需要两份独立回执':rows.some(x=>!x.startsWith('Drive 已核验')&&!x.startsWith('Drive 正在'))?'Drive 未核验 · 请核对未完成项':'Drive 正在分别核对两份文件';
 return [status,...rows.map((s,i)=>(i?'执行报告':'成果')+' · '+s.replace(/^Drive 已核验 · /,''))].join('\n');
}
module.exports={prepare,render,label};
