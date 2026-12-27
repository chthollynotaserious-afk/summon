'use strict';
// The native window is a disposable view. Bind it to the same controller,
// ledger and pending question reducer as the optional Pi browser transport.
const fs=require('node:fs');
const path=require('node:path');
const {root,check,hash,tx}=require('../store.cjs');
const {conversations,state}=require('./ui.cjs');
const {active,routeKey}=require('./control.cjs');
const {text,labels}=require('./commands.cjs');

// Windows named pipes accept multiple servers. Lock an empty sibling file
// before publishing the pipe. This deliberately never locks room.sqlite,
// stores no state, and is automatically released by the OS on a crash.
function instance(config){
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const win=process.platform==='win32',dir=fs.realpathSync.native(root);
  const identity=hash(JSON.stringify([win?dir.toLowerCase():dir,config.project,!!config.demo])).slice(0,32);
  const name='summon-native-'+identity;
  const address=win?'\\\\.\\pipe\\'+name:process.platform==='linux'?'\0'+name:path.join(dir,name+'.sock');
  const guard=new (require('node:sqlite').DatabaseSync)(path.join(dir,name+'.lock'));
  try{
    guard.exec('BEGIN EXCLUSIVE');
    return {address,release:()=>guard.close()};
  }catch(e){
    guard.close();
    if(e.errcode===5)return {address}; // SQLITE_BUSY
    throw e;
  }
}

const id=x=>String(x);
const clip=(s,n)=>s.length<=n?s:s.slice(0,n).toWellFormed()+'…';
const role=x=>x[0].toUpperCase()+x.slice(1);
const time=t=>Number.isSafeInteger(t)?new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'';
const tag=j=>j.accepted?'已验收':j.closed?'已结束':j.stopRequested&&j.state==='running'?'请求中断':
  j.verification==='passed'?'已验证':j.verification==='checking'?'验证中':
    j.state==='returned'?'待验收':j.state==='unknown'?'待核实':labels[j.state]||j.state;
