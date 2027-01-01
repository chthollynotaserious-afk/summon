'use strict';
// The native window is a disposable view. Bind it to the same controller,
// ledger and pending question reducer as the optional Pi browser transport.
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {root,check,hash,tx}=require('../store.cjs');
const {conversations,state}=require('./ui.cjs');
const {friendly,chatReply,assistant,waitUntil}=require('./chat-view.cjs');
const {active,routeKey}=require('./control.cjs');
const {belowWeeklyFloor,ttl}=require('./quota.cjs');
const {text,labels,balanceLabel,onceConfigured}=require('./commands.cjs');
const {sessionProtocols}=require('./clients.cjs');
const timeline=require('./timeline.cjs');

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
// The visible excerpt of a typed line. The map itself keeps the exact line,
// so a redo can check it against the ticket's hash.
const excerpt=line=>line?clip(text(line).replace(/\s+/g,' '),160):'';
const role=x=>x==='triage'?'Desk':x[0].toUpperCase()+x.slice(1);
const time=t=>Number.isSafeInteger(t)?new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'';
function bubble(value){
  // Leave code exactly as written. Elsewhere drop the marks of a heading,
  // a rule or bold text, which a plain bubble would show as symbols.
  return value.split(/(\x60{3}[\s\S]*?(?:\x60{3}|$)|\x60[^\x60\n]*\x60)/).map((part,i)=>i%2?part:prose(part)).join('');
}
function prose(value){
  return value.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm,'').replace(/^[ \t]*(?:-{3,}|\*{3,})[ \t]*$\n?/gm,'').replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/\\\(([\d\s.+*/=()\-×÷]+(?:\\(?:times|div)[\d\s.+*/=()\-×÷]+)*)\\\)/g,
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
    if(target==='codex'&&v.fresh&&v.windows.some(w=>w.id==='weekly')&&!v.windows.some(w=>w.id==='5h')){
      quotas.push({title:'Codex · 5 小时',weekly:false,held:false,fresh:false,tag:'未提供',
        subtitle:'采于 '+time(v.at)+' · 未返回此时段额度'});
    }
    for(const w of v.windows){
      const weekly=w.id.endsWith('weekly'),title=name+' · '+windowName(w.id);
      const known=Number.isFinite(w.remaining)&&w.remaining>=0&&w.remaining<=1;
      const held=Boolean(v.held||known&&(w.remaining===0||weekly&&belowWeeklyFloor(w.remaining,s.floor)||w.id.endsWith('5h')&&belowWeeklyFloor(w.remaining,s.five??10)));
      const value=known?(v.fresh?'':'上次 ')+balanceLabel(w,s.floor):'未知';
      quotas.push({title,weekly,...(w.id.endsWith('5h')?{five:s.five??10}:{}),held,fresh:known&&v.fresh===true,
        ...(known?{remaining:w.remaining}:{}),tag:value+(held?' 停派':''),
        subtitle:'采于 '+time(v.at)+' · '+(w.resetAt==null?'未提供重置时间':resetTime(w.resetAt))});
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
function projection(r,s,group,dark,inputs=new Map(),sessions,live=()=>false){
  const role=name=>{
    const pin=s.team.find(p=>p.name===name),target=pin?.target;
    const brand={codex:'Codex',claude:'Claude',ds:'DS',agy:/^gemini-/i.test(pin?.model)?'Gemini · AGY':'AGY'}[target];
    return name==='triage'?'Desk':brand&&require('./mentions.cjs').resolve({name:target},s.team)===name?brand:name[0].toUpperCase()+name.slice(1);
  };
  const profiles=new Map(s.clients?.items.map(x=>[x.route,x])||[]);
  for(const route of r.config.routes)if(require('./clients.cjs').windowsRoute(route))profiles.set(route.id,route.cli);
  const description=route=>{
    const cli=profiles.get(route.id);
    return {key:route.id,title:cli?cli.label+' / '+cli.profile:route.target,
      ...(cli?.protocol==='windows-text'?{forPosition:cli.position}:{}),
      subtitle:[route.model,route.effort,cli?.tier&&'授权层级 '+cli.tier].filter(Boolean).join('  ·  '),
      body:route.id+(cli?'  ·  '+cli.protocol:''),tag:cli?'用户声明':'内置'};
  };
  const choices=Object.fromEntries(Object.entries(s.choices).map(([name,ids])=>
    [name,s.routes.filter(t=>ids.includes(t.id)).map(t=>({...description(t),...(name!=='review'?{forPosition:''}:{})}))]));
  const names=new Set(['lead','work','review',...s.team.map(x=>x.name)]);
  if(r.config.triage||s.desk||choices.triage?.length)names.add('triage');
  // Who has really taken part in this chat, from its own tickets. The rest of
  // the project's members are only available to call.
  const present=new Set(s.jobs.filter(j=>j.group===group&&j.position).map(j=>j.position));
  if(s.desk)present.add('triage');
  const members=[...names].map(name=>{
    const p=s.team.find(x=>x.name===name),t=s.routes.find(x=>x.id===p?.route);
    const blocked=s.blockedTargets?.includes(t?.target),session=sessionProtocols.includes(profiles.get(p?.route)?.protocol);
    const ready=!!p&&!s.paused&&!s.halted&&!blocked&&(name!=='triage'||s.desk);
    const controlled=!!(ready&&session&&!s.clients?.error&&sessions?.controlled(name));
    const mentionable=!!(ready&&p.state==='idle'&&t?.state==='idle'&&(!session||controlled));
    const native=name==='lead'&&r.config.routes.some(x=>x.id===p?.route&&x.pluginLead);
    const status=blocked?'额度停派':!p?'未绑定':p.number?'#'+p.number:p.state==='idle'?'空闲':labels[p.state]||'不可用';
    const job=p?.number&&!p.foreign&&s.jobs.find(j=>j.number===p.number);
    const occupied=p?.shared&&({reserved:['已预约','Reserved'],running:['运行中','Running'],waiting:['等待中','Waiting'],
      returned:['已交回，待结单','Awaiting closure'],unknown:['状态未知，先核对','Check original ticket']})[p.busyState];
    const mood=!p||p.state==='unavailable'?'off':blocked?'held':!p.number?'idle':
      job?.state==='unknown'?'bad':job?.state==='returned'?'done':'busy';
    const note_key=p?.state==='unavailable'?'':require('./member-memory.cjs').identity(p);
    const bound=r.config.routes.find(x=>x.id===p?.route);
    const cli=bound?require('./model-catalog.cjs').client(bound):p?.route||'';
    const model=p?.model||p?.lastModel||bound?.model||'',effort=p?.effort||p?.lastEffort||bound?.effort||'';
    return {key:name,cli,model,effort,note_key,impression:note_key&&r.memberNotes?.lookup(p)||'',legacy_note:!!(note_key&&r.memberNotes?.previous(p)),provider:t?.target||'',title:role(name),tag:status,mood,joined:present.has(name),
      doing:occupied?'hold:'+occupied.map(x=>'#'+p.number+' '+x+' · '+(p.busySeat||'CLI')).join('|'):job?.group===group?clip(excerpt(inputs.get(p.number)),60):'',busy:!!p?.number,enabled:!!p,mentionable,controlled,
      subtitle:p?.state==='unavailable'?p.route:t?name==='triage'?model:description(t).title+(native?' · 插件须确认':''):p?.route||'选择 CLI 和档位',
      body:p?.state==='unavailable'?(p.problem||require('./model-catalog.cjs').issues[bound?.clientIssue]||(bound?.blocker==='client_missing'?'程序指纹或路径已变化 / Check executable':bound?.blocker||'原绑定失效，核对账号、模型及档位 / Check profile, model and effort')):t?[[model,effort==='default'?'由 CLI 决定':effort].join(' · '),r.c.feeLabel?.(p.route)].filter(Boolean).join(' · '):'',
      origin:p?.grant?'临时授权仅能由终端管理':'',route:p?.route||''};
  });
  const groups=s.groups.map(g=>({key:g.id,title:g.name,route:g.deleted?'trash':g.archived?'archive':g.pinned?'pin':'recent',
    subtitle:g.parent?'⑂':'',
    tag:String(s.jobs.filter(j=>j.group===g.id&&j.chatPending).length)}));
  const latest=new Map();
  for(const j of s.jobs)latest.set(j.group,Math.max(latest.get(j.group)||0,j.number));
  groups.reverse().sort((a,b)=>(latest.get(b.key)||0)-(latest.get(a.key)||0));
  const own=s.jobs.filter(j=>j.group===group).sort((a,b)=>b.number-a.number);
  const page=r.c.jobDetails(own.slice(0,24).map(j=>j.number),group);
  for(const member of members){
    const n=s.team.find(x=>x.name===member.key)?.number;
    member.actual=n&&page.find(j=>j?.number===n)?.provider?.model||'';
  }
  const detail=new Map(page.map((x,i)=>[own[i].number,x]));
  const lacking=timeline.groups(own).flat().map(j=>j.number).filter(n=>!detail.has(n));
  for(let i=0;i<lacking.length;i+=24)for(const x of r.c.jobDetails(lacking.slice(i,i+24),group))detail.set(x.number,x);
  const story=timeline.build({own,detail,role,live,clip,said:n=>excerpt(inputs.get(n)),reason:x=>friendly(x)});

  for(const member of members){
    const n=s.team.find(x=>x.name===member.key)?.number;
    if(story.asks.has(n))member.doing=clip(story.asks.get(n).replace(/\s+/g,' '),60);
  }
  const displayTag=j=>!r.config.suite&&tag(j)==='待验收'?'已回复':tag(j);
  const jobs=own.map((j,i)=>{
    const info=page[i]||{};
    // Never relabel an old receipt with the name of a replacement profile.
    const original=r.config.routes.find(t=>t.id===j.route&&routeKey(t)===info.routeHash);
    const subtitle=[j.position==='triage'?null:original?description(original).title:j.route,info.model,info.effort].filter(Boolean).join('  ·  ');
    const seen=assistant(j,info,i<24),{hiddenChat,thinking,generated}=seen;
    const told=!info.actionHold&&!hiddenChat&&timeline.handout(j,info.output,own,role,info.arranged),body=told||seen.body;
    // Everyone named in a hand-out must be visible without unfolding it.
    const whole=!!told&&told.includes('\n\n@');
    // Quotes and their checks use the short excerpt. The rest is display only.
    const readable=told?body:require('./chat-view.cjs').reader(info,body);
    const shown=bubble(readable),typed=text(inputs.get(j.number)||'');
    return {full:i<24&&!whole&&shown.length>260?clip(shown,20000):'',said:typed!==excerpt(typed)?clip(typed,4000):'',key:id(j.number),seat:j.position,provider:j.target||'',title:j.position==='triage'?'Desk':j.position&&s.team.some(p=>p.name===j.position&&p.route===j.route)?role(j.position):j.target,subtitle,
      hiddenChat,thinking,generated,...(thinking?{doing:require('./chat-view.cjs').stage(j),since:info.started||info.at||0}:{}),...(seen.plan?{actual:'plans'}:{}),
      origin:excerpt(typed),
      quotable:!hiddenChat&&!generated&&j.state==='returned'&&!!info.output&&!info.privateContext&&!info.sessionControl,
      pending:j.chatPending,
      tag:displayTag(info.reason==='tool_request_unexecuted'?info:j),busy:active(j),enabled:j.position!=='triage'&&!j.closed&&!j.accepted,stamp:time(info.finished||info.started||info.at),
      body:clip(shown,whole?4000:260)};
  });
  const now=new Map(jobs.map(x=>[x.key,x.tag]));
  const events=story.events.map(({at,...x})=>({...x,stamp:time(at),actual:now.get(x.key)||''}));
  const history=s.groups.find(g=>g.id===group)?.history;
  if(history?.length&&jobs.length<24){
    const past=r.c.jobDetails(history.slice(0,24-jobs.length));
    for(const j of past){
      if(j.privateContext||j.sessionControl||!j.output)continue;
      const {body,hiddenChat}=assistant(j,j,true);
      if(!hiddenChat)jobs.push({key:'fork-'+j.number,title:'⑂ '+(j.position?role(j.position):j.target),provider:j.target,
        body:clip(bubble(body),260),local:true,quotable:false,enabled:false});
    }
  }
  const {quotas,deadlines}=balances(r,s,profiles);
  for(const [i,job] of page.entries())if(jobs[i]?.thinking||job.agyStages?.length&&waitUntil(own[i],job)>Date.now())deadlines.push(waitUntil(own[i],job));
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
    libraryOnly:!!r.config.libraryOnly,activity,group,groups,members,choices,jobs,tasks:story.tasks,events,quotas,
    canOnce:onceConfigured(r.config,Object.fromEntries(s.team.map(p=>[p.name,p]))),
    paused:!!s.paused,halted:!!s.halted,floor:s.floor,demo:s.demo,dark,desk:s.desk,
    cliError:!!s.clients?.error,running:s.jobs.filter(inFlight).length,unresolved:s.jobs.filter(j=>j.state==='unknown').length,
    nextDeadline:Math.min(...deadlines.filter(t=>t>Date.now()))};
}

