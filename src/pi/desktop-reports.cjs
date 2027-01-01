'use strict';
// Local display models only. Nothing here grants a permission or accepts a job.
const {hash}=require('../store.cjs');
const text=s=>require('./commands.cjs').text(s).trim();
function stamp(at,full=true){
 if(!Number.isSafeInteger(at)||at<=0||at>8640000000000000)return '';
 const d=new Date(at),two=n=>String(n).padStart(2,'0');
 return (full?d.getFullYear()+'-':'')+two(d.getMonth()+1)+'-'+two(d.getDate())+' '+two(d.getHours())+':'+two(d.getMinutes())+
   (full?':'+two(d.getSeconds()):'');
}
const cut=s=>text(s).length<=600?text(s):text(s).slice(0,599).toWellFormed()+'…';

// Plans and model decisions are display data. Only the host ledger can
// confirm which item, version, and ticket actually earned an acceptance.
function planNote(j){
 if(j.watch||j.position!=='triage'||j.state!=='returned'||j.privateContext||j.sessionControl||
   !j.output||!j.output.includes('"items"')||j.digest!==hash(j.output))return;
 try{
  const d=require('../strict-json.cjs').parseStrictJson(j.output.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,''));
  if(Object.keys(d).length!==1||!Array.isArray(d.items)||!d.items.length||d.items.length>4||
   !d.items.every((x,i)=>x.id==='T'+(i+1)&&Object.keys(x).length===3&&x.author!==x.reviewer&&
    [x.author,x.reviewer].every(n=>typeof n==='string'&&/^(?:work|lead|review)(?:\.[\w-]{1,32})?$/.test(n))))return;
  return ['Desk 分工建议',...d.items.map(x=>x.id+'　'+x.author+' 起草，'+x.reviewer+' 复核')].join('\n');
 }catch{}
}
function linked(j){
 if(!j.watch||!j.watchItem)return;
 try{
  const v=require('./watch-run.cjs').read(j.watch);
  if(v?.room!==j.group||v.project&&j.project&&v.project!==JSON.stringify([j.project,!!j.demo]))return;
  const calls=v.calls.filter(a=>a.item===j.watchItem);
  if(!calls.some(a=>a.number===j.number&&a.job===j.id&&(!a.seat||a.seat===j.position)))return;
  const item=v.items.find(a=>a.id===j.watchItem);
  if(!item||item.group&&item.group!==j.team?.group)return;
  return {item,calls};
 }catch{}
}
function parsed(j,link){
 if(!j.output||j.state!=='returned'||!j.watch||!j.watchItem)return;
 try{
  const d=require('../strict-json.cjs').parseStrictJson(j.output.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,''));
  const item=j.team&&(link||linked(j))?.item;
  if(item?.group&&j.position==='triage'&&j.step==='main'&&typeof d?.summary==='string'&&Array.isArray(d.items))
   return {kind:'handoff',note:cut(d.summary),body:d.summary};
  if(typeof d?.text==='string'&&d.text.trim()&&(j.nativeEvidence||item?.group&&j.position===item.author&&d.status==='done'))
   return {kind:'candidate',note:cut(d.text),body:d.text};
  if(typeof d?.pass==='boolean'&&typeof d.note==='string'&&d.note.trim()&&Array.isArray(d.coverage)&&
     d.coverage.length===1&&d.coverage[0]===(item?.group?item.author:j.watchItem)&&/^[a-f0-9]{64}$/.test(d.digest)){
   return {kind:j.position==='triage'?'desk':'review',pass:d.pass,digest:d.digest,note:cut(d.note),body:d.note};
  }
 }catch{}
}
function response(j){
 if(!j.watch)return j.actionHold||planNote(j);
 if(!j.watchItem||!j.output||j.state!=='returned')return;
 const d=parsed(j);
 if(!d)return j.position==='triage'?'本次值守回件尚未核实，请查看技术记录。':undefined;
 if(d.kind==='candidate'||d.kind==='handoff')return d.note;
 return (d.kind==='desk'?'Desk 判定':'独立复核')+(d.pass?'通过':'未通过')+' · '+j.watchItem+'\n'+d.note;
}
function details(j,legacy=[]){
 const fields=[],technical=[],trail=[];
 const add=(rows,key,title,origin,body,subtitle=body)=>{if(body)rows.push({key,title,origin,body:text(body),subtitle:text(subtitle)})};
 const fact=(...args)=>add(fields,'fact',...args),section=(...args)=>add(fields,'section',...args),meta=(...args)=>add(technical,'fact',...args);
 const link=linked(j),d=parsed(j,link),desk=j.position==='triage',plan=planNote(j);
 if(desk&&j.state==='returned'){
   const decision=require('./demand.cjs').read(j);
   if(decision)add(technical,'section','按需调度记录','Dispatch evidence',JSON.stringify(decision,null,2));
 }
 const name={agy:'AGY',claude:'Claude',codex:'Codex',ds:'DS',kimi:'Kimi'}[j.target]||j.target||j.position;
 const who=(desk?'Desk · '+name:name)+'  #'+j.number;
 const running=['running','waiting','reserved'].includes(j.state),failed=['failed','blocked'].includes(j.state);
 const x=link?.item,claims=link?.calls.map(a=>a.number)||[];
 const verified=d?.digest&&x?.state==='accepted'&&x.evidence?.digest===d.digest&&
   (desk?x.evidence.accept:x.evidence.review)===j.number&&j.digest===hash(j.output);
 const confirmed=x?.state==='accepted'&&x.evidence?.number===j.number&&
   (x.evidence.kind==='text'?x.evidence.digest===hash(j.output):x.candidate?.output===hash(j.output));
 const uncertain=j.state==='unknown'||x?.state==='unknown'&&j.state==='cancelled';
 const warning=j.state==='returned'&&!d&&!!require('./night-progress.cjs').problem(j.output);
 let status=uncertain?['结果待核实','Unresolved','wait']:running?['处理中','In progress','active']:
   failed?['未交付','Blocked','bad']:j.state==='cancelled'?['已取消','Cancelled','dim']:
   d?.pass===false?['未通过','Changes needed','bad']:
   verified&&desk?['验收通过','Accepted','ok']:verified?['复核通过','Reviewed','ok']:
   d?.pass===true?['建议通过','Pass proposed','active']:
   j.actionHold?['待核对','Evidence needed','wait']:warning?['交付不完整','Incomplete','wait']:confirmed?['已收录','Recorded','ok']:
   j.accepted?['已验收','Accepted','ok']:j.output?['已回复','Replied','active']:['暂无回件','No reply','dim'];
 if(j.lead&&legacy.length&&legacy[0].body){
  const label=legacy[0].body.split(' · ')[0];
  if(/受阻|部分/.test(label))status=[label,legacy[0].subtitle.split(' · ')[0],'wait'];
 }
 const elapsed=Number.isSafeInteger(j.finished)&&Number.isSafeInteger(j.started)&&j.finished>=j.started?j.finished-j.started:null;
 const duration=elapsed==null?'':elapsed<1000?elapsed+' ms':elapsed<60000?(elapsed/1000).toFixed(1)+' s':Math.floor(elapsed/60000)+' min '+Math.floor(elapsed/1000%60)+' s';
 const model=[j.model,j.effort&&j.effort!=='default'?j.effort:''].filter(Boolean).join('  ·  ');
 fields.push({key:'hero',title:who,origin:who,body:status[0],subtitle:status[1],mood:status[2],model,stamp:duration});
 if(plan)fact('分工方式','Assignments','Desk 为每项分别选择作者与复核人。','Desk selected an author and a reviewer for each item.');
 else if(x?.group&&d)fact('环节','Stage',({desk:'Desk 验收',review:'独立复核',candidate:'提交正文',handoff:'交接范围'})[d.kind],
    ({desk:'Decision',review:'Review',candidate:'Draft',handoff:'Handoff'})[d.kind]);
 else if(d)section(d.kind==='desk'?'验收意见':d.kind==='review'?'复核意见':'候选说明',d.kind==='desk'?'Decision':d.kind==='review'?'Review':'Candidate',d.note);
 else if(uncertain)section('下一步','Next step','先核对原单。当前结果未知，请勿重复发送。','Check the original ticket before resending.');
 else if(failed&&j.reason)section('未交付原因','Reason',require('./chat-view.cjs').friendly(j.reason));
 else if(j.lead||j.team){
  for(const a of legacy.slice(1))if(a.title!=='开始时间')section(a.title,a.origin,a.body,a.subtitle);
 }else if(desk&&j.output&&j.watch)section('判定待核实','Decision pending','未能核对本项的结构化判定。','This decision could not be verified.');
 else if(warning)section('待处理','Needs attention','回件仍有未解决的问题，具体依据见技术记录。','See the technical record for unresolved issues.');
 if(j.watchItem)fact('任务项','Item',j.watchItem);
 if(x?.group&&link?.calls?.length){
  for(const a of link.calls){
   if(!Number.isSafeInteger(a.number)||a.number<1||a.state==='released')continue;
   const stage=a.seat===x.reviewer?['复核','Review']:a.seat==='triage'?(trail.length?['验收','Decision']:['交接','Handoff']):['正文','Draft'];
   trail.push({key:String(a.number),title:stage[0],origin:stage[1],enabled:a.number!==j.number,
     mood:x.state==='accepted'&&x.evidence?.accept===a.number?'ok':'active'});
  }
  if(trail.length)fields.push({key:'trail',title:'关联单号',origin:'Related tickets',body:trail.map(a=>'#'+a.key).join(' → ')});
 }else if(x?.history?.length){
  for(const a of x.history){
   if(!Number.isSafeInteger(a.number)||a.number<=0||!claims.includes(a.number))continue;
   const rejected=!!a.reason||a.state!=='returned';
   const [title,origin]=rejected?['退回','Rejected']:a.stage==='author'?(trail.length?['补交','Revision']:['候选','Draft']):
     a.stage==='review'?['复核','Review']:['验收','Decision'];
   trail.push({key:String(a.number),title,origin,enabled:a.number!==j.number,mood:rejected?'bad':a.stage==='accept'&&x.state==='accepted'?'ok':'active'});
  }
  if(trail.length)fields.push({key:'trail',title:'关联单号',origin:'Related tickets',body:trail.map(a=>'#'+a.key).join(' → ')});
 }
 if(j.nativeEvidence)fact('文件证据','File evidence',j.nativeEvidence.sourceVerified?'已核对原文':'尚未核对原文',j.nativeEvidence.sourceVerified?'Source verified':'Source not verified');
 if((verified||confirmed)&&x?.product?.applied===false)fact('应用状态','Application','仅保留隔离候选，未写回项目','Isolated candidate only. Not applied.');
 if(j.started)fact('开始时间','Started',stamp(j.started));
 if(j.finished)fact(uncertain?'本地结单时间':'结束时间',uncertain?'Closed locally':'Finished',stamp(j.finished));
 const notes=require('./chat-view.cjs').receiptNotes(j);
 if(notes)add(technical,'section','检索范围','Source scope',notes);
 if(j.output&&!j.privateContext&&!j.sessionControl){
  const commands=require('./commands.cjs');
  const raw=plan||d?.body||(desk&&!j.watch?commands.deskMessage(j.output)?.body||commands.deskSummary(j.output):
   j.watch&&j.team?j.output:require('./chat-view.cjs').chatReply(j));
  add(technical,'markdown',desk?'Desk 完整回复':'完整回复','Full response',raw);
 }
 if(desk&&!j.watch&&j.project&&j.group&&j.task&&!j.privateContext&&!j.sessionControl)try{
  const key='pi:desktop:'+hash(JSON.stringify([j.project,!!j.demo]))+':outcomes';
  const outcome=require('../store.cjs').tx(get=>(get(key)||[]).find(e=>e.at===j.number&&e.group===j.group&&e.task===j.task),true);
  const v=outcome?.verification;
  if(v){
   meta('交付核对','Delivery checks',require('./desk-quality.cjs').summary(v));
   if(v.allowed)meta('检索文件','Source files','已摘取 '+v.actual+' / '+v.allowed+' 个');
  }
 }catch{}
 meta('单号','Ticket',who);
 meta('请求模型','Requested',model);
 if(j.provider?.model)meta('实际模型','Reported',[j.provider.model,j.provider.effort].filter(Boolean).join('  ·  '));
 meta('回件状态','Receipt',[j.state,j.source].filter(Boolean).join('  ·  '));
 if(j.position)meta('岗位','Seat',[j.position,j.route].filter(Boolean).join('  ·  '));
 if(j.reason)meta('状态代码','Reason',j.reason);
 if(j.watchItem)meta('任务项','Item',j.watchItem);
 if(d?.digest)meta('候选 SHA-256','Candidate SHA-256',d.digest);
 if(j.nativeEvidence?.tools?.length)meta('工具回执','Tool events',j.nativeEvidence.tools.map(t=>t.name+' × '+t.ok).join('  ·  '));
 if(j.watch)meta('批次','Batch',j.watch);
 if(j.id)meta('原单 ID','Ticket ID',j.id);
 return {fields,technical,trail};
}
function pools(runtime,errors=[]){
 const s=runtime.c.status(),line=s.weeklyFloor??10,five=runtime.c.settings?.()?.five??10;
 const {belowWeeklyFloor}=require('./quota.cjs');
 const result=[];
 for(const [id,name] of [['codex','Codex'],['agy','AGY'],['claude','Claude'],['go','Go · Kimi / DS']]){
  const v=s[id+'Quota'],match=errors.some(e=>typeof e==='string'&&e.toLowerCase().startsWith(id+' '));
  const route=runtime.config.routes?.find(t=>t.target===id||(id==='go'&&['ds','kimi'].includes(t.target)));
  const issue=route?.clientIssue;
  if(!route&&!v&&!match)continue;
  const fresh=!!v?.fresh&&!match&&!issue;
  const meters=[];
  if(v?.retainedWeeklyStop)meters.push({title:'weekly',held:true});
  for(const w of v?.windows||[]){
   const weekly=w.id.endsWith('weekly'),short=w.id.endsWith('5h');
   const known=Number.isFinite(w.remaining)&&w.remaining>=0&&w.remaining<=1;
   const held=!!v.held||known&&(w.remaining===0||weekly&&belowWeeklyFloor(w.remaining,line)||short&&belowWeeklyFloor(w.remaining,five));
   const tag=known?require('./commands.cjs').balanceLabel(w,line):'';
   meters.push({title:w.id,weekly,held,fresh,tag,subtitle:w.resetAt?stamp(w.resetAt,false):'',
     ...(known?{remaining:w.remaining}:{})});
  }
  if(id==='codex'&&fresh&&meters.some(m=>m.weekly)&&!meters.some(m=>m.title==='5h'))meters.push({title:'5h',fresh:true});
  meters.sort((a,b)=>Number(b.title.endsWith('weekly'))-Number(a.title.endsWith('weekly')));
  const flag=match||issue;
  const state=issue==='fingerprint'?'changed':issue?'client':v?.retainedWeeklyStop||v?.exhausted||meters.some(w=>w.held)?'held':flag?'unavailable':fresh?'fresh':v?'stale':'missing';
  result.push({name,stamp:v?.at?stamp(v.at):'',state,meters});
 }
 return result;
}
// Ticket counts can legitimately be zero between scheduled inspections.
// Display the watch separately and leave the seat and ticket counters intact.
function watchSummary(batch,paused=false,now=Date.now()){
 const {items,until,end,state}=batch;
 const count=s=>items.filter(x=>x.state===s).length;
 const day=stamp(now).slice(0,10);
 const timing=t=>{const date=stamp(t);return date.slice(date.startsWith(day)?11:5)};
 const parts=[];
 if(end)parts.push(state==='completed'?'值守已完成':state==='stopped'?'值守已停止':'值守已结束 · 部分完成');
 else if(now>=until)parts.push('值守收尾中');
 else{
  parts.push(paused?'值守中 · 派发已暂停':'值守中');
  const next=items.filter(x=>x.state==='waiting'&&x.notBefore>now).sort((a,b)=>a.notBefore-b.notBefore)[0];
  if(!paused&&next)parts.push((next.audit?'下次巡检 ':'下次计划 ')+timing(next.notBefore));
  else if(!paused&&batch.observation&&!count('running')&&!count('waiting'))parts.push('持续观测中');
  parts.push('截止 '+timing(until));
 }
 parts.push('已收录 '+count('accepted')+'/'+items.length);
 if(count('unknown'))parts.push(count('unknown')+' 项待核实');
 return parts.join(' · ');
}
function section(title,origin,body,key='section'){
 const value=text(body);
 return {key,title,origin,body:value,subtitle:value};
}
function document(title,body,source){
 return {kind:'note',title,panel:true,body:text(body),fields:[section(title,'Document',body)],
   technical:[section('来源','Source',source||title,'fact')]};
}
function handoff(p,canOpen){
 const fields=[],technical=[],trail=[];
 const link=(n,title,origin)=>{
   if(!Number.isSafeInteger(n)||trail.some(x=>x.key===String(n)))return;
   trail.push({key:String(n),title,origin,enabled:!!canOpen(n)});
 };
 for(const a of p.alerts)fields.push(section('范围限制','Limitations',a.text,'fact'));
 for(const r of p.rows){
   const label=r.delivery!=null?'交付正文':'独立复核',en=r.delivery!=null?'Delivery':'Review';
   fields.push(section(label+' · #'+r.number,en+' · #'+r.number,r.delivery??r.extra));
   technical.push(section('#'+r.number+' · '+r.name,'#'+r.number+' · '+r.name,[r.label,r.tools,r.extra].filter(Boolean).join('\n'),'record'));
   link(r.number,label,en);
 }
 if(p.conclusion){
   fields.push(section('Desk 结论','Desk assessment',p.conclusion.text));
   link(p.conclusion.number,'Desk','Desk');
 }
 fields.push(section('下一步','Next step',p.next,'fact'));
 if(trail.length)fields.push({key:'trail',body:trail.map(x=>'#'+x.key).join(' · ')});
 technical.unshift(section('原始要求','Request',p.headline,'record'),
   section('执行记录','Run details',[p.title,p.source,p.at,p.metrics.map(([k,v])=>k+' '+v).join(' · '),p.schedule].join('\n'),'record'));
 return {kind:'note',title:'交接详情',body:'',panel:true,fields,technical,trail};
}
module.exports={document,handoff,planNote,parsed,response,details,pools,watchSummary};