const inFlight=j=>['reserved','running','waiting'].includes(j.state);
function projection(r,s,group,dark,inputs=new Map()){
  const profiles=new Map(s.clients?.items.map(x=>[x.route,x])||[]);
  const description=route=>{
    const cli=profiles.get(route.id);
    return {key:route.id,title:cli?cli.label+' / '+cli.profile:route.target,
      subtitle:[route.model,route.effort,cli&&'第 '+cli.tier+' 档'].filter(Boolean).join('  ·  '),
      body:route.id+(cli?'  ·  '+cli.protocol:''),tag:cli?'用户声明':'内置'};
  };
  const choices=Object.fromEntries(Object.entries(s.choices).map(([name,ids])=>
    [name,s.routes.filter(t=>ids.includes(t.id)).map(description)]));
  const names=new Set(['lead','work','review',...s.team.map(x=>x.name)]);
  if(s.desk||choices.triage?.length)names.add('triage');
  const members=[...names].map(name=>{
    const p=s.team.find(x=>x.name===name),t=s.routes.find(x=>x.id===p?.route);
    const status=!p?'未绑定':p.number?'#'+p.number:p.state==='idle'?'空闲':labels[p.state]||'不可用';
    return {key:name,title:role(name),tag:status,busy:!!p?.number,enabled:!!p,
      subtitle:p?.state==='unavailable'?p.route:t?description(t).title:p?.route||'选择 CLI 和档位',
      body:p?.state==='unavailable'?'原绑定失效，请核对账号':t?description(t).subtitle:'',
      origin:p?.grant?'临时授权仅能由终端管理':'',route:p?.route||''};
  });
  const groups=s.groups.map(g=>({key:g.id,title:g.name,
    tag:String(s.jobs.filter(j=>j.group===g.id&&!j.closed&&!j.accepted&&(active(j)||j.state==='returned')).length)}));
  const own=s.jobs.filter(j=>j.group===group).sort((a,b)=>b.number-a.number);
  const page=r.c.jobDetails(own.slice(0,24).map(j=>j.number),group);
  const jobs=own.map((j,i)=>{
    const info=page[i]||{};
    // Never relabel an old receipt with the name of a replacement profile.
    const original=r.config.routes.find(t=>t.id===j.route&&routeKey(t)===info.routeHash);
    const subtitle=[original?description(original).title:j.route,info.model,info.effort].filter(Boolean).join('  ·  ');
    const pending=j.state==='unknown'?'结果待核实，请核对原单，勿重复派发。':
      j.stopRequested?'已请求中断，等待原单状态更新。':j.reason;
    return {key:id(j.number),title:j.position?role(j.position):j.target,subtitle,
      origin:inputs.get(j.number)||'',
      tag:tag(j),busy:active(j),enabled:!j.closed&&!j.accepted,stamp:time(info.finished||info.started||info.at),
      body:clip(text(info.output?require('../wish.cjs').render(info):pending||''),260)};
  });
  const quotas=[],deadlines=[];
  for(const [target,v] of Object.entries(s.quota)){
    if(!v)continue;
    for(const w of v.windows){
      quotas.push({title:target+' · '+w.id,tag:v.fresh?(100*w.remaining).toFixed(1)+'%':'未知',
        subtitle:'采于 '+time(v.at)+' · 重置 '+time(w.resetAt)});
      if(v.fresh)deadlines.push(v.at+300000,w.resetAt);
    }
  }
  const pools=new Set();
  for(const {pool,quota:q,id:route} of s.routes){
    if(pools.has(pool))continue;
    pools.add(pool);
    const cli=profiles.get(route);
    quotas.push({title:cli?cli.label+' / '+cli.profile:pool,tag:q.fresh?q.available+' / '+q.limit:'未知',
      subtitle:q.fresh?'池 '+pool+' · 重置 '+time(q.resetAt):'未读取可核实额度'});
    if(q.fresh){
      const samples=r.config.routes.filter(x=>x.quota?.observedAt===q.observedAt);
      deadlines.push(q.resetAt,...samples.map(x=>q.observedAt+(x.quota.maxAgeMs??300000)+1));
    }
  }
  // The header covers the whole project. Other groups supply only the
  // destination and status. Bodies are resolved after an explicit switch.
  const activity=[];
  for(const j of s.jobs){
    const live=inFlight(j)||j.verification==='checking';
    if(!live&&(j.closed||j.accepted||!['unknown','stale','returned'].includes(j.state)))continue;
    const g=groups.find(x=>x.key===j.group);
    if(g)activity.push({key:id(j.number),title:(j.position?role(j.position):j.target)+'   ·   '+g.title,
      tag:tag(j),origin:j.group,enabled:j.group===group,busy:live,route:live?'active':'review'});
  }
  return {kind:'state',project:s.project,projectName:r.config.projectRoot?path.basename(r.config.projectRoot):s.project,
    libraryOnly:!!r.config.libraryOnly,activity,group,groups,members,choices,jobs,quotas,
    paused:!!s.paused,halted:!!s.halted,floor:s.floor,demo:s.demo,dark,desk:s.desk,
    cliError:!!s.clients?.error,running:s.jobs.filter(inFlight).length,unresolved:s.jobs.filter(j=>j.state==='unknown').length,
    nextDeadline:Math.min(...deadlines.filter(t=>t>Date.now()))};
}

