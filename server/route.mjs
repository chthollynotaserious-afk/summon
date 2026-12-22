import {z} from 'zod';
import {execFile} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import store from '../src/store.cjs';
import work from '../src/work.cjs';
import relay from '../src/summon.cjs';
import room from '../src/room.cjs';
import policy from '../src/policy.cjs';
import codex from '../src/codex.cjs';
import wish from '../src/wish.cjs';
import {run as claude,allocation} from './cloud.mjs';
const {tx,hash,check}=store;
const token=z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/);
const yes=z.boolean().optional();
const remote=z.strictObject({
  verified:yes, session:token.optional(), project:token.optional(), conversation:token.optional(),
  environment:token.optional(), branch:z.string().regex(/^[a-zA-Z0-9][\w./-]{0,150}$/).refine(x=>!x.includes('..')).optional(),
  codespace:token.optional(), repository:z.string().regex(/^[a-zA-Z0-9][\w.-]*\/[a-zA-Z0-9_][\w.-]*$/).optional(),
  commit:z.string().regex(/^[0-9a-f]{40}$/).optional(),
  suite:z.enum(['node','python','npm','head']).optional(), existing_ssh:yes, spending_blocked:yes
});
export const schema=z.strictObject({
 allocation,action:z.enum(['plan','send','status','resolve']).optional(),id:token,target:z.enum(['claude','agy','codex','codespaces']),
 model:token.optional(),effort:z.enum(['none','low','medium','high','xhigh','max']).optional(),
 mode:z.enum(['engineering','creative','raw']).optional(),prompt:z.string().trim().min(1).max(12000).optional(),
 authorized:yes,no_extra_cost_confirmed:yes,credits_off_confirmed:yes, remote:remote.optional(),
 local_reason:z.enum(policy.reasons).optional(),disposable:yes,retain:yes,cache_result:yes,lookup_only:yes,
 wait_seconds:z.number().optional(),work:z.strictObject({id:token,epoch:z.number().int().nonnegative()}).optional(),
 outcome:z.enum(['final','not_sent','failed']).optional(),verified:yes
});
export const options={allocation,local_reason:schema.shape.local_reason,no_extra_cost_confirmed:yes,remote:remote.optional()};
const suites={node:'node --test',python:'python3 -m unittest discover',npm:'npm test',head:'git rev-parse HEAD'};
const route=q=>q.local_reason?'local':{claude:'claude_cloud',agy:'agy_remote',codex:'codex_cloud',codespaces:'github_codespaces'}[q.target];
const blocked=(q,error)=>({state:'blocked',route:route(q),error,local:'not_started',fallback:false});
function missing(q){
 const r=q.remote;
 if(q.local_reason){
   if(r||q.target==='codespaces'||!q.prompt||!q.model||!q.effort||!q.mode)return 'invalid_local_request';
   if(q.target==='codex'&&!q.disposable)return 'codex_requires_disposable';
 }else{
   if(!r?.verified)return 'verify_cloud_destination';
   if(q.retain||q.disposable||q.cache_result||q.lookup_only)return 'cloud_retention_or_replay_incompatible';
   if(q.target==='codespaces'){
     if(!r.codespace||!r.repository||!r.commit||!r.suite||q.prompt||q.model||q.effort)return 'require_pinned_codespace_suite';
     if(!r.spending_blocked||!r.existing_ssh)return 'require_hard_spend_stop_and_existing_ssh';
   }else{
     if(!q.prompt||/^[-/]/.test(q.prompt)||q.prompt.includes('\0')||!q.model||!q.effort||!q.mode)return 'require_prompt_model_effort_mode';
     if(q.target==='claude'&&!/^(session_|cse_)[a-zA-Z0-9_-]{12,128}$/.test(r.session||''))return 'require_existing_claude_session';
     if(q.target==='agy'&&(!r.project||!/^gemini-4-neon-(low|medium|high|xhigh|max)$/.test(q.model)||q.model!=='gemini-4-neon-'+q.effort))return 'require_neon_and_remote_project';
     if(q.target==='codex'&&(!r.environment||!r.branch))return 'require_codex_environment_branch';
   }
 }
 if(!q.no_extra_cost_confirmed||q.target==='claude'&&!q.credits_off_confirmed)return 'billing_unverified';
 if(!q.authorized)return 'authorization_required';
}
function exec(exe,args,env,cwd,input,timeout=90000){
 return new Promise(resolve=>{
  const child=execFile(exe,args,{cwd,env,windowsHide:true,timeout,maxBuffer:1024*1024},(error,out)=>resolve({ok:!error,out,code:error?.code}));
  child.stdin?.on?.('error',()=>{});child.stdin?.end(input);
 });
}
const codeKey=id=>'dispatch:'+hash(id);
const clean=r=>{const {fingerprint,ref,lock,watchKey,...v}=r;return v};
const getRow=(get,q)=>{
 const r=get(codeKey(q.id));check(r&&r.target===q.target,'unknown cloud id');return r;
};
function lookup(q){
 return tx((get,put)=>{
   const r=getRow(get,q);
   if(q.action==='resolve'){
     check(q.verified&&q.authorized&&q.outcome&&!r.closed,'verified terminal outcome required');
     check(r.state!=='sending'||Date.now()-r.started>360000,'still sending');
     check(q.outcome!=='not_sent'||!r.task,'already delivered');
     r.state=q.outcome;r.closed=true;r.updated=Date.now();put(codeKey(q.id),r);put(r.lock,null);work.end(get,put,r.ref,r.id,r.state);
   }
   return {...clean(r),stale:!work.current(get,r.ref)};
 });
}
async function execute(q,run){
 const r=q.remote, cwd=fs.mkdtempSync(path.join(os.tmpdir(),'summon-remote-'));
 let sent=false;
 const env=relay.systemEnv();
 const send=async(...args)=>{
  check(tx(get=>work.current(get,getRow(get,q).ref)),'stale');
  sent=true;return run(...args);
 };
 const unknown={state:'unknown',error:'verify_original_before_retry'};
 try{
  if(q.target==='codespaces'){
   const gh=process.platform==='win32'?path.join(process.env.ProgramFiles,'GitHub CLI','gh.exe'):'gh';
   Object.assign(env,{GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',GH_HOST:'github.com'});
   if(process.platform==='win32')env.Path=path.join(process.env.SystemRoot,'System32','OpenSSH')+';'+env.Path;
   const info=await run(gh,['api','--hostname','github.com','user/codespaces/'+r.codespace,'--jq','[.name,.state,.repository.full_name] | @tsv'],env,cwd,undefined,12000);
   if(!info.ok||info.out.trim()!==[r.codespace,'Available',r.repository].join('\t'))return blocked(q,'codespace_not_available_or_wrong_repo');
   const script='cd /workspaces/'+r.repository.split('/')[1]+' && test "$(git rev-parse HEAD)" = '+r.commit+' && changes=$(git status --porcelain) && test -z "$changes" && '+suites[r.suite];
   const a=await send(gh,['codespace','ssh','-c',r.codespace,'--','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-T',script],env,cwd);
   return a.ok?{state:'returned',output:a.out.slice(-32000),commit:r.commit}:unknown;
  }
  const prompt=q.mode==='raw'?q.prompt:wish.prompt(q);
  if(q.target==='codex'){
   const cmd=relay.command({...q,disposable:true},cwd);
   if(!await codex.subscription(cmd,cwd))return blocked(q,'chatgpt_login_unconfirmed');
   const result=await send(cmd.exe,['cloud','exec','--env',r.environment,'--branch',r.branch,'--attempts','1','-c','model='+JSON.stringify(q.model),'-c','model_reasoning_effort='+JSON.stringify(q.effort),'--',prompt],cmd.env,cwd);
   const ids=[...new Set(result.out.match(/\btask_[a-zA-Z0-9_-]{8,128}\b/g))];
   return result.ok&&ids.length===1?{state:'queued',task:ids[0]}:unknown;
  }
  const cmd=relay.command(q,cwd);
  try{
   const args=['--remote-agent','--project',r.project,...(r.conversation?['--conversation',r.conversation]:[]),
     '--model',q.model,'--effort',q.effort,'--settings',cmd.settings,'--mode','plan','--disable-slash-commands','--print','--print-timeout','240s','--output-format','json'];
   const a=await send(cmd.exe,args,cmd.env,cwd,prompt,260000);
   if(!a.ok)return unknown;
   const obj=JSON.parse(a.out),v=obj.result||obj;
   const task=v.conversation_id||v.conversationId||v.session_id||obj.conversation_id;
   if(r.conversation&&task!==r.conversation)return unknown;
   if(v.status!=='SUCCESS'||typeof v.response!=='string'||!v.response.trim())return unknown;
   return {state:'returned',output:v.response,task:token.safeParse(task).success?task:undefined};
  }finally{try{fs.unlinkSync(cmd.settings)}catch{}}
 }catch{return sent?unknown:blocked(q,'preflight_failed')}
 finally{try{fs.rmdirSync(cwd)}catch{}}
}
export async function dispatch(input,run=exec){
 const parsed=schema.safeParse(input);
 if(!parsed.success)return {state:'blocked',error:'invalid_dispatch_request',fallback:false};
 const q=parsed.data, r=q.remote;
 let invalid;
 try{q.allocation=policy.allocation(q)}catch{invalid='invalid_allocation'}
 if(q.action==='plan'){
   const reason=invalid||missing(q);
   const capacity=reason||q.lookup_only?undefined:policy.plan(q);
   return {state:'planned',route:route(q),fallback:false,blocked_by:reason??capacity?.error??null,capacity,live_checks:'pending'};
 }
 if(invalid)return blocked(q,invalid);
 if(q.action==='status'||q.action==='resolve'){
   if(q.local_reason)return q.action==='status'?room.textStatus(q.id):blocked(q,'local_use_status');
   if(q.target==='claude')return q.action==='status'?claude({action:'status',id:q.id}):blocked(q,'use_claude_cloud_observe');
   return lookup(q);
 }
 const error=missing(q);
 if(error)return blocked(q,error);

 if(q.local_reason)return room.runText(q);
 if(q.target==='claude')return claude({id:q.id,allocation:q.allocation,session:r.session,session_verified:true,action:'append',authorized:true,
   credits_off_confirmed:true,model:q.model,effort:q.effort,prompt:q.mode==='raw'?q.prompt:wish.prompt(q),work:q.work});
 const k=codeKey(q.id);
 const lock='dispatch-lock:'+hash(JSON.stringify([q.target,r.codespace||r.environment||r.project,r.conversation||r.branch]));
 const fp=hash(JSON.stringify([q.target,r,q.model,q.effort,q.mode,q.prompt,q.work,...(q.allocation?[q.allocation]:[])]));
 const prior=policy.admit(q.target,()=>tx((get,put,del,db)=>{
   const old=get(k);
   if(old)return old.fingerprint===fp?{...clean(old),replay:true}:blocked(q,'id_conflict');
   if(get(lock)||get('spent:'+hash(q.id))||get('text:'+hash(q.id))||get('job:'+q.id))return blocked(q,'busy_or_spent');
   if(q.target==='agy'){
     const check=policy.occupancy(db,q.target,q.allocation);
     if(!check.ok)return blocked(q,check.error);
   }
   const ref=work.bind(get,q);work.begin(get,put,ref,q.id);
   put(lock,q.id);put('spent:'+hash(q.id),true);
   put(k,{id:q.id,target:q.target,allocation:q.allocation,route:route(q),started:Date.now(),watchKey:q.target==='agy'&&r.conversation?hash(r.conversation):undefined,model:q.model,effort:q.effort,ref,lock,fingerprint:fp,state:'sending'});
 }));
 if(prior)return prior;
 let result;
 try{result=await execute(q,run)}catch{result={state:'unknown'}}
 return tx((get,put)=>{
   const old=getRow(get,q);
   if(old.closed)return clean(old);
   const {output,...receipt}=result;
   const record={...old,...receipt,updated:Date.now(),closed:['returned','blocked'].includes(result.state),digest:output?hash(output):undefined};
   if(record.closed){put(lock,null);work.end(get,put,old.ref,q.id,result.state)}
   put(k,record);
   return work.current(get,old.ref)?{...clean(record),output}:{state:'stale',id:q.id};
 });
}
