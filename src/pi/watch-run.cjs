'use strict';
// A run owns source claims, never a provider session. No external I/O in SQLite callbacks.
const {tx,check,hash}=require('../store.cjs'),{randomUUID:uuid}=require('node:crypto');
const G=require('./group.cjs'),X=require('./workspace-group.cjs'),A=require('./approval.cjs');
const {routeKey,sessionKey,active}=require('./control.cjs');
const native=require('./night-native.cjs');
const observation=require('./watch-observation.cjs');
const json=JSON.stringify, key=id=>'pi:watch11:'+id, index=(p,hosted=false)=>key((hosted?'hosted:':'project:')+hash(p));
const project=r=>json([r.config.project,!!r.config.demo]);
const workspace=r=>hash(json([r.config.projectRoot||'',r.config.workspace||[]]));
const iso=t=>new Date(t).toISOString();
const london=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',dateStyle:'full',timeStyle:'long'}).format(t)+' Europe/London '+new Intl.DateTimeFormat('en',{timeZone:'Europe/London',timeZoneName:'longOffset'}).formatToParts(t).find(x=>x.type==='timeZoneName').value.replace(/^GMT$/,'GMT+00:00');
const read=id=>tx(get=>get(key(id)),true);
const latest=r=>tx(get=>get(key(get(index(project(r),!!r.watchHost))?.id)),true);
// Read both registries for a chat card and a scoped STOP. Only latest() may
// feed a dispatcher. A renderer opening this room never becomes its owner.
function listed(r){
 const p=project(r);
 return tx(get=>[false,true].map(hosted=>get(index(p,hosted))).filter(Boolean)
  .map(a=>get(key(a.id))).filter(v=>v?.project===p)
  .sort((a,b)=>Number(!!a.end)-Number(!!b.end)||Date.parse(b.start)-Date.parse(a.start)),true);
}
// Room history is read-only. Only latest() may feed advance().
const archivedRoom=(p,room)=>key('room:'+hash(json([p,room])));
function visible(r,room,runs=listed(r)){
 const live=runs.find(v=>v.room===room);
 if(live)return live;
 const p=project(r);
 return tx(get=>{
  const id=get(archivedRoom(p,room))?.id,v=id&&get(key(id));
  return v?.inbox&&v.end&&v.room===room&&v.project===p?v:null;
 },true);
}
const identity=(p,source,x)=>key('source:'+hash(json([p,source,x.sourceId||null,x.sourceId?null:x.locator])));
const content=(p,x)=>key('content:'+hash(json([p,x.fingerprint])));
const lock=(p,goal)=>key('owner:'+hash(json([p,goal.trim().normalize('NFC')])));
const known=(get,p,x)=>get(x.identity)||get(content(p,x));
const held=(get,p,goal)=>get(lock(p,goal));
function pin(r,name){
 if(r.clients?.bound(name))r.clients.verify(name);
 const m=r.c.memberRoute(name);
 check(m?.authorized&&m.online&&m.noExtraCost&&m.billing==='subscription'&&!m.meter&&!m.manual&&m.readOnlyVerified&&
   ['cli','local'].includes(m.location)&&(m.location!=='cli'||r.config.managed||m.cli.overnightConsent),'未批准的无人值守路线');
 return {name,cli:m.location==='cli',route:m.id,target:m.target,model:m.model,effort:m.effort,seal:routeKey(m),session:sessionKey(m),expires:m.expiresAt||null};
}
function sameSeat(current,prior){
 const {expires,...rest}=current,{expires:old,...saved}=prior;
 return json(rest)===json(saved)&&(!expires||expires>Date.now()&&expires>=(old||Infinity));
}
function claimed(r,source,sourceId,goal){
 const p=project(r),x={sourceId,fingerprint:hash(goal.trim().normalize('NFC'))};
 x.identity=identity(p,source,x);
 return tx(get=>!!(known(get,p,x)||held(get,p,goal)),true);
}
function preview(r,room,d,inbox){
 const p=project(r),b=r.c.board(),prefs=r.c.settings(),until=Date.parse(d.until);
 check(!r.c.preferences().paused&&b.groups.some(g=>g.id===room&&!g.archived&&!g.deleted),'会话不可用或派发已暂停');
 check(Object.keys(d).every(k=>['source','revision','items','until','budget','parallel','observe'].includes(k)),'不支持的周期授权字段');
 check(d.parallel===undefined||Number.isSafeInteger(d.parallel)&&d.parallel>=1&&d.parallel<=6,'并发数仅限 1 至 6');
 check(G.safe(d.source,200)&&G.safe(d.revision,120)&&Array.isArray(d.items)&&d.items.length&&d.items.length<=64,'缺少来源、版本或条目');
 check(/T.*(?:Z|[+-]\d\d:\d\d)$/.test(d.until)&&until>Date.now()&&Number.isSafeInteger(d.budget)&&d.budget>0&&d.budget<=Math.min(310,prefs.night+prefs.kimi),'请核对绝对截止和预算');
 const seats={},seen=new Set(),ids=new Set(),items=[];
 const sample=observation.preview(d,until);
 for(const a of d.items){
  check(/^[a-zA-Z0-9_-]{1,48}$/.test(a.id)&&!ids.has(a.id)&&G.safe(a.goal,3000)&&G.safe(a.sourceId||a.locator,200),'条目标识、定位或原文无效');
  const after=a.after??[];
  check(Array.isArray(after)&&after.every(id=>ids.has(id)),'依赖必须在前');
  ids.add(a.id);
  const x={id:a.id,sourceId:a.sourceId,locator:a.locator,goal:a.goal,after,author:a.author,reviewer:a.reviewer,fallback:a.fallback,
   requirement:a.requirement||'text',redo:a.redo===true,fingerprint:hash(a.goal.trim().normalize('NFC')),state:'waiting'};
  x.identity=identity(p,d.source,x);
  check(typeof a.id==='string'&&(!a.sourceId||G.safe(a.sourceId,200))&&(!a.locator||G.safe(a.locator,200))&&!seen.has(x.identity)&&!seen.has(x.fingerprint),'重复或歧义来源，未派发');
  seen.add(x.identity);seen.add(x.fingerprint);
  x.names=[x.author,...(x.fallback?[x.fallback]:[]),...(x.reviewer?[x.reviewer,'triage']:[])];
  try{
   check(!Object.keys(a).some(k=>!['id','sourceId','locator','goal','after','author','reviewer','fallback','requirement','redo','allowed','files','commands','retries','notBefore','audit'].includes(k))&&a.allowed===true&&
     (native.native(x)||a.retries===undefined&&['text','patch'].includes(x.requirement)&&(!a.commands&&!a.files||x.requirement==='patch'))&&(!x.fallback||x.reviewer),'缺授权或要求不支持');
   observation.prepare(x,a,sample,until);
   for(const name of x.names){
    check(typeof name==='string'&&/^(?:(?:work|lead|review)(?:\.[\w-]{1,32})?|triage)$/.test(name),'席位无效');
    seats[name]??=pin(r,name);
   }
   check(x.author!=='triage'&&new Set(x.names.map(n=>seats[n].session)).size===x.names.length,'参与修改者不可盲审');
   if(native.native(x))native.preview(r,x,a);
   check(x.names.every(n=>!seats[n].expires||seats[n].expires>Date.now()),'授权已到期');
   if(x.requirement==='patch'){
    check(x.reviewer&&r.config.projectRoot&&!r.config.demo&&!r.config.libraryOnly&&Array.isArray(a.files)&&a.files.length,'修改需授权目录、文件和盲审');
    x.spec={files:a.files.join(','),tasks:a.commands?.join(',')||'-',sub:'.'};
    const q=X.grant(r.config.projectRoot,x.spec,true);
    x.selection=q.selection;x.tasks=q.tasks;
   }
   check(x.names.every(n=>!b.blockedTargets.includes(seats[n].target)&&!r.c.positions().find(s=>s.name===n)?.grant),'额度不足');
   check(!x.reviewer||(native.native(x)?d.budget>=3&&prefs.night>=2&&prefs.kimi>=1:d.budget>=4&&prefs.day>=2&&prefs.kimi>=2),'组队预算不足');
  }catch(e){x.state='blocked';x.reason=e.message}
  items.push(x);
 }
 if(r.watchHost)check(items.every(x=>!x.reviewer||native.native(x))&&!r.watchDelivery,'独立核心只处理确认过的本群文本或原生副本任务。');
 const run={runId:uuid(),...(r.watchHost?{hosted:true}:{}),destination:r.watchDelivery?.destination||null,project:p,room,directory:r.config.projectRoot||'',workspace:workspace(r),generation:b.generation,
  source:d.source,revision:d.revision,until,deadline:iso(until),display:london(until),budget:d.budget,
  seats,items,prefs,supervised:true,parallel:d.parallel??2,...(sample?{observation:sample}:{}),floor:Math.max(prefs.finish,b.floor||0),calls:[],state:'running'};
 if(inbox){
  check(!r.watchHost&&!r.watchDelivery&&!r.config.demo&&sample&&items.length<=4&&
   items.every(x=>x.requirement==='text'&&x.reviewer&&!x.redo)&&inbox.revision===run.revision,
   '待办仅支持逐项复核的文字交付');
  run.inbox=inbox;run.floor=Math.max(15,run.floor);
 }
 tx(get=>{
  for(const x of items){
   const old=known(get,p,x);
   if(x.state==='waiting'&&x.names.some(n=>floor(get,run,seats[n].target))){
    x.state='blocked';x.reason='已达额度底线';
   }
   if(old&&(!x.redo||old.uncertain)||held(get,p,x.goal)){
    x.state='blocked';x.reason='已有来源、执行权或原单待核对';x.previous=old?.runId;
   }
  }
 },true);
 check(items.some(x=>!x.after.length&&x.state==='waiting'),'没有可派发项，请核对授权、来源和依赖');
 return run;
}
function commit(r,run){
 check(!!r.watchHost===!!run.hosted&&run.project===project(r),'执行核心变化');
 check(run.destination===(r.watchDelivery?.destination||null)&&run.workspace===workspace(r)&&run.generation===r.c.board().generation,'授权变化');
 if(run.drive)check(!run.destination&&run.drive.seal===require('./desk-outbox.cjs').offer(r.config,run.items.map(x=>x.goal).join('\n'))?.seal,'归档授权变化');
 for(const x of run.items.filter(x=>x.state==='waiting')){
  for(const n of x.names)check(json(pin(r,n))===json(run.seats[n]),'指纹变化');
  if(x.selection)X.unchanged(x.selection);
  if(native.native(x))native.seal(x,run.until);
 }
 return tx((get,put)=>{
  if(run.inbox){
   require('./drive-inbox.cjs').guard(get,run);
   check(!low(get,run),'已到周额度保留线，未开始');
  }
  const last=get(index(run.project,run.hosted)),other=get(index(run.project,!run.hosted)),now=Date.now();
  check(!other||get(key(other.id))?.end,'另一核心正在处理同项目批次');
  check(now<run.until&&!get(key(run.runId))&&(!last||get(key(last.id)).end),'已有批次或截止');
  const groups=(get('pi:groups04:'+hash(run.project))||[]).map(id=>get('pi:group04:'+id));
  check(!groups.some(g=>!g.result&&g.phase!=='archived'&&run.items.some(x=>x.state==='waiting'&&x.goal===g.goal)),'同一事项正在组队');
  run.start=iso(now);run.seq=(last?.seq||0)+1;
  for(const x of run.items.filter(x=>x.state==='waiting')){
   const old=known(get,run.project,x);
   check((!old||x.redo&&!old.uncertain)&&!held(get,run.project,x.goal),'重复来源，请重新核对');
   x.until=Math.min(run.until,...x.names.map(n=>run.seats[n].expires??Infinity),x.selection?now+3600000:Infinity,x.scope?.until??Infinity);
   if(x.scope)x.scope.until=x.until;
   check(!x.notBefore||x.notBefore<x.until,'取样时间超出岗位授权期限');
   const claim={runId:run.runId,id:x.id,fingerprint:x.fingerprint,revision:run.revision,uncertain:true};
   put(x.identity,claim);put(content(run.project,x),claim);put(lock(run.project,x.goal),claim);
   x.claimed=true;
  }
  observation.sample(run,now);
  const prior=last&&get(key(last.id));
  if(prior?.inbox&&prior.end&&prior.project===run.project)put(archivedRoom(run.project,prior.room),{id:prior.runId});
  put(index(run.project,run.hosted),{id:run.runId,seq:run.seq});put(key(run.runId),run);
  return run.runId;
 });
}
function valid(run,x,now=Date.now()){
 return run?.state==='running'&&x?.state==='running'&&(!x.notBefore||now>=x.notBefore)&&now<x.until&&now<run.until;
}
function allowed(g){
 if(!g.meta.watch)return true;
 const run=read(g.meta.watch);
 return valid(run,run?.items.find(x=>x.group===g.id))&&!run.cutoff;
}
function permits(get,j,generation){
 if(!j.watch)return true;
 const run=get(key(j.watch)),x=run.items.find(x=>x.id===j.watchItem);
 return run.generation===generation&&valid(run,x)&&!floor(get,run,j.target)&&run.calls.some(a=>a.job===j.id&&a.state==='reserved');
}
function reserve(get,put,j,q,route){
 const group=q.teamLease&&get('pi:group04:'+q.teamLease.group);
 const id=group?.meta.watch||q.watch?.runId;
 if(!id)return;
 const run=get(key(id)),x=run?.items.find(x=>group?x.group===group.id:x.task===j.task);
 check(valid(run,x)&&run.project===json([j.project,!!j.demo])&&run.room===j.group&&
  q.uiApproval?.generation===run.generation&&x.names.includes(j.position)&&run.seats[j.position].seal===j.routeHash&&!route.meter&&route.noExtraCost&&
  !q.web&&!q.nativeSearch&&!q.attachment&&!q.sessionRef&&!q.sourceScope&&!j.pluginLead&&
  (native.native(x)?!group&&!x.job&&native.matches(q,x):
   !q.nativeGrant&&(group?group.goal===x.goal:!x.reviewer&&x.author===j.position&&!x.job&&q.prompt===observation.prompt(x))),'批次权限、绑定或截止已变化');
 const used=run.calls.filter(a=>a.state!=='released'),desk=j.position==='triage';
 check(used.length<run.budget&&used.filter(a=>a.desk===desk).length<(desk?run.prefs.kimi:run.prefs.night),'批次预算已用尽');
 check(!floor(get,run,j.target),'批次额度底线');
 j.watch=id;j.watchItem=x.id;j.watchUntil=x.until;
 if(!group)x.job=j.id;
 run.calls.push({job:j.id,number:j.number,item:x.id,seat:j.position,desk,state:'reserved',at:iso(Date.now())});
 put(key(id),run);
}
function low(get,run){
 if(!run.inbox)return false;
 const q=require('./quota.cjs'),p=JSON.parse(run.project)[0];
 return ['codex',...new Set(Object.values(run.seats).map(s=>s.target))].some(t=>{
  const remaining=q.weeklyRemaining(get,p,t);
  return remaining!=null&&q.belowWeeklyFloor(remaining,run.floor);
 });
}
function floor(get,run,target){
 if(run.inbox)return !!run.cutoff||low(get,run)||
  require('./quota.cjs').limits(get,JSON.parse(run.project)[0],target,0,run.prefs.five,run.floor,true).holds.length>0;
 return require('./quota.cjs').limits(get,JSON.parse(run.project)[0],target,run.floor,run.prefs.five,0,true).holds.length>0;
}
function settle(get,put,j){
 if(!j.watch)return;
 const run=get(key(j.watch)),a=run.calls.find(a=>a.job===j.id);
 const state=j.state==='blocked'&&['verified_not_sent','not_started'].includes(j.reason)?'released':j.dispatched?'spent':active(j)?'reserved':'released';
 if(a.state!==state){a.state=state;put(key(j.watch),run)}
}
module.exports={preview,claimed,low,commit,latest,listed,visible,read,permits,reserve,settle,allowed,london,held,index,project,lock};

