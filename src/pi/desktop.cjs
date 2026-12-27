'use strict';
// The native window is a disposable view. Bind it to the same controller,
// ledger and pending question reducer as the optional Pi browser transport.
const fs=require('node:fs');
const path=require('node:path');
const {root,check,hash,tx}=require('../store.cjs');
const {conversations,state}=require('./ui.cjs');
const {friendly,chatReply,assistant,waitUntil}=require('./chat-view.cjs');
const {active,routeKey}=require('./control.cjs');
const {belowWeeklyFloor,ttl}=require('./quota.cjs');
const {text,labels,balanceLabel,onceConfigured}=require('./commands.cjs');
const {sessionProtocols}=require('./clients.cjs');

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
// Count the ellipsis within the limit used to validate a selected excerpt.
// A cut after a high surrogate must not turn half an emoji into visible text.
const clip=(s,n)=>s.length<=n?s:s.slice(0,n-1).replace(/[\uD800-\uDBFF]$/,'').toWellFormed()+'…';
const role=x=>x==='triage'?'Kimi':x[0].toUpperCase()+x.slice(1);
const time=t=>Number.isSafeInteger(t)?new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'';
function bubble(value){
  if(value.includes('\x60'))return value;
  return value.replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/\\\(([\d\s.+*/=()\-×÷]+(?:\\(?:times|div)[\d\s.+*/=()\-×÷]+)*)\\\)/g,
    (_,expr)=>expr.replaceAll('\\times','×').replaceAll('\\div','÷'));
}
const tag=j=>j.accepted?'已验收':j.closed?'已结束':j.stopRequested&&j.state==='running'?'请求中断':
  j.verification==='passed'?'已验证':j.verification==='checking'?'验证中':
    j.state==='returned'?'待验收':j.state==='unknown'?'待核实':labels[j.state]||j.state;