function attach(runtime,write,shutdown,updates,launchProject){
  const {c,config}=runtime,inputs=new Map(),proposals=new Map(),A=require('./approval.cjs');
  const key='pi:desktop:'+hash(JSON.stringify([config.project,!!config.demo]));
  const briefs=require('./brief.cjs'),briefKey=key+':briefs';
  // An empty live project can attach before any seats or receipts exist.
  tx(()=>{});
  let reports=briefs.list(briefKey);
  runtime.memberNotes=require('./member-memory.cjs').notes(key);
  const chat=conversations({...runtime,async submit(...args){
    const turn=operation;
    const result=await runtime.submit(...args);
    if(!closed&&turn&&operation===turn&&Number.isSafeInteger(result.number)){
      turn.tickets.push('#'+result.number);
      // Only the user's typed line, never injected memory, instructions,
      // command parameters or file data. A redo repeats that same line.
      const said=turn.folder?(turn.document?'文件代读':'目录只读任务'):args[1]?.failure&&args[0]?.phase==='rework'?args[0].prompt:turn.said||turn.line.trim();
      if(!said.startsWith('/')){
        if(turn.first===undefined||result.number<turn.first){
          inputs.delete(turn.first);
          turn.first=result.number;
          inputs.set(result.number,said);
        }
        if(inputs.size>(remember?200:24))inputs.delete(inputs.keys().next().value);
        keep();
      }
    }
    return result;
  }});
  const settings=tx(get=>get(key))||{};
  let thread=[],localId=0;
  const draftKey=group=>key+':group-draft:'+group;
  function groupDraft(){
    const d=tx(get=>get(draftKey(s.group)),true);
    return d?.until>Date.now()&&d.generation===generation?d.lines:[];
  }
  function stageDraft(lines){
    tx((_,put,del)=>lines.length?put(draftKey(s.group),{generation,until:Date.now()+600000,lines}):del(draftKey(s.group)));
  }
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
  // Off by default: typed lines then live in this window and chat only. When
  // the user turns it on, they are kept in the local ledger until turned off.
  const saidKey=key+':said';
  let remember=settings.remember===true;
  if(remember)for(const [n,line] of tx(get=>get(saidKey))||[])
    if(Number.isSafeInteger(n)&&typeof line==='string')inputs.set(n,line);
  function keep(){if(remember)tx((_,put)=>put(saidKey,[...inputs]))}
  const modes=['ask','smart','full','kimi'];
  let access=config.demo?'ask':modes.includes(settings.access)?settings.access:'ask';
  const s={epoch:0,group:settings.group||'default',until:Infinity,expired(){
    const turn=operation;operation=null;emit({kind:'cancel'});giveBack(turn);
    note('确认已过期','请重新提交并核对收件人。');refresh();
  }};
  chat.sessions.set('native',s);
  const save=()=>tx((_,put)=>put(key,{group:s.group,dark,access,remember}));
  let closed=false,last,operation,generation,change,deadline,seen=0,observed,nextWorkerCheck=0;
  let picking=false;
  const emit=e=>{if(!closed)write(e)};
  const files=require('./desktop-drop.cjs').shelf(emit,()=>config.triage&&c.positions().some(x=>x.name==='triage'&&x.route));
  const watch=require('./watch-run.cjs');
  const outbox=require('./desk-outbox.cjs'),quality=require('./desk-quality.cjs');
  const orders=process.env.SUMMON_COMPUTE_GRANT?require('./compute/desktop.cjs').attach(runtime,schedule):
    config.triage&&!config.demo&&!config.libraryOnly&&fs.existsSync(path.join(__dirname,'compute','orders.cjs'))?
      require('./compute/orders.cjs').attach(runtime,schedule):undefined;
  const general=!process.env.SUMMON_COMPUTE_GRANT&&runtime.orders!==false&&fs.existsSync(path.join(__dirname,'general','desktop.cjs'))?require('./general/desktop.cjs'):undefined;
  const compute=general?general.combine(orders,general.attach(runtime,schedule)):orders;
  const idle=()=>!compute?.pending()&&!closed&&!outbox.pending(runtime).length&&watch.latest(runtime)?.state!=='running'&&!engine.panels.length&&!team.all().some(g=>!g.result&&!g.paused)&&!operation&&!s.pending&&!c.board().jobs.some(j=>active(j)||
    j.verification==='checking'||j.state==='returned'&&!j.closed&&!j.accepted);
  const channel=updates?.attach(emit,idle,shutdown);
  const memory=require('./desktop-memory.cjs').memoryPanel(config,emit);
  const welcome=first=>{
    answerHere({tickets:[],line:''},first?'我在这台电脑上还找到了这几个，要让谁加入？':'可以试试「请找一位成员，比较纸质和电子笔记，给我一个建议。」');
    replies[0].title='Desk';
    if(!first)emit({kind:'restoreDraft',group:s.group,text:'请找一位成员，比较纸质和电子笔记，给我一个建议。'});
  };
  const catalog=require('./desktop-clients.cjs').catalog(runtime,emit,launchProject,welcome);
  const editor=require('./desktop-models.cjs').editor,canEdit=()=>!closed&&!s.pending&&!operation;
  const models=editor(runtime,emit,canEdit,()=>refresh(true),undefined,catalog.reviewVariant);
  function forTeam(data,name){
    const d=proposals.get(s.group);
    check(canEdit()&&data.group===s.group&&d&&data.teamId===d.view.id&&
      d.view.seats.some(x=>x.seat===name&&x.adjustable),'本次卡片已变化，或授权限定了原路线 / Stale card or fixed grant');
    return d;
  }
  const teamModels=editor(runtime,emit,canEdit,()=>refresh(true),undefined,undefined,{
    route:(data,name)=>c.memberRoute(name,forTeam(data,name).spec.selections?.[name]),
    save:(data,choice)=>editTeam(forTeam(data,data.id),{op:'choice',seat:data.id,choice})
  });
  const sessions=require('./desktop-sessions.cjs').panel(runtime,emit,()=>s.group);
  function overview(line){
    if(line==='/summon usage'){
      const u=require('./commands.cjs').usageQuery(runtime);
      const count=m=>(Number.isFinite(m.known)?m.known.toLocaleString('en-US'):'未回报')+'  ('+m.covered+'/'+m.expected+')';
      const time=new Intl.DateTimeFormat('zh-CN',{timeZone:u.timezone,dateStyle:'short',timeStyle:'short'});
      return [time.format(new Date(u.from))+' — '+time.format(new Date(u.through))+'   ·   '+u.timezone,
        '已结束 '+u.calls+'    在途 '+u.inFlight+'    待核 '+u.pending,
        '\n已知 Token     '+count(u.metrics.total),
        '输入   '+count(u.metrics.input)+'      输出   '+count(u.metrics.output),
        '\n按模型统计',
        ...u.models.map(m=>m.target+'   /   '+(m.model==='UNKNOWN'?'模型未回报':m.model)+'    ·    '+m.calls+' 次\n    '+count(m.metrics.total)+' Token'),
        '\n括号内为有数据的次数 / 应统计次数。缺失部分未计入，不能据此推算费用。'].join('\n');
    }
    const match=/^\/summon (?:show|check) #?(\d+)$/.exec(line);
    if(!match)return '';
    const [j]=c.jobDetails([Number(match[1])],s.group);
    const status=j.state==='unknown'?'结果待确认':!config.suite&&tag(j)==='待验收'?'等你检查':tag(j);
    return ['#'+j.number+'    '+(j.position?role(j.position):j.target)+'    ·    '+status,
      (c.board().groups.find(g=>g.id===s.group)?.name||'')+'    ·    '+j.target+'    ·    '+j.route,
      '请求模型    '+j.model+'  /  '+(j.effort==='default'?'由 CLI 决定':j.effort),
      '实际模型    '+(j.provider?.model||'未回报')+'  /  '+(j.provider?.effort||'未核实'),
      require('./agy-tools.cjs').describe(j),require('./workspace-native.cjs').describe(j),
      j.intake?'分诊记录    Desk #'+j.intake:'',
      j.state==='unknown'?'\n未收到可核实的最终回执。请在原客户端查看这次请求的记录，勿重复发送。':'',
      j.output?'\n'+chatReply(j):j.reason&&j.state!=='unknown'?friendly(j.reason):''].filter(Boolean).join('\n');
  }
  const note=(title,body='',panel=false,line='')=>{
    let fields=[],technical=[],pools=[],trail=[];
    const ticket=/^\/summon (?:show|check) #?(\d+)$/.exec(line);
    if(ticket)try{
      const j=c.jobDetails([Number(ticket[1])],s.group)[0];
      const item=compute?.receipt(s.group,j);
      if(item)return emit(item);
      ({fields,technical,trail}=require('./desktop-reports.cjs').details(j,require('./workspace-panel.cjs').receipt(j)));
    }catch{}
    if(title==='订阅额度'&&/^\/summon quota\b/.test(line))try{
      pools=require('./desktop-reports.cjs').pools(runtime,body.split(/(?:^|\n)周余量低于 /)[0].split('\n'));
    }catch{}
    let summary='';
    if(line)try{summary=overview(line)}catch{} // Always retain the complete original report.
    emit({kind:'note',fields,...(technical.length?{technical}:{}),...(trail.length?{trail}:{}),...(pools.length?{pools}:{}),
      title:text(title),body:text(body),panel,...(summary?{summary:text(summary)}:{})});
  };
  // Changing project can take a few seconds. Say so at once.
  const switchTo=folder=>{note('正在打开',require('node:path').basename(folder));return launchProject(folder)};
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
  // An unsent question goes back to the box of the chat it was typed in.
  function giveBack(turn){
    if(turn&&!turn.grant&&!turn.control&&!turn.setting&&!turn.tickets.length&&!turn.line.trimStart().startsWith('/'))
      emit({kind:'restoreDraft',group:s.group,text:turn.line});
  }
  function cancel(){
    const turn=s.pending?operation:null;
    thread=[];
    chat.cancel(s);
    files.clear();
    operation=null;
    emit({kind:'cancel'});
    giveBack(turn);
  }
  const engine=require('./coordinator.cjs').coordinator(runtime,key,{
    schedule,skip:name=>sessions.handles(name),reading:()=>operation&&!s.pending,note,
    done(p,reply){
      const D=require('./desk-drive.cjs'),grant=outbox.offer(config,p.goal);
      const indexed=p.source?.archive&&p.source.material?.indexDigest;
      const plain=(!p.source||p.source.textOnly)&&!p.sourceReport&&!p.got.some(x=>x.replaced);
      const approved=p.until?p.drive:indexed?{...grant,seal:p.source.archive}:plain?grant:null;
      if(approved&&!p.facts&&!p.paid&&!p.pending?.length&&p.conclusion&&p.verdict===quality.ok){
        try{
          const j=c.job(p.conclusion);
          const body=approved&&indexed?require('./commands.cjs').summaryDecision(j.output).reply:reply;
          check(j.group===p.group&&j.task===p.root.task&&j.dispatched&&D.eligible(j,body)&&
            p.verification?.sha256===hash(body)&&!p.verification.issues.length&&grant&&
            approved.seal===grant.seal&&approved.parent===grant.parent);
          p.archiveRef=outbox.prepare(runtime,{number:j.number,digest:j.digest,finished:j.finished,
            group:p.group,task:p.root.task,generation:p.archiveGeneration??p.approvedGeneration??c.board().generation,
            grant:approved,goal:p.goal},body);
        }catch{p.archiveNote='Drive 未上传 · 请核对正文是否含源码、敏感内容或归档授权已变化';p.verdict=quality.bad}
      }else if(!p.until&&!p.managed&&plain&&grant&&!p.facts&&!p.pending?.length&&p.conclusion){
        const j=c.job(p.conclusion);
        if(j.group===p.group&&j.task===p.root.task&&j.output&&reply)D.archive(config,p.goal,j,reply)
          .then(status=>{if(status&&!closed&&p.group===s.group){note('交付归档',status);schedule()}});
      }
      if(!p.until&&p.group===s.group){thread.length=0;thread.push({user:p.goal.slice(0,2000),kimi:reply.slice(0,2000),action:'closed'});if(thread.length>4)thread.shift()}
    }
  });
  const {panels,record}=engine;
  const skipTeam=name=>sessions.handles(name);
  function selectedFor(d){
    const paths=d.spec.source?.auto?undefined:d.spec.source?.material?.paths;
    check(!paths||JSON.stringify(manager?.selected?.(s.group)||[])===JSON.stringify(paths),
      '材料选择已变化，请重新授权 / File selection changed');
  }
  function editTeam(d,change){
    selectedFor(d);
    const next=A.revise(runtime,d,change,skipTeam);
    proposals.set(s.group,next);
    refresh(true);
  }
  function decideTeam(data){
    const d=proposals.get(s.group);
    check(!operation&&!s.pending&&s.group===data.group&&d&&d.view.id===data.id,'旧卡已失效 / Stale team proposal');
    if(data.op==='add'||data.op==='remove')return editTeam(d,{op:data.op,seat:data.seat});
    if(data.op==='reject'){
      proposals.delete(s.group);
      c.declineTeam(d.spec);
    }else{
      check(data.op==='accept'&&!d.view.blocked,'请先修正草案 / Resolve the draft first');
      let next;
      try{selectedFor(d);next=A.proposal(runtime,d.spec,skipTeam)}
      catch(e){
        d.view={...d.view,id:randomUUID(),blocked:true,notice:'请重新确认 / Review required · '+friendly(e.message)};
        return refresh(true);
      }
      if(next.mark!==d.mark){
        next.view.notice=A.difference(d.view,next.view);
        proposals.set(s.group,next);
      }else{
        // Remove the capability before scheduling any asynchronous process.
        proposals.delete(s.group);
        engine.start(A.accepted(next));
        stageDraft([]);
      }
    }
    refresh(true);
  }
  // Free discussion keeps its own record. A seat speaking there is not given
  // thread work at the same moment, and the other way round.
  const meeting=require('./workspace-discussion.cjs').launch(runtime,{schedule,skip:name=>sessions.handles(name)});
  const discussions=require('./desktop-discussions.cjs').view(config,meeting);
  const talk=require('./workspace-discussion-view.cjs').ui(meeting,{note:(title,body)=>note(title,body,true),
    open:file=>emit(require('./desktop-reports.cjs').document('讨论记录',require('./desk-handoff.cjs').read({file}),require('node:path').basename(file)))});
  const team=require('./group-run.cjs').launch(runtime,name=>sessions.handles(name)||meeting.speaking().includes(name),schedule);
  // One short-lived continuation per first ticket. Never replay a reservation.
  const ordered=new Map();
  function sequence(first,second){
    if(closed)return;
    ordered.set(first.id,{second,number:first.number});
    schedule();
  }
  function advanceOrdered(snapshot){
    let alarm=Infinity;
    for(const [id,{second,number}] of ordered){
      const auth=second.uiApproval,j=snapshot.jobs.find(x=>x.number===number);
      const expired=Date.now()>=auth.expires||auth.generation!==snapshot.generation||snapshot.paused;
      if(!expired&&j&&!j.stopRequested&&['running','reserved','waiting'].includes(j.state)){
        alarm=Math.min(alarm,auth.expires);continue;
      }
      ordered.delete(id);
      if(expired||j?.state!=='returned'||j.stopRequested||c.job(number).id!==id){
        note('顺序任务已停','#'+number+' 未正常交回或授权已失效，下一位未派发。');continue;
      }
      runtime.submit(second).then(schedule,()=>note('顺序任务未继续','请核对任务记录和当前权限，勿重复发送。'));
    }
    return alarm;
  }
  const checkOriginal=require('./chat-view.cjs').deskRecovery(runtime,()=>schedule());
  function refresh(force=false){
    if(closed)return;
    if(force||!last||Date.now()>=nextWorkerCheck){
      c.reconcileWorkers?.();nextWorkerCheck=Date.now()+60000;
    }
    let watchAlarm=Infinity;
    try{watchAlarm=watch.advance(runtime,schedule,!operation&&!s.pending)}
    catch{watchAlarm=Date.now()+2000;note('批次账本或交付待核对','保留原单，稍后复查')}
    const snapshot=state(runtime);
    compute?.tick();
    if(!operation&&!s.pending){
      checkOriginal(snapshot.jobs,s.group);
      void team.tick(snapshot);
    }
    void meeting.tick().catch(()=>note('讨论账本暂时不可用','没有重发任何调用。'));
    const alarm=Math.min(watchAlarm,engine.advance(snapshot),advanceOrdered(snapshot),outbox.advance(runtime,schedule),
      snapshot.jobs.some(j=>j.state==='running')?nextWorkerCheck:Infinity);
    if(!snapshot.groups.some(g=>g.id===s.group&&!g.deleted&&!g.archived))s.group='default';
    if(s.pending&&generation!==snapshot.generation){
      cancel();
      note('确认已失效','岗位或控制状态已变化，请重新提交。');
    }
    if(generation!==snapshot.generation)thread=[];
    generation=snapshot.generation;
    sessions.sync(generation,snapshot.jobs);
    const view=projection(runtime,snapshot,s.group,dark,inputs,sessions,task=>!!operation||panels.some(p=>p.root.task===task));

    for(const member of view.members){
      const suffix=sessions.detail(member.key);
      if(suffix)member.body+='  ·  '+suffix;
    }
    for(const entry of replies){
      const i=view.jobs.findIndex(row=>!row.local&&Number(row.key)<=entry.at);
      view.jobs.splice(i<0?view.jobs.length:i,0,entry);
    }
    const batches=watch.listed(runtime),batch=watch.visible(runtime,s.group,batches);
    for(const g of view.groups){
      if(batches.some(v=>!v.end&&v.state==='running'&&v.room===g.key))g.tag=g.tag==='0'?'值守':'值守 · '+g.tag;
    }
    try{view.groups.push(...discussions.list())}catch{/* Keep regular chats usable with an unavailable local index. */}
    runtime.nightGuard?.sync();
    if(batch?.room===s.group){
      const delivered=require('./watch-delivery.cjs').receipt(batch);
      const body=[...(delivered?.label?[delivered.label,delivered.link,
        ...delivered.quality.issues.slice(0,4)]:[]),
       require('./desktop-reports.cjs').watchSummary(batch,view.paused),
       batch.state+' · 调用 '+batch.calls.filter(a=>a.state!=='released').length+'/'+batch.budget+' · '+batch.display,
       ...(batch.observation?[batch.source+' · 观测 '+batch.observation.samples+' 次，漏采 '+batch.observation.gaps+' 次，检查点 '+batch.observation.probes.length+' 个']:[]),
       ...batch.items.map(i=>[i.id,i.state,i.stage,i.notBefore>Date.now()?new Date(i.notBefore).toLocaleTimeString():'',i.reason||i.decision].filter(Boolean).join(' ')),
       batch.end?'本地摘要 · '+(delivered?.file||batch.runId):'/watch stop '+batch.runId].join('\n');
      if(batch.inbox){
        const a=batch.inbox;
        view.jobs=view.jobs.filter(j=>j.key!==String(a.plan.number));
        const status=batch.cutoff&&!batch.end?'周额度已到保留线，正在等已发原单收尾':require('./desktop-reports.cjs').watchSummary(batch,view.paused);
        const short=[a.section,delivered?.label,status,delivered?.link,
          batch.items.some(i=>i.state==='blocked'||i.state==='unknown')?'有未完成条目，展开查看原因。':''].filter(Boolean).join('\n');
        view.jobs.unshift({key:'watch-'+batch.runId,local:true,title:'Drive 待办',body:short,
          full:[a.title+' · '+a.section,'Desk 分工 #'+a.plan.number,body].join('\n')});
      }else view.jobs.unshift({key:'watch-'+batch.runId,local:true,title:'批次',body,full:body});
    }
    const completed=new Set(engine.results.filter(x=>x.handoff&&x.group===s.group).map(x=>x.task));
    const covered=new Set(snapshot.jobs.filter(j=>completed.has(j.task)).map(j=>String(j.number)));
    view.jobs=view.jobs.filter(row=>!covered.has(row.key));
    for(const entry of [...engine.results,...panels.filter(p=>p.wait||p.until).map(p=>({...p,task:p.root.task,
      body:[p.wait,p.limits&&('成员 '+p.workers+'/'+p.limits.members+' · Desk '+p.wakes+'/'+p.limits.kimi),p.until&&('只读值守 · '+p.spent+'/'+p.budget+' · '+new Date(p.until).toLocaleString()+' 停派'),
        p.continuous&&('第 '+p.round+' 轮 · 在途 '+p.parts.length+' · 并发 ≤ '+p.parallel),
        p.pending?.length&&('待补　'+p.pending.map(x=>x.seat+' '+x.issue).join('、')),
        p.queue?.length&&('待办　'+p.queue.map(x=>x.seat+' '+x.ask).join('、'))].filter(Boolean).join('\n')}))]){
      if(entry.group!==s.group)continue;
      const first=snapshot.jobs.filter(j=>j.task===entry.task).at(-1);
      const task=view.tasks.find(t=>t.key===String(first?.number));
      const link=entry.archiveRef?require('./desk-drive.cjs').archiveLabel(entry.archiveRef):'';
      const verdict=quality.approvalLabel(entry,link);
      // Do not present a model-proposed success as the host's final
      // verdict. The original response remains in the technical record.
      if(verdict&&verdict!==quality.ok){
        const draft=view.jobs.find(x=>x.seat==='triage'&&x.key===String(entry.at));
        if(draft&&/^[\s#*]*任务完成[，,、 ]*已?交付/.test(draft.body)){
          const qualify=s=>s.replace(/^[\s#*]*任务完成[，,、 ]*已?交付[*]*/,verdict+' · 以下为待核对成稿');
          draft.body=qualify(draft.body);draft.full=qualify(draft.full||'');draft.quotable=false;
        }
      }
      if(task&&verdict)Object.assign(task,{tag:verdict,mood:verdict===quality.ok?'ok':verdict===quality.stop?'bad':'wait',busy:false});
      else if(task&&entry.blocked)Object.assign(task,{tag:'已阻塞',mood:'bad',busy:false});
      const compact=entry.verdict&&entry.body.startsWith(entry.verdict+'\n')?
        [verdict,...entry.body.split('\n').slice(1).filter(row=>!/^#\d+ [\w.-]+ · 本机只读检索 · /.test(row))].join('\n'):
        [verdict,entry.body].filter(Boolean).join('\n');
      if(verdict===quality.ok){
        const draft=view.jobs.find(x=>x.seat==='triage'&&x.key===String(entry.at));
        if(draft){
          const strip=s=>s.replace(/^[\s#*]*任务完成[，,、 ]*已?交付[*]*\s*\n+(?=\S)/u,'');
          draft.body=strip(draft.body);draft.full=strip(draft.full||'');
        }
      }
      const evidence=entry.verification;
      const extra=[quality.summary(evidence),
        entry.awaited?.length&&('待核对原单 '+entry.awaited.map(x=>'#'+x.number).join('、')+'，未重发'),
        entry.late?.length&&('收尾后回执 '+entry.late.map(x=>'#'+x.number+(x.digest?' 已回':' 未核实')).join('、')+'，保留截止时结论'),evidence?.allowed&&('只读范围 '+evidence.allowed+' 个文件 · 实际摘取 '+evidence.actual+' 个'),
        entry.archiveNote,link,link?.startsWith('Drive 未核验')&&('核对后可回复「重试归档 #'+entry.archiveRef.number+'」')].filter(Boolean);
      const shortHandoff=entry.handoff&&!entry.archiveRef&&!entry.archiveNote&&!entry.late?.length&&!entry.awaited?.length&&verdict===quality.ok;
      const i=entry.at?view.jobs.findIndex(row=>Number(row.key)<=entry.at):0;
      const technical=entry.verification&&entry.at&&view.jobs.some(x=>x.key===String(entry.at)&&!x.hiddenChat&&x.seat==='triage');
      const sourceDone=technical&&verdict===quality.ok&&!entry.handoff&&!entry.archiveNote&&!entry.awaited?.length&&!entry.late?.length&&
        /^任务完成，已交付\n正文见 Desk #\d+$/.test(compact.trim());
      const shown=sourceDone?[verdict,link].filter(Boolean).join('\n'):shortHandoff?entry.body:[compact,...extra].join('\n');
      view.jobs.splice(i<0?view.jobs.length:i,0,{key:'desk-'+entry.task,local:true,title:'Desk',handoff:!!entry.handoff,body:shown,full:sourceDone||entry.handoff?'':shown});
    }
    for(const report of reports.filter(x=>x.group===s.group).slice(0,6).reverse()){
      const i=view.jobs.findIndex(x=>Number(x.key)<=report.at);
      view.jobs.splice(i<0?view.jobs.length:i,0,{key:'brief-'+report.id,local:true,title:'Desk',handoff:true,body:report.body});
    }
    const groups=team.all().filter(g=>g.room===s.group);
    // A thread tells its own story. None of its calls is a chat message,
    // including one that was stopped and asked again, or since archived.
    const tasks=new Set(team.threads.list(s.group).flatMap(g=>[g.meta.task,...g.meta.was||[]])),hidden=new Set(snapshot.jobs.filter(j=>tasks.has(j.task)).map(j=>String(j.number)));
    view.jobs=view.jobs.filter(j=>!hidden.has(j.key));
    for(const g of groups){
      const {bubble}=require('./group-view.cjs');
      const card=bubble(g);
      const friendlyGroup=en=>{
        const t=(a,b)=>en?b:a;
        const status=require('./workspace-group.cjs').undone(g)?t('已撤销','Undone'):g.paused?t('暂停中','Paused'):require('./workspace-group.cjs').awaiting(g)?t('改动已备好，待确认','Changes ready for your review'):({plan:t('分工中','Planning'),work:t('正在处理','In progress'),review:t('独立盲审','Independent review'),accept:t('对照需求','Checking requirements'),published:t('已交付','Delivered'),blocked:t('暂时受阻','Blocked')})[g.phase]||t('等待处理','Waiting');
        if(batch?.inbox&&g.meta.watch===batch.runId){
          const x=batch.items.find(i=>i.group===g.id),row=batch.inbox.rows.find(q=>q.id===x?.id);
          const state=x?.state==='accepted'?t('已验收','Accepted'):g.result?t('正在核对原单','Checking receipts'):status;
          const by=n=>({agy:'Gemini',kimi:'Kimi',ds:'DS',claude:'Claude',codex:'Codex'})[batch.seats[n]?.target]||n;
          return [state+' · '+x?.id+'  '+by(x?.author)+t(' 起草，',' drafted, ')+by(x?.reviewer)+t(' 复核',' reviewed'),
           row?.text||'',g.reason&&g.phase==='blocked'?g.reason:''].filter(Boolean).join('\n');
        }
        return [status+' · '+g.items.filter(i=>i.status==='done').length+' / '+g.items.length,g.goal.slice(0,140),g.result?g.approval?.note:''].filter(Boolean).join('\n')
      };
      view.jobs.unshift({...card,provider:c.positions().find(p=>p.name==='triage')?.target||'',actual:'thread:'+g.id,body:friendlyGroup(false),full:friendlyGroup(false),group_en:friendlyGroup(true)});
      const first=snapshot.jobs.find(j=>j.task===g.meta.task&&j.step==='main');
      const task=view.tasks.find(t=>t.key===String(first?.number));
      if(task){
        const ready=require('./workspace-group.cjs').awaiting(g),blocked=!!g.reason&&!ready,undone=require('./workspace-group.cjs').undone(g),tag=g.result?'已有结论':undone?'修改已撤销':require('./workspace-group.cjs').redone(g)?'待重新验收':g.paused?'已暂停':ready?'待确认':blocked?'已阻塞':'进行中';
        const entry=batch?.inbox&&g.meta.watch===batch.runId&&batch.inbox.rows.find(a=>batch.items.some(x=>x.group===g.id&&a.id===x.id));
        Object.assign(task,{actual:'thread:'+g.id,title:entry?entry.id+' · '+clip(entry.text,18):clip(g.goal.replace(/\s+/g,' '),18),tag,origin:'Desk',route:tag,subtitle:'',busy:tag==='进行中',mood:g.result?'ok':ready?'wait':blocked&&!undone?'bad':''});
        view.events=view.events.filter(e=>e.origin!==task.key);
        for(const e of g.events.slice(-40).reverse())view.events.push({key:task.key,origin:task.key,title:e.seat||'Group',route:e.type,subtitle:e.item,tag:'v'+e.version,stamp:time(e.at)});
      }
    }
    const count=team.threads.counts(s.group);view.waiting=count.todo+count.check;view.unread=count.unread;
    if(!config.libraryOnly){
      view.discussion=talk.view(s.group);
      const flow=talk.timeline(s.group);
      if(flow){
        view.tasks=[flow.task,...view.tasks];
        view.events=[...view.events,...flow.events];
      }
      for(const x of talk.roster(s.group)){
        const member=view.members.find(y=>y.key===x.seat);
        if(member)Object.assign(member,{title:/^[\w.-]+$/.test(x.title)?x.title:member.title,joined:true,mood:x.speaking?'busy':'idle',doing:'meet:'+x.zh+'|'+x.en});
      }
    }
    const proposed=proposals.get(s.group);
    if(proposed){
      const i=view.jobs.findIndex(j=>j.key===String(proposed.spec.at)&&j.seat==='triage');
      if(i>=0){
        const row=view.jobs[i];
        Object.assign(row,{hiddenChat:false,thinking:false,body:proposed.view.reply,full:'',draft:proposed.view,quotable:false});
        // Keep the original Desk ticket reachable when unrelated receipts
        // would push it beyond the desktop's 24-message window.
        if(i>=24)view.jobs.unshift(...view.jobs.splice(i,1));
      }
    }
    view.nextDeadline=Math.min(view.nextDeadline??Infinity,alarm);
    compute?.project(view,s.group,snapshot.jobs);
    view.access=access;
    view.remember=remember;
    view.canVerify=!!config.suite;
    // One toast per Result, never for progress, receipts or restarts.
    const given=new Map(team.all().map(g=>[g.id,g.results?.at(-1)?.version||0]));
    if(observed&&[...given].some(([id,v])=>v>(observed.get(id)||0)))emit({kind:'notify',event:'result'});
    observed=given;
    const serialized=JSON.stringify(view);
    if(force||last!==serialized){last=serialized;emit(view)}
    clearTimeout(deadline);
    if(Number.isFinite(view.nextDeadline)){
      deadline=setTimeout(schedule,Math.min(2**31-1,Math.max(1,view.nextDeadline-Date.now()+5)));
      deadline.unref();
    }
  }
  function schedule(){
    if(closed||change)return;
    change=setTimeout(()=>{
      change=undefined;
      try{refresh();manager?.live(s.group)}catch{
        note('账本暂时不可用','保留原单，稍后复查。');
        if(!closed&&engine.panels.some(p=>p.continuous)){
          change=setTimeout(()=>{change=undefined;schedule()},2000);change.unref();
        }
      }
    },70);
    change.unref();
  }
  // SQLite commits from other hosts and one-shot workers publish file
  // changes. Active batches also reconcile on a bounded nextDeadline.
  let watcher,manager;
  try{
    watcher=fs.watch(root,(_,file)=>{if(!file||file.startsWith('room.sqlite'))schedule()});
    watcher.on('error',()=>note('文件事件不可用','请手动刷新。'));
  }catch{note('文件事件不可用','请手动刷新。')}

  manager=!config.demo&&!config.libraryOnly&&config.projectRoot&&require('./workspace-panel.cjs').panel(config,emit,switchTo,team);
  // The one way to change the chat on screen.
  function enter(next){
    check(c.board().groups.some(x=>x.id===next&&!x.archived&&!x.deleted),'请先恢复会话');
    cancel();memory.reset();sessions.reset();catalog.close();if(next!==s.group){if(!remember)inputs.clear();replies.length=0}s.group=next;save();
    return refresh(true);
  }
  async function receive(data){
    let turn;
    try{
      check(!closed&&Number.isSafeInteger(data.seq)&&data.seq>seen,'忽略重复请求');
      seen=data.seq;
      if(data.action==='send'&&!data.citation&&!data.quote&&!data.interject){
        const target=/^(?:\/watch stop|STOP) ([0-9a-f-]{36})$/i.exec(data.line?.trim());
        if(target){
          const run=watch.visible(runtime,s.group);
          check(data.group===s.group&&run?.room===s.group&&run.runId===target[1],'请核对批次和会话');
          watch.stop(runtime,run.runId);
          return refresh(true);
        }
      }
      if(data.action==='team')return decideTeam(data);
      if(data.action==='models'){
        check(data.group===s.group,'当前会话已变化');
        // Discovery may outlive this event. The editor checks generation again on apply.
        void (data.teamId!==undefined?teamModels:models)(data);return;
      }
      if(data.action==='workspace'||manager&&data.action==='drop'&&typeof data.path==='string'&&fs.lstatSync(data.path).isDirectory()){
        check(!s.pending&&!operation&&(data.action==='drop'||data.group===s.group),'请先处理当前请求');
        if(!manager)return note('当前项目',config.projectRoot||config.project,true);
        const command=await manager(data.action==='drop'?{drop:data.path}:data,s.group);
        if(!command)return refresh();
        if(command.room){enter(command.room);return await manager({op:'threads',english:data.english},s.group)}
        data={action:'send',group:s.group,line:command,fromWorkspace:data.english?'en':'zh'};
      }
      if(data.action==='handoff'){
        check(data.group===s.group,'请从原群打开交接文件');
        const view=require('./desktop-reports.cjs');
        const result=team.all().find(g=>g.room===s.group&&g.result&&'group-'+g.id===data.id);
        if(result){
          check(!result.meta.patch||require('./workspace-group.cjs').verify(result),'交付文件已变化，请回到讨论串核对');
          const report=require('./group-view.cjs').report(result);
          return emit(view.handoff(report,n=>{
            try{
              const j=c.jobDetails([n],s.group)[0];
              return j?.number===n&&j.group===s.group;
            }catch{return false} // Keep historical delivery readable when the linked ticket is gone.
          }));
        }
        const bundle=compute?.detail(s.group,data.id);
        if(bundle)return emit(bundle);
        const report=reports.find(x=>x.group===s.group&&'brief-'+x.id===data.id);
        if(report)return emit(view.document('简报',briefs.readText(report.id),report.body));
        const entry=engine.results.find(x=>x.handoff&&x.group===s.group&&'desk-'+x.task===data.id);
        check(entry,'请从原群打开交接文件');
        return emit(view.document('交接详情',require('./desk-handoff.cjs').read(entry),entry.body));
      }
      if(data.action==='update'){
        check(channel&&data.group===s.group,'更新不可用');
        return await channel.request(data.op,data.token);
      }
      if(data.action!=='refresh')channel?.invalidate();
      let grant,control,setting;
      const probe=data.action==='catalog'&&data.op==='probe';
      if(probe){
        check(data.group===s.group&&!s.pending&&!operation&&c.positions().some(x=>x.name==='triage'&&x.target),'请先选择 Desk');
        catalog.close();data={action:'send',group:s.group,line:'@Desk 请只回答“收到”。'};
      }
      if(manager&&data.action==='send'&&/^\/project(?:\s|$)/.test(data.line?.trim())){
        check(!s.pending&&!operation&&data.group===s.group,'请先处理当前请求');
        const dir=/^\/project\s+open\s+(.+)$/.exec(data.line.trim())?.[1];
        if(dir){await switchTo(require('./workspace.cjs').ident(dir).real);return note('项目','已打开。')}
        await manager({op:'home'},s.group);return;
      }
      if(data.action==='send'&&data.line?.trim()==='当前项目'&&!data.citation&&!data.quote){
        check(data.group===s.group&&!s.pending&&!operation,'请先处理当前操作');
        const active=c.board().jobs.filter(inFlight);
        return note('当前项目',[config.project,config.projectRoot||'本机配置项目',
          '在途 '+active.length+' 单',...active.map(x=>'#'+x.number+' · '+x.state),
          '在设置中打开另一个项目时，原单和回执留在本项目。'].join('\n'),true);
      }
      if(data.action==='send'&&/^AGY ?工具状态$/i.test(data.line?.trim())){
        check(data.group===s.group&&!s.pending&&!operation,'请先处理当前操作');
        const lead=c.positions().find(p=>p.name==='lead'&&p.target==='agy');
        const enabled=config.project==='summon-desktop-opt-in'&&config.routes.some(x=>x.id===lead?.route&&x.pluginLead);
        const report=await require('../summon.cjs').agyInventory(enabled);
        if(!closed&&data.group===s.group&&!s.pending&&!operation)note('AGY 原生工具',report,true);
        return;
      }
      if(data.action==='send'&&data.group===s.group&&!s.pending&&!operation&&config.clientsEnabled&&
        /^(?:看看还有谁能用|查找成员|谁还能加入)[？?。！!]*$/.test(data.line?.trim()))return catalog.discover();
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
      let said;
      const retry=data.action==='send'&&/^\/summon revise #([1-9]\d{0,11})( -- 驳回[：:]\s*\S[\s\S]*)?$/.exec(data.line);
      if(retry&&data.group===s.group){
        const original=inputs.get(Number(retry[1]));
        check(original&&hash(original)===c.job('#'+retry[1]).goal,'当前窗口没有完整原文，无法自动重做。请重新发送完整请求。');
        said=original;
        data={...data,line:'/summon revise #'+retry[1]+' '+original+(retry[2]||'')};
      }
      const {action,group,line}=data;
      const stop=action==='send'&&/^(STOP|急停|\/summon\s+stop)$/i.test(String(line).trim());
      if(action==='refresh')return refresh(true);
      if(action==='theme'){dark=!dark;save();return refresh()}
      if(action==='shutdown'){
        check(data.confirmed===true,'请确认停止核心');
        check(!compute?.pending()&&!operation&&!s.pending&&!require('./workspace-run.cjs').live.size&&!c.board().jobs.some(j=>inFlight(j)||
          j.verification==='checking'),'有在途或待确认的操作，请先处理或仅退出窗口');
        return shutdown();
      }
      if(action==='switch'||action==='create'||action==='group-edit'){
        let next=group;
        if(action==='create')next=c.createGroup(data.name).id;
        if(action==='group-edit'){
          check(!compute?.visible(data.id)||!compute.pending()||!['archive','delete'].includes(data.op),'请先核对在途计算任务');
          check(group===s.group,'当前会话已切换，请重新选择要管理的会话。');
          check(!s.pending&&!operation,'请先处理当前请求');
          if(data.op==='fork')next=c.createGroup(data.name,data.id).id;
          else{
            c.editGroup(data.id,data.op,data.name);
            if(data.id===s.group&&['archive','delete'].includes(data.op))enter('default');
            else refresh(true);
            // Switching chats clears the native notice. Confirm only after
            // the new state, including moves into a collapsed sidebar section.
            if(data.op==='archive')note('处理结果','已归档。可展开侧栏「已归档」恢复会话。');
            if(data.op==='delete')note('处理结果','已移到回收站。可展开侧栏「回收站」恢复会话，原单和用量仍保留。');
            if(data.op==='restore')note('处理结果','已恢复到侧栏「最近」。');
            return;
          }
        }
        return enter(next);
      }
      check(stop||group===s.group,'当前群已变化，请重新选择');
      if(stop)compute?.stop();
      if(action==='access'){
        check(!config.demo&&!operation&&!s.pending&&modes.includes(data.id),'请先完成当前操作');
        thread=[];chat.cancel(s);access=data.id;save();return refresh(true);
      }
      if(action==='remember'){
        check(typeof data.on==='boolean','请重新选择');
        remember=data.on;save();
        if(remember)keep();else tx((get,put,del)=>del(saidKey));
        note(remember?'会记住你说过的话':'不再记住你说过的话',remember?'只存在本机，关掉时一并删除。':'已删除存下的内容。切换会话或重启后不再显示。');
        return refresh(true);
      }
      if(action==='clear'){memory.release();files.clear();return}
      // The window says which language a refusal should be in.
      const inTheirWords=async run=>{try{await run()}catch(e){if(data.english&&e.en)e.message=e.en;throw e}};
      if(action==='discussion'){
        check(!s.pending&&!operation,'请先处理待决请求');
        if(/^history-[0-9a-f]{24}$/.test(data.op))return emit(discussions.open(data.op));
        try{await inTheirWords(()=>talk.act(data,s.group))}finally{discussions.reset();refresh(true)}
        return;
      }
      // Only words typed in the editor go to a meeting, never the lines that
      // settings, sessions and memory grants write for themselves above.
      if(action==='send'&&!stop&&!grant&&!control&&!setting&&!probe&&talk.takes(line,s.group)){
        check(!s.pending&&!operation,'请先处理待决请求');
        await inTheirWords(()=>{
          if(data.quote!==undefined||data.citation!==undefined){
            const e=Error('讨论里的消息不能附带文件、记忆或引用。要分享文件请直接拖进窗口，或点“加文件”。');
            e.en='A discussion line cannot carry a file, memory or quote. To share a file, drop it on the window or use + File.';throw e;
          }
          talk.line(line,s.group);
        });
        return refresh(true);
      }
      const proposal=proposals.get(s.group);
      if(proposal&&action==='send'&&!stop&&!grant&&!control&&!setting&&!probe&&!line.trim().startsWith('/')){
        check(!s.pending&&!operation&&!data.quote&&!data.citation,'请先处理待决组队卡 / Resolve the pending team');
        try{
          const change=require('./assignments.cjs').amend(line,
            require('./gather.cjs').roster(runtime,skipTeam),proposal.spec.parts);
          if(change.op==='reject')return decideTeam({group:s.group,id:proposal.view.id,op:'reject'});
          return editTeam(proposal,change);
        }catch(e){
          // A possible veto or unclear edit invalidates the old button.
          proposal.view={...proposal.view,id:randomUUID(),blocked:true,
            notice:friendly(e.message)+' 请修改分工或拒绝后继续单聊。 / Edit the team or reject to keep chatting.'};
          return refresh(true);
        }
      }
      if(action==='pick'){
        check(!s.pending&&!operation,'请先处理待决请求');check(!picking,'选择窗口已经打开');
        picking=true;const target=data.target==='project'?'project':'file';
        require('./workspace.cjs').pick(target==='file').catch(()=>{note('没能打开选择窗口','也可以把它拖进窗口。');return ''}).then(path=>{picking=false;emit({kind:'picked',target,path})});
        return;
      }
      // In a discussion, a dropped file goes into the meeting instead of the editor.
      if(action==='drop'&&talk.on(s.group)){
        check(!s.pending&&!operation,'请先处理待决请求');
        try{await inTheirWords(()=>talk.add(data.path,s.group))}finally{refresh(true)}
        // The window shows "checking the file" until it is told the drop is over.
        emit({kind:'local',stage:'clear',items:[],label:'',body:'',id:''});
        return;
      }
      if(['drop','choose','use'].includes(action)){
        check(!s.pending&&!operation,'请先处理待决请求');
        memory.release();
        return files[action](action==='drop'?data.path:data.id);
      }
      if(action==='send'&&data.group===s.group&&!s.pending&&!operation&&!data.quote&&!data.citation&&/^重试归档\s*#\d+$/.test(line)){
        const n=Number(line.split('#')[1]),again=compute?.retry?.(s.group,n);
        if(again){note('交付归档',again);schedule();return}
        const entry=engine.results.find(x=>x.group===s.group&&x.archiveRef?.number===n);
        note('交付归档',outbox.retry(runtime,entry?.archiveRef));schedule();return;
      }
      if(stop){
        const v=watch.latest(runtime);
        if(v?.state==='running')watch.stop(runtime,v.runId);
      }
      if(stop){proposals.clear();meeting.stop();stageDraft([]);team.stop();ordered.clear();engine.stop();memory.reset();sessions.reset();catalog.close()}
      if(stop||action==='send'&&data.quote===undefined&&data.citation===undefined&&/^\/summon (?:clients refresh|pause|slot (?:set|drop))/.test(line))cancel();
      if(action==='answer'){
        check(s.pending&&s.pending.id===data.id&&operation,'确认已失效');
        emit({kind:'cancel'});
      }else{
        check(action==='send'&&!operation&&!s.pending,'请先处理当前请求');
        operation={workspace:data.fromWorkspace,line,said,tickets:[],grant:!!grant,control:!!control,setting:!!setting};
      }
      turn=operation;
      const options={workspace:data.fromWorkspace,fileJobs:compute,team,groupDraft,stageProject:stageDraft,clearDraft:()=>stageDraft([]),briefKey,original(number){
        if(operation!==turn||closed)return;
        return inputs.get(number);
      },thread(id){turn.thread=id},nativeTools:true,sequence,folders:true,markFolder(document=false){turn.folder=true;turn.document=document},access:probe?'ask':access,probe,interject:data.interject===true,authorize:grant||control||setting,sessions,
        teamDraft:data.teamCards===true&&!probe?d=>{
          check(operation===turn&&!closed&&s.group===d.spec.group,'会话已变化');
          proposals.set(s.group,d);
        }:undefined,
        repair:config.project==='summon-desktop-opt-in'||config.deskGrants?engine.repair:undefined,selected:()=>manager?.selected?.(s.group)||[],gathered:config.triage?engine.start:undefined,
        adjust(number,words){
          const p=panels.find(x=>x.group===s.group&&c.job(number).task===x.root.task);
          check(p?.until&&!p.final&&!p.busy&&p.goal.length+words.length<=5000,'任务正在提交或已结束');
          const remove=/^-(\w[\w.-]*)$/.exec(words);
          if(remove){
            const seat=remove[1];
            check(p.cast.includes(seat),'该岗位不在此单中');
            p.cast=p.cast.filter(x=>x!==seat);
            if(p.queue.some(x=>x.seat===seat)){
              p.queue=p.queue.filter(x=>x.seat!==seat);
              p.failed.push(seat+' 已由用户取消，未开始');
            }
            words='后续不再请 '+seat+'。';
          }
          p.goal+='\n用户中途补充：'+words;record();schedule();
        },
        noteKey:data.noteKey,
        running(){
          const p=panels.findLast(p=>p.group===s.group);
          return p&&{用户原话:p.goal.slice(0,1500),正在做的成员:p.parts.map(x=>x.seat)};
        },
        note(words){
          const p=panels.findLast(p=>p.group===s.group);
          if(!p||p.proposalId||p.final||p.goal.length+words.length>5000)return false;
          p.goal+='\n用户中途补充：'+words.slice(0,2000);record();return true;
        }};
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
        options.dialog={recent:()=>current.slice(-4),task:()=>current.filter(x=>x.until>Date.now()&&x.group===s.group),draft:groupDraft,
          stage(lines){if(thread===current&&turn===operation)stageDraft(lines)},
          record(user,kimi,action){
          if(thread===current&&!closed&&turn===operation){current.push({user,kimi,action,group:s.group,until:Date.now()+600000});
            if(current.length>40)current.shift()}
        }};
      }
      const reply=await chat.run(s,data,options);
      if(closed||turn!==operation)return;
      if(reply.id){
        if(reply.brief?.kind==='night')turn.editable=reply.brief.text;
        // The stored name of the first conversation is older than its label.
        emit({kind:'question',...(turn.setting?{setting:true}:{}),...reply,...(typeof reply.message==='string'?{message:reply.message.replace('默认群 · 终端与旧单','默认会话')}:{})});
      }else{
        operation=null;
        if(data.edit&&turn.editable&&!data.yes)emit({kind:'restoreDraft',group:s.group,text:turn.editable});
        else if(!turn.grant&&!turn.control&&!turn.setting&&!turn.tickets.length&&(reply.error||action==='answer'&&!data.yes)&&!turn.line.trimStart().startsWith('/'))
          emit({kind:'restoreDraft',group:s.group,text:turn.line});
        if(reply.display==='brief'&&!reply.error){reports=briefs.list(briefKey);return refresh(true)}
        if(turn.setting){if(reply.error)note('设置未完成',reply.error)}
        else if(turn.control){if(reply.error)note('会话操作未完成',reply.error)}
        else if(turn.grant)memory.list(reply.error||(!data.yes?'已拒绝，未读取。':reply.result));
        else if(action==='answer'&&!data.yes&&reply.display!=='tools')note('已拒绝','本次确认未授权。');
        else if(reply.error)note('未执行',friendly(reply.error));
        else if(turn.workspace){await manager({op:manager.focus(s.group,turn.thread),english:turn.workspace==='en'},s.group);return refresh(true)}
        else if(stop)note('已暂停新派发 · 已请求中断','远端和未决任务仍须核对原单。');
        else if(reply.display==='tools')note('原生工具与沙箱',reply.result,true);
        else if(reply.display==='folder')note('目录只读预览',reply.result,true);
        else if(reply.display==='groupReport')note('Group',reply.result,true);
        else if(reply.display==='local')answerHere(turn,reply.result);
        else if(reply.display==='timeline')return refresh();
        else if(/^\/summon (show|check|clients|usage|status|verify|review|context|quota)\b/.test(turn.line))
          note(({quota:'订阅额度',clients:'本机工具检查',usage:'用量明细',status:'运行状态',verify:'验证结果',review:'验收结果',context:'参考资料',show:'任务详情',check:'任务进度'})[turn.line.split(' ')[1]],reply.result,true,turn.line);
        else if(/^\/summon slot /.test(turn.line)){
          if(config.managed&&/^\/summon slot set triage /.test(turn.line)){welcome(true);catalog.discover()}
          else note('岗位已更新','仅更改岗位，未派发任务。');
        }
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
          }else{
            // Nothing was sent, so the words go back to be reworded.
            if(typeof summary==='string'&&summary.startsWith('未派发'))giveBack(turn);
            note(/^未派发/.test(summary||'')?'没有发出':'处理结果',summary||'请查看任务列表。');
          }
        }
      }
      refresh();
    }catch(e){
      if(turn&&turn===operation&&!s.pending)operation=null;
      if(!turn&&data.action==='send'&&typeof data.line==='string'&&(!data.line.startsWith('/')||/^\/topic\s/.test(data.line))&&data.line!=='STOP'&&data.group===s.group)emit({kind:'restoreDraft',group:s.group,text:data.line});
      if(data.action==='group-edit'&&['archive','delete','restore'].includes(data.op))
        note('会话操作未完成',friendly(e.message),true);
      else note('未执行',friendly(e.message));
    }
  }
  // Unsent chat words stay in this process while another project has the
  // window. They are never written to disk.
  const kept=new Map();
  return {threads:team.threads,receive,refresh,idle:()=>idle()&&!kept.size&&!meeting.busy(),stash(d){
    for(const [g,line] of Object.entries(d.drafts||{}))if(typeof line==='string'&&line.trim()&&line.length<=14000)kept.set(g,line);
    if(typeof d.goal==='string'&&manager)manager({op:'draft',goal:d.goal},s.group).catch(()=>{});
  },intro(){
    for(const [group,line] of kept)emit({kind:'restoreDraft',group,text:line});kept.clear();
    if(config.managed&&!c.positions().some(p=>p.name==='triage')){
      try{catalog.discover()}catch{catalog.act({op:'open'})}
    }
  },detach(){
    write=()=>{};seen=0;last=undefined;thread=[];replies.length=0;
    if(s.pending||operation?.folder)cancel();
    if(!remember)inputs.clear();
    memory.reset();sessions.reset();catalog.close();files.clear();
  },connect(writer){write=writer;seen=0;last=undefined},close(){
    closed=true;compute?.close();proposals.clear();ordered.clear();meeting.close();team.close();engine.close();channel?.close();chat.close();catalog.clear();files.clear();memory.reset();sessions.reset();inputs.clear();replies.length=0;watcher?.close();clearTimeout(change);clearTimeout(deadline);
  }};
}
module.exports={attach,projection,instance,bubble,chatReply};