function edit(id,fn){
 return tx((get,put,del)=>{
  const run=get(key(id)),before=json(run);
  const out=fn(run,get,put,del);
  if(before!==json(run))put(key(id),run);
  return out;
 });
}
function release(run,x,get,put,del){
 if(!x.claimed)return;
 const k=lock(run.project,x.goal),v=get(k);
 if(v?.runId!==run.runId)return;
 const record={...v,uncertain:x.state==='unknown'||!!x.pending,state:x.state,digest:x.evidence?.digest};
 put(x.identity,record);put(content(run.project,x),record);
 if(!record.uncertain)del(k);
}
function finish(id,item,state,reason,evidence,pending=false,product){
 edit(id,(run,get,put,del)=>{
  const x=run.items.find(a=>a.id===item);
  if(run.end||!['running','waiting'].includes(x.state))return;
  if(state==='accepted'&&!valid(run,x))return;
  if(state==='accepted'){
   x.product=product;
   if(run.inbox)run.observation.probes.push({stream:'products',sequence:run.observation.probes.length+1,
     passed:1,failed:0,digest:evidence.digest,at:iso(Date.now())});
  }
  delete x.decision;
  Object.assign(x,{state,reason,evidence,pending,finished:iso(Date.now())});
  release(run,x,get,put,del);
 });
}
function stop(r,id,why='stopped'){
 const run=read(id);
 check(run?.project===project(r),'批次不匹配');
 if(run.end)return drain(r,run);
 // Validate local artifacts and original tickets once more at handoff. This
 // is a read of already retained evidence, not a renewal of the file grant.
 const invalid=new Set();
 if(why==='completed'||why==='partial'||why==='deadline'||why==='quota'){
  for(const x of run.items.filter(x=>x.state==='accepted')){
   try{
    if(x.after.some(k=>invalid.has(k))||!proofCurrent(r,x,run))invalid.add(x.id);
   }catch{invalid.add(x.id)}
  }
  if(invalid.size&&why==='completed')why='partial';
 }
 const delivery=require('./watch-delivery.cjs'),verification=delivery.verify(r,run);
 const safe=run.items.filter(x=>x.state==='accepted'&&!invalid.has(x.id)&&!x.pending);
 const safeVerification=run.inbox&&why==='quota'&&safe.length?delivery.verify(r,{...run,items:safe,
   calls:run.calls.filter(a=>safe.some(x=>x.id===a.item))}):null;
 if(why==='completed'&&verification.issues.length)why='partial';
 edit(id,(v,get,put,del)=>{
  if(v.end)return;
  for(const x of v.items)if(x.state==='accepted'&&invalid.has(x.id)){
   x.state='blocked';x.reason='交付前复读未通过，原单、候选或上游产物已变化';
   delete x.product;
   // Accepted items have already released the execution lock.
   for(const k of [x.identity,content(v.project,x)]){
    const claim=get(k);
    if(claim?.runId===v.runId&&claim.id===x.id)put(k,{...claim,state:x.state});
   }
  }
  for(const x of v.items)if(['running','waiting'].includes(x.state)){
   x.pending=x.state==='running';x.state=why;x.reason=why;
   release(v,x,get,put,del);
  }
  const now=Date.now();
  observation.sample(v,now,true);
  v.state=why;v.end=iso(now);v.verification=verification;
  if(safeVerification)v.safeVerification=safeVerification;
 });
 drain(r,read(id));
}
function drain(r,run){
 for(const x of run.items.filter(x=>x.pending)){
  if(x.group){
   X.R.cancel(x.group);
   const g=G.read(x.group);
   if(g&&!g.paused&&!g.result&&g.phase!=='archived')G.update(g.id,o=>{
    o.paused=true;o.stopped=true;o.reason=x.reason;if(o.meta.patch)o.meta.patch.revoked=true;G.event(o,'watch-stop');
   });
  }
  r.c.stopWatch(run.runId,x.id,run.room);
  const jobs=run.calls.filter(a=>a.item===x.id).map(a=>r.c.job(a.job));
  const receipts=jobs.map(j=>({number:j.number,state:j.state,digest:j.output&&hash(j.output),finished:j.finished}));
  edit(run.runId,(v,get,put,del)=>{
   const item=v.items.find(i=>i.id===x.id);
   item.receipts=receipts;
   if(!jobs.some(active)&&!X.R.live.has(x.group)){
    item.pending=false;release(v,item,get,put,del);
   }
  });
 }
}
function pass(g){
 if(!g?.result||!g.reviewer||!g.items.length||g.result.version!==g.version||g.result.digest!==G.manifest(g)||g.phase!=='published'||
   g.review?.digest!==g.result.digest||g.approval?.digest!==g.result.digest||!g.review.number||
   g.items.some(i=>i.by===g.reviewer||i.status!=='done'||i.digest!==hash(i.text))||
   g.events.some(e=>e.type==='claimed'&&e.seat===g.reviewer))return false;
 if(g.meta.patch&&!X.verify(g))return false;
 return g.result.verified===true||(!g.meta.watch&&g.accepted===g.version);
}
function openGroup(r,run,x){
 const id=uuid().slice(0,8),{author,reviewer,fallback}=x;
 const members=[author,...(fallback?[fallback]:[])];
 const meta={watch:run.runId,task:uuid(),generation:run.generation,workspace:run.workspace,
  bindings:Object.fromEntries(r.c.positions().filter(s=>x.names.includes(s.name)).map(({name:n})=>[n,run.seats[n].seal])),
  specified:[{seat:author,ask:x.goal,...(fallback?{fallback:[fallback]}:{})}],standby:members.slice(1),
  reviewer,day:run.prefs.day,kimi:run.prefs.kimi,extra:false};
 if(x.spec){
  X.unchanged(x.selection);
  meta.patch=X.grant(run.directory,x.spec);
  check(json(meta.patch.tasks)===json(x.tasks),'命令签名已变化');
  meta.patch.until=Math.min(x.until,meta.patch.until);
 }
 G.create({id,goal:x.goal,members,project:run.project,room:run.room,meta,
  budget:Math.min(18,run.prefs.day+run.prefs.kimi,run.budget)},(get,put)=>{
   const v=get(key(run.runId)),a=v.items.find(i=>i.id===x.id);
   check(!v.items.some(i=>i.group&&i.state==='running')&&a.state==='waiting'&&v.state==='running'&&Date.now()<a.until,'认领发生变化');
   Object.assign(a,{state:'running',group:id,started:iso(Date.now())});put(key(v.runId),v);
  });
}
function launchLight(r,run,x,schedule){
 const task=uuid(),id=run.runId;
 if(native.native(x)&&x.candidate)native.current(r,run,x);
 observation.capture(run,x);
 const request=native.native(x)?native.request(r,x):{position:x.author,prompt:observation.prompt(x),phase:'execute'};
 const a=A.prepare(r,{task,...request,watch:{runId:id}},undefined,
  {...A.scope(run.room,run.generation),seatOnly:true});
 check(!a.paid&&!a.plugins,'仅限订阅文本');
 if(!edit(id,v=>{
  const item=v.items.find(i=>i.id===x.id);
  if(item.state!=='waiting'||v.end||Date.now()>=item.until||item.stage!==x.stage||
    v.items.filter(y=>y.state==='running').length>=(v.parallel??Infinity))return false;
  if(x.audit)Object.assign(item,{measurement:x.measurement,measurementHash:x.measurementHash});
  Object.assign(item,{state:'running',task,started:item.started||iso(Date.now()),attemptAt:iso(Date.now())});return true;
 }))return;
 // A lost reply is reconciled by task/job, never by submitting the same prompt again.
 Promise.resolve().then(()=>r.submit(a.q)).catch(()=>{
  if(!read(id).items.find(i=>i.id===x.id).job)finish(id,x.id,'blocked','未取得原单，请核对');
 }).finally(schedule);
}
function proofCurrent(r,x,run){
 if(native.native(x))return native.current(r,run,x)&&x.evidence.digest===x.candidate.digest&&
   x.product?.summary===x.candidate.text&&json(x.product.files)===json(x.candidate.files)&&
   (!x.reviewer||x.review?.pass&&x.acceptance?.pass&&x.product.review===x.review.note&&x.product.desk===x.acceptance.note);
 if(x.group){
  const g=G.read(x.group);
  return pass(g)&&g.result.digest===x.evidence.digest&&g.version===x.evidence.version&&
   json(x.product)===json(g.items.map(i=>({id:i.id,digest:i.digest,body:i.text})));
 }
 const j=r.c.job(x.job);
 return j.state==='returned'&&!j.stopRequested&&j.task===x.task&&j.group===run.room&&j.watch===run.runId&&
  j.watchItem===x.id&&j.number===x.evidence.number&&j.version===x.evidence.version&&j.output&&
  j.output===x.product&&hash(j.output)===x.evidence.digest&&j.digest===x.evidence.digest&&
  (!x.audit||hash(json(x.measurement))===x.measurementHash);
}
function inspectNative(r,run,x,j){
 const id=run.runId,stage=x.stage;
 if(!active(j)&&!j.closed)r.c.closePosition(j.id);
 if(j.state==='unknown'||j.stopRequested||j.state==='cancelled'){
   const code=observedReason(j);
   const reason=code?require('./chat-view.cjs').friendly(code):'原单未知或已停止，未重发';
   return finish(id,x.id,j.state==='unknown'?'unknown':'blocked','#'+j.number+' '+reason,
    {kind:x.requirement,number:j.number,stage,state:j.state,code});
 }
 let checked;
 try{checked=native.inspect(r,run,x,j)}
 catch(e){checked={reject:e.message}}
 const record={stage,number:j.number,state:j.state,reason:checked?.reject,at:iso(Date.now())};
 x.history.push(record);
 if(checked?.reject){
   const used=run.calls.filter(a=>a.state!=='released').length;
   if((x.repairs||0)>=x.retryLimit||used+(x.reviewer?3:1)>run.budget||Date.now()>=x.until||
      !['returned','failed','blocked'].includes(j.state)||!G.safe(checked.reject,600)||
      ['native_scope_changed','native_read_violation','native_sensitive_output','not_permitted'].includes(j.reason)){
     edit(id,v=>{const i=v.items.find(i=>i.id===x.id);if(i.job===j.id)i.history=x.history});
     return finish(id,x.id,'blocked',G.safe(checked.reject,600)?checked.reject:'原生候选无法核验');
   }
   x.stage='author';x.repairs=(x.repairs||0)+1;x.correction=checked.reject;
   if(x.fallback&&stage==='author')x.performer=x.fallback;
   delete x.candidate;delete x.review;delete x.acceptance;
 }
 edit(id,v=>{
   const i=v.items.find(i=>i.id===x.id);
   if(v.end||i.state!=='running'||i.job!==j.id||i.stage!==stage)return;
   Object.assign(i,x);
   if(!x.candidate)delete i.candidate;
   if(!x.review)delete i.review;
   if(!checked?.evidence){delete i.job;delete i.task;i.state='waiting'}
 });
 if(checked?.evidence)finish(id,x.id,'accepted',undefined,checked.evidence,false,checked.product);
}
function observedReason(j){
 // Preserve only bounded, host-owned reason codes, never provider text.
 return ['worker_missing','native_scope_changed','native_transport_unknown','native_evidence_unknown',
  'native_record_unknown','tool_request_unexecuted'].includes(j.reason)?j.reason:undefined;
}
function inspect(r,run,x){
 const id=run.runId;
 if(x.job){
  const j=r.c.job(x.job);
  if(active(j)&&j.state!=='unknown')return;
  if(native.native(x))return inspectNative(r,run,x,j);
  let failed=!!require('./night-progress.cjs').problem(j.output)||
    require('./desk-quality.cjs').claimedExecution(j.output)||
    require('./night-progress.cjs').needsExecution(x.goal)&&!/(?:仅|只)(?:是|要|作|做|需)?(?:方案|建议|分析|文字|评审)|(?:禁止|不|无需)运行/.test(x.goal);
  try{const data=JSON.parse(j.output);failed||=data?.verified===false||data?.pass===false}catch{}
  const ok=!failed&&j.output&&j.digest===hash(j.output)&&j.state==='returned'&&!j.stopRequested&&j.task===x.task&&j.watch===id&&j.version===1&&
   j.routeHash===run.seats[x.author].seal&&G.safe(j.output)&&j.finished<=x.until;
  if(!active(j)&&!j.closed)r.c.closePosition(j.id);
  const code=observedReason(j);
  const reason=j.state==='unknown'?'#'+j.number+' '+(code?require('./chat-view.cjs').friendly(code):'原单待核对，未重发'):'原单未通过文本核验';
  finish(id,x.id,ok?'accepted':j.state==='unknown'?'unknown':'blocked',ok?undefined:reason,
   {number:j.number,version:j.version,digest:j.output&&hash(j.output),kind:'text',state:j.state,code},false,j.output);
 }else if(x.group){
  const g=G.read(x.group);
  if(!g||g.meta.watch!==id)return finish(id,x.id,'unknown','Group 不匹配');
  if(g.result){
   check(g.review?.number&&g.approval?.number,'缺少独立验收原单');
   const j=r.c.job(g.review.number),a=r.c.job(g.approval.number);
   const evidence=t=>{
    const d=require('../strict-json.cjs').parseStrictJson(t.output.trim().replace(/^`{3}(?:json)?\s*|\s*`{3}$/gi,''));
    return t.digest===hash(t.output)&&t.routeHash===run.seats[t.position].seal&&t.task===g.meta.task&&
     d.digest===g.result.digest&&d.pass===true&&d.verified!==false;
   };
   const ok=pass(g)&&j.position===x.reviewer&&a.position==='triage'&&[j,a].every(t=>t.state==='returned'&&t.team?.group===g.id&&t.watch===id&&t.finished<=x.until&&evidence(t));
   finish(id,x.id,ok?'accepted':'blocked',ok?undefined:'候选版本或独立验收证据不足',
    {version:g.version,digest:g.result.digest,review:g.review.number,accept:g.approval.number,kind:x.requirement,commands:g.meta.patch?X.current(g)?.commands.map(c=>({id:c.id,exit:c.code,digest:hash(json(c.summary||[]))})):undefined},false,g.items.map(i=>({id:i.id,digest:i.digest,body:i.text})));
  }else if(g.paused||['blocked','archived'].includes(g.phase)||g.reason&&!/排队等待|改动已备好/.test(g.reason)&&!X.R.live.has(g.id)&&!G.running(g)){
   finish(id,x.id,'blocked',g.reason||'Group 已暂停',undefined,true);
  }else if(g.reason?.includes('未知'))finish(id,x.id,'unknown',g.reason,undefined,true);
  else if(X.awaiting(g))edit(id,v=>{v.items.find(i=>i.id===x.id).decision='请在讨论串核对候选并确认应用'});
 }else if(Date.now()-Date.parse(x.attemptAt||x.started)>15000)finish(id,x.id,'unknown','中断于认领后，请核对原单');
}
function advance(r,schedule,dispatch=true){
 let run=latest(r);
 if(!run)return Infinity;
 const id=run.runId;
 if(observation.due(run,Date.now()))edit(id,v=>observation.sample(v,Date.now()));
 // Freeze reservations first. Outstanding calls may report for a bounded
 // interval. Never count a single returned author draft as an accepted item.
 if(!run.end&&run.inbox&&(run.cutoff||tx(get=>low(get,run),true))){
  if(!run.cutoff)edit(id,v=>{v.cutoff=Date.now()});
  run=read(id);
  for(const x of run.items.filter(x=>x.state==='running'&&x.group&&G.read(x.group)?.result)){
   try{inspect(r,run,x)}catch{}
  }
  run=read(id);
  if(Date.now()<Math.min(run.until,run.cutoff+90000)&&run.calls.some(c=>c.state==='reserved'&&active(r.c.job(c.job)))){
   require('./watch-delivery.cjs').publish(run);return Date.now()+1000;
  }
  stop(r,id,'quota');run=read(id);
 }
 if(!run.end&&Date.now()>=run.until){
   run=read(id);
   const settled=run.observation&&!run.items.some(x=>['waiting','running'].includes(x.state));
   stop(r,id,settled?(observation.completed(run)?'completed':'partial'):'deadline');
 }
 run=read(id);
 drain(r,run);
 if(!run.end){
  const board=r.c.board();
  if(run.hosted&&(board.generation!==run.generation||!board.groups.some(g=>g.id===run.room&&!g.archived&&!g.deleted))){
    stop(r,id,'stopped');
    require('./watch-delivery.cjs').publish(read(id));
    return Infinity;
  }
  for(const x of run.items.filter(i=>['running','waiting'].includes(i.state))){
   try{
    check(Date.now()<x.until,'逐项权限到期，需重新确认');
    if(x.notBefore&&Date.now()<x.notBefore)continue;
    check(workspace(r)===run.workspace,'项目目录变化');
    check(x.names.every(n=>!board.blockedTargets.includes(run.seats[n].target))||x.state==='running','已达当前额度底线');
    for(const n of x.names){
     check(sameSeat(pin(r,n),run.seats[n]),n+' 指纹变化，需人工确认');
    }
    if(x.state==='running'){
     inspect(r,run,x);continue;
    }
    const deps=x.after.map(k=>run.items.find(i=>i.id===k));
    if(deps.some(i=>!['waiting','running','accepted'].includes(i.state)))throw Error('依赖未通过 '+x.after.join(','));
    check(deps.every(i=>i.state!=='accepted'||proofCurrent(r,i,run)),'上游已验收产物变化');
    if(deps.some(i=>i.state!=='accepted')||!dispatch||board.paused||r.c.preferences().paused)continue;
    if(x.reviewer&&run.items.some(i=>i.group&&i.state==='running'))continue;
    if(run.items.filter(i=>i.state==='running').length>=(run.parallel??Infinity))continue;
    check(board.generation===run.generation,'项目授权变化，请重新确认');
    const used=run.calls.filter(a=>a.state!=='released').length;
    check(used+(native.native(x)?native.cost(x):x.reviewer?4:1)<=run.budget,'批次预算不足');
    const seats=r.c.positions().filter(s=>x.names.includes(s.name));
    check(!seats.some(s=>s.busyState==='unknown'),'席位原单未知，请核对');
    if(seats.some(s=>s.state==='busy'))continue;
    if(x.reviewer&&!native.native(x))openGroup(r,run,x);else launchLight(r,run,x,schedule);
    schedule();break;
   }catch(e){
    const fresh=read(id).items.find(i=>i.id===x.id);
    if(fresh.state===x.state)finish(id,x.id,'blocked',e.message,undefined,x.state==='running');
   }
  }
  run=read(id);
  if(!run.observation&&!run.items.some(x=>['waiting','running'].includes(x.state))){
   stop(r,id,run.items.every(x=>x.state==='accepted')?'completed':'partial');
  }
 }
 run=read(id);
 const delivery=require('./watch-delivery.cjs');
 delivery.publish(run);
 if(run.end)delivery.bind(run,r);
 const io=r.watchHost&&run.end?require('./desk-outbox.cjs').advance(r,schedule):Infinity;
 if(run.end&&run.destination&&r.watchDelivery?.destination===run.destination)delivery.once(run.runId,r.watchDelivery);
 const deadlines=run.items.filter(x=>['waiting','running'].includes(x.state)).map(x=>x.notBefore>Date.now()?x.notBefore:x.until);
 if(run.observation&&!run.end)deadlines.push(run.observation.next,run.until);
 return run.end&&!run.items.some(x=>x.pending&&x.receipts?.some(j=>['reserved','running','waiting'].includes(j.state)))?io:Math.min(Date.now()+2000,...deadlines,io);
}
async function command(r,room,input,confirm,options,draft,inbox,valid=()=>{}){
 const op=draft?'':input.slice(7).trim(),run=visible(r,room);
 if(op==='retry'){
  if(run?.drive&&run.end){
   const row=require('./watch-delivery.cjs').receipt(run),box=require('./desk-outbox.cjs');
   if(row?.refs)return row.refs.map(ref=>{
    try{return box.retry(r,ref)}catch{return require('./desk-drive.cjs').archiveLabel(ref)}
   }).join('\n');
   return box.retry(r,row?.ref);
  }
  check(run?.room===room&&run.end&&run.destination&&r.watchDelivery?.destination===run.destination,'需要本项目已批准的交付目录');
  return (await require('./watch-delivery.cjs').deliver(run.runId,r.watchDelivery)).state;
 }
 if(op==='status'||op.startsWith('stop ')){
  check(run?.room===room,'没有本群批次');
  if(op!=='status'){check(op==='stop '+run.runId,'请核对批次 ID');stop(r,run.runId)}
  const v=read(run.runId);
  const receipt=require('./watch-delivery.cjs').receipt(v);
  return [...(v.inbox?[v.inbox.title+' · '+v.inbox.section,'Desk 分工 #'+v.inbox.plan.number+'（另计 1 次）']:[]),v.runId,v.display,v.state,...(receipt?.label?[receipt.label,receipt.link]:[]),...(v.observation?['采样 '+v.observation.samples+' 次 · 漏采 '+v.observation.gaps+
    ' 次 · 调用 '+v.calls.filter(j=>j.state!=='released').length+'/'+v.budget]:[]),
    ...v.items.map(x=>[x.id,x.state,x.reason||x.decision].join(' '))].join('\n');
 }
 const v=preview(r,room,draft||require('../strict-json.cjs').parseStrictJson(op),inbox);
 // Only a human-facing approval creates a Drive grant. A work order or
 // a model response cannot provide a destination, credential or adapter.
 if(!v.destination&&!r.config.demo){
  const goal=v.items.map(x=>x.goal).join('\n');
  const grant=require('./desk-outbox.cjs').offer(r.config,goal);
  if(grant)v.drive=grant;
 }
 if(inbox){
  check(v.drive&&!v.destination&&v.items.every(x=>x.state==='waiting')&&inbox.seal===v.drive.seal,'归档、权限或额度变化，未派发');
 }
 const subscriptions=Object.values(v.seats).filter(m=>m.cli&&v.items.some(x=>x.state==='waiting'&&x.names.includes(m.name)));
 const msg=[...(inbox?['Drive 领单 · '+inbox.title+' / '+inbox.section,'Desk 分工 #'+inbox.plan.number+' · 已用 1 次，以下为后续预算']:[]),...(draft?['自主值守 · '+v.items.length+' 项 · 仅文字 · '+(v.items.some(x=>x.after.length)?'按顺序验收，不传递正文':'各项独立')+' · '+(v.items[0].reviewer?'逐项盲审':'仅核验交付')]:[]),
  '一次授权 · 仅已批准订阅 · 修改应用另行确认 · 本次守护可恢复意外退出的核心',v.source+' @ '+v.revision,v.directory||v.project,inbox?'全部验收后自动分别归档成果和执行报告至私有 Drive「'+v.drive.title+'」，逐份核对正文。周余量低于 '+v.floor+'% 时停止发新单，只回传已验收部分。正文之外的过程记录留在本机。不改待办，不写 GitHub。':v.drive?'仅全部验收后归档最终文字成果到私有 Drive「'+v.drive.title+'」并核对正文。源码、隔离文件和过程回件留在本机。中断后 24 小时内可续传，写“不上传”关闭。':v.destination?'回传 '+v.destination:'不外发',
  '总调用 ≤ '+v.budget+' · 同时进行 ≤ '+v.parallel+' 项 · 周底线 '+v.floor+'% 五小时 '+v.prefs.five+'%',v.display,
  ...(v.observation?['持续观测至截止，每 '+v.observation.seconds+' 秒记录进度，观测组 '+v.observation.streams.join('、')+'。仅标有取样的岗位接收本轮去标识计数和检查摘要，不发送日志正文。',
    ...v.items.filter(x=>x.audit||x.notBefore).map(x=>x.id+' · '+(x.audit?'取样 · ':'')+(x.notBefore?iso(x.notBefore):'立即'))]:[]),
  ...(v.items.some(native.native)?['原生工具仅访问指定文件的隔离副本，最长一小时。模型将看到文件内容。独立复核和 Desk 仅收候选说明与差异。候选保存在本机，不自动写回、不联网、不运行项目代码。']:[]),
  ...Object.values(v.seats).map(m=>[m.name,m.route,m.model,m.effort].join(' ')),
  ...v.items.map(x=>[x.id,x.state,x.reason,x.requirement,x.names.join('/'),x.spec?.files,x.draft?'隔离副本 '+x.draft.paths.join('、')+' · 最多补交 '+x.retryLimit+' 次':x.spec?'最长一小时，写入前核对差异':'仅文本',x.tasks?.map(t=>X.shown(t)).join(' / '),x.goal].join(' '))].join('\n');
 check(await confirm(msg,json(v,null,2),{kind:'night',text:input,subscriptions:subscriptions.map(m=>m.name+' · '+m.model)}),'未批准批次');
 check(subscriptions.every((_,i)=>options.subscriptions?.[i]===true),'请逐席确认无人值守订阅，未派发');
 if(inbox){
  valid();await require('./drive-inbox.cjs').recheck(r,inbox);valid();
 }
 return '批次已登记 · /watch status · /watch stop '+commit(r,v);
}
Object.assign(module.exports,{advance,command,stop,pass});
