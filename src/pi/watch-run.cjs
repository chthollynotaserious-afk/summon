'use strict';
// A run owns source claims, never a provider session. No external I/O in SQLite callbacks.
const {tx,check,hash}=require('../store.cjs'),{randomUUID:uuid}=require('node:crypto');
const G=require('./group.cjs'),X=require('./workspace-group.cjs'),A=require('./approval.cjs');
const {routeKey,sessionKey,active}=require('./control.cjs');
const json=JSON.stringify, key=id=>'pi:watch11:'+id, index=p=>key('project:'+hash(p));
const project=r=>json([r.config.project,!!r.config.demo]);
const workspace=r=>hash(json([r.config.projectRoot||'',r.config.workspace||[]]));
const iso=t=>new Date(t).toISOString();
const london=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',dateStyle:'full',timeStyle:'long'}).format(t)+' Europe/London '+new Intl.DateTimeFormat('en',{timeZone:'Europe/London',timeZoneName:'longOffset'}).formatToParts(t).find(x=>x.type==='timeZoneName').value.replace(/^GMT$/,'GMT+00:00');
const read=id=>tx(get=>get(key(id)),true);
const latest=r=>tx(get=>get(key(get(index(project(r)))?.id)),true);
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
function preview(r,room,d){
 const p=project(r),b=r.c.board(),prefs=r.c.settings(),until=Date.parse(d.until);
 check(!r.c.preferences().paused&&b.groups.some(g=>g.id===room&&!g.archived&&!g.deleted),'会话不可用或派发已暂停');
 check(Object.keys(d).every(k=>['source','revision','items','until','budget'].includes(k)),'不支持的周期授权字段');
 check(G.safe(d.source,200)&&G.safe(d.revision,120)&&Array.isArray(d.items)&&d.items.length&&d.items.length<=64,'缺少来源、版本或条目');
 check(/T.*(?:Z|[+-]\d\d:\d\d)$/.test(d.until)&&until>Date.now()&&Number.isSafeInteger(d.budget)&&d.budget>0&&d.budget<=Math.min(310,prefs.night+prefs.kimi),'请核对绝对截止和预算');
 const seats={},seen=new Set(),ids=new Set(),items=[];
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
   check(!Object.keys(a).some(k=>!['id','sourceId','locator','goal','after','author','reviewer','fallback','requirement','redo','allowed','files','commands'].includes(k))&&a.allowed===true&&['text','patch'].includes(x.requirement)&&(!a.commands&&!a.files||x.requirement==='patch')&&(!x.fallback||x.reviewer),'缺授权或要求不支持');
   for(const name of x.names){
    check(typeof name==='string'&&/^(work|lead|review)(\.\d+)?$|^triage$/.test(name),'席位无效');
    seats[name]??=pin(r,name);
   }
   check(x.author!=='triage'&&new Set(x.names.map(n=>seats[n].session)).size===x.names.length,'参与修改者不可盲审');
   check(x.names.every(n=>!seats[n].expires||seats[n].expires>Date.now()),'授权已到期');
   if(x.requirement==='patch'){
    check(x.reviewer&&r.config.projectRoot&&!r.config.demo&&!r.config.libraryOnly&&Array.isArray(a.files)&&a.files.length,'修改需授权目录、文件和盲审');
    x.spec={files:a.files.join(','),tasks:a.commands?.join(',')||'-',sub:'.'};
    const q=X.grant(r.config.projectRoot,x.spec,true);
    x.selection=q.selection;x.tasks=q.tasks;
   }
   check(x.names.every(n=>!b.blockedTargets.includes(seats[n].target)&&!r.c.positions().find(s=>s.name===n)?.grant),'额度不足');
   check(!x.reviewer||d.budget>=4&&prefs.day>=2&&prefs.kimi>=2,'组队预算不足');
  }catch(e){x.state='blocked';x.reason=e.message}
  items.push(x);
 }
 const run={runId:uuid(),destination:r.watchDelivery?.destination||null,project:p,room,directory:r.config.projectRoot||'',workspace:workspace(r),generation:b.generation,
  source:d.source,revision:d.revision,until,deadline:iso(until),display:london(until),budget:d.budget,
  seats,items,prefs,floor:Math.max(prefs.finish,b.floor||0),calls:[],state:'running'};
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
 check(run.destination===(r.watchDelivery?.destination||null)&&run.workspace===workspace(r)&&run.generation===r.c.board().generation,'授权变化');
 for(const x of run.items.filter(x=>x.state==='waiting')){
  for(const n of x.names)check(json(pin(r,n))===json(run.seats[n]),'指纹变化');
  if(x.selection)X.unchanged(x.selection);
 }
 return tx((get,put)=>{
  const last=get(index(run.project)),now=Date.now();
  check(now<run.until&&!get(key(run.runId))&&(!last||get(key(last.id)).end),'已有批次或截止');
  const groups=(get('pi:groups04:'+hash(run.project))||[]).map(id=>get('pi:group04:'+id));
  check(!groups.some(g=>!g.result&&g.phase!=='archived'&&run.items.some(x=>x.state==='waiting'&&x.goal===g.goal)),'同一事项正在组队');
  run.start=iso(now);run.seq=(last?.seq||0)+1;
  for(const x of run.items.filter(x=>x.state==='waiting')){
   const old=known(get,run.project,x);
   check((!old||x.redo&&!old.uncertain)&&!held(get,run.project,x.goal),'重复来源，请重新核对');
   x.until=Math.min(run.until,...x.names.map(n=>run.seats[n].expires??Infinity),x.selection?now+3600000:Infinity);
   const claim={runId:run.runId,id:x.id,fingerprint:x.fingerprint,revision:run.revision,uncertain:true};
   put(x.identity,claim);put(content(run.project,x),claim);put(lock(run.project,x.goal),claim);
   x.claimed=true;
  }
  put(index(run.project),{id:run.runId,seq:run.seq});put(key(run.runId),run);
  return run.runId;
 });
}
function valid(run,x,now=Date.now()){
 return run?.state==='running'&&x?.state==='running'&&now<x.until&&now<run.until;
}
function allowed(g){
 if(!g.meta.watch)return true;
 const run=read(g.meta.watch);
 return valid(run,run?.items.find(x=>x.group===g.id));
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
  !q.nativeGrant&&!q.web&&!q.nativeSearch&&!q.attachment&&!q.sessionRef&&!q.sourceScope&&
  (group?group.goal===x.goal:!x.reviewer&&x.author===j.position&&!x.job&&q.prompt===x.goal),'批次权限、绑定或截止已变化');
 const used=run.calls.filter(a=>a.state!=='released'),desk=j.position==='triage';
 check(used.length<run.budget&&used.filter(a=>a.desk===desk).length<(desk?run.prefs.kimi:run.prefs.night),'批次预算已用尽');
 check(!floor(get,run,j.target),'批次额度底线');
 j.watch=id;j.watchItem=x.id;j.watchUntil=x.until;
 if(!group)x.job=j.id;
 run.calls.push({job:j.id,number:j.number,item:x.id,seat:j.position,desk,state:'reserved',at:iso(Date.now())});
 put(key(id),run);
}
function floor(get,run,target){
 return require('./quota.cjs').limits(get,JSON.parse(run.project)[0],target,run.floor,run.prefs.five,0,true).holds.length>0;
}
function settle(get,put,j){
 if(!j.watch)return;
 const run=get(key(j.watch)),a=run.calls.find(a=>a.job===j.id);
 const state=j.state==='blocked'&&['verified_not_sent','not_started'].includes(j.reason)?'released':j.dispatched?'spent':active(j)?'reserved':'released';
 if(a.state!==state){a.state=state;put(key(j.watch),run)}
}
module.exports={preview,commit,latest,read,permits,reserve,settle,allowed,london,held,index,project,lock};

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
  if(state==='accepted')x.product=product;
  delete x.decision;
  Object.assign(x,{state,reason,evidence,pending,finished:iso(Date.now())});
  release(run,x,get,put,del);
 });
}
function stop(r,id,why='stopped'){
 const run=read(id);
 check(run?.project===project(r),'批次不匹配');
 edit(id,(v,get,put,del)=>{
  if(v.end)return;
  v.state=why;v.end=iso(Date.now());
  for(const x of v.items)if(['running','waiting'].includes(x.state)){
   x.pending=x.state==='running';x.state=why;x.reason=why;
   release(v,x,get,put,del);
  }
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
 const a=A.prepare(r,{task,position:x.author,prompt:x.goal,phase:'execute',watch:{runId:id}},undefined,
  {...A.scope(run.room,run.generation),seatOnly:true});
 check(!a.paid&&!a.plugins,'仅限订阅文本');
 if(!edit(id,v=>{
  const item=v.items.find(i=>i.id===x.id);
  if(item.state!=='waiting'||v.end||Date.now()>=item.until)return false;
  Object.assign(item,{state:'running',task,started:iso(Date.now())});return true;
 }))return;
 // A lost reply is reconciled by task/job, never by submitting the same prompt again.
 Promise.resolve().then(()=>r.submit(a.q)).catch(()=>{
  if(!read(id).items.find(i=>i.id===x.id).job)finish(id,x.id,'blocked','未取得原单，请核对');
 }).finally(schedule);
}
function proofCurrent(r,x){
 if(x.group){
  const g=G.read(x.group);
  return pass(g)&&g.result.digest===x.evidence.digest&&g.version===x.evidence.version;
 }
 const j=r.c.job(x.job);
 return j.state==='returned'&&j.version===x.evidence.version&&j.output&&hash(j.output)===x.evidence.digest;
}
function inspect(r,run,x){
 const id=run.runId;
 if(x.job){
  const j=r.c.job(x.job);
  if(active(j)&&j.state!=='unknown')return;
  let failed=false;
  try{const data=JSON.parse(j.output);failed=data?.verified===false||data?.pass===false||['blocked','partial','failed'].includes(data?.status)}catch{}
  const ok=!failed&&j.output&&j.digest===hash(j.output)&&j.state==='returned'&&!j.stopRequested&&j.task===x.task&&j.watch===id&&j.version===1&&
   j.routeHash===run.seats[x.author].seal&&G.safe(j.output)&&j.finished<=x.until;
  if(!active(j)&&!j.closed)r.c.closePosition(j.id);
  finish(id,x.id,ok?'accepted':j.state==='unknown'?'unknown':'blocked',ok?undefined:'原单未通过文本核验',
   {number:j.number,version:j.version,digest:j.output&&hash(j.output),kind:'text',state:j.state},false,j.output);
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
 }else if(Date.now()-Date.parse(x.started)>15000)finish(id,x.id,'unknown','中断于认领后，请核对原单');
}
function advance(r,schedule,dispatch=true){
 let run=latest(r);
 if(!run)return Infinity;
 const id=run.runId;
 if(!run.end&&Date.now()>=run.until)stop(r,id,'deadline');
 run=read(id);
 drain(r,run);
 if(!run.end){
  const board=r.c.board();
  for(const x of run.items.filter(i=>['running','waiting'].includes(i.state))){
   try{
    check(Date.now()<x.until,'逐项权限到期，需重新确认');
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
    check(deps.every(i=>i.state!=='accepted'||proofCurrent(r,i)),'上游已验收产物变化');
    if(deps.some(i=>i.state!=='accepted')||!dispatch||board.paused||r.c.preferences().paused)continue;
    if(x.reviewer&&run.items.some(i=>i.group&&i.state==='running'))continue;
    check(board.generation===run.generation,'项目授权变化，请重新确认');
    const used=run.calls.filter(a=>a.state!=='released').length;
    check(used+(x.reviewer?4:1)<=run.budget,'批次预算不足');
    const seats=r.c.positions().filter(s=>x.names.includes(s.name));
    check(!seats.some(s=>s.busyState==='unknown'),'席位原单未知，请核对');
    if(seats.some(s=>s.state==='busy'))continue;
    if(x.reviewer)openGroup(r,run,x);else launchLight(r,run,x,schedule);
    schedule();break;
   }catch(e){
    const fresh=read(id).items.find(i=>i.id===x.id);
    if(fresh.state===x.state)finish(id,x.id,'blocked',e.message,undefined,x.state==='running');
   }
  }
  run=read(id);
  if(!run.items.some(x=>['waiting','running'].includes(x.state))){
   stop(r,id,run.items.every(x=>x.state==='accepted')?'completed':'partial');
  }
 }
 run=read(id);
 const delivery=require('./watch-delivery.cjs');
 delivery.publish(run);
 if(run.end&&run.destination&&r.watchDelivery?.destination===run.destination)delivery.once(run.runId,r.watchDelivery);
 const deadlines=run.items.filter(x=>['waiting','running'].includes(x.state)).map(x=>x.until);
 return run.end&&!run.items.some(x=>x.pending&&x.receipts?.some(j=>['reserved','running','waiting'].includes(j.state)))?Infinity:Math.min(Date.now()+2000,...deadlines);
}
async function command(r,room,input,confirm,options,draft){
 const op=draft?'':input.slice(7).trim(),run=latest(r);
 if(op==='retry'){
  check(run?.room===room&&run.end&&run.destination&&r.watchDelivery?.destination===run.destination,'需要本项目已批准的交付目录');
  return (await require('./watch-delivery.cjs').deliver(run.runId,r.watchDelivery)).state;
 }
 if(op==='status'||op.startsWith('stop ')){
  check(run?.room===room,'没有本群批次');
  if(op!=='status'){check(op==='stop '+run.runId,'请核对批次 ID');stop(r,run.runId)}
  const v=read(run.runId);
  return [v.runId,v.display,v.state,...v.items.map(x=>[x.id,x.state,x.reason||x.decision].join(' '))].join('\n');
 }
 const v=preview(r,room,draft||require('../strict-json.cjs').parseStrictJson(op));
 const subscriptions=Object.values(v.seats).filter(m=>m.cli&&v.items.some(x=>x.state==='waiting'&&x.names.includes(m.name)));
 const msg=[...(draft?['自主值守 · '+v.items.length+' 项 · 仅文字 · '+(v.items.some(x=>x.after.length)?'按顺序验收，不传递正文':'各项独立')+' · '+(v.items[0].reviewer?'逐项盲审':'仅核验交付')]:[]),
  '一次授权 · 仅已批准订阅 · 修改应用另行确认',v.source+' @ '+v.revision,v.directory||v.project,v.destination?'回传 '+v.destination:'不外发',
  '总调用 ≤ '+v.budget+' 周底线 '+v.floor+'% 五小时 '+v.prefs.five+'%',v.display,
  ...Object.values(v.seats).map(m=>[m.name,m.route,m.model,m.effort].join(' ')),
  ...v.items.map(x=>[x.id,x.state,x.reason,x.requirement,x.names.join('/'),x.spec?.files,x.spec?'最长一小时，写入前核对差异':'仅文本',x.tasks?.map(t=>X.shown(t)).join(' / '),x.goal].join(' '))].join('\n');
 check(await confirm(msg,json(v,null,2),{kind:'night',text:input,subscriptions:subscriptions.map(m=>m.name+' · '+m.model)}),'未批准批次');
 check(subscriptions.every((_,i)=>options.subscriptions?.[i]===true),'请逐席确认无人值守订阅，未派发');
 return '批次已登记 · /watch status · /watch stop '+commit(r,v);
}
Object.assign(module.exports,{advance,command,stop,pass});
