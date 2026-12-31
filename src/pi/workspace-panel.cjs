'use strict';
// The one project surface. Everything a person clicks goes through here;
// /group commands remain the advanced route to the same grant and checks.
const P=require('./workspace.cjs'),E=require('./workspace-edit.cjs'),T1=require('./workspace-task.cjs'),X=require('./workspace-group.cjs'),R=require('./workspace-run.cjs'),N=require('./review.cjs'),V=require('./thread-view.cjs');
const fs=require('fs'),p=require('path'),cp=require('child_process'),crypto=require('crypto'),{check,hash,root:ledger}=require('../store.cjs');
const clean=s=>String(s||'').replace(/(?:[a-z]:[\\/]|\\\\)[^\n，。；]*/ig,'本地目录').replace(/(?:\/group|\/summon|\/project)\s+.*/g,'').replace(/\b(?:BLOCKED|PARTIAL|FAIL|stop|CommandNotFoundException)\b/gi,'').trim().slice(0,500);
function receipt(j){
 const data=j.lead&&require('../wish.cjs').finding(j)?.data,fields=[];
 const add=(title,origin,body,subtitle=body)=>{if(body)fields.push({title,origin,body,subtitle})};
 const waiting=['running','waiting','reserved'].includes(j.state),unknown=j.state==='unknown',block=data?.s==='BLOCKED'||data?.s==='FAIL'||j.state==='failed'||j.state==='blocked';
 const status=unknown?['结果待确认','Outcome unknown']:waiting?['正在处理','In progress']:block?['成员遇到阻碍','Member blocked']:data?.s==='PARTIAL'?['完成了一部分','Partial']:j.output?['已有回复','Reply received']:['没有回件','No reply'];
 add('处理进度','Progress',status[0]+' · '+(j.model||j.target),status[1]+' · '+(j.model||j.target));
 if(data){
  add('目标','Goal',clean(data.goal));
  add(block?'受阻环节':'成员结论',block?'Blocked step':'Member findings',clean(data.result));
  add('已做的检查 · 成员自述','Checks reported by the member',clean(data.basis));
  add('尚未完成','Remaining work',clean(data.gap||data.limit));
  add('下一步','Next step',clean(data.next||data.handover));
 }else if(unknown)add('下一步','Next step','先核对原任务，避免重复发送。','Check the original request before retrying.');
 else if(j.team)add('协作进度','Team progress','在讨论串里查看修改和验收进展。','Open the thread for changes and reviews.');
 else if(j.output&&!/^\s*[\[{]/.test(j.output))add('回复摘要','Reply excerpt',clean(j.output));
 else if(j.reason)add('处理建议','Next step',clean(require('./chat-view.cjs').friendly(j.reason)));
 if(j.started)add('开始时间','Started',new Date(j.started).toLocaleString());
 return fields;
}
function editor(){
 const list=[p.join(process.env.LOCALAPPDATA||'','Programs','Microsoft VS Code','Code.exe'),p.join(process.env.ProgramFiles||'C:\\Program Files','Microsoft VS Code','Code.exe')];
 return P.findTool('Code.exe',process.env.SUMMON_IDE)||list.find(e=>fs.existsSync(e))||null;
}
// Never hide these: the folder or editor window is the whole point.
const detach=(exe,args,cwd)=>cp.spawn(exe,args,{cwd,stdio:'ignore',detached:true}).unref();
const explorer=(dir)=>detach(p.join(process.env.SystemRoot,'explorer.exe'),[dir],dir);
// Starter file lists for an empty folder. Members still write every file
// through the same grant, review and undo as any other change.
const STARTERS={rust:['Cargo.toml','src/main.rs','README.md'],node:['package.json','index.js','README.md'],page:['index.html','style.css','app.js']};
function panel(config,emit,launch,team){
 const root=config.projectRoot,rec=P.ident(root),home=P.recentsHome(),rooms=new Map(),T=team.threads;
 // A folder opened any way, including --workspace, belongs in the recent list.
 try{P.touch(home,'desktop',rec)}catch{}
 const FOLLOW=['threads','thread','review','plans','access','plan'],PAGES=[...FOLLOW,'home','files'];
 // Words for one line never turn up under another.
 const note=v=>v.editing?'note:'+v.thread+':'+v.editing:v.spot?['note:'+v.thread,v.spot.file,v.spot.side,v.spot.line].join(':'):'';
 const INPUT={thread:v=>v.thread,plan:()=>'goal',review:v=>note(v),plans:v=>v.rewrite?'step:'+v.rewrite[1]:''};
 // Follow the ledger while a page is open. Only a visible difference is sent,
 // and buttons already on screen keep working.
 function live(group){
  const v=rooms.get(group);
  if(v&&FOLLOW.includes(v.page)&&!v.reading)handle({op:v.page,english:v.english,live:true},group).catch(()=>{});
 }
 function seats(v){
  const list=T?T.roster().filter(x=>!x.meter):[],free=list.filter(x=>x.free),has=n=>free.some(x=>x.name===n);
  if(!has(v.author))v.author=(free.find(x=>x.name.split('.')[0]==='work')||free[0])?.name||'';
  if(!has(v.reviewer)||v.reviewer===v.author)v.reviewer=(free.find(x=>x.name.split('.')[0]==='review'&&x.name!==v.author)||free.findLast(x=>x.name!==v.author))?.name||'';
  return {list,free};
 }
 async function handle(data,group){
  const en=data.english,t=(a,b)=>en?b:a;
  check(P.same(rec),'项目目录变化，请重新选择');
  if(!rooms.has(group))rooms.set(group,{sub:'.',paths:new Set(),tasks:new Set(),action:new Map(),runs:new Map(),filter:'all',view:'simple',kind:'edit'});
  const v=rooms.get(group),groups=team.all().filter(g=>g.room===group),items=[];
  // The second half of a double click carries the same words again.
  if(data.op==='submit'&&v.sending&&v.sending[0]===data.goal&&Date.now()-v.sending[1]<1500)return;
  if(v.step)try{if(T.step(group,...v.step).s.thread)v.step=undefined}catch{v.step=undefined}
  // Unsent words are kept with the page they were typed on.
  if(!data.live&&typeof data.goal==='string'&&v.input)T?.draft(group,v.input,data.goal);
  let op=data.op==='tasks'?'threads':data.op;
  if(op==='draft')return;
  const saved=data.live&&v.action;if(saved)v.action=new Map();v.english=en;
  const direct=/^(filter|file|thread|view):(.{1,1000})$/.exec(op||'');
  let a=PAGES.includes(op)||op==='pick'||op==='submit'?[op]:direct?[direct[1]==='file'?'side':direct[1],direct[2]]:v.action.get(op);
  if(data.drop)a=['drop',data.drop];
  // The second half of a double click asks for what was just done.
  if(!a&&op===v.last)return;
  check(a,'页面已变化，请重新打开');
  if(!data.live)v.last=op;
  const [cmd,val,arg,more]=a;
  let page=PAGES.includes(cmd)?cmd:v.page||'home',preview='',heading=p.basename(root),context=root,filters=[],buttons=[],hint='',send='';
  const key=x=>{if(!x)return '';const k=crypto.randomUUID();v.action.set(k,x);return k};
  const row=(title,subtitle,tag,action,origin,second,enabled=false)=>items.push({title,subtitle,tag,act:action,origin,second,enabled});
  const clear=()=>{v.spot=v.editing=v.placing=v.moving=v.rewrite=undefined};
  if(!data.live&&PAGES.includes(cmd)&&cmd!==v.page)clear();
  if(op==='submit'){
   const words=String(data.goal||'').trim();v.sending=[data.goal,Date.now()];
   if(v.page==='thread'){T.talk(v.thread,group,words);T.draft(group,v.thread,'');v.sent=true}
   else if(v.page==='review'&&(v.spot||v.editing)){
    T.note(v.thread,group,o=>v.editing?N.change(o,v.editing,words):N.add(o,v.spot,words));T.draft(group,note(v),'');clear();
   }else if(v.page==='plans'&&v.rewrite){
    check(words&&words.length<=500,'请写下这一步要做什么，500 字以内');
    T.edit(group,...v.rewrite,s=>{s.ask=words});T.draft(group,'step:'+v.rewrite[1],'');clear();
   }else{
    check(v.page==='plan'&&words&&!/[|\r\n]/.test(words),'请写一行目标，不要换行或使用竖线');
    check(v.kind==='read'||v.paths.size,'请先选择要修改的文件');
    const {list}=seats(v),fixed=require('./assignments.cjs').parse(words,list.filter(x=>x.free));
    const author=fixed?.parts.find(x=>!x.blind)?.seat||v.author,reviewer=fixed?.parts.find(x=>x.blind)?.seat||(v.reviewer!==author?v.reviewer:list.find(x=>x.free&&x.name!==author)?.name);
    return T.request({room:group,goal:words,kind:v.kind,files:[...v.paths],sub:v.sub,tasks:v.kind==='read'?[]:[...v.tasks],author,reviewer,step:v.step,...(fixed?.parts.some(x=>x.blind)&&fixed.parts.some(x=>!x.blind)?{fixed}:{})});
   }
   page=v.page;
  }
  if(cmd==='line')return val;
  if(cmd==='room')return {room:val};
  if(cmd==='control'){
   const g=groups.find(x=>x.id===val);check(g,'此任务不属于当前会话');
   return '/group '+g.id+' '+arg;
  }
  if(cmd==='do'){
   const [,,id,extra]=a;
   ({pause:()=>T.pause(id,group),stop:()=>T.stop(id,group),resume:()=>T.resume(id,group),accept:()=>T.accept(id,group),
    approve:()=>T.approve(id,group,extra),refuse:()=>T.refuse(id,group,extra),withdraw:()=>T.withdraw(id,group,extra),
    drop:()=>{T.note(id,group,o=>N.drop(o,extra));if(v.editing===extra)clear()},
    send:()=>{T.returnNotes(id,group);clear();v.thread=id;page='thread'}})[val]();
  }
  if(cmd==='filter'){check(val==='all'||V.BUCKETS.some(b=>b[0]===val),'未知筛选');v.filter=val;page='threads'}
  if(cmd==='view'&&['simple','work','raw'].includes(val)){v.view=val;page='thread'}
  if(cmd==='thread'){if(val)v.thread=val;clear();page='thread'}
  if(cmd==='review'){if(val){if(v.thread!==val)v.file='';v.thread=val;clear()}page='review'}
  if(cmd==='side'){v.file=val;v.spot=v.editing=undefined;page='review'}
  if(cmd==='spot'){
   if(v.placing){const id=v.placing;T.note(v.thread,group,o=>N.move(o,id,val));clear()}
   else{v.spot=val;v.editing=undefined}
  }
  if(cmd==='edit'){const n=N.drafts(T.one(v.thread,group)).find(n=>n.id===val);check(n,'这条批注已提交');clear();v.editing=val;T.draft(group,note(v),n.body)}
  if(cmd==='place'){clear();v.placing=val}
  if(cmd==='move'){v.moving=arg;page='thread'}
  if(cmd==='redirect'){T.redirect(v.thread,group,v.moving,val);clear();v.thread=val;page='thread'}
  if(cmd==='attach'){
   if(!v.paths.size){v.attach=val;page='files'}
   else{v.attach=undefined;v.thread=val;const list=[...v.paths];return '/thread attach '+val+' '+list.join('|')}
  }
  if(cmd==='artifact'){
   const g=T.one(val,group),f=T1.safe(g.meta.patch.base.rec.real,arg);let same=false;
   try{same=hash(fs.readFileSync(f))===more}catch{}
   check(same,'这个产物已被移走或改动，没有打开同名文件');explorer(p.dirname(f));
  }
  if(cmd==='rewrite'){const {s}=T.step(group,val,arg);clear();v.rewrite=[val,arg];T.draft(group,'step:'+arg,s.ask);page='plans'}
  if(cmd==='cut'){T.edit(group,val,arg,(s,q)=>{q.steps=q.steps.filter(x=>x!==s);for(const x of q.steps)x.after=x.after.filter(i=>i!==s.id)});page='plans'}
  if(cmd==='prepare'){
   const {s}=T.step(group,val,arg);v.step=[val,arg];v.kind=s.kind;v.author=s.author;v.reviewer=s.reviewer;v.tasks.clear();
   v.paths=new Set(s.files);T.draft(group,'goal',s.ask);page='plan';
  }
  if(cmd==='kind'){v.kind=v.kind==='read'?'edit':'read'}
  if(cmd==='seat'){const names=seats(v).free.map(x=>x.name).filter(n=>n!==v[val==='author'?'reviewer':'author']);if(names.length)v[val]=names[(names.indexOf(v[val])+1)%names.length]}
  if(cmd==='open'){check(P.same(val),'项目已移动，请重新选择');await launch(val.real);page='home'}
  if(cmd==='pick'){
   if(v.picking)return;v.picking=true;
   let picked;try{picked=await P.pick()}finally{v.picking=false;emit({kind:'picked',target:'',path:''})}
   if(picked)await launch(P.ident(picked).real);page='home';
  }
  if(cmd==='forget'){P.forget(home,'desktop',val);page='home'}
  if(cmd==='browse'){v.sub=val;v.tasks.clear();page='files'}
  if(cmd==='select'){if(v.paths.has(val))v.paths.delete(val);else v.paths.add(val)}
  if(cmd==='task'){if(v.tasks.has(val))v.tasks.delete(val);else v.tasks.add(val)}
  if(cmd==='reset'){v.tasks.clear();v.paths.clear();v.step=undefined}
  if(cmd==='starter'){v.paths=new Set(STARTERS[val].map(f=>p.join(v.sub,f).replaceAll('\\','/')));v.tasks.clear();page='plan'}
  if(cmd==='reveal'){const dir=T1.safe(root,val||'.');check(fs.statSync(dir).isDirectory(),'需要目录');explorer(dir)}
  if(cmd==='ide'){
   const exe=editor(),target=val?E.chk(root,val).abs:null;
   if(exe)detach(exe,target?['--new-window','--goto',target+':1']:['--new-window',root],p.dirname(exe));
   else explorer(target?p.dirname(target):root);
  }
  // Run one of the project's own commands without involving any member.
  if(cmd==='exec'){
   const id='panel-'+group+'-'+val.id;
   check(!R.live.has(id),'这个命令还在运行');
   const entry={id,state:'running'};v.runs.set(val.id,entry);
   R.run(id,root,arg,val,ledger,()=>P.same(rec)&&!entry.stopped).then(
    c=>Object.assign(entry,{state:'done',code:c.code,why:c.why,summary:c.summary}),
    ()=>Object.assign(entry,{state:'done',code:-1,summary:[]})).then(()=>live(group));
  }
  if(cmd==='halt'){const e=v.runs.get(val);if(e){e.stopped=true;R.cancel(e.id)}}
  if(!saved)v.action.clear();
  if(cmd==='drop'){
   const f=P.ident(val);page='home';heading=p.basename(f.real);context=f.real;
   preview=P.preview(f).entries.slice(0,30).map(e=>e.name).join('\n');
   row(t('拖入的文件夹','Dropped folder'),t('仅在本机预览，还没有授权任何操作','Local preview only. Nothing is authorized yet'),t('打开项目','Open project'),['open',f]);
  }else if(page==='home'){
   const pv=P.preview(rec),status=T1.git(root),active=groups.filter(x=>!x.result&&!x.paused).length;
   const changed=Array.isArray(status)?status.filter(s=>/^[^!].\s/.test(s)).length:null;
   const git=pv.branch?'Git · '+pv.branch+(changed===null?'':' · '+changed+t(' 处未提交',' uncommitted')):t('非 Git 或分支未知','No Git branch');
   row(t('当前项目','Current project'),git+' · '+active+t(' 项进行中',' active'),t('浏览文件','Browse'),['files'],t('打开 IDE','Open IDE'),['ide'],true);
   row(t('本机目录','Local folder'),t('选择器内可以新建文件夹','You can create a folder in the picker'),t('打开其他','Open other'),['pick'],t('定位','Reveal'),['reveal','.']);
   for(const x of P.list(home,'desktop').recent.filter(x=>x.id!==rec.id))row(p.basename(x.real),x.stale?t('目录已移动或被替换','Folder moved or replaced'):x.real,x.stale?t('重选','Locate'):t('切换','Switch'),x.stale?['pick']:['open',x],t('移除记录','Forget'),['forget',x.id]);
  }else if(page==='files'){
   const dir=T1.safe(root,v.sub);context=dir;heading=t('文件 · 已选择 ','Files · Selected ')+v.paths.size;
   if(cmd==='read'){
    const b=fs.readFileSync(E.chk(root,val).abs);
    preview=b.includes(0)||!require('buffer').isUtf8(b)?t('无法预览此格式','Cannot preview this format'):b.toString().slice(0,12000);
    row(val,t('本机只读预览','Read-only local preview'),t('打开 IDE','Open IDE'),['ide',val],t('收起','Close'),['files']);
   }
   if(v.paths.size){
    const target=v.attach&&groups.find(g=>g.id===v.attach);
    buttons=[...(target?[{title:t('加入“','Add to "')+target.goal.slice(0,14)+t('”','"'),act:['attach',target.id],enabled:true}]:[]),{title:t('安排修改','Plan changes'),act:['plan'],enabled:!target},{title:t('清空选择','Clear'),act:['reset']}];
   }
   if(v.sub!=='.')row(t('上一级','Parent folder'),p.dirname(v.sub)==='.'?t('项目根目录','Project root'):p.dirname(v.sub),t('返回','Back'),['browse',p.dirname(v.sub)]);
   const entries=P.preview(P.ident(dir)).entries.filter(e=>!e.name.startsWith('.')).sort((a,b)=>Number(b.dir)-Number(a.dir)||a.name.localeCompare(b.name));
   for(const e of entries){
    const rel=p.join(v.sub,e.name).replaceAll('\\','/');
    if(e.link||/[|,\r\n]/.test(rel)){row(e.name,t('不支持链接或特殊文件名','Unsupported name or link'));continue}
    if(e.dir){row(e.name,t('文件夹','Folder'),t('进入','Browse'),['browse',rel]);continue}
    try{E.chk(root,rel)}catch{row(e.name,t('受保护或暂不支持预览','Protected or unsupported'));continue}
    row(e.name,v.paths.has(rel)?t('已选择','Selected'):'',t('预览','Preview'),['read',rel],v.paths.has(rel)?t('取消选择','Deselect'):t('选择','Select'),['select',rel]);
   }
   if(!entries.length)for(const [kind,label] of [['rust','Rust'],['node','Node'],['page',t('网页','Web page')]])
    row(t('从零开始 · ','Start fresh · ')+label,STARTERS[kind].join(' · '),t('选用','Use'),['starter',kind]);
  }else if(page==='plan'){
   context=T1.safe(root,v.sub);const read=v.kind==='read';
   heading=(read?t('只查阅 · ','Read only · '):t('修改范围 · ','Changes · '))+v.paths.size+t(' 个文件',' files');
   hint=t('写下目标，在上面选好谁来改、谁盲审。也可以直接写“DS 修改…，Claude 独立盲审”。','Describe the goal. Choose the author and reviewer above, or name them in the text.');
   send=t('核对范围与授权','Review permissions');
   row(t('工作方式','Mode'),read?t('只查阅资料并给出结论，不改文件、不运行命令','Reads and answers. Edits nothing'):t('修改所选文件，先给你看差异再写入','Edits selected files after you approve the changes'),read?t('改为修改文件','Allow edits'):t('改为只查阅','Read only'),['kind']);
   if(T){
    const {list,free}=seats(v),model=n=>{const x=list.find(x=>x.name===n);return x?T.who(n)+' · '+x.name+' · '+x.model:t('没有空闲成员','Nobody is free')};
    row(t('作者','Author'),model(v.author),free.length>2?t('换一位','Change'):'',['seat','author']);
    row(t('独立盲审','Independent reviewer'),model(v.reviewer),free.length>2?t('换一位','Change'):'',['seat','reviewer']);
   }
   row(t('所选文件','Selected files'),[...v.paths].join(' · ')||(read?t('不发送文件','No files will be sent'):t('请先选择文件','Choose files first')),t('选择文件','Files'),['files'],t('清空','Clear'),['reset']);
   const found=T1.discover(root,v.sub);
   for(const task of found){
    const e=v.runs.get(task.id),running=e?.state==='running',name=X.commandName(task,en);
    if(cmd==='ask'&&val.id===task.id){
     row(t('现在执行“','Run ')+name+t('”吗？',' now?'),t('以你的账户权限运行，没有沙箱隔离，无法强制阻止程序自己联网。','Runs with your account, not sandboxed. Network use cannot be blocked.'),t('运行','Run'),['exec',val,arg],t('取消','Cancel'),['plan'],true);
     continue;
    }
    const detail=task.missing||(!e?X.shown(task):running?t('运行中','Running'):X.outcome(e,en));
    row(name,detail,task.missing||read?'':v.tasks.has(task.id)?t('改后不运行','Skip after edit'):t('改后运行','Run after edit'),['task',task.id],
     task.missing?'':running?t('停止','Stop'):t('现在运行','Run now'),running?['halt',task.id]:['ask',task,v.sub],v.tasks.has(task.id));
   }
   if(!found.length)row(t('仅修改文件','Edit only'),t('当前目录没有可用的工程命令','No project commands in this directory'));
  }else if(page==='threads'){
   heading=t('讨论串','Threads');context='';
   const o=V.overview(T,group,v.filter,en,T.elsewhere(group));filters=o.filters;items.push(...o.items);
  }else if(page==='thread'){
   const g=T.list(group).find(g=>g.id===v.thread);
   if(!g){page='threads';v.page='threads';const o=V.overview(T,group,v.filter,en,T.elsewhere(group));filters=o.filters;heading=t('讨论串','Threads');context='';items.push(...o.items)}
   else{
    const m=v.moving&&g.messages.find(m=>m.id===v.moving),o=V.thread(g,T,v.view,en);
    if(m){
     items.push({mood:'gate',title:t('把这句移到哪个讨论串？','Move this to which thread?'),body:m.body,tag:t('取消','Cancel'),act:['thread',g.id]});
     for(const x of groups.filter(x=>x.id!==g.id))row(x.goal.slice(0,60),V.now(x,T,en),t('移到这里','Move here'),['redirect',x.id]);
    }
    items.push(...o.items);buttons=o.buttons;heading=g.goal.replace(/\s+/g,' ').slice(0,60);context='';
    filters=[['simple','常规','Simple'],['work','工程','Work'],['raw','诊断','Diagnostic']].map(([k,a,b])=>({title:t(a,b),key:'view:'+k,enabled:v.view===k}));
    if(g.phase!=='archived'){hint=t('补充要求、回答问题，或说明要改什么。成员忙时会排队，到安全时送达。','Add details, answer, or ask for a change. It waits while a member is busy.');send=t('发送','Send')}
    if(!data.live||v.sent)T.read(g);v.sent=false;
   }
  }else if(page==='review'){
   const g=T.one(v.thread,group),list=N.sides(g);
   if(!list?.some(s=>s.path===v.file))v.file=list?.[0]?.path||'';
   const o=V.review(g,T,v,en);filters=o.filters;items.push(...o.items);heading=t('逐行审查','Line review')+' · '+g.goal.slice(0,40);context='';
   buttons=[{title:t('返回讨论串','Back to thread'),act:['thread',g.id]},...(o.drafts?[{title:t('一次退回 ','Return ')+o.drafts+t(' 条批注',' comments'),act:['do','send',g.id],enabled:!o.bad}]:[])];
   if(v.spot||v.editing){hint=v.editing?t('修改这条批注','Edit this comment'):v.spot.file+t(' 第 ',' line ')+v.spot.line+t(' 行 · 写下意见','')+(v.spot.side==='old'?t('（修改前）',' (before)'):'');send=v.editing?t('保存批注','Save'):t('添加批注','Add comment')}
  }else if(page==='plans'){
   heading=t('计划','Plans');context='';items.push(...V.plans(T,group,en));
   if(v.rewrite){hint=t('修改这一步要做的事','Change this step');send=t('保存步骤','Save step')}
  }else{
   heading=t('权限按讨论串授予','Permissions per thread');
   row(t('默认仅本机预览','Local preview by default'),t('打开项目不会发送或运行任何东西。','Opening a project sends and runs nothing.'));
   for(const g of groups){
    const q=g.meta.patch,m=g.meta.material;if(!q&&!m)continue;
    row(g.goal.slice(0,60),V.now(g,T,en),t('进入','Open'),['thread',g.id]);
    if(q){
     row(q.paths.join(', '),X.allowed(g)?t('可读取、发给本组、按差异修改，到 ','Read, share and edit until ')+new Date(q.until).toLocaleTimeString():t('权限已失效','Expired'),X.allowed(g)?t('撤销授权','Revoke'):t('重新授权','Renew'),X.allowed(g)?['control',g.id,'revoke']:['line','/thread renew '+g.id]);
     row(t('本机执行','Run locally'),q.tasks.length?q.tasks.map(x=>X.commandName(x,en)).join(', '):t('未授权','Not allowed'));
    }
    if(m)row(m.paths.join(', '),t('只读，发给本组，到 ','Read only, shared until ')+new Date(m.until).toLocaleTimeString());
   }
  }
  v.page=page;v.reading=!!preview||cmd==='ask';v.input=INPUT[page]?.(v)||'';if(!send)v.input='';
  const seen=JSON.stringify([page,heading,context,items.map(({act,second,third,...x})=>x),filters,buttons.map(b=>b.title),send,hint]);
  if(saved&&seen===v.seen){v.action=saved;return}
  const made=items.map(({act,second,third,...x})=>({...x,...(!x.tag&&!['add','del','ctx'].includes(x.mood)?{key:''}:{key:key(act)}),route:key(second),full:key(third)}));
  const bar=buttons.map(b=>({title:b.title,key:key(b.act),enabled:!!b.enabled,mood:b.mood||''}));
  if(saved)v.action=new Map([...saved,...v.action]);
  v.seen=seen;
  emit({kind:'workspace',page,heading,context,preview,items:made,filters,buttons:bar,hint,send,...(saved?{}:{draft:v.input?T?.load(group).drafts[v.input]||'':''}),live:!!saved});
 }
 return Object.assign(handle,{live,selected:group=>[...(rooms.get(group)?.paths||[])],focus(group,id){const v=rooms.get(group);if(v&&id)v.thread=id;return id?'thread:'+id:v?.page||'threads'}});
}
module.exports={panel,receipt};
