'use strict';
// Rows for the thread pages. Everything shown is read from the ledger and the
// files; nothing here calls a model, and changing the view changes no state.
const p=require('path'),fs=require('fs');
const {hash}=require('../store.cjs'),X=require('./workspace-group.cjs'),N=require('./review.cjs'),H=require('./threads.cjs'),W=require('./workspace-task.cjs');
const clock=t=>t?new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'';
const span=ms=>ms<60000?Math.max(1,Math.round(ms/1000))+' 秒':Math.round(ms/60000)+' 分钟';
const span_en=ms=>ms<60000?Math.max(1,Math.round(ms/1000))+' s':Math.round(ms/60000)+' min';
const hide=v=>String(v??'').replace(/(?:[a-z]:[\\/]|\\\\|\/(?:home|Users|root|mnt|tmp)\/|~\/)[^\s'"\x60]*/gi,'[…]');
const plain=s=>hide(s).replace(/(?:\/group|\/summon|\/project|\/thread)\s+\S.*/g,'').trim().slice(0,600);
const BUCKETS=[['todo','待处理','Needs you'],['active','进行中','In progress'],['check','待验收','To accept'],['paused','已暂停','Paused'],['delivered','已交付','Delivered'],['history','历史','History']];
const name=(k,en)=>BUCKETS.find(b=>b[0]===k)[en?2:1];
// What is happening now, and what the person can do about it.
function now(g,T,en){
 const t=(a,b)=>en?b:a,q=g.meta.patch,b=H.bucket(g),r=q&&X.current(g);
 const busy=g.items.filter(x=>x.status==='running').map(x=>T.who(H.seatOf(x)));
 if(g.phase==='archived')return t('已归档','Archived');
 if(X.undone(g))return t('修改已撤销','Changes undone');
 if(b==='delivered')return t('你已验收','Accepted by you');
 if(b==='check')return t('已交付，待你验收','Delivered. Please check it');
 if(X.redone(g))return t('修改已恢复，还没重新验收','Changes restored, not checked again yet');
 if(g.refused)return t('你拒绝了这一版，等你说明要怎么改','You declined this version. Say what to change');
 if(g.stopped)return t('已停止','Stopped');
 if(b==='paused')return t('已暂停','Paused');
 if(q&&!X.allowed(g))return t('授权已到期或被撤销','Permission expired or revoked');
 if(X.awaiting(g))return t('改动已备好，待审批','Changes ready for approval');
 if(b==='todo')return t('遇到问题：','Blocked: ')+(plain(g.reason).replace(/^回件格式、摘要或验收范围不符/,t('复核的回复格式不对，没有采用，可以点“继续”再请一次','The review reply was unusable. Resume to ask again'))||plain(g.items.find(i=>i.reason)?.reason)||t('需要核对','needs a look'));
 if(r&&['writing','executing'].includes(r.state))return r.state==='writing'?t('正在写入文件','Writing files'):t('正在运行 ','Running ')+X.commandName(q.tasks[r.commands.length]||q.tasks.at(-1),en);
 if(g.phase==='plan')return t('Desk 正在分工','Desk is handing out work');
 if(g.phase==='review')return T.who(g.reviewer)+t(' 正在独立盲审',' is reviewing independently');
 if(['accept','paused'].includes(g.phase))return t('Desk 正在对照需求','Desk is checking the request');
 return busy.length?busy.join('、')+t(' 正在处理',' working'):t('准备下一步','Preparing the next step');
}
function next(g,en){
 const t=(a,b)=>en?b:a,b=H.bucket(g);
 if(X.awaiting(g))return t('核对改动后批准或退回','Review, then approve or return it');
 if(b==='check')return t('核对成果后验收，或继续提要求','Accept it, or ask for more');
 if(b==='paused')return t('点“继续”接着做','Resume when ready');
 if(b==='todo')return t('查看原因，再继续或补充说明','Read the reason, then resume or add details');
 if(b==='active')return t('不用等，可以先忙别的','Nothing to do right now');
 return '';
}
// The start of the step that is running now, for an elapsed time.
const since=g=>g.events.findLast(e=>['started','claimed','source-checked','frozen','resume'].includes(e.type))?.at;
function overview(T,room,filter,en,elsewhere){
 const t=(a,b)=>en?b:a,v=T.load(room),items=[],list=T.list(room).map(g=>({g,b:H.bucket(g),n:g.phase==='archived'?0:H.unread(g,v.read[g.id])}));
 const filters=[['all','全部','All'],...BUCKETS].map(([k,a,b])=>({title:t(a,b),tag:String(k==='all'?list.filter(x=>x.b!=='history').length:list.filter(x=>x.b===k).length),key:'filter:'+k,enabled:k===filter}));
 const order=Object.fromEntries(BUCKETS.map((b,i)=>[b[0],i]));
 const show=list.filter(x=>filter==='all'?x.b!=='history':x.b===filter).sort((a,b)=>order[a.b]-order[b.b]||b.g.events.at(-1).at-a.g.events.at(-1).at);
 for(const {g,b,n} of show){
  const wait=g.messages.filter(m=>m.from==='user'&&H.delivery(g,m)==='queued').length,at=since(g);
  items.push({title:g.goal.replace(/\s+/g,' ').slice(0,70),subtitle:now(g,T,en)+(b==='active'&&at?' · '+t('已 '+span(Date.now()-at),span_en(Date.now()-at)):'')+(wait?' · '+wait+t(' 句待送达',' waiting'):'')+(v.drafts[g.id]?' · '+t('有草稿','draft'):''),
   stamp:clock(g.events.at(-1).at),actual:name(b,en),mood:b==='todo'?'wait':b==='check'?'ok':b==='active'?'busy':'',busy:n>0,
   tag:X.awaiting(g)?t('审批','Review'):b==='check'?t('验收','Check'):t('进入','Open'),act:['thread',g.id],enabled:['todo','check'].includes(b),
   ...(b==='active'?{origin:t('暂停','Pause'),second:['do','pause',g.id]}:b==='paused'?{origin:t('继续','Resume'),second:['do','resume',g.id]}:{})});
 }
 if(!show.length)items.push({title:filter==='all'?t('还没有讨论串','No threads yet'):t('这里没有内容','Nothing here'),subtitle:t('在主聊天说出要做的事，或从文件页选文件安排。','Describe the work in chat, or pick files to start.'),tag:t('选择文件','Files'),act:['files']});
 for(const [r,label,n] of elsewhere)items.push({title:label,subtitle:n+t(' 件待处理，在另一个会话里',' waiting in another chat'),tag:t('前往','Go'),act:['room',r],mood:'wait'});
 return {filters,items};
}
const EVENTS={created:['建立讨论串','Thread created'],handoff:['Desk 完成分工','Work handed out'],frozen:['成果定稿，交给盲审','Candidate frozen for review'],reviewed:['独立盲审完成','Independent review done'],
 rejected:['复核未通过，退回修改','Returned by review'],published:['已交付','Delivered'],'command-return':['命令失败，退回作者','Command failed, returned'],'draft-return':['补丁不可用，退回作者','Unusable draft, returned'],
 'source-checked':['你批准了这一版','You approved this version'],refused:['你拒绝了这一版','You declined this version'],accepted:['你验收了这一版','You accepted this version'],pause:['你暂停了','You paused it'],resume:['你让它继续','You resumed it'],
 stopped:['你停止了这个讨论串','You stopped this thread'],undo:['你撤销了修改','You undid the changes'],redo:['你恢复了修改','You restored the changes'],revoked:['你撤销了授权','You revoked permission'],renewed:['你重新授权','You renewed permission'],
 attached:['你加入了资料','You attached files'],recovery:['重启后核对了现场','Checked after a restart'],blocked:['需要处理','Needs attention'],exception:['核对阻塞','Checking a blocker'],done:['交回成果','Work returned'],claimed:['开始处理','Started']};
function thread(g,T,view,en,armed){
 const t=(a,b)=>en?b:a,q=g.meta.patch,items=[],b=H.bucket(g),r=q&&X.current(g),work=view!=='simple',raw=view==='raw',v=T.load(g.room);
 const card=x=>items.push(x),at=since(g);
 card({mood:'state',title:now(g,T,en),subtitle:[next(g,en),b==='active'&&at?t('已 '+span(Date.now()-at),span_en(Date.now()-at)):'',t('已用 ','')+g.spent+' / '+g.budget+t(' 次',' calls')].filter(Boolean).join(' · '),provider:b});
 card({mood:'me',body:g.goal,stamp:clock(g.events[0]?.at)});
 // One chronological story: what was said, what happened, what came back.
 const story=[],made=g.result||g.results?.length?product(g,T,en,work):[];
 for(const m of g.messages.filter(m=>m.from==='user'))story.push([m.at||g.events.find(e=>e.item===m.id)?.at||0,()=>{
  const s=H.delivery(g,m);
  return {mood:'me',body:m.body,stamp:clock(m.at),actual:({queued:t('待送达','Waiting'),sent:t('已送达，正在处理','Delivered'),done:t('已处理','Handled'),missed:t('已送达，但这次没处理成','Delivered, but not handled'),withdrawn:t('已收回','Withdrawn')})[s]+' · '+(m.to==='*'?t('作者','author'):T.who(m.to)),
   ...(s==='queued'?{tag:t('收回','Withdraw'),act:['do','withdraw',g.id,m.id],origin:t('移到其他讨论串','Move'),second:['move',g.id,m.id]}:{})};
 }]);
 const sent=new Map();for(const n of (g.notes||[]).filter(n=>n.state==='sent'))sent.set(n.round,[...sent.get(n.round)||[],n]);
 for(const [round,list] of sent)story.push([list[0].sent,()=>({mood:'me',body:list.map(n=>n.file+' '+(n.side==='old'?t('修改前','before'):t('修改后','after'))+t(' 第 ',' line ')+n.line+t(' 行：',': ')+n.body).join('\n'),stamp:clock(list[0].sent),actual:t('逐行退回 ','Returned ')+list.length+t(' 条',''),origin:t('看进度','Progress'),second:['review',g.id]})]);
 for(const e of g.events){
  const label=EVENTS[e.type];if(!label&&!raw)continue;
  if(!work&&['claimed','frozen','handoff','exception','draft-return'].includes(e.type))continue;
  if(e.type==='queued')continue;
  const seat=e.seat?T.who(e.seat)+' ':'';
  story.push([e.at,()=>({mood:'ev',title:seat+t(...(label||[e.type,e.type])),stamp:clock(e.at),actual:raw?e.type+' · v'+e.version+(e.item?' · '+hide(e.item).slice(0,24):''):''})]);
 }
 story.sort((a,b)=>a[0]-b[0]);const start=view==='simple'?Math.max(0,story.length-24):0;
 if(start)card({mood:'ev',title:t('更早的 '+start+' 条在“工程”视图里',start+' earlier entries in the Work view')});
 for(const [,make] of story.slice(start))card(make());
 // Steps update in place from their real state.
 for(const x of g.items)card({title:t('步骤 · ','Step · ')+T.who(H.seatOf(x)||''),subtitle:hide(x.ask).slice(0,work?600:160),stamp:x.number&&raw?'#'+x.number:'',mood:x.status==='done'?'ok':x.status==='running'?'busy':x.status==='blocked'?'bad':'',
  actual:({done:t('已交回','Returned'),ready:t('待开始','Ready'),running:t('正在处理','Working'),waiting:x.after?.length?t('等待 ','After ')+x.after.join('、'):t('等待','Waiting'),blocked:t('需要处理：','Blocked: ')+plain(x.reason)})[x.status]});
 // The approval itself: everything that would happen, bound to this version.
 if(X.awaiting(g)){
  let key='';try{key=X.digest(g)}catch{}
  if(!key)card({mood:'gate',title:t('审批已失效','Approval is void'),body:t('文件或命令在成员交回之后变了，没有写入任何内容。重新授权后，作者会按现在的文件重做。','Files or commands changed after the draft. Nothing was written.'),tag:t('重新授权','Renew'),act:['line','/thread renew '+g.id],enabled:true});
  else{
   const all=q.tasks,back=g.events.findLast(e=>['command-return','rejected','source-checked','refused','renewed','queued'].includes(e.type))?.type,last=q.runs.findLast(r=>r.version<g.version)?.commands.at(-1);
   // A rework after a failure may have dropped something the person asked for.
   const asked=g.items.some(x=>/^(?:按 mail|用户逐行|上一次没有)/.test(x.fix||'')),why=asked?'':back==='command-return'&&last?t('上次没通过　','Last time  ')+X.commandName(last,en)+' · '+X.outcome(last,en):back==='rejected'?t('复核没通过　','Review  ')+plain(g.items.map(x=>x.fix).filter(Boolean).join(' ')).replace(/^验收缺口 /,'').slice(0,300):'';
   card({mood:'gate',title:t('请审批这次改动','Approve this change'),body:[...(why?[why,t('这一版是作者为此重做的，请核对你的要求是否都还在。','This version was redone for that. Check that your requests are still in it.'),'']:[]),t('修改者　','Author  ')+[...new Set(g.items.map(x=>T.who(H.seatOf(x))))].join('、'),t('会修改　','Will edit  ')+[...new Set(X.edits(g).map(e=>e.path))].join('、'),
     t('会运行　','Will run  ')+(all.length?all.map(c=>X.commandName(c,en)+'（'+X.shown(c)+'）').join('、'):t('不运行命令','no commands')),
     t('依赖与联网　不安装依赖，不要求联网。命令以你的账户运行，没有沙箱，无法阻止程序自己联网。','Installs nothing and asks for no network. Commands run with your account, not sandboxed.'),
     t('授权到　','Allowed until  ')+clock(q.until)].join('\n'),
    tag:t('批准本次','Approve once'),act:['do','approve',g.id,key],enabled:true,origin:t('逐行查看','Review lines'),second:['review',g.id],said:t('拒绝','Decline'),third:['do','refuse',g.id,key]});
  }
 }
 if(r&&!X.undone(g)){
  for(const c of r.commands){
   card({title:X.commandName(c,en),subtitle:X.outcome(c,en),mood:c.code===0&&!c.why?'ok':'bad'});
   if(work&&c.summary?.length)card({mood:'code',body:c.summary.map(hide).join('\n').slice(0,3000)});
   if(work&&c.code!==0&&c.detail)card({mood:'code',body:hide(c.detail).slice(0,3000)});
  }
  if(g.paused&&['blocked','unwritten','recovered','written','command-unknown'].includes(r.state))card({title:t('执行中断','Interrupted'),subtitle:plain(g.reason),mood:'bad',tag:t('重试','Retry'),act:['line','/group '+g.id+' retry']});
 }
 const w=q&&!X.undone(g)&&(g.paused||g.result)&&X.written(g),done=w?.tx?X.changed(w):[];
 if(done.length>1)for(const f of done)card({title:f,subtitle:t('这个讨论串写入的修改','Written by this thread'),tag:t('只撤销这个文件','Undo this file'),act:['line','/group '+g.id+' undo '+f]});
 if(g.meta.material)card({title:t('加入的资料','Attached files'),subtitle:g.meta.material.paths.join('、')+' · '+(g.meta.material.until>Date.now()?t('只发给本讨论串，到 ','Shared with this thread until ')+clock(g.meta.material.until):t('授权已到期','Expired')),...(g.meta.material.until>Date.now()||q&&!X.allowed(g)||g.phase==='archived'?{}:{tag:t('重新授权','Renew'),act:['line','/thread renew '+g.id],enabled:true})});
 if(work&&g.review)card({mood:'say',title:T.who(g.reviewer)+t(' · 独立盲审',' · Independent review'),body:hide(g.review.note)});
 if(g.result||g.results?.length)for(const x of made)card(x);
 if(!q&&g.result)for(const x of g.items)card({mood:'say',title:T.who(H.seatOf(x)),body:hide(x.text).slice(0,work?20000:4000)});
 const lost=[g.stage,...g.items.map(x=>x.lease)].filter(Boolean).length?false:g.uncertain;
 if(b==='todo'&&(lost||/状态未知|未知/.test(g.reason||'')))card({title:t('有一次调用结果未知','One call has no known result'),subtitle:t('先在成员的原客户端核对。确认不再等待后才能继续。','Check the original client first.'),mood:'bad',tag:t('不再等待','Stop waiting'),act:['line','/thread settle '+g.id]});
 if(q&&X.allowed(g)&&b==='todo'&&/基线变化/.test(g.reason||''))card({title:t('文件在这期间变过','Files changed meanwhile'),subtitle:t('没有发送，也没有写入。重新授权后，按现在的文件继续。','Nothing was sent or written. Renew to continue from the current files.'),tag:t('重新授权','Renew'),act:['line','/thread renew '+g.id],enabled:true});
 if(q&&!X.allowed(g)&&!X.undone(g)&&g.phase!=='archived')card({title:X.redone(g)?t('文件已写回，之前的结论不再算数','Files are back. The earlier verdict no longer counts'):t('文件授权已到期或被撤销','File permission expired'),subtitle:X.redone(g)?t('重新授权后再批准一次，就会运行命令并复核。','Renew, then approve once more to run commands and review.'):t('重新授权后可以继续提要求，之前的成果保留。','Renew to keep working. Earlier results stay.'),tag:t('重新授权','Renew'),act:['line','/thread renew '+g.id],enabled:true});
 if(raw){
  card({mood:'code',body:['讨论串 '+g.id+' · v'+g.version+' · '+g.phase,'成员 '+g.members.join('、')+' · 盲审 '+(g.reviewer||g.meta.reviewer),'调用 '+JSON.stringify(g.attempts),'候选 '+(g.snapshot||'-'),
   ...g.items.map(x=>x.id+' · '+x.status+' · v'+x.version+(x.number?' · #'+x.number:'')+(x.digest?' · '+x.digest.slice(0,16):'')),...(q?.runs||[]).map(r=>'执行 v'+r.version+' · '+r.state+' · '+r.commands.map(c=>c.id+' '+c.code).join('、'))].join('\n')});
 }
 if(armed)card({mood:'gate',title:t('把这句移到哪个讨论串？','Move this to which thread?'),body:armed.body,...armed.choice});
 // What waits for a decision comes first, right under the state.
 const [state,...rest]=items,ask=x=>x.mood==='gate'||x.enabled===true||b==='check'&&made.includes(x);
 return {items:[state,...rest.filter(ask),...rest.filter(x=>!ask(x))],draft:v.drafts[g.id]||'',buttons:[
  ...(g.phase==='archived'?[]:g.phase==='blocked'&&!g.paused&&!g.uncertain&&!/基线变化/.test(g.reason||'')&&(!q||X.allowed(g))?[{title:t('继续','Resume'),act:['do','resume',g.id],enabled:true},{title:t('停止','Stop'),act:['do','stop',g.id],mood:'bad'}]:b==='active'||b==='todo'&&!g.paused?[{title:t('暂停','Pause'),act:['do','pause',g.id]},{title:t('停止','Stop'),act:['do','stop',g.id],mood:'bad'}]:g.paused&&!X.undone(g)&&(!q||X.allowed(g))?[{title:t('继续','Resume'),act:['do','resume',g.id],enabled:true}]:[]),
  ...(q&&g.items.length&&g.items.every(i=>i.status==='done')?[{title:t('逐行审查','Review lines'),act:['review',g.id]}]:[]),
  ...(q&&!X.undone(g)&&X.written(g)?.tx&&(g.result||g.paused)?[{title:t('撤销修改','Undo'),act:['line','/group '+g.id+' undo']}]:[]),
  ...(X.undone(g)?[{title:t('恢复修改','Restore'),act:['line','/group '+g.id+' redo']},{title:t('重新授权再改','Renew'),act:['line','/thread renew '+g.id]}]:[]),
  ...(g.phase!=='archived'?[{title:t('加入所选文件','Attach selected'),act:['attach',g.id]}]:[]),
  ...(b==='check'?[{title:t('验收','Accept'),act:['do','accept',g.id],enabled:true}]:[]),
  ...(g.phase!=='archived'&&(g.result||g.paused||g.phase==='blocked')?[{title:t('归档','Archive'),act:['line','/group '+g.id+' close']}]:[]),
 ]};
}
// Every delivered version stays listed. A file that moved or changed since is
// marked, and never replaced by another file with the same name.
function product(g,T,en,work){
 const t=(a,b)=>en?b:a,out=[],q=g.meta.patch,runs=(q?.runs||[]).filter(r=>r.ok||r.artifacts?.length);
 if(g.result)out.push({mood:'result',title:t('成果 · 第 ','Result · version ')+(g.results?.length||1)+t(' 次交付',''),body:hide(g.approval?.note||'').slice(0,work?4000:700),stamp:clock(g.result.at),
  ...(q?{tag:t('看差异','See changes'),act:['review',g.id]}:{})});
 for(const r of runs)for(const a of r.artifacts||[]){
  const root=q.base.rec.real,current=r===X.current(g);let state='gone';
  try{const f=W.safe(root,a.path);state=fs.statSync(f).isFile()&&hash(fs.readFileSync(f))===a.hash?'same':'changed'}catch{}
  if(!current&&state!=='same'){if(work)out.push({title:p.basename(a.path),subtitle:t('旧版产物，已被后来的构建替换','Replaced by a later build'),actual:'v'+r.version});continue}
  out.push({title:p.basename(a.path),subtitle:a.path.replaceAll('\\','/')+' · '+({same:t('与交付时一致','Unchanged since delivery'),changed:t('已失效：文件在交付后变过','Void: changed after delivery'),gone:t('已失效：文件被移走或删除','Void: moved or deleted')})[state],
   mood:state==='same'?'ok':'bad',actual:'v'+r.version+(work?' · '+a.hash.slice(0,12):''),...(state==='same'?{tag:t('打开目录','Open folder'),act:['artifact',g.id,a.path,a.hash]}:{})});
 }
 return out;
}
// One file at a time, with each comment under its own line.
function review(g,T,v,en){
 const t=(a,b)=>en?b:a,list=N.sides(g),items=[],notes=g.notes||[],drafts=N.drafts(g);
 const label={draft:t('草稿','Draft'),expired:t('已过期','Expired'),queued:t('已提交，待受理','Queued'),working:t('修改中','Being changed'),changed:t('作者已交回，待复验','Returned, to be checked'),checking:t('复验中','Being checked'),checked:t('已复验','Checked'),stuck:t('受阻','Blocked')};
 const filters=(list||[]).map(s=>{const rows=N.lines(s);return {title:s.path,tag:'+'+rows.filter(r=>r.kind==='add').length+' −'+rows.filter(r=>r.kind==='del').length,key:'file:'+s.path,enabled:s.path===v.file}});
 const mine=(n,s)=>({mood:'note',body:n.body,actual:label[s]+' · '+(n.side==='old'?t('修改前','Before'):t('修改后','After'))+t(' 第 ',' line ')+n.line+t(' 行',''),provider:s,...(s==='draft'||s==='expired'?{
  tag:list?.find(x=>x.path===n.file)?.moved?'':s==='expired'?t('重新定位','Place again'):t('编辑','Edit'),act:s==='expired'?['place',n.id]:['edit',n.id],origin:t('删除','Delete'),second:['do','drop',g.id,n.id]}:{})});
 const side=list?.find(s=>s.path===v.file)||null,states=new Map(notes.map(n=>[n.id,N.status(g,n,list)]));
 if(!list)items.push({mood:'gate',title:t('文件已在磁盘上变化','Files changed on disk'),body:t('这一版改动和它的批注都已失效，没有写入任何内容。','This change and its comments are void.'),tag:t('重新授权','Renew'),act:['line','/thread renew '+g.id],enabled:true});
 if(side?.moved)items.push({mood:'gate',title:t('这个文件在应用之后又被改过','Edited after this change was applied'),body:t('下面仍是当时交付的内容，所以批注暂时不能提交。重新授权后，作者会以现在的文件为准再交一版，你的改动会保留。','Below is what was delivered, so comments cannot be sent. Renew, and the author works from the current file and keeps your edits.'),tag:t('重新授权','Renew'),act:['line','/thread renew '+g.id],enabled:true});
 if(v.placing)items.push({mood:'gate',title:t('点一行，把这条批注放过去','Click a line to place the comment'),body:notes.find(n=>n.id===v.placing)?.body||'',tag:t('取消','Cancel'),act:['review',g.id]});
 // Comments that no longer point at a visible line come first, never guessed.
 const seen=new Set(),rows=side?N.lines(side):[];
 for(const n of notes.filter(n=>states.get(n.id)==='expired'))items.push(mine(n,'expired')),seen.add(n.id);
 for(const r of rows){
  if(r.kind==='hunk'){items.push({mood:'hunk',body:r.text});continue}
  const which=r.kind==='del'?'old':'new',line=r.kind==='del'?r.old:r.new;
  const on=v.spot&&v.spot.file===side.path&&v.spot.side===which&&v.spot.line===line;
  items.push({mood:r.kind,body:r.text,stamp:r.old?String(r.old):'',actual:r.new?String(r.new):'',enabled:!!on,act:side.moved?undefined:['spot',{file:side.path,side:which,line}]});
  for(const n of notes.filter(n=>!seen.has(n.id)&&n.file===side.path&&n.side===which&&n.line===line&&N.fresh(n,list)))items.push(mine(n,states.get(n.id))),seen.add(n.id);
 }
 for(const n of notes.filter(n=>!seen.has(n.id)&&n.state==='sent'))items.push({...mine(n,states.get(n.id)),title:n.file});
 const bad=drafts.filter(n=>states.get(n.id)==='expired').length;
 return {filters,items,drafts:drafts.length,bad};
}
function plans(T,room,en){
 const t=(a,b)=>en?b:a,items=[],groups=T.list(room);
 for(const plan of T.load(room).plans){
  items.push({mood:'me',body:plan.line,stamp:clock(plan.at)});
  if(plan.reply)items.push({mood:'say',title:'Desk',body:plan.reply});
  for(const [i,s] of plan.steps.entries()){
   const g=s.thread&&groups.find(g=>g.id===s.thread),wait=g?[]:T.blockers(room,s);
   items.push({title:(i+1)+'. '+s.title,subtitle:s.ask,actual:g?now(g,T,en):wait.length?t('等“','After "')+wait[0].title+t('”交付','"'):s.kind==='read'?t('只查阅，尚未开工','Read only, not started'):t('会改文件，尚未开工','Edits files, not started'),
    ...(g?{tag:t('进入','Open'),act:['thread',g.id]}:s.thread?{}:{tag:t('准备开工','Prepare'),act:['prepare',plan.id,s.id],enabled:!wait.length,origin:t('改这一步','Edit'),second:['rewrite',plan.id,s.id],said:t('删除','Delete'),third:['cut',plan.id,s.id]})});
  }
 }
 if(!items.length)items.push({title:t('还没有计划','No plans yet'),subtitle:t('在主聊天说“先做个计划”，步骤会列在这里。开工前不会执行。','Ask for a plan in chat. Nothing runs until you start a step.')});
 return items;
}
module.exports={overview,thread,review,plans,now,next,plain,clock,BUCKETS};
