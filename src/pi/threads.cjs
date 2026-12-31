'use strict';
// A discussion thread is one Group. This module holds what a person can do
// inside a thread; the rules for running it stay in group.cjs and group-run.cjs.
const {check,tx,hash}=require('../store.cjs'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const G=require('./group.cjs'),X=require('./workspace-group.cjs'),N=require('./review.cjs');
const LOUD=new Set(['done','blocked','command-return','draft-return','syntax-return','reviewed','rejected','published','recovery']);
const seatOf=x=>x.by||x.lease?.seat||x.seat;
// Waiting on its own work, not on the person.
const quiet=g=>!g.reason||/^等待/.test(g.reason);
function bucket(g){
 if(g.phase==='archived'||X.undone(g))return 'history';
 if(g.result)return g.accepted===g.version?'delivered':'check';
 if(g.paused&&g.held==='user')return 'paused';
 if(g.paused||g.phase==='blocked'||g.meta.patch&&(!X.allowed(g)||X.awaiting(g))||g.items.some(i=>i.status==='blocked')&&!G.running(g)||!quiet(g))return 'todo';
 return 'active';
}
const unread=(g,seen=0)=>g.events.slice(seen).filter(e=>LOUD.has(e.type)).length;
// queued: nobody has it yet. sent: an author is reading it. done: acted on.
// missed: it was read, but the answer could not be used.
function delivery(g,m){
 if(m.withdrawn)return 'withdrawn';
 if(m.delivered.length)return 'done';
 return g.items.some(x=>x.lease?.mail?.includes(m.id))?'sent':m.sent?.length?'missed':'queued';
}
function launch({runtime,project,all,schedule,start,scope,bound,roster}){
 const {c,config}=runtime,requests=new Map(),slot=room=>'pi:threads:'+hash(project)+':'+room;
 const load=room=>({read:{},drafts:{},plans:[],...tx(get=>get(slot(room)),true)});
 const save=(room,fn)=>tx((get,put)=>{const v={read:{},drafts:{},plans:[],...get(slot(room))};const out=fn(v);put(slot(room),v);return out});
 const one=(id,room)=>{const g=all().find(g=>g.id===id&&g.room===room);check(g,'这个讨论串不在当前会话，或已归档');return g};
 const update=(id,room,fn)=>{one(id,room);const v=G.update(id,fn);schedule();return v};
 const who=seat=>({ds:'DS',kimi:'Kimi',agy:'AGY',codex:'Codex',claude:'Claude'})[c.positions().find(x=>x.name===seat)?.target]||seat;
 function usable(g){
  check(!g.meta.watch||require('./watch-run.cjs').allowed(g),'批次已停止或截止');
  check(!g.uncertain,'有一次调用结果未知，请先核对原单');
  check(!g.meta.patch||X.allowed(g),'项目授权已到期或被撤销，请先重新授权');
 }
 // Who the words are for. A name in the text wins; one author needs no name.
 function recipient(g,words){
  const seats=[...new Set((g.items.length?g.items.map(seatOf):g.meta.specified.map(x=>x.seat)).filter(Boolean))];
  const named=[...new Set([...words.matchAll(/(?<![\w.])[@＠]([\w.-]+)/g)].map(m=>c.positions().find(p=>[p.name,p.target].includes(m[1].toLowerCase()))?.name||m[1]))];
  if(named.length){
   check(named.length===1&&seats.includes(named[0]),'这个讨论串的作者是 '+seats.map(who).join('、')+'，请只点名其中一位');
   return named[0];
  }
  if(seats.length===1)return seats[0];
  check(!seats.length,'这个讨论串有 '+seats.map(who).join('、')+'，请用 @ 指明说给谁');
  return '*';
 }
 function talk(id,room,words){
  const g=one(id,room),line=String(words||'').trim();
  check(line&&line.length<=800,'请写下要补充的内容，800 字以内');
  check(G.safe(line),'内容里有本机路径或凭据，没有发送');
  usable(g);const to=recipient(g,line);
  check(!X.undone(g),'修改已撤销，请先重新授权再继续');
  const mid=randomUUID();
  update(id,room,o=>G.post(o,{id:mid,to,body:line,at:Date.now()}));
  // Declining asked for these words. Saying them is the go-ahead.
  // If it cannot go on now, take the words back so a second try is not a second request.
  if(g.refused&&g.paused)try{resume(id,room)}catch(e){withdraw(id,room,mid);throw e}
  return mid;
 }
 const waiting=(g,mid)=>{const m=g.messages.find(m=>m.id===mid&&m.from==='user');check(m&&delivery(g,m)==='queued','这句已经送达，不能收回。可以再补充一句说明');return m};
 function withdraw(id,room,mid){return update(id,room,o=>{const m=waiting(o,mid);m.withdrawn=m.stale=true;G.event(o,'withdrawn');return m.body})}
 // A follow-up sent to the wrong thread moves only while nobody has it.
 function redirect(id,room,mid,to){
  const m=waiting(one(id,room),mid),dest=one(to,room);
  check(to!==id,'已经在这个讨论串里');usable(dest);check(dest.messages.length<128,'那个讨论串的消息已满，没有移动');recipient(dest,m.body);
  const words=withdraw(id,room,mid);return talk(to,room,words);
 }
 function pause(id,room){
  X.R.cancel(id);
  update(id,room,o=>{check(!o.result,'已经交付');o.paused=true;o.held='user';G.event(o,'pause')});
 }
 // Only this thread's own calls and commands. Other threads keep running.
 function stop(id,room){
  X.R.cancel(id);
  update(id,room,o=>{check(!o.result,'已经交付，没有可停止的动作');o.paused=true;o.held='user';o.stopped=true;G.event(o,'stopped')});
  return c.stopTeam(id,room);
 }
 function resume(id,room){
  const g=one(id,room);usable(g);
  check(!X.undone(g),'修改已撤销，请先重新授权再继续');
  check(!c.preferences().paused,'任务已暂停，请先点“恢复任务”');
  check(!X.R.live.has(id),'命令还在结束，请稍候');
  check(scope()===g.meta.workspace&&bound(g),'成员或工作区已变化，请新开讨论串');
  const board=c.board(),held=[g.stage,...g.items.map(x=>x.lease)].filter(l=>l?.job).map(l=>[l,c.job(l.job)]);
  check(!held.some(([,j])=>j.stopRequested&&['reserved','running','waiting'].includes(j.state)),'上一次调用还在停止，请稍候再继续');
  check(!held.some(([,j])=>j.state==='unknown'),'有一次调用结果未知，请先处理它');
  const ended=new Set(held.filter(([,j])=>j.stopRequested||['cancelled','failed'].includes(j.state)||j.state==='blocked'&&j.dispatched).map(([l])=>l.token));
  update(id,room,o=>{
   for(const x of o.items)if(ended.has(x.lease?.token)){const l=x.lease;G.settle(o,l,'','已按你的要求停止');o.retired.push(l)}
   if(ended.has(o.stage?.token)){
    const l=o.stage;delete o.stage;o.retired.push(l);
    if(l.id==='plan'){delete o.parent;(o.meta.was??=[]).push(o.meta.task);o.meta.task=randomUUID()}
   }
   o.meta.generation=board.generation;
   if(o.phase==='blocked'){o.phase=o.before||'work';delete o.reason}
   o.paused=false;for(const k of ['held','stopped','refused','retryOnce','reason'])delete o[k];
   // A stopped call ended without a result. Ask once more, only because the
   // person said so, and never while its outcome is unknown.
   const again=o.items.filter(x=>x.status==='blocked'&&x.number&&!['unknown','running','reserved','waiting'].includes(c.job(x.number).state));
   if(again.length&&!G.running(o)&&G.capacity(o,again.length+1))G.revise(o,new Map(again.map(x=>[x.id,'上一次没有交回，请按原要求完成。'])),undefined,'user');
   G.event(o,'resume');
  });
 }
 // The approval names one exact change. Anything newer makes the card void.
 function approve(id,room,key){
  const g=one(id,room);usable(g);
  let now;try{now=X.digest(g)}catch{}
  check(now&&now===key,'这张审批卡已失效：内容、文件或命令在你查看之后变了。请看最新的改动');
  check(g.phase==='work'&&!g.paused&&!X.current(g)&&g.items.length&&g.items.every(i=>i.status==='done')&&!X.R.live.has(id),'这版改动已经处理过，不会重复执行');
  check(bound(g),'成员已变化，旧审批失效');
  update(id,room,o=>{
   check(o.version===g.version&&!o.meta.patch.checked&&!o.paused,'这版改动已经处理过，不会重复执行');
   o.meta.patch.checked=key;delete o.reason;G.event(o,'source-checked');
  });
 }
 function refuse(id,room,key){
  const g=one(id,room);let now;try{now=X.digest(g)}catch{}
  check(X.awaiting(g)&&(!now||now===key),'这版改动已经处理过');
  update(id,room,o=>{o.paused=true;o.held='user';o.refused=o.version;o.reason='你拒绝了这一版，没有写入任何文件';G.event(o,'refused')});
 }
 function accept(id,room){update(id,room,o=>{check(o.result,'还没有交付');o.accepted=o.version;G.event(o,'accepted')})}
 const note=(id,room,fn)=>update(id,room,fn);
 function returnNotes(id,room){
  const g=one(id,room);usable(g);check(!X.R.live.has(id),'命令还在运行，请稍候');
  check(!X.undone(g),'修改已撤销，请先重新授权');
  return update(id,room,o=>N.send(o));
 }
 // Renewed consent for the same thread after an hour, a revoke, an undo, or
 // the person's own edits. What they changed becomes the new starting point.
 async function renew(id,room,confirm,valid){
  const g=one(id,room),q=g.meta.patch,m=g.meta.material;
  check(!g.meta.watch,'批次权限固定，请重新确认批次');
  check(q||m,'这个讨论串不需要文件授权');
  check(!g.uncertain&&!X.R.live.has(id)&&!G.running(g)&&!g.retired.length,'还有在途动作，请稍候');
  check(scope()===g.meta.workspace&&bound(g),'成员或工作区已变化，请新开讨论串');
  const plan=q&&X.renewal(g),material=m&&X.outline(config.projectRoot,m.paths);
  check(!plan?.redo||g.items.length===1,'文件已被改动，且有多位作者。请新开讨论串');
  check(!plan?.redo||G.capacity(g,2),'剩余调用次数不足，请新开讨论串');
  const seats=[...g.members.map(who)];
  check(await confirm('重新授权这个讨论串\n'+(q?X.card(q,seats,who(g.reviewer||g.meta.reviewer),g.budget-g.spent):'会发送　'+m.paths.join('、')+'\n成员　'+[...seats,who(g.reviewer||g.meta.reviewer),'Desk'].join('、')+'\n1 小时内有效')+
   (plan?.redo?'\n文件在上次之后被改过，会以现在的内容为准，请作者重做。你的改动会保留。':''),'目标　'+g.goal),'未授权');
  // The card may have been open for a while. Agree only to what it described.
  valid();check(scope()===g.meta.workspace&&bound(g)&&(!q||JSON.stringify(X.renewal(one(id,room)))===JSON.stringify(plan)),'确认期间文件或成员又变了，请重新授权');
  const board=c.board();
  update(id,room,o=>{
   check(o.version===g.version&&!G.running(o),'讨论串已变化，请重试');
   o.meta.generation=board.generation;
   if(o.meta.material)o.meta.material=X.attach(config.projectRoot,o.meta.material.paths,material,o.meta);
   if(q)X.renew(o,plan);
   for(const k of ['held','stopped','refused','retryOnce','reason'])delete o[k];
   o.paused=false;if(o.phase==='blocked')o.phase=o.before&&!plan?.fresh&&!plan?.again?o.before:'work';
   if(plan?.redo)G.revise(o,o.items[0].id,'文件已被用户改动。请按现在的 files 重新给出完整补丁，保留用户的改动。','user'),delete o.items[0].previous;
   G.event(o,'renewed');
  });
 }
 async function attach(id,room,list,confirm,valid){
  const g=one(id,room);usable(g);check(!g.meta.watch,'批次未授权追加文件');check(!g.result&&!G.running(g)||g.result,'成员正在处理，请稍候再加资料');
  const paths=[...new Set([...(g.meta.material?.paths||[]),...list])],m=X.outline(config.projectRoot,paths);
  check(await confirm('把资料加入这个讨论串\n会发送　'+paths.join('、')+'\n只发给　'+[...g.members,g.reviewer||g.meta.reviewer].map(who).join('、')+'、Desk\n只读，不会修改这些文件。1 小时内有效。','目标　'+g.goal),'未授权');
  valid();update(id,room,o=>{check(o.version===g.version,'讨论串已变化，请重试');o.meta.material=X.attach(config.projectRoot,paths,m,o.meta);delete o.meta.sourceNote;G.event(o,'attached')});
 }
 // The person gives up on a call whose outcome never arrived, then may resume.
 async function settle(id,room,confirm,valid){
  const g=one(id,room),ids=[...g.items.map(x=>x.lease?.job||x.number),g.stage?.job,...g.retired.map(l=>l.job)].filter(Boolean);
  const lost=ids.map(n=>c.job(n)).filter(j=>j.state==='unknown');
  check(lost.length,'没有结果未知的调用');
  check(await confirm('不再等待这次结果\n'+lost.map(j=>'#'+j.number+' · '+who(j.position)).join('、')+'\n对方可能已经处理过。之后点“继续”会重新请求一次，并再用一次额度。'),'未更改');
  valid();check(lost.every(j=>c.job(j.id).state==='unknown'),'有一次调用刚刚有了结果，请重新查看');
  for(const j of lost)c.abandonTeam(j.id,id);
  update(id,room,o=>{delete o.uncertain;o.paused=true;o.held='user';delete o.reason});
 }
 // Project files the person actually named. Local names only, never sent.
 function mentions(line){
  const base=config.projectRoot;if(!base)return [];
  const low=line.toLowerCase(),hits=new Map(),queue=['.'];let seen=0;
  while(queue.length&&seen<4000){
   const dir=queue.shift();let list;try{list=fs.readdirSync(path.join(base,dir),{withFileTypes:true})}catch{continue}
   for(const e of list){
    if(++seen>4000)break;
    if(e.name.startsWith('.')||['node_modules','target','dist','build'].includes(e.name)||e.isSymbolicLink())continue;
    const rel=path.posix.join(dir,e.name);
    if(e.isDirectory()){if(rel.split('/').length<7)queue.push(rel);continue}
    if(!e.name.includes('.')||/[|,\r\n]/.test(rel))continue;
    const whole=low.includes(rel.toLowerCase())&&rel.includes('/'),i=low.indexOf(e.name.toLowerCase());
    if(whole||i>=0&&!/[\w.-]/.test(low[i-1]||'')&&!/[\w-]/.test(low[i+e.name.length]||'')){
     const k=e.name.toLowerCase();hits.set(k,[...hits.get(k)||[],{rel,whole}]);
    }
   }
  }
  // The same name in two folders is not a choice this program may make.
  return [...hits.values()].flatMap(v=>v.some(x=>x.whole)?v.filter(x=>x.whole):v.length===1?v:[]).map(x=>x.rel).slice(0,12);
 }
 // Plans are proposals. Nothing runs until a step is started and confirmed.
 function propose(room,data){
  check(Array.isArray(data.steps)&&data.steps.length&&data.steps.length<=6,'计划步骤无效');
  const ids=data.steps.map(()=>randomUUID().slice(0,8));
  const plan={id:randomUUID().slice(0,8),at:Date.now(),line:String(data.line||'').slice(0,2000),reply:String(data.reply||'').slice(0,1500),
   steps:data.steps.map((s,i)=>({id:ids[i],title:s.title,ask:s.ask,kind:s.kind==='read'?'read':'edit',author:s.author||'',reviewer:s.reviewer||'',files:mentions(s.title+' '+s.ask),after:(s.after||[]).filter(n=>n<i).map(n=>ids[n])}))};
  save(room,v=>{v.plans=[plan,...v.plans].slice(0,12)});schedule();return plan;
 }
 function step(room,pid,sid){const p=load(room).plans.find(p=>p.id===pid),s=p?.steps.find(s=>s.id===sid);check(s,'计划已变化，请重新打开');return {p,s}}
 function edit(room,pid,sid,fn){
  step(room,pid,sid);
  save(room,v=>{const p=v.plans.find(p=>p.id===pid),s=p.steps.find(s=>s.id===sid);check(!s.thread,'这一步已经开工');fn(s,p);v.plans=v.plans.filter(p=>p.steps.length)});schedule();
 }
 // A step waits for the steps it depends on, and starts once.
 function blockers(room,s){
  const groups=G.list(project,true),steps=load(room).plans.flatMap(p=>p.steps);
  return s.after.map(id=>steps.find(x=>x.id===id)||{id,title:'缺少依赖 '+id})
   .filter(x=>!groups.some(g=>g.id===x.thread&&require('./watch-run.cjs').pass(g)));
 }
 function request(data){const key=randomUUID();requests.clear();requests.set(key,data);return '/thread start '+key}
 async function open(key,room,confirm,valid){
  const q=requests.get(key);requests.delete(key);check(q&&q.room===room,'请重新确认范围');
  if(q.step){const {s}=step(room,...q.step);check(!s.thread,'这一步已经开工');const wait=blockers(room,s);check(!wait.length,'要先等“'+wait[0]?.title+'”交付')}
  const list=roster(),pick=(name,label)=>{const x=list.find(x=>x.name===name);check(x,'请选择'+label);check(x.free&&!x.meter,who(name)+' '+(x.why||'现在不可用'));return x};
  const author=pick(q.author,'作者'),reviewer=pick(q.reviewer,'独立盲审');check(author.name!==reviewer.name,'作者不能盲审自己');
  const fixed=q.fixed||{extra:false,parts:[{seat:author.name,route:author.route,ask:q.goal,alias:author.name},{seat:reviewer.name,route:reviewer.route,ask:'独立盲审',alias:reviewer.name,blind:true}]};
  let made;
  const still=()=>{valid();if(q.step)check(!step(room,...q.step).s.thread,'这一步已经开工')};
  await start(q.goal,room,confirm,still,{line:q.goal,fixed,...(q.kind==='read'?{...(q.files.length?{material:q.files}:{})}:{patch:true,files:q.files.join(','),sub:q.sub,tasks:q.tasks.join(',')||'-'})},id=>{
   made=id;save(room,v=>{delete v.drafts.goal;const s=q.step&&v.plans.find(p=>p.id===q.step[0])?.steps.find(s=>s.id===q.step[1]);if(s)s.thread=id});
  });
  return made;
 }
 async function command(input,room,confirm,valid){
  const [,op,arg,rest='']=/^\/thread (start|renew|settle|attach) ([\w-]+)(?: (.+))?$/.exec(input)||[];
  check(op,'请在项目面板里操作');
  if(op==='start')return {id:await open(arg,room,confirm,valid)};
  if(op==='renew')await renew(arg,room,confirm,valid);
  if(op==='settle')await settle(arg,room,confirm,valid);
  if(op==='attach')await attach(arg,room,rest.split('|'),confirm,valid);
  return {id:arg};
 }
 const read=(g)=>save(g.room,v=>{v.read[g.id]=g.events.length});
 function draft(room,key,text){
  if((load(room).drafts[key]||'')===text)return;
  save(room,v=>{if(text)v.drafts[key]=text.slice(0,2000);else delete v.drafts[key]});
 }
 // One count for the header, the overview and the side panel.
 function counts(room){
  const v=load(room),n={todo:0,active:0,check:0,paused:0,delivered:0,history:0,unread:0};
  for(const g of G.list(project,true).filter(g=>g.room===room)){n[bucket(g)]++;if(g.phase!=='archived')n.unread+=Math.min(1,unread(g,v.read[g.id]))}
  return n;
 }
 // Other chats of this project that need the person.
 function elsewhere(room){
  const names=new Map(c.board().groups.filter(g=>!g.deleted&&!g.archived).map(g=>[g.id,g.name])),n=new Map();
  for(const g of all())if(g.room!==room&&names.has(g.room)&&['todo','check'].includes(bucket(g)))n.set(g.room,(n.get(g.room)||0)+1);
  return [...n].map(([r,k])=>[r,names.get(r),k]);
 }
 return {mentions,elsewhere,who,load,counts,one,talk,withdraw,redirect,pause,stop,resume,approve,refuse,accept,note,returnNotes,propose,edit,step,blockers,request,command,read,draft,roster,list:room=>G.list(project,true).filter(g=>g.room===room)};
}
module.exports={launch,bucket,unread,delivery,seatOf};
