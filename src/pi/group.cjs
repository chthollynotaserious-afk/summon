'use strict';
// All group mutations share the room's BEGIN IMMEDIATE transaction.
// A lease identifies a particular attempt, not just a member or task.
const {check,tx,hash}=require('../store.cjs');
const {randomUUID}=require('node:crypto');
const key=id=>'pi:group04:'+id;
const index=p=>'pi:groups04:'+hash(p);
const valid=s=>typeof s==='string'&&/^[\w.-]{1,64}$/.test(s)&&!Object.hasOwn(Object.prototype,s);
const safe=(s,max=8000)=>typeof s==='string'&&s.trim()&&s.length<=max&&!/https?:\/\/[^\s/"']+@|[?&](?:access_token|auth|signature|key|sig)=/i.test(s)&&!/(?:(?<![a-z])[a-z]:[\\/]|\\\\|\/(?:home|Users|root|mnt|tmp)\/|PRIVATE KEY|Bearer\s+\S|sk-[\w-]{12}|(?:cookie|password|api[_-]?key|token|密钥|口令)["']?\s*[:=])/i.test(max===22000?s.replace(/\\\\(?=['"nrt])/g,''):s);
function event(g,type,item='',seat=''){
  g.events.push({at:Date.now(),type,item,seat,version:g.version});
}
function read(id){return tx(get=>get(key(id)),true)}
function list(p,archived=false){return tx(get=>(get(index(p))||[]).map(id=>get(key(id))).filter(g=>archived||g.phase!=='archived'),true)}
function update(id,fn){
  return tx((get,put)=>{
    const g=get(key(id));check(g&&g.phase!=='archived','Group 不存在或已归档');
    const before=JSON.stringify(g),v=fn(g,get);
    if(before!==JSON.stringify(g))put(key(id),g);
    return v;
  });
}
function ready(g){
  const done=new Set(g.items.filter(x=>x.status==='done').map(x=>x.id));
  for(const x of g.items)if(['waiting','ready'].includes(x.status))
    x.status=x.after.every(id=>done.has(id))?'ready':'waiting';
}
function install(g,items){
  check(Array.isArray(items)&&items.length&&items.length<=20,'任务数量无效');
  const names=new Set(items.map(x=>x.id));
  check(names.size===items.length,'任务重复');
  g.items=items.map(x=>{
    check(valid(x.id)&&(!x.seat||g.members.includes(x.seat))&&Array.isArray(x.after)&&x.after.every(n=>names.has(n)),'成员或依赖未授权');
    const ask=x.ask||g.goal;
    check(safe(ask)&&(!x.file||valid(x.file)),'任务范围无效');
    const fallback=g.meta.specified?.find(p=>p.origin?p.origin===x.id:p.seat===x.seat)?.fallback;
    return {id:x.id,seat:x.seat,...(fallback?{fallback}:{}),ask,after:x.after,file:x.file,needs:x.needs||['text'],version:1,status:'waiting'};
  });
  const ok=new Set();
  for(const x of g.items)for(const y of g.items)if(y.after.every(a=>ok.has(a)))ok.add(y.id);
  for(const x of g.items)if(!ok.has(x.id)){x.status='blocked';x.reason='依赖环'}
  ready(g);
}
function create({id,goal,members,budget,items,project='test',room='default',meta={}},claimBatch){
  check(valid(id)&&safe(goal)&&members.length&&members.every(valid)&&Number.isSafeInteger(budget)&&budget>0&&budget<=310,'组队信息无效或含敏感信息');
  const g={id,project,room,goal,members,budget,items:[],meta,version:1,phase:items?'work':'plan',spent:0,paused:false,events:[],messages:[],history:[],results:[],attempts:{},retired:[]};
  if(items)install(g,items);
  event(g,'created');
  tx((get,put)=>{check(!get(key(id)),'重复 Group');if(claimBatch)claimBatch(get,put);
    else if(project.startsWith('[')){
      const W=require('./watch-run.cjs');
      check(!W.held(get,project,goal),'同一事项正在值守');
    }
    put(key(id),g);put(index(project),[...(get(index(project))||[]),id])});
  return g;
}
const running=g=>g.items.some(i=>i.lease)||g.stage;
function eligible(g,seat,x){
  return !g.paused&&g.phase==='work'&&g.spent<g.budget&&g.members.includes(seat)&&x.status==='ready'&&
    (!g.meta.standby?.includes(seat)||x.seat===seat||x.takeover&&x.fallback.includes(seat))&&
    x.exclude!==seat&&(!x.retrySeat||x.retrySeat===seat)&&(x.takeover?x.fallback.includes(seat):!x.seat||x.seat===seat)&&x.needs.every(n=>(g.meta.skills?.[seat]||['text']).includes(n))&&
    !g.retired.some(l=>l.id===x.id||l.seat===seat||x.file&&x.file.toLowerCase()===g.items.find(i=>i.id===l.id)?.file?.toLowerCase())&&
    !g.items.some(y=>y.lease&&(y.lease.seat===seat||x.file&&x.file.toLowerCase()===y.file?.toLowerCase()));
}
function take(g,seat,x){
  if(x.takeover){
    x.seat=seat;delete x.takeover;event(g,'takeover',x.id,seat);
  }
  x.lease={id:x.id,seat,version:x.version,token:randomUUID()};
  x.status='running';g.spent++;event(g,'claimed',x.id,seat);
  return x.lease;
}
function claim(id,seat){return update(id,g=>{
  const x=g.items.find(x=>eligible(g,seat,x));
  return x?take(g,seat,x):null;
})}
const same=(a,b)=>a&&b&&['id','seat','version','token'].every(k=>a[k]===b[k]);
function settle(g,l,text,reason){
  const x=g.items.find(x=>same(x.lease,l));
  if(!x)return false;
  x.by=l.seat;x.number=l.number;delete x.lease;delete x.retrySeat;
  x.status=reason?'blocked':'done';x.reason=reason;
  if(!reason){check(safe(text),'回件为空、过长或含敏感信息');x.text=text;x.digest=hash(text)}
  event(g,x.status,x.id,l.seat);ready(g);return true;
}
function finish(id,l,text){return update(id,g=>settle(g,l,text))}
function recover(id,alive){return update(id,g=>{
  for(const x of g.items)if(x.lease&&alive(x.lease)===false)settle(g,x.lease,'','执行失联，先核实原单');
})}
function capacity(g,workers,desk=1){
  const wakes=g.attempts.triage||0;
  return g.spent+workers+desk<=g.budget&&wakes+desk<=g.meta.kimi&&g.spent-wakes+workers<=g.meta.day;
}
function affectedBy(g,item){
  const affected=new Set([item]);
  for(const x of g.items)for(const y of g.items)if(y.after.some(id=>affected.has(id)))affected.add(y.id);
  return affected;
}
// feedback: true is the machine returning a draft on the round's own budget.
// 'user' is a person's request: it needs capacity, but keeps the original ask.
function revise(g,item,words,feedback=false){
  const asks=item instanceof Map?item:new Map([[item,words]]);
  check(asks.size&&[...asks].every(([id,w])=>safe(w)&&g.items.some(x=>x.id===id)),'无效任务或变更');
  const affected=new Set([...asks.keys()].flatMap(id=>[...affectedBy(g,id)]));
  if(feedback!==true){
    const remaining=g.items.filter(x=>affected.has(x.id)||['waiting','ready','blocked'].includes(x.status)).length;
    if(g.meta.task)check(!g.uncertain&&capacity(g,remaining+1),'剩余成员、Desk 或总预算不足，已保留原交付');
    g.returns=0;
  }
  if(g.meta.patch){check(!g.meta.patch.revoked&&!require('./workspace-run.cjs').live.has(g.id),'已撤销或在途');delete g.meta.patch.checked}
  g.version++;
  for(const x of g.items)if(affected.has(x.id)){
    if(x.action){
      check(!['started','unknown'].includes(x.action.state),'先核对工具原单 / Verify original tool run');
      (g.actionHistory??=[]).push(x.action);delete x.action;
    }
    delete x.receipt;
    if(x.lease?.job)g.retired.push(x.lease);
    if(x.digest)g.history.push({id:x.id,digest:x.digest,number:x.number,version:x.version});
    if(g.meta.patch&&x.text)x.previous=x.text;
    for(const k of ['lease','digest','text','reason','number','by','partial','exclude','retried','fix','proof'])delete x[k];
    if(!feedback){delete x.syntaxRetry;delete x.retrySeat}
    if(asks.has(x.id)&&feedback)x.fix=asks.get(x.id);
    else if(asks.has(x.id)){x.ask+='\n修订 '+asks.get(x.id);check(safe(x.ask),'变更过长')}
    x.status='waiting';x.version++;
  }
  if(g.stage?.job)g.retired.push(g.stage);
  for(const m of g.messages)if(affected.has(m.source))m.stale=true;
  for(const k of ['stage','snapshot','review','approval','result','reason','sealed','attention'])delete g[k];
  g.phase='work';ready(g);for(const id of asks.keys())event(g,'revised',id);
}
function change(id,item,words){return update(id,g=>revise(g,item,words))}
function archive(get,put,id,project,room){
  const g=get(key(id));
  check(g&&g.project===project&&g.room===room&&g.phase!=='archived','Group 不存在或已归档');
  check(g.phase==='published'||g.phase==='blocked'||g.paused||g.reason,'仅可归档已交付或已停止的组');
  g.phase='archived';g.paused=true;g.sealed=true;event(g,'archived');put(key(id),g);
  return g.meta.task;
}
function post(g,m){
  check(valid(m.id)&&safe(m.body)&&m.body.length<=800&&(m.to==='*'||g.members.includes(m.to)),'消息超出授权');
  if(g.messages.some(x=>x.id===m.id))return false;
  check(g.messages.length<128,'消息已达上限');
  g.messages.push({id:m.id,source:m.source,from:m.from||'user',to:m.to,body:m.body,delivered:[],...(m.at?{at:m.at}:{})});event(g,'queued',m.id,m.to);return true;
}
function message(id,m){return update(id,g=>post(g,m))}
const inbox=(g,seat)=>g.messages.filter(m=>!m.stale&&(m.to==='*'||m.to===seat)&&!m.delivered.includes(seat)&&m.from!==seat);
// What the user added in the thread. It stays part of the request.
const added=(g,seat)=>g.messages.filter(m=>m.from==='user'&&!m.stale&&(!seat||m.to==='*'||m.to===seat)).map(m=>m.body);
const manifest=g=>hash(JSON.stringify([g.version,g.goal,g.items.map(x=>[x.id,x.version,x.ask,x.number,hash(x.text||''),x.proof,...(x.receipt?[x.receipt]:[])]),g.messages.filter(m=>!m.stale&&m.from!=='user').map(m=>[m.id,m.from,m.to,hash(m.body),m.delivered])]));
function reserve(get,put,j,q){
  const a=q.teamLease,g=get(key(a.group));
  check(g&&g.project===JSON.stringify([j.project,!!j.demo])&&g.room===j.group&&g.meta.task===j.task&&g.meta.bindings[j.position]===j.routeHash&&
    (!g.meta.patch||require('./workspace-group.cjs').allowed(g))&&!g.meta.build&&!g.paused&&!g.sealed&&g.phase===a.phase&&g.version===a.version&&g.spent<g.budget&&g.meta.generation===a.generation,'Group 授权或版本已变化');
  const seat=j.position;
  if(g.meta.native){
    const s=g.meta.native,expected=['work','review'].includes(g.phase);
    check(require('./workspace-native.cjs').active(s)&&expected===!!j.nativeGrant&&(!expected||
      j.nativeGrant.id===s.id&&j.nativeGrant.mode===(g.phase==='review'?'read':s.mode)&&
      JSON.stringify(j.nativeGrant.base)===JSON.stringify(g.meta.patch?.base||s.base)&&JSON.stringify(j.nativeGrant.paths)===JSON.stringify(s.paths)),
      '原生授权不匹配 / Native grant mismatch');
  }else check(!j.nativeGrant,'group not authorized for tools');
  const desk=g.attempts.triage||0;
  check(seat==='triage'?desk<g.meta.kimi:g.spent-desk<g.meta.day,'超出组队授权');
  check(!g.retired.length||g.phase==='work','原单尚未释放');
  let l;
  if(g.phase==='work'){
    const x=g.items.find(y=>y.id===a.item);
    check(x&&eligible(g,seat,x)&&g.items.filter(y=>x.after.includes(y.id)).every(y=>y.digest===hash(y.text)),'任务已被领取或依赖已变化');
    l=take(g,seat,x);
  }else{
    check(!g.stage&&['plan','review','accept','exception'].includes(g.phase)&&seat===(g.phase==='review'?g.reviewer:'triage'),'阶段已变化');
    if(['review','accept'].includes(g.phase))check(g.snapshot===manifest(g)&&!running(g),'候选变化');
    l=g.stage={id:g.phase,seat,version:g.version,token:randomUUID()};g.spent++;event(g,'started',g.phase,seat);
  }
  Object.assign(l,{job:j.id,number:j.number,mail:a.mail||[]});g.attempts[seat]=(g.attempts[seat]||0)+1;
  // Handed over once. An unusable answer never sends the same words again.
  for(const m of g.messages)if(l.mail.includes(m.id)&&!m.sent?.includes(seat))(m.sent??=[]).push(seat);
  delete g.reason;
  if(g.phase==='plan')g.parent=j.id;
  j.team={group:g.id,token:l.token};put(key(g.id),g);
}
function current(get,j){
  if(!j.team)return true;
  const g=get(key(j.team.group));
  return !!g&&(!g.meta.native||require('./workspace-native.cjs').active(g.meta.native))&&(!g.meta.patch||require('./workspace-group.cjs').allowed(g))&&!g.paused&&!g.sealed&&[g.stage,...g.items.map(x=>x.lease)].some(l=>l&&l.job===j.id&&l.seat===j.position&&l.token===j.team.token);
}
module.exports={added,affectedBy,capacity,ready,archive,create,read,list,update,install,eligible,claim,settle,finish,change,revise,recover,message,post,inbox,manifest,reserve,current,event,safe,running};
