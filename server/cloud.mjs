import {z} from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import store from '../src/store.cjs';
import work from '../src/work.cjs';
import relay from '../src/summon.cjs';
import policy from '../src/policy.cjs';

const {root,hash,tx,check}=store;
const sid=z.string().regex(/^(?:session_|cse_)[A-Za-z0-9_-]{12,128}$/);
const id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/);
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const filename=z.string().regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,150}\.(zip|md|json|txt|pdf|patch)$/i)
  .refine(s=>!/^(con|prn|aux|nul|com\d|lpt\d)\./i.test(s));
export const allocation=z.strictObject({
  goal:z.boolean().optional(),team:z.enum(['swarm','agent_teams']).optional()
}).optional().describe('Reserve Goal and/or provider team capacity. Does not enable provider modes.');
export const schema=z.strictObject({
  allocation,
  action:z.enum(['list','track','append','status','observe','collect']),id:id.optional(),
  session:sid.optional(),session_verified:z.literal(true).optional(),
  work:z.strictObject({id,epoch:z.number().int().nonnegative()}).optional(),
  authorized:z.literal(true).optional(),credits_off_confirmed:z.literal(true).optional(),
  prompt:z.string().min(1).max(12000).optional(),model:z.string().regex(/^[a-zA-Z0-9][\w.-]{0,95}$/).optional(),
  effort:z.enum(['low','medium','high','xhigh','max']).optional(),
  observation:z.enum(['running','waiting','final','failed','not_sent']).optional(),
  source:z.enum(['desktop','web']).optional(),reply_sha256:digest.optional(),
  artifact:filename.optional(),sha256:digest.optional()
});
const now=()=>new Date().toISOString();
async function launch(q){
  const {exe,env}=relay.command({...q,target:'claude',mode:'raw'});
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'summon-cloud-'));
  const firstParty=await new Promise(resolve=>{
    execFile(exe,['auth','status','--json'],{cwd,env,windowsHide:true,timeout:10000,maxBuffer:65536},(err,out)=>{
      try{
        const auth=JSON.parse(out);
        resolve(!err&&auth.loggedIn===true&&auth.authMethod==='claude.ai'&&auth.apiProvider==='firstParty'&&['pro','max'].includes(auth.subscriptionType));
      }catch{resolve(false)}
    }).stdin?.end();
  });
  if(!firstParty||!tx(get=>work.current(get,get(key(q.id)).ref))){
    try{fs.rmdirSync(cwd)}catch{}
    return {diagnostic:'preflight_blocked'};
  }
  const args=['-p',q.prompt,'--cloud',q.session,'--model',q.model,'--effort',q.effort,'--output-format','json'];
  return new Promise(resolve=>{
    const child=execFile(exe,args,{cwd,env,windowsHide:true,timeout:45000,maxBuffer:262144},(err,out)=>{
      try{fs.rmdirSync(cwd)}catch{} // Never recursively delete provider files.
      if(err){
        const message=String(err.code);
        return resolve({diagnostic:err.killed?'timeout':/^(ENOENT|EACCES|[0-9]+)$/.test(message)?'cli_exit_'+message:'cli_failed'});
      }
      try{resolve(JSON.parse(out))}catch{resolve({diagnostic:'invalid_json'})}
    });
    child.stdin?.on?.('error',()=>{});child.stdin?.end();
  });
}
export function matches(r,s){
  const validUrl=x=>{
    try{
      const u=new URL(x);
      return u.origin==='https://claude.ai'&&!u.username&&!u.password&&
        ['/code/'+s,'/epitaxy/'+s].includes(u.pathname.replace(/\/$/,''));
    }catch{return false}
  };
  const ids=[r?.session_id,r?.sessionId,r?.id].filter(x=>x!=null);
  const urls=[r?.url,r?.session_url,r?.sessionUrl].filter(x=>x!=null);
  return r?.ok===true && !r.is_error && !r.error && ids.length+urls.length>0 &&
    ids.every(x=>x===s) && urls.every(validUrl);
}
const key=id=>'cloud:'+hash(id);
const dir=id=>path.join(root,'cloud',hash(id));
function view(r,currentGet){
  const {ref,fingerprint,lock,...v}=r;
  return {...v,effective_state:r.observed?.state??r.delivery,stale:!work.current(currentGet,ref),url:'https://claude.ai/code/'+r.session,
    inbox:path.join(dir(r.id),'inbox'),automatic_reply:false};
}
function fetchRow(get,q){
  const r=get(key(q.id));
  check(r && (!q.session||r.session===q.session),'missing or mismatched cloud job');
  return r;
}
function collect(q){
  const base=dir(q.id), file=path.join(base,'inbox',q.artifact);
  const dest=path.join(base,'verified',q.sha256,q.artifact);
  for(const p of [path.join(root,'cloud'),base,path.dirname(file),file])
    check(!fs.lstatSync(p).isSymbolicLink(),'link rejected');
  const st=fs.statSync(file);
  check(st.isFile() && st.size>0 && st.size<=64*1024*1024,'invalid file or over 64 MiB');
  check(st.nlink===1,'hard link rejected');
  const bytes=fs.readFileSync(file);
  check(hash(bytes)===q.sha256,'digest mismatch');
  fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
  for(const p of [path.join(base,'verified'),path.dirname(dest)])
    check(!fs.lstatSync(p).isSymbolicLink(),'archive link rejected');
  try{fs.writeFileSync(dest,bytes,{flag:'wx',mode:0o600})}
  catch(e){if(e.code!=='EEXIST')throw e}
  check(!fs.lstatSync(dest).isSymbolicLink() && hash(fs.readFileSync(dest))===q.sha256,'archive conflict');
  return {name:q.artifact,sha256:q.sha256,path:dest,bytes:bytes.length,at:now()};
}
export async function run(input,send=launch){
  const q=schema.parse(input);
  if(q.action==='list')return tx((get,put,del,db)=>db.prepare(
    "SELECT v FROM records WHERE k GLOB 'cloud:*' ORDER BY json_extract(v,'$.created') DESC LIMIT 100"
  ).all().map(({v})=>{
    const r=JSON.parse(v);
    return {id:r.id,created:r.created,delivery:r.delivery,observed:r.observed?.state,files:r.files.length,stale:!work.current(get,r.ref)};
  }));
  check(q.id,'need job id');
  const k=key(q.id);
  const status=()=>tx((get,put)=>{
    const r=fetchRow(get,q);
    if(r.delivery==='sending' && Date.now()-Date.parse(r.created)>90000){
      r.delivery='unknown'; put(k,r);
    }
    return view(r,get);
  });
  if(q.action==='status'){
    const r=status();
    if(r.stale)return r;
    if(r.expected && !r.files.some(f=>f.sha256===r.expected.sha256 && f.name===r.expected.artifact)){
      try{return await run({action:'collect',id:q.id,session:r.session,session_verified:true,...r.expected})}
      catch(e){return {...r,recovery:e.code==='ENOENT'?'awaiting_file':e.code||e.message}}
    }
    return r;
  }
  check(q.session && q.session_verified,'verify original session first');
  if(q.action==='collect'){
    check(!status().stale,'stale scope');
    check(q.artifact && q.sha256,'need filename and independently supplied digest');
    const old=tx(get=>fetchRow(get,q));
    check(old.expected?.artifact!==q.artifact || old.expected.sha256===q.sha256,'pinned digest conflict');
    const item=collect(q);
    tx((get,put)=>{
      const v=fetchRow(get,q);
      if(!v.files.some(f=>f.path===item.path))v.files.push(item);
      put(k,v);
    });
    return status();
  }
  if(q.action==='observe'){
    check(q.source && q.observation,'need external observation');
    tx((get,put)=>{
      const r=fetchRow(get,q);
      check(!r.closed && r.delivery!=='sending','already closed or sending');
      check(q.observation!=='not_sent'||r.delivery==='unknown','cannot retract delivery');
      r.observed={source:q.source,state:q.observation,at:now(),reply_sha256:q.reply_sha256};
      if(['final','waiting','failed','not_sent'].includes(q.observation)){
        r.closed=true;
        if(get(r.lock)===q.id)put(r.lock,null);
        work.end(get,put,r.ref,q.id,'cloud_'+q.observation);
      }
      put(k,r);
    });
    return status();
  }
  check(!!q.artifact===!!q.sha256,'supply both artifact and digest');
  const expected=q.artifact?{artifact:q.artifact,sha256:q.sha256}:undefined;
  const append=q.action==='append';
  q.allocation=policy.allocation({...q,target:'claude'});
  check(append || !q.prompt,'track never sends a prompt');
  if(append)check(q.authorized && q.credits_off_confirmed && q.model && q.effort &&
    q.prompt?.trim() && !/^[-/]/.test(q.prompt.trim()) && !q.prompt.includes('\0'),'invalid prompt or missing authorization');
  const fingerprint=hash(JSON.stringify([q.action,q.session,q.model,q.effort,q.prompt,q.work?.id,q.work?.epoch,expected,...(q.allocation?[q.allocation]:[])]));
  const lock='cloud-session:'+hash(q.session);
  const fresh=policy.admit('claude',()=>tx((get,put,del,db)=>{
    const old=get(k);
    if(old){check(old.fingerprint===fingerprint,'id conflict');return false}
    check(!get(lock) && !get('spent:'+hash(q.id)) && !get('text:'+hash(q.id)) && !get('job:'+q.id),'session pending or id spent');
    const ref=work.bind(get,q);
    if(append)policy.capacity(db,'claude',q.allocation);
    work.begin(get,put,ref,q.id);
    put('spent:'+hash(q.id),true);
    put(lock,q.id);
    put(k,{id:q.id,session:q.session,ref,lock,fingerprint,expected,allocation:q.allocation,created:now(),files:[],
      delivery:append?'sending':'external',model:q.model,effort:q.effort});
    return true;
  }));
  fs.mkdirSync(path.join(dir(q.id),'inbox'),{recursive:true,mode:0o700});
  if(fresh && append){
    let ok=false,response;
    try{if(tx(get=>work.current(get,get(k).ref)))ok=matches(response=await send(q),q.session)}catch{}
    tx((get,put)=>{
      const r=get(k);
      if(r.delivery!=='sending')return;
      r.delivery=ok?'queued':'unknown';
      if(response?.diagnostic==='preflight_blocked'){
        r.delivery='blocked';r.reason='subscription_or_work_unconfirmed';r.closed=true;
        put(r.lock,null);work.end(get,put,r.ref,r.id,'blocked');put(k,r);return;
      }
      if(!ok)r.reason=/^(timeout|cli_exit_(ENOENT|EACCES|[0-9]+)|cli_failed|invalid_json)$/.test(response?.diagnostic)?response.diagnostic:
        response?.ok===true?'receipt_identity_unverified':'delivery_unconfirmed';
       r.checked=now();
      put(k,r);
    });
  }
  return status();
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await run(JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,'')))))}
  catch(e){console.error(e instanceof z.ZodError?'invalid cloud input':e.message);process.exitCode=1}
}
