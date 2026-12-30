'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {hash,root,tx,check}=require('../store.cjs');
const folder=v=>path.join(root,'watch11',hash(v.project));
const out=id=>'pi:watch11:out:'+id;
function atomic(file,text){
 const tmp=file+'.'+randomUUID();
 fs.writeFileSync(tmp,text,{flag:'wx',mode:0o600});
 fs.renameSync(tmp,file);
 check(fs.readFileSync(file,'utf8')===text,'本机回读不符');
}
function publish(v){
 const dir=folder(v),file=path.join(dir,v.runId+'.json');
 const products=v.items.filter(x=>x.state==='accepted'&&x.product!==undefined).map(x=>{
  const name=v.runId+'-'+x.id+'.json';
  const body=JSON.stringify({runId:v.runId,item:x.id,evidence:x.evidence,product:x.product},null,2);
  return {name,body,sha256:hash(body)};
 });
 const summary={runId:v.runId,sequence:v.seq,start:v.start,end:v.end||null,status:v.state,deadline:v.deadline,
  zone:'Europe/London',london:v.display,revision:v.revision,budget:v.budget,calls:v.calls,
  items:v.items.map(({id,sourceId,fingerprint,state,group,evidence,receipts,reason,decision,started,finished,pending})=>
   ({id,sourceId,fingerprint,state,group,evidence,receipts,reason,decision,started,finished,pending,
    tickets:v.calls.filter(c=>c.item===id).map(c=>c.number)})),
  decisions:v.items.filter(i=>i.reason||i.decision||i.pending).map(i=>[i.id,i.reason||i.decision||'核对原单']),
  links:['./'+v.runId+'.json',...products.map(a=>'./'+a.name)],delivery:v.destination?'read-back-required':'local-only'};
 const digest=hash(JSON.stringify(summary));
 const saved=tx(get=>get(out(v.runId)),true);
 if(saved?.digest===digest&&fs.existsSync(file)&&fs.existsSync(path.join(dir,'latest-run.json'))&&products.every(a=>fs.existsSync(path.join(dir,a.name))))return;
 fs.mkdirSync(dir,{recursive:true});
 // Serialize the short local rename with the project sequence. No network under this lock.
 tx((get,put)=>{
  const fresh=get('pi:watch11:'+v.runId);
  if(JSON.stringify(v)!==JSON.stringify(fresh))return;
  const latest=get('pi:watch11:project:'+hash(v.project));
  const at=Date.now(),data=JSON.stringify({...summary,updatedAt:new Date(at).toISOString(),
   expiresAt:new Date(v.end?Date.parse(v.end)+86400000:v.until).toISOString()},null,2);
  for(const a of products)atomic(path.join(dir,a.name),a.body);
  atomic(file,data);
  if(latest.id===v.runId)atomic(path.join(dir,'latest-run.json'),data);
  put(out(v.runId),{digest,file,sha256:hash(data),state:'local',destination:v.destination,products:products.map(({name,sha256})=>({name,sha256}))});
 });
}
function consume(data,expected,now=Date.now()){
 const v=JSON.parse(data);
 check(v.runId===expected&&v.zone==='Europe/London'&&Date.parse(v.updatedAt)<=now&&now<Date.parse(v.expiresAt)&&
  v.links?.includes('./'+expected+'.json'),'摘要批次、时区、链接或新鲜度无效');
 return v;
}
// An adapter must implement idempotent upsert and version-specific read-back.
// The caller binds it to an approved directory. Never infer sync from a local file.
async function deliver(id,adapter){
 const row=tx(get=>get(out(id)),true);
 check(row?.destination&&adapter.destination===row.destination,'交付目标未授权');
 if(row.state==='verified')return row;
 const data=fs.readFileSync(row.file,'utf8');
 check(hash(data)===row.sha256,'待传文件已变化');
 const v=consume(data,id);
 check(v.end,'批次未结束');
 let result;
 try{
  const receipts=[];
  for(const {name,sha256} of row.products){
   const body=fs.readFileSync(path.join(path.dirname(row.file),name),'utf8');
   check(hash(body)===sha256,'产物摘要变化');
   const a=await adapter.upsert(name,body,sha256);
   check(a.id&&a.version&&a.link&&await adapter.read(a.id,a.version)===body,'产物回读失败');
   receipts.push({id:a.id,version:a.version,link:a.link,sha256});
  }
  const info=await adapter.upsert(id+'.json',data,row.sha256);
  check(info.id&&info.version&&info.link&&await adapter.read(info.id,info.version)===data,'回读失败');
  // The destination must atomically reject an older sequence, including concurrent retries.
  const pointer=await adapter.latest(v.sequence,data,row.sha256);
  check(pointer.superseded||pointer.id&&pointer.version&&await adapter.read(pointer.id,pointer.version)===data,'最新摘要回读失败');
  result={state:'verified',receipts,pointer,remote:{id:info.id,version:info.version,link:info.link}};
 }catch{result={state:'retry'}}
 return tx((get,put)=>{
  const current=get(out(id));
  if(current.sha256===row.sha256&&current.state!=='verified')put(out(id),Object.assign(current,result));
  return current;
 });
}
const sending=new Set();
function once(id,adapter){
 if(sending.has(id)||tx(get=>get(out(id))?.state,true)!=='local')return;
 sending.add(id);
 deliver(id,adapter).catch(()=>tx((get,put)=>{
  const row=get(out(id));if(row.state==='local')put(out(id),{...row,state:'retry'});
 })).finally(()=>sending.delete(id));
}
module.exports={publish,consume,deliver,folder,once};