function attach(runtime,write,shutdown,updates,launchProject){
  const {c,config}=runtime,inputs=new Map();
  const chat=conversations({...runtime,async submit(...args){
    const turn=operation;
    const result=await runtime.submit(...args);
    if(!closed&&turn&&operation===turn&&Number.isSafeInteger(result.number)){
      turn.tickets.push('#'+result.number);
      // Only the user's typed line, never injected memory, instructions,
      // command parameters or file data. Lives in this window and group only.
      if(!turn.line.trimStart().startsWith('/')){
        inputs.set(result.number,clip(text(turn.line.trim()).replace(/\s+/g,' '),160));
        if(inputs.size>24)inputs.delete(inputs.keys().next().value);
      }
    }
    return result;
  }});
  const key='pi:desktop:'+hash(JSON.stringify([config.project,!!config.demo]));
  const settings=tx(get=>get(key))||{};
  let dark=settings.dark===true;
  const s={epoch:0,group:settings.group||'default',until:Infinity,expired(){
    operation=null;emit({kind:'cancel'});
    note('确认已过期','请重新提交并核对收件人。');refresh();
  }};
  chat.sessions.set('native',s);
  const save=()=>tx((_,put)=>put(key,{group:s.group,dark}));
  let closed=false,last,operation,generation,change,deadline,seen=0,observed,limits;
  const emit=e=>{if(!closed)write(e)};
  const files=require('./desktop-drop.cjs').shelf(emit);
  const idle=()=>!closed&&!operation&&!s.pending&&!c.board().jobs.some(j=>active(j)||
    j.verification==='checking'||j.state==='returned'&&!j.closed&&!j.accepted);
  const channel=updates?.attach(emit,idle,shutdown);
  const memory=require('./desktop-memory.cjs').memoryPanel(config,emit);
  const catalog=require('./desktop-clients.cjs').catalog(runtime,emit,launchProject);
  const sessions=require('./desktop-sessions.cjs').panel(runtime,emit,()=>s.group);
  const note=(title,body='',panel=false)=>emit({kind:'note',title:text(title),body:text(body),panel});
  function cancel(){
    chat.cancel(s);
    files.clear();
    operation=null;
    emit({kind:'cancel'});
  }
  function refresh(force=false){
    if(closed)return;
    const snapshot=state(runtime);
    if(!snapshot.groups.some(g=>g.id===s.group))s.group='default';
    if(s.pending&&generation!==snapshot.generation){
      cancel();
      note('确认已失效','岗位或控制状态已变化，请重新提交。');
    }
    generation=snapshot.generation;
    sessions.sync(generation,snapshot.jobs);
    const view=projection(runtime,snapshot,s.group,dark,inputs);
    for(const member of view.members){
      const suffix=sessions.detail(member.key);
      if(suffix)member.body+='  ·  '+suffix;
    }
    const settled=new Map(snapshot.jobs.map(j=>[j.number,j.state]));
    const balance=JSON.stringify([view.halted,view.quotas.filter(q=>q.tag!=='未知').map(q=>q.tag)]);
    if(observed&&snapshot.jobs.some(j=>!inFlight(j)&&
        observed.get(j.number)!==j.state))emit({kind:'notify',event:'receipt'});
    if(limits!==undefined&&balance!==limits)emit({kind:'notify',event:'quota'});
    observed=settled;limits=balance;
    const serialized=JSON.stringify(view);
    if(force||last!==serialized){last=serialized;emit(view)}
    clearTimeout(deadline);
    if(Number.isFinite(view.nextDeadline)){
      deadline=setTimeout(schedule,Math.min(2**31-1,Math.max(1,view.nextDeadline-Date.now()+5)));
      deadline.unref();
    }
  }
  function schedule(){
    clearTimeout(change);
    change=setTimeout(()=>{
      try{refresh()}catch{note('账本暂时不可用','请手动刷新，不会自动重发。')}
    },70);
    change.unref();
  }
  // SQLite commits from other hosts and one-shot workers publish file
  // changes. A dropped watcher degrades to explicit refresh, never a poll.
  let watcher;
  try{
    watcher=fs.watch(root,(_,file)=>{if(!file||file.startsWith('room.sqlite'))schedule()});
    watcher.on('error',()=>note('文件事件不可用','请手动刷新。'));
  }catch{note('文件事件不可用','请手动刷新。')}

  async function receive(data){
    let turn;
    try{
      check(!closed&&Number.isSafeInteger(data.seq)&&data.seq>seen,'忽略重复请求');
      seen=data.seq;
      if(data.action==='update'){
        check(channel&&data.group===s.group,'更新不可用');
        return await channel.request(data.op,data.token);
      }
      if(data.action!=='refresh')channel?.invalidate();
      let grant,control,setting;
      if(data.action==='catalog'){
        check(data.group===s.group&&!s.pending&&!operation,'请先处理当前请求');
        setting=catalog.act(data);
        if(!setting)return refresh(true);
        data={action:'send',group:s.group,line:'本机设置 · 不派发任务'};
      }
      if(data.action==='sessions'){
        check(data.group===s.group,'当前群已变化');
        if(data.op==='revoke')cancel();
        check(!s.pending&&!operation,'请先处理待决请求');
        control=sessions.act(data);
        if(!control)return refresh(true);
        data={action:'send',group:s.group,line:'原生会话 · 仅本次操作'};
      }
      if(data.action==='library'){
        check(data.group===s.group,'当前群已变化');
        if(data.op==='revoke'||data.op==='root')cancel();
        check(!s.pending&&!operation,'请先处理待决请求');
        files.clear();
        if(data.op!=='grant')return memory.act(data);
        grant=memory.grant(data.id);
        data={action:'send',group:s.group,line:'启用本地记忆 · 仅本次窗口'};
      }
      const {action,group,line}=data;
      const stop=action==='send'&&/^(STOP|急停|\/summon\s+stop)$/i.test(String(line).trim());
      if(action==='refresh')return refresh(true);
      if(action==='theme'){dark=!dark;save();return refresh()}
      if(action==='shutdown'){
        check(data.confirmed===true,'请确认停止核心');
        check(!operation&&!s.pending&&!c.board().jobs.some(j=>inFlight(j)||
          j.verification==='checking'),'有在途或待确认的操作，请先处理或仅退出窗口');
        return shutdown();
      }
      if(action==='switch'||action==='create'){
        const next=action==='create'?c.createGroup(data.name).id:group;
        check(c.board().groups.some(x=>x.id===next),'未知群组');
        cancel();memory.reset();sessions.reset();catalog.close();if(next!==s.group)inputs.clear();s.group=next;save();
        return refresh(true);
      }
      check(stop||group===s.group,'当前群已变化，请重新选择');
      if(action==='clear'){memory.release();files.clear();return}
      if(['drop','choose','use'].includes(action)){
        check(!s.pending&&!operation,'请先处理待决请求');
        memory.release();
        return files[action](action==='drop'?data.path:data.id);
      }
      if(stop){memory.reset();sessions.reset();catalog.close()}
      if(stop||action==='send'&&/^\/summon (?:clients refresh|pause|slot (?:set|drop))/.test(line))cancel();
      if(action==='answer'){
        check(s.pending&&s.pending.id===data.id&&operation,'确认已失效');
        emit({kind:'cancel'});
      }else{
        check(action==='send'&&!operation&&!s.pending,'请先处理当前请求');
        operation={line,tickets:[],grant:!!grant,control:!!control,setting:!!setting};
      }
      turn=operation;
      const options={interject:data.interject===true,authorize:grant||control||setting,sessions};
      if(!stop&&action==='send'&&data.citation!==undefined){
        options.privateContext=typeof data.citation==='string'&&data.citation.startsWith('memory-');
        options.material=(options.privateContext?memory:files).take(data.citation);
      }
      const reply=await chat.run(s,data,options);
      if(closed||turn!==operation)return;
      if(reply.id){
        emit({kind:'question',...(turn.setting?{setting:true}:{}),...reply});
      }else{
        operation=null;
        if(turn.setting){if(reply.error)note('设置未完成',reply.error)}
        else if(turn.control){if(reply.error)note('会话操作未完成',reply.error)}
        else if(turn.grant)memory.list(reply.error||(!data.yes?'已拒绝，未读取。':reply.result));
        else if(action==='answer'&&!data.yes)note('已拒绝','本次确认未授权。');
        else if(reply.error)note('未执行',reply.error);
        else if(stop)note('已暂停新派发 · 已请求中断','远端和未决任务仍须核对原单。');
        else if(/^\/summon (show|check|clients|usage|status|verify|review|context|quota)\b/.test(turn.line))
          note(turn.line,reply.result,true);
        else if(/^\/summon slot /.test(turn.line))note('岗位已更新','仅更改岗位，未派发任务。');
        else if(/^\/summon close /.test(turn.line))note('已结束并释放岗位','未标记为验收通过。');
        else if(/^\/summon (pause|resume)\b/.test(turn.line))note('控制状态已更新','不会重新发送原任务。');
        else if(turn.tickets.length)note('工单已登记 '+turn.tickets.join('、'),'请查看各收件人的实际状态。\n'+reply.result);
        else note('处理结果',reply.result||'请查看任务列表。');
      }
      refresh();
    }catch(e){
      if(turn&&turn===operation&&!s.pending)operation=null;
      note('未执行',e.message);
    }
  }
  return {receive,refresh,close(){
    closed=true;channel?.close();chat.close();catalog.clear();files.clear();memory.reset();sessions.reset();inputs.clear();watcher?.close();clearTimeout(change);clearTimeout(deadline);
  }};
}
module.exports={attach,projection,instance};