const inFlight=j=>['reserved','running','waiting'].includes(j.state);
// Host data stays numeric up to the renderer. The text is only for display:
// a missing fraction or reset is never inferred from a label or plan name.
function resetTime(stamp){
  if(!Number.isSafeInteger(stamp)||stamp<=0||stamp>8.64e15)return '重置未知';
  const t=new Date(stamp),two=n=>String(n).padStart(2,'0');
  return '重置 '+two(t.getMonth()+1)+'-'+two(t.getDate())+' '+two(t.getHours())+':'+two(t.getMinutes());
}
function windowName(id){
  if(id==='opus-weekly')return 'Opus 周余量';
  if(id.endsWith('weekly'))return '周余量';
  if(id==='monthly')return '月余量';
  if(id==='5h'||id==='gemini-5h')return '5 小时';
  if(/^\d+min$/.test(id))return id.slice(0,-3)+' 分钟';
  return '余量';
}
function balances(r,s,profiles){
  const quotas=[],deadlines=[];
  for(const [target,v] of Object.entries(s.quota)){
    if(!v)continue;
    const name={agy:'AGY',codex:'Codex',go:'Go',claude:'Claude'}[target]||target;
    if(v.retainedWeeklyStop)quotas.push({title:name+' · 周余量',weekly:true,held:true,fresh:false,
      tag:'未知 · 停派',subtitle:'上次低于停派线 · 重置未知'});
    for(const w of v.windows){
      const weekly=w.id.endsWith('weekly'),title=name+' · '+windowName(w.id);
      const known=Number.isFinite(w.remaining)&&w.remaining>=0&&w.remaining<=1;
      const held=Boolean(v.held||known&&(w.remaining===0||weekly&&belowWeeklyFloor(w.remaining,s.floor)));
      const value=known?(v.fresh?'':'上次 ')+balanceLabel(w,s.floor):'未知';
      quotas.push({title,weekly,held,fresh:known&&v.fresh===true,
        ...(known?{remaining:w.remaining}:{}),tag:value+(held?' 停派':''),
        subtitle:'采于 '+time(v.at)+' · '+resetTime(w.resetAt)});
      if(v.fresh)deadlines.push(v.at+ttl(target),w.resetAt);
    }
  }
  quotas.sort((a,b)=>Number(b.weekly)-Number(a.weekly));
  const pools=new Set();
  for(const {pool,quota:q,id:route,target} of s.routes){
    if(pools.has(pool)||s.quota[pool]?.windows.length)continue;
    pools.add(pool);
    const cli=profiles.get(route);
    const fresh=q.fresh===true&&Number.isSafeInteger(q.limit)&&q.limit>0&&
      Number.isSafeInteger(q.available)&&q.available>=0&&q.available<=q.limit;
    const held=!!s.blockedTargets?.includes(target)||fresh&&q.available===0;
    quotas.push({title:cli?cli.label+' / '+cli.profile:pool,weekly:false,fresh,held,
      ...(fresh?{remaining:q.available/q.limit}:{}),tag:(fresh?q.available+' / '+q.limit:'未知')+(held?' · 停派':''),
      subtitle:fresh?'池 '+pool+' · '+resetTime(q.resetAt):'未读取可核实额度 · 重置未知'});
    if(fresh){
      const samples=r.config.routes.filter(x=>x.quota?.observedAt===q.observedAt);
      deadlines.push(q.resetAt,...samples.map(x=>q.observedAt+(x.quota.maxAgeMs??300000)+1));
    }
  }
  return {quotas,deadlines};
}
function projection(r,s,group,dark,inputs=new Map(),sessions){
  const profiles=new Map(s.clients?.items.map(x=>[x.route,x])||[]);
  for(const route of r.config.routes)if(require('./clients.cjs').windowsRoute(route))profiles.set(route.id,route.cli);
  const description=route=>{
    const cli=profiles.get(route.id);
    return {key:route.id,title:cli?cli.label+' / '+cli.profile:route.target,
      ...(cli?.protocol==='windows-text'?{forPosition:cli.position}:{}),
      subtitle:[route.model,route.effort,cli?.tier&&'第 '+cli.tier+' 档'].filter(Boolean).join('  ·  '),
      body:route.id+(cli?'  ·  '+cli.protocol:''),tag:cli?'用户声明':'内置'};
  };
  const choices=Object.fromEntries(Object.entries(s.choices).map(([name,ids])=>
    [name,s.routes.filter(t=>ids.includes(t.id)).map(description)]));
  const names=new Set(['lead','work','review',...s.team.map(x=>x.name)]);
  if(s.desk||choices.triage?.length)names.add('triage');
  const members=[...names].map(name=>{
    const p=s.team.find(x=>x.name===name),t=s.routes.find(x=>x.id===p?.route);
    const blocked=s.blockedTargets?.includes(t?.target),session=sessionProtocols.includes(profiles.get(p?.route)?.protocol);
    const ready=!!p&&!s.paused&&!s.halted&&!blocked&&(name!=='triage'||s.desk);
    const controlled=!!(ready&&session&&!s.clients?.error&&sessions?.controlled(name));
    const mentionable=!!(ready&&p.state==='idle'&&t?.state==='idle'&&(!session||controlled));
    const status=blocked?'额度停派':!p?'未绑定':p.number?'#'+p.number:p.state==='idle'?'空闲':labels[p.state]||'不可用';
    return {key:name,provider:t?.target||'',title:role(name),tag:status,busy:!!p?.number,enabled:!!p,mentionable,controlled,
      subtitle:p?.state==='unavailable'?p.route:t?name==='triage'?'':description(t).title:p?.route||'选择 CLI 和档位',
      body:p?.state==='unavailable'?'原绑定失效，请核对账号':t?description(t).subtitle:'',
      origin:p?.grant?'临时授权仅能由终端管理':'',route:p?.route||''};
  });
  const groups=s.groups.map(g=>({key:g.id,title:g.name,
    tag:String(s.jobs.filter(j=>j.group===g.id&&!j.closed&&!j.accepted&&(active(j)||j.state==='returned')).length)}));
  const own=s.jobs.filter(j=>j.group===group).sort((a,b)=>b.number-a.number);
  const page=r.c.jobDetails(own.slice(0,24).map(j=>j.number),group);
  const displayTag=j=>!r.config.suite&&tag(j)==='待验收'?'已回复':tag(j);
  const jobs=own.map((j,i)=>{
    const info=page[i]||{};
    // Never relabel an old receipt with the name of a replacement profile.
    const original=r.config.routes.find(t=>t.id===j.route&&routeKey(t)===info.routeHash);
    const subtitle=[j.position==='triage'?null:original?description(original).title:j.route,info.model,info.effort].filter(Boolean).join('  ·  ');
    const {hiddenChat,thinking,generated,body}=assistant(j,info,i<24);
    return {key:id(j.number),provider:j.target||'',title:j.position?role(j.position):j.target,subtitle,
      hiddenChat,thinking,generated,
      origin:inputs.get(j.number)||'',
      quotable:!hiddenChat&&!generated&&j.state==='returned'&&!!info.output&&!info.privateContext&&!info.sessionControl,
      pending:!j.closed&&!j.accepted&&(active(j)||j.state==='returned'),
      tag:displayTag(info.reason==='tool_request_unexecuted'?info:j),busy:active(j),enabled:j.position!=='triage'&&!j.closed&&!j.accepted,stamp:time(info.finished||info.started||info.at),
      body:clip(bubble(body),260)};
  });
  const {quotas,deadlines}=balances(r,s,profiles);
  for(const [i,job] of page.entries())if(jobs[i]?.thinking)deadlines.push(waitUntil(own[i],job));
  // The header covers the whole project. Other groups supply only the
  // destination and status. Bodies are resolved after an explicit switch.
  const activity=[];
  for(const j of s.jobs){
    const live=inFlight(j)||j.verification==='checking';
    if(!live&&(j.closed||j.accepted||!['unknown','stale','returned'].includes(j.state)))continue;
    const g=groups.find(x=>x.key===j.group);
    if(g)activity.push({key:id(j.number),title:(j.position?role(j.position):j.target)+'   ·   '+g.title,
      tag:displayTag(j),origin:j.group,enabled:j.group===group,busy:live,route:live?'active':'review'});
  }
  return {kind:'state',project:s.project,projectName:r.config.projectRoot?path.basename(r.config.projectRoot):s.project,
    libraryOnly:!!r.config.libraryOnly,activity,group,groups,members,choices,jobs,quotas,
    canOnce:onceConfigured(r.config,Object.fromEntries(s.team.map(p=>[p.name,p]))),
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
        if(turn.first===undefined||result.number<turn.first){
          inputs.delete(turn.first);
          turn.first=result.number;
          inputs.set(result.number,clip(text(turn.line.trim()).replace(/\s+/g,' '),160));
        }
        if(inputs.size>24)inputs.delete(inputs.keys().next().value);
      }
    }
    return result;
  }});
  const key='pi:desktop:'+hash(JSON.stringify([config.project,!!config.demo]));
  const settings=tx(get=>get(key))||{};
  let thread=[],localId=0;
  // In-memory, view-only responses. They do not allocate a ticket, retain
  // private material across rooms, or participate in confirmation/quotation.
  const replies=[];
  function answerHere(turn,result){
    const at=c.board().jobs.filter(j=>j.group===s.group).reduce((n,j)=>Math.max(n,j.number),0);
    replies.unshift({at,key:'local-'+(++localId),local:true,title:'Summon',stamp:time(Date.now()),
      origin:turn.tickets.length?'':clip(text(turn.line.trim()),160),body:clip(text(result),260)});
    if(replies.length>16)replies.pop();
  }
  let dark=settings.dark===true;
  const modes=['ask','smart','full','kimi'];
  let access=config.demo?'ask':modes.includes(settings.access)?settings.access:'ask';
  const s={epoch:0,group:settings.group||'default',until:Infinity,expired(){
    operation=null;emit({kind:'cancel'});
    note('确认已过期','请重新提交并核对收件人。');refresh();
  }};
  chat.sessions.set('native',s);
  const save=()=>tx((_,put)=>put(key,{group:s.group,dark,access}));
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
  // Resolve only the displayed fragment of a current, non-private receipt.
  // The renderer cannot select hidden output, a path, or a different group.
  function quoted(quote){
    const invalid='引用已变化或不可用，请从当前群重新选择消息。';
    check(quote&&Number.isSafeInteger(quote.number)&&['body','origin'].includes(quote.part)&&
      typeof quote.shown==='string'&&quote.shown.trim()&&quote.shown.length<=260,invalid);
    const row=projection(runtime,state(runtime),s.group,dark,inputs).jobs.slice(0,24)
      .find(j=>j.key===String(quote.number));
    check(row?.quotable&&row[quote.part]===quote.shown,invalid);
    return JSON.stringify({ticket:'#'+row.key,part:quote.part==='body'?'回执':'提问',text:row[quote.part]});
  }
  function cancel(){
    thread=[];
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
    if(generation!==snapshot.generation)thread=[];
    generation=snapshot.generation;
    sessions.sync(generation,snapshot.jobs);
    const view=projection(runtime,snapshot,s.group,dark,inputs,sessions);
    for(const member of view.members){
      const suffix=sessions.detail(member.key);
      if(suffix)member.body+='  ·  '+suffix;
    }
    for(const entry of replies){
      const i=view.jobs.findIndex(row=>!row.local&&Number(row.key)<=entry.at);
      view.jobs.splice(i<0?view.jobs.length:i,0,entry);
    }
    view.access=access;
    view.canVerify=!!config.suite;
    const settled=new Map(snapshot.jobs.map(j=>[j.number,j.state]));
    const balance=JSON.stringify([view.halted,view.quotas.filter(q=>q.tag!=='未知').map(q=>q.tag)]);
    if(observed&&snapshot.jobs.some(j=>!inFlight(j)&&j.position!=='triage'&&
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
      const retry=data.action==='send'&&/^\/summon revise #([1-9]\d{0,11})$/.exec(data.line);
      if(retry&&data.group===s.group){
        const original=inputs.get(Number(retry[1]));
        check(original&&hash(original)===c.job('#'+retry[1]).goal,'当前窗口没有完整原文，无法自动重做。请重新发送完整请求。');
        data={...data,line:data.line+' '+original};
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
        cancel();memory.reset();sessions.reset();catalog.close();if(next!==s.group){inputs.clear();replies.length=0}s.group=next;save();
        return refresh(true);
      }
      check(stop||group===s.group,'当前群已变化，请重新选择');
      if(action==='access'){
        check(!config.demo&&!operation&&!s.pending&&modes.includes(data.id),'请先完成当前操作');
        thread=[];chat.cancel(s);access=data.id;save();return refresh(true);
      }
      if(action==='clear'){memory.release();files.clear();return}
      if(['drop','choose','use'].includes(action)){
        check(!s.pending&&!operation,'请先处理待决请求');
        memory.release();
        return files[action](action==='drop'?data.path:data.id);
      }
      if(stop){memory.reset();sessions.reset();catalog.close()}
      if(stop||action==='send'&&data.quote===undefined&&data.citation===undefined&&/^\/summon (?:clients refresh|pause|slot (?:set|drop))/.test(line))cancel();
      if(action==='answer'){
        check(s.pending&&s.pending.id===data.id&&operation,'确认已失效');
        emit({kind:'cancel'});
      }else{
        check(action==='send'&&!operation&&!s.pending,'请先处理当前请求');
        operation={line,tickets:[],grant:!!grant,control:!!control,setting:!!setting};
      }
      turn=operation;
      const options={access,interject:data.interject===true,authorize:grant||control||setting,sessions};
      if(!stop&&action==='send'&&data.quote!==undefined){
        check(data.citation===undefined&&!data.interject,'消息引用请单独发送。');
        options.messageQuote=true;
        options.material=()=>quoted(data.quote);
      }
      if(!stop&&action==='send'&&data.citation!==undefined){
        options.privateContext=typeof data.citation==='string'&&data.citation.startsWith('memory-');
        options.material=(options.privateContext?memory:files).take(data.citation);
      }
      if(!options.authorize&&action==='send'&&!stop&&!data.interject&&!options.material&&!line.trimStart().startsWith('/')){
        const current=thread;
        options.dialog={recent:()=>current.slice(),record(user,kimi){
          if(thread===current&&!closed&&turn===operation){current.push({user,kimi});if(current.length>4)current.shift()}
        }};
      }
      const reply=await chat.run(s,data,options);
      if(closed||turn!==operation)return;
      if(reply.id){
        emit({kind:'question',...(turn.setting?{setting:true}:{}),...reply});
      }else{
        operation=null;
        if(!turn.grant&&!turn.control&&!turn.setting&&!turn.tickets.length&&(reply.error||action==='answer'&&!data.yes)&&!turn.line.trimStart().startsWith('/'))
          emit({kind:'restoreDraft',group:s.group,text:turn.line});
        if(turn.setting){if(reply.error)note('设置未完成',reply.error)}
        else if(turn.control){if(reply.error)note('会话操作未完成',reply.error)}
        else if(turn.grant)memory.list(reply.error||(!data.yes?'已拒绝，未读取。':reply.result));
        else if(action==='answer'&&!data.yes)note('已拒绝','本次确认未授权。');
        else if(reply.error)note('未执行',friendly(reply.error));
        else if(stop)note('已暂停新派发 · 已请求中断','远端和未决任务仍须核对原单。');
        else if(reply.display==='local')answerHere(turn,reply.result);
        else if(reply.display==='timeline')return refresh();
        else if(/^\/summon (show|check|clients|usage|status|verify|review|context|quota)\b/.test(turn.line))
          note(({quota:'订阅额度',clients:'本机工具检查',usage:'用量明细',status:'运行状态',verify:'验证结果',review:'验收结果',context:'参考资料',show:'任务详情',check:'任务进度'})[turn.line.split(' ')[1]],reply.result,true);
        else if(/^\/summon slot /.test(turn.line))note('岗位已更新','仅更改岗位，未派发任务。');
        else if(/^\/summon close /.test(turn.line))note('已结束并释放岗位','未标记为验收通过。');
        else if(/^\/summon (pause|resume)\b/.test(turn.line))note('控制状态已更新','不会重新发送原任务。');
        else if(reply.result?.startsWith?.('未转交 · '))note('未转交',reply.result);
        else if(turn.tickets.length===1&&c.board().jobs.some(j=>'#'+j.number===turn.tickets[0]&&j.position==='triage'))note('任务详情',reply.result,true);
        else {
          // A per-recipient refusal after approval is a settled result.
          // Keep every recipient, including any already registered tickets.
          const summary=reply.result?.replace?.(/^([\w.-]+ · )(weekly quota below stop line: [\w-]+)$/gm,
            (_,name,reason)=>name+friendly(reason))||reply.result;
          if(turn.tickets.length){
            const failed=typeof summary==='string'&&summary.split('\n').filter(x=>/^[\w.-]+ · (?!#)/.test(x));
            if(failed?.length)note('未执行',failed.join('\n'));
            else if(/^\/summon\s+once\b/.test(turn.line))note('任务详情',summary,true);
          }else note('处理结果',summary||'请查看任务列表。');
        }
      }
      refresh();
    }catch(e){
      if(turn&&turn===operation&&!s.pending)operation=null;
      if(!turn&&data.action==='send'&&typeof data.line==='string'&&!data.line.startsWith('/')&&data.line!=='STOP'&&data.group===s.group)emit({kind:'restoreDraft',group:s.group,text:data.line});
      note('未执行',friendly(e.message));
    }
  }
  return {receive,refresh,close(){
    closed=true;channel?.close();chat.close();catalog.clear();files.clear();memory.reset();sessions.reset();inputs.clear();replies.length=0;watcher?.close();clearTimeout(change);clearTimeout(deadline);
  }};
}
module.exports={attach,projection,instance,bubble,chatReply};
