'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {hash,root,tx,check}=require('../store.cjs');
const Q=require('./desk-quality.cjs'),outbox=require('./desk-outbox.cjs');
const folder=v=>path.join(root,v.hosted?'watch-host':'watch11',hash(v.project));
const out=id=>'pi:watch11:out:'+id;
function atomic(file,text){
 const tmp=file+'.'+randomUUID();
 fs.writeFileSync(tmp,text,{flag:'wx',mode:0o600,flush:true});
 fs.renameSync(tmp,file);
 check(fs.readFileSync(file,'utf8')===text,'本机回读不符');
}
function verify(r,v){
 const issues=[];
 const expected=v.calls.map(a=>({id:a.job,number:a.number,group:v.room,position:a.seat,watch:v.runId,
  routeHash:v.seats?.[a.seat]?.seal,watchItem:a.item,until:v.items.find(x=>x.id===a.item)?.until,
  recovered:v.items.some(i=>i.id===a.item&&i.state==='accepted'&&i.history?.some(h=>h.number===a.number&&h.reason))}));
 let jobs=[];
 try{jobs=Q.details(r.c,expected.map(e=>e.id))}catch{issues.push('原单读取失败')}
 const ledger=Q.pair(expected,jobs);
 for(const x of v.items){
  if(!x.goal||!x.names||!v.seats||x.pending||x.state!=='accepted'||!x.evidence?.digest||x.product===undefined||x.fingerprint!==hash(x.goal.trim().normalize('NFC'))){
   issues.push(x.id+' 尚未验收');continue;
  }
  const matches=jobs.filter(j=>j.watchItem===x.id);
  if(!matches.length||!matches.some(j=>j.position===x.author||j.position===x.fallback))issues.push(x.id+' 缺作者原单');
  if(x.reviewer){
   const a=matches.find(j=>j.number===x.evidence.review),b=matches.find(j=>j.number===x.evidence.accept);
   if(!a||!b||a.position!==x.reviewer||b.position!=='triage'||a.id===b.id||
      new Set(x.names.map(n=>v.seats[n].session)).size!==x.names.length)issues.push(x.id+' 复核或验收原单不独立');
  }
  if(x.requirement==='text'&&typeof x.product==='string'&&Q.claimedExecution(x.product))issues.push(x.id+' 仅文字，不能确认执行');
 }
 const result=Q.accept({ledger,issues});
 return {...result,ledger};
}
function readback(file,sha256){
 const st=fs.lstatSync(file);
 check(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<=16777216,'交付文件类型不符');
 const data=fs.readFileSync(file,'utf8');
 check(hash(data)===sha256,'交付物已变化');return data;
}
function verifyLocal(v,row){
 check(row&&row.file===path.join(folder(v),v.runId+'.json')&&
   path.resolve(fs.realpathSync.native(folder(v)))===path.resolve(folder(v)),'本机交付目录已变化');
 const data=JSON.parse(readback(row.file,row.sha256));
 check(data.runId===v.runId&&data.sequence===v.seq&&data.revision===v.revision&&data.end===v.end&&
  data.status===v.state&&JSON.stringify(data.calls)===JSON.stringify(v.calls),'批次或版本不匹配');
 const wanted=[],actual=[],parts=[];
 for(const x of v.items){
  if(v.inbox&&v.state==='quota'&&x.state!=='accepted')continue;
  const base={run:v.runId,revision:v.revision,id:x.id,kind:'product'};
  const body=JSON.stringify({runId:v.runId,item:x.id,evidence:x.evidence,product:x.product},null,2);
  wanted.push({...base,sha256:hash(body)});
 }
 for(const a of row.products){
  check(v.items.some(x=>a.name===v.runId+'-'+x.id+'.json')&&data.links.includes('./'+a.name),'交付清单不匹配');
  const product=JSON.parse(readback(path.join(folder(v),a.name),a.sha256));
  actual.push({run:product.runId,revision:data.revision,id:product.item,kind:'product',sha256:a.sha256});
  parts.push(product);
 }
 return {items:Q.products(wanted,actual),parts};
}
function brief(v,parts){
 const lines=['## Summon 批次交付',v.runId,'本地核对 '+parts.length+' 项，调用 '+v.calls.filter(a=>a.state!=='released').length+' 次。'];
 if(v.observation)lines.push('观测 '+v.observation.samples+' 次，漏采 '+v.observation.gaps+' 次。');
 for(const [i,{product,evidence}] of parts.entries()){
  const text=typeof product==='string'?product:Array.isArray(product)?product.map(x=>x.body).join('\n'):product.summary;
  check(text&&outbox.allowed(text),'需核对最终正文');
  lines.push('','### 第 '+(i+1)+' 项',text,'本机证据 SHA-256 '+evidence.digest);
  if(product.applied===false)lines.push('隔离候选保存在本机，未应用，未运行测试。');
 }
 return lines.join('\n');
}
// Capture both delivery states after the last observation. A finished
// scheduling window alone is never a verified Drive receipt.
function archiveProgress(v,row){
 if(!v.inbox||row.archiveLogged||row.archiveRefs?.length!==2)return;
 const statuses=tx(get=>row.archiveRefs.map(ref=>{
  const sent=get(ref.key);
  if(sent)return sent.sha256===ref.sha256&&sent.parent===ref.parent&&sent.id?'verified':'review';
  return get(ref.key+':delivery')?.state||'missing';
 }),true);
 if(!statuses.some(s=>s==='verified'||s==='review'))return;
 const k=out(v.runId),progress=k+':progress',archive={Result:statuses[0],Report:statuses[1]};
 if(JSON.stringify(archive)===JSON.stringify(row.lastArchive))return;
 const dir=folder(v);
 check(path.resolve(fs.realpathSync.native(dir))===path.resolve(dir)&&!fs.lstatSync(dir).isSymbolicLink(),'交付目录已变化');
 tx((get,put)=>{
  const current=get(k),log=get(progress)||[],last=log.at(-1);
  if(!last||last.run!==v.runId||current?.sha256!==row.sha256||current.archiveLogged||
      JSON.stringify(archive)===JSON.stringify(current.lastArchive))return;
  log.push({...last,at:new Date().toISOString(),archive});
  atomic(path.join(dir,v.runId+'-status.jsonl'),log.map(x=>JSON.stringify(x)).join('\n')+'\n');
  put(progress,log);
  put(k,{...current,lastArchive:archive,archiveLogged:statuses.every(s=>s==='verified')});
 });
}
function bind(v,r){
 if(!v?.end||!v.verification||v.inbox&&v.items.some(x=>x.pending))return;
 const k=out(v.runId),row=tx(get=>get(k),true);
 if(!row)return;
 if(row.quality)return archiveProgress(v,row);
 let ref,refs,quality,safeQuality;
 try{
  const {parts,items}=verifyLocal(v,row);
  quality={...Q.accept({ledger:v.verification.ledger,items,issues:v.verification.issues,
   cancelled:v.state==='stopped',decision:v.state!=='completed'}),items};
  if(v.inbox&&v.state==='quota'&&parts.length&&v.safeVerification){
   safeQuality=Q.accept({ledger:v.safeVerification.ledger,items,issues:v.safeVerification.issues});
  }
  if((quality.verdict===Q.ok||safeQuality?.verdict===Q.ok)&&v.drive){
   const digest=hash(JSON.stringify([v.runId,v.revision,row.sha256,row.products]));
   const scope={grant:v.drive,group:v.room,generation:v.generation,number:v.calls.at(-1).number,
     run:v.runId,finished:Date.parse(v.end),digest,goal:v.items.map(x=>x.goal).join('\n')};
   if(v.inbox){
    refs=require('./drive-pair.cjs').prepare(r,scope,v,parts);ref=refs[0];
   }else ref=outbox.prepare(r,scope,brief(v,parts));
  }
 }catch{
  quality={verdict:Q.bad,issues:['本地文件、汇总正文或归档权限待核对']};
 }
 tx((get,put)=>{
  const current=get(k);
  if(current?.sha256!==row.sha256||current.quality)return;
  for(const part of refs||(ref?[ref]:[]))outbox.commit(get,put,r.config.project,part);
  put(k,{...current,quality,archiveRef:ref,...(refs?{archiveRefs:refs,safeQuality}:{} )});
 });
}
function receipt(v){
 if(!v.end)return;
 const row=tx(get=>get(out(v.runId)),true);
 if(!row)return;
 const link=row.archiveRefs?require('./drive-pair.cjs').label(row.archiveRefs):row.archiveRef?require('./desk-drive.cjs').archiveLabel(row.archiveRef):'';
 const label=v.inbox&&v.state==='quota'?'周额度低于 '+v.floor+'%，已停止。'+(row.archiveRefs?'仅归档已验收部分。':'没有可自动回传的已验收成果。'):row.quality?Q.approvalLabel({...row.quality,archiveRef:row.archiveRef},link):undefined;
 const pending=v.destination&&row.state!=='verified';
 return {label:pending&&label===Q.ok?Q.bad:label,quality:row.quality,link:link||(v.destination?
  pending?'外部交付尚未核验':'外部交付已核验':'本地交付'),ref:row.archiveRef,...(row.archiveRefs?{refs:row.archiveRefs}:{}),file:row.file};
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
  ...(v.observation?{observation:require('./watch-observation.cjs').metrics(v,v.end?Date.parse(v.end):v.observation.last)}:{}),
  items:v.items.map(({id,sourceId,fingerprint,state,group,evidence,receipts,reason,decision,started,finished,pending,history,stage})=>
   ({id,sourceId,fingerprint,state,group,evidence,receipts,reason,decision,started,finished,pending,
    stage,history:history?.map(({number,state,at,stage})=>({number,state,at,stage})),
    tickets:v.calls.filter(c=>c.item===id).map(c=>c.number)})),
  decisions:v.items.filter(i=>i.reason||i.decision||i.pending).map(i=>[i.id,i.reason||i.decision||'核对原单']),
  verification:v.verification,links:['./'+v.runId+'.json',...products.map(a=>'./'+a.name)],delivery:v.inbox?'private-result-and-report':v.drive?'private-final-report':v.destination?'read-back-required':'local-only'};
 const digest=hash(JSON.stringify(summary));
 const saved=tx(get=>get(out(v.runId)),true);
 if(saved?.digest===digest&&v.end&&saved.quality)return;
 if(saved?.digest===digest&&fs.existsSync(file)&&fs.existsSync(path.join(dir,'latest-run.json'))&&products.every(a=>fs.existsSync(path.join(dir,a.name))))return;
 fs.mkdirSync(dir,{recursive:true});
 check(!fs.lstatSync(dir).isSymbolicLink()&&fs.realpathSync.native(dir)===path.resolve(dir),'交付目录已变化');
 // Serialize the short local rename with the project sequence. No network under this lock.
 tx((get,put)=>{
  const fresh=get('pi:watch11:'+v.runId);
  if(JSON.stringify(v)!==JSON.stringify(fresh))return;
  const latest=get('pi:watch11:'+(v.hosted?'hosted:':'project:')+hash(v.project));
  const at=Date.now(),data=JSON.stringify({...summary,updatedAt:new Date(at).toISOString(),
   expiresAt:new Date(v.end?Date.parse(v.end)+86400000:v.until).toISOString()},null,2);
  for(const a of products)atomic(path.join(dir,a.name),a.body);
  atomic(file,data);
  if(latest.id===v.runId)atomic(path.join(dir,'latest-run.json'),data);
  if(v.inbox){
   const k=out(v.runId)+':progress',log=get(k)||[];
   const state={at:new Date(at).toISOString(),run:v.runId,state:v.state,items:v.items.map(x=>[x.id,x.state]),
    sample:v.observation.samples,missing:v.observation.gaps,calls:v.calls.map(a=>[a.number,a.state]),floor:v.floor};
   if(log.length<4096){
    log.push(state);atomic(path.join(dir,v.runId+'-status.jsonl'),log.map(x=>JSON.stringify(x)).join('\n')+'\n');put(k,log);
   }
  }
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
module.exports={verify,verifyLocal,bind,receipt,brief,publish,consume,deliver,folder,once};
