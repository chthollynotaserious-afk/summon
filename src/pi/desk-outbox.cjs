'use strict';
// A local, immutable final report and the approved destination are committed
// with its owning result. Recovery only performs Drive I/O. There is no
// dispatch, agent or shell interface in this module.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {check,hash,root,tx}=require('../store.cjs');
const D=require('./desk-drive.cjs'),policy=require('./desk-policy.cjs');
const index=p=>D.marker(p)+':pending',slot=k=>k+':delivery',dir=path.join(root,'desk-archive');
const active=new Set();
const allowed=body=>D.safeBody(body)&&!/\x60\x60\x60|^\s*(?:\d+\s+)?(?:const |let |function |class |import |return |diff --git |@@ -)|(?:^|\n)#{0,5}\s*(?:原始回件|完整会话|原始日志)\s*$/m.test(body);
function offer(config,goal){
 const s=policy.workProduct(goal)&&D.settings(config,goal);
 if(s)return {title:s.title,parent:s.parent,seal:D.destination(s)};
}
function prepare(r,scope,body){
 const {config,c}=r,{number,digest,finished,group,generation,task,run,grant}=scope;
 const s=D.settings(config,scope.goal);
 check(s&&grant?.seal===D.destination(s)&&grant.parent===s.parent&&allowed(body),'未授权、正文不完整或需隐私复核');
 check(Number.isSafeInteger(number)&&number>0&&/^[0-9a-f]{64}$/.test(digest)&&Number.isSafeInteger(finished)&&
  finished<=Date.now()&&finished>Date.now()-86400000&&generation===c.board().generation,'任务或授权已变化');
 const stamp=new Date(finished).toISOString().slice(0,10).replaceAll('-','');
 const role=scope.kind;
 check(!role||run&&['Result','Report'].includes(role),'归档类别无效');
 const file='Summon-'+stamp+'-Desk-'+number+'-'+digest.slice(0,16)+(role?'-'+role:'')+'.md';
 const key=D.marker(config.project)+':'+(run?'batch:':'')+number+':'+digest;
 D.local(dir,file,body);
 return {key,parent:s.parent,seal:grant.seal,sha256:hash(body),file,group,number,digest,task,run,generation,
  workspace:hash(config.projectRoot||''),expires:finished+86400000};
}
function commit(get,put,project,ref){
 if(!ref?.file||get(ref.key)||get(slot(ref.key)))return;
 check(ref.key.startsWith(D.marker(project)+':'));
 const key=index(project),list=get(key)||[];
 put(slot(ref.key),{ref,state:'queued',attempt:0,next:0});
 put(key,[...new Set([...list,ref.key])]);
}
function currentRef(r,ref){
 const {config,c}=r,b=c.board(),s=D.settings(config,'');
 check(s&&D.destination(s)===ref.seal&&s.parent===ref.parent&&ref.workspace===hash(config.projectRoot||'')&&
  b.generation===ref.generation&&!b.paused&&b.groups.some(g=>g.id===ref.group&&!g.archived&&!g.deleted)&&
  ref.expires>Date.now(),'授权已变化或过期');
 if(ref.run){
  const run=require('./watch-run.cjs').read(ref.run);
  const row=tx(get=>get('pi:watch11:out:'+ref.run),true);
  const partial=run?.inbox&&run.state==='quota'&&row?.safeQuality?.verdict===require('./desk-quality.cjs').ok;
  const refs=row?.archiveRefs||[row?.archiveRef];
  check(run?.end&&(partial||run.state==='completed'&&run.items.every(x=>x.state==='accepted'&&!x.pending))&&
    run.room===ref.group&&run.generation===ref.generation&&run.drive?.seal===ref.seal&&
    (!run.inbox||refs.length===2)&&refs.some(x=>x?.key===ref.key&&x.sha256===ref.sha256&&x.file===ref.file),'批次已变化');
 }else{
  const j=c.job(ref.number);
  check(j?.group===ref.group&&j.task===ref.task&&j.digest===ref.digest&&j.state==='returned'&&
   j.dispatched&&!j.stopRequested&&!j.funds&&!j.privateContext&&j.digest===hash(j.output),'原单已变化');
 }
 return s;
}
function local(ref){
 check(/^Summon-\d{8}-Desk-\d+-[a-f0-9]{16}(?:-Result|-Report)?\.md$/.test(ref.file)&&path.resolve(fs.realpathSync.native(dir))===path.resolve(dir));
 const f=path.join(dir,ref.file),st=fs.lstatSync(f);
 check(!st.isSymbolicLink()&&st.isFile()&&st.nlink===1&&st.size<=65536);
 const body=fs.readFileSync(f,'utf8');
 check(hash(body)===ref.sha256&&allowed(body),'本地成稿已变化');
 return {f,body};
}
function lease(project,key,now){
 return tx((get,put)=>{
  const row=get(slot(key));
  if(!row||!(get(index(project))||[]).includes(key)||row.ref.key!==key||row.next>now||
     !['queued','sending','retry'].includes(row.state)||get(key))return;
  row.state='sending';row.owner=randomUUID();row.next=now+115000;row.attempt++;
  put(slot(key),row);return row;
 });
}
function change(key,owner,fn){
 return tx((get,put,del)=>{
  const row=get(slot(key));
  check(row?.owner===owner&&row.state==='sending','归档已由其他进程接手');
  const value=fn(row,get,put,del);
  put(slot(key),row);return value;
 });
}
async function send(r,key){
 const project=r.config.project,row=lease(project,key,Date.now());
 if(!row)return;
 const {owner,ref}=row;
 let receipt,reason='连接或回执未确认',fatal=false;
 try{
  const live=()=>{
   try{
    const s=currentRef(r,ref);
    local(ref);
    check(tx(get=>get(slot(key))?.owner===owner,true));
    return s;
   }catch(e){fatal=true;reason='本地成稿、授权或原单已变化';throw e}
  };
  const s=live(),{f,body}=local(ref);
  const claim=()=>change(key,owner,v=>{
   if(v.claimed)return false;
   v.claimed=true;return true;
  });
  const journal={
   id:()=>tx(get=>get(slot(key))?.id,true),
   pin:id=>change(key,owner,v=>{
    check(v.claimed&&!v.id&&/^[\w-]{15,100}$/.test(id)&&id!==s.template);
    v.id=id;
   }),
   writing:version=>change(key,owner,v=>{
    // A lost update reply can be retried only against the very same empty
    // revision. Drive performs a compare-and-swap with requiredRevisionId.
    check(v.id&&version&&(!v.writeAt||v.writeAt===version),'副本版本已变化');
    v.writeAt=version;
   })
  };
  receipt=await D.connect(s,dir,call=>D.transfer(call,s,f,body,claim,live,journal));
  live();
  check(receipt?.version&&receipt.id===journal.id()&&receipt.sha256===ref.sha256&&receipt.parent===ref.parent);
 }catch{
  receipt=undefined;
 }
 change(key,owner,(v,get,put)=>{
  delete v.owner;
  if(receipt){
   put(key,{...receipt,file:ref.file,at:Date.now()});v.state='verified';
  }else if(fatal||v.attempt>=3||v.claimed&&!v.id){
   v.state='review';v.reason=v.claimed&&!v.id?'未取得可信副本 ID，未重建':reason;
  }else{
   v.state='retry';v.next=Date.now()+(v.attempt===1?3000:15000);return;
  }
  put(index(project),(get(index(project))||[]).filter(k=>k!==key));
 });
}
function pending(r){
 return tx(get=>(get(index(r.config.project))||[]).map(k=>get(slot(k))).filter(x=>x&&(!r.watchHost||x.ref.run)),true);
}
function advance(r,schedule){
 const rows=pending(r);
 if(!rows.length)return Infinity;
 if(r.c.preferences().paused)return Infinity;
 let alarm=Infinity;
 for(const {ref,next} of rows){
  if(active.has(ref.key)){alarm=Math.min(alarm,Date.now()+2000);continue}
  if(next>Date.now()){alarm=Math.min(alarm,next);continue}
  active.add(ref.key);
  send(r,ref.key).catch(()=>{}).finally(()=>{active.delete(ref.key);schedule()});
  return Date.now()+2000;
 }
 return alarm;
}
function retry(r,ref){
 check(ref?.key,'无对应归档');
 if(tx(get=>!!get(ref.key),true))return D.archiveLabel(ref);
 currentRef(r,ref);local(ref);
 tx((get,put)=>{
  const k=index(r.config.project),row=get(slot(ref.key));
  check(row?.state==='review'&&(!row.claimed||row.id)&&row.ref.sha256===ref.sha256,'未确认原副本，无法安全重试');
  row.state='queued';row.next=0;row.attempt=0;
  put(slot(ref.key),row);put(k,[...new Set([...(get(k)||[]),ref.key])]);
 });
 return '仅重试核对和归档，不重派成员。';
}
module.exports={allowed,offer,prepare,commit,pending,advance,retry,send};
