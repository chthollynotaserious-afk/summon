'use strict';
// The controller owns reservations, retries, task identities and all persistence.
// These one-shot adapters never follow a failure with another dispatch.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFile}=require('node:child_process');
const {check,hash}=require('../store.cjs');
const {parseStrictJson}=require('../strict-json.cjs');
const {flags}=require('../selection.cjs');
const relay=require('../summon.cjs');
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9][\w.-]{0,127}$/.test(s);
const codexId=s=>id(s)&&/^task_[\w-]{8,}$/.test(s);
const branch=s=>typeof s==='string'&&/^[a-zA-Z0-9][\w./-]{0,150}$/.test(s)&&
  !s.includes('..')&&s.split('/').every(p=>p&&!p.startsWith('.')&&!p.endsWith('.')&&!p.endsWith('.lock'));
const allowed=(obj,keys)=>Object.keys(obj).every(k=>keys.includes(k));
const identity=r=>JSON.stringify([r.id,r.target,r.model,r.effort,r.remote]);
const blocked=reason=>({state:'blocked',reason});
const unknown=()=>({state:'unknown',reason:'verify_original_before_retry'});

function destination(route){
  const {target,model,effort,remote:r}=route||{};
  check(id(route?.id)&&['codex','claude','agy'].includes(target)&&route.location==='cloud','invalid_cloud_route');
  check(route.authorized===true&&route.billing==='subscription'&&route.noExtraCost===true&&
    (target!=='claude'||route.creditsOff===true),'authorization_or_billing_unverified');
  check(route.disabled!==true&&route.online!==false&&(route.expiresAt===undefined||
    (Number.isSafeInteger(route.expiresAt)&&route.expiresAt>Date.now())),'route_unavailable');
  check(id(model)&&(['default','none','low','medium','high','xhigh','max'].includes(effort)||target==='codex'&&effort==='ultra')&&
    (target==='codex'||effort!=='none'),'invalid_model_or_effort');
  check(r?.verified===true,'verify_cloud_destination');
  const common=['verified','model','effort'];
  // Cloud creation and queueing do not promise to apply local CLI overrides.
  // Require independently verified settings for these remote destinations.
  if(target!=='agy'){
    check(r.model===model&&r.effort===effort,'remote_model_or_effort_unverified');
  }else{
    check(effort!=='default'&&model==='gemini-4-neon-'+effort&&(r.model===undefined||r.model===model)&&
      (r.effort===undefined||r.effort===effort),'require_neon_selection');
  }
  if(target==='codex'){
    check(allowed(r,[...common,'environment','branch'])&&id(r.environment)&&branch(r.branch),'invalid_codex_destination');
  }else if(target==='claude'){
    check(allowed(r,[...common,'session'])&&id(r.session)&&/^(?:session_|cse_)[\w-]{12,}$/.test(r.session),
      'require_existing_claude_session');
  }else{
    check(allowed(r,[...common,'project','conversation'])&&id(r.project)&&id(r.conversation),
      'require_existing_agy_conversation');
  }
}
function validate(route){
  destination(route);
  check(route.target!=='agy','agy_remote_print_unsupported');
  return true;
}

// Adapted from the preview's server/route.mjs and server/cloud.mjs. Feed the
// approved prompt over stdin. No shell, login output, or provider diagnostics
// enter a receipt. Untrusted stdout is checked again by the target parser.
function execute(exe,args,env,cwd,input,timeout){
  return new Promise(resolve=>{
    const child=execFile(exe,args,{env,cwd,windowsHide:true,timeout,maxBuffer:1024*1024},
      (error,out,err)=>{
        try{relay.checkProxyEcho(out,env);relay.checkProxyEcho(err,env)}
        catch{return resolve({ok:false,out:'',err:''})}
        resolve({ok:!error,code:error?.code,out,err});
      });
    child.stdin?.on('error',()=>{});
    child.stdin?.end(input);
  });
}
async function client(route,exec,run){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'pi-cloud-'));
  try{
    const {target,model,effort}=route;
    const {exe,env}=relay.command({target,model,effort,mode:'raw',prompt:'',disposable:true},cwd);
    const call=(args,input,timeout=12000)=>exec(exe,args,env,cwd,input,timeout);
    if(target==='codex'){
      const r=await call(['login','status']);
      check(r.ok===true&&[r.out,r.err].some(s=>s?.trim()==='Logged in using ChatGPT'),'login_unconfirmed');
    }else{
      const r=await call(['auth','status','--json']);
      const a=r.ok===true&&parseStrictJson(r.out);
      check(a?.loggedIn===true&&a.authMethod==='claude.ai'&&a.apiProvider==='firstParty'&&
        ['pro','max'].includes(a.subscriptionType),'login_unconfirmed');
    }
    return await run(call);
  }finally{
    // Never recurse into files left by a provider.
    try{fs.rmdirSync(cwd)}catch{}
  }
}
function claudeQueued(out,session){
  const a=parseStrictJson(out);
  const ids=[a?.session_id,a?.sessionId,a?.id].filter(x=>x!==undefined);
  const urls=[a?.url,a?.session_url,a?.sessionUrl].filter(x=>x!==undefined);
  return a?.ok===true&&!a.error&&!a.is_error&&ids.length+urls.length>0&&ids.every(x=>x===session)&&
    urls.every(s=>{
      if(typeof s!=='string')return false;
      const u=new URL(s);
      return u.origin==='https://claude.ai'&&!u.username&&!u.password&&
        ['/code/'+session,'/epitaxy/'+session].includes(u.pathname.replace(/\/$/,''));
    });
}
async function send(route,request,exec=execute){
  try{validate(route)}catch(e){return blocked(e.message)}
  const {id:localId,prompt,permit,preflight}=request||{};
  if(!id(localId)||typeof prompt!=='string'||!prompt.trim()||prompt.length>12000||
      /^[-/]/.test(prompt.trim())||prompt.includes('\0')||typeof permit!=='function')return blocked('invalid_send_request');
  const {target,model,effort}=route,r={...route.remote},bound=identity(route);
  const args=target==='codex'?
    ['cloud','exec','--env',r.environment,'--branch',r.branch,'--attempts','1','-c','model='+JSON.stringify(model),
      ...flags(route),'--','-']:
    ['-p','--cloud',r.session,'--model',model,...flags(route),'--output-format','json'];
  let attempted=false;
  try{
    if(preflight!==undefined&&preflight()!==true)return blocked('not_permitted');
    validate(route);
    if(identity(route)!==bound)return blocked('destination_changed');
    return await client(route,exec,async call=>{
      validate(route);
      if(identity(route)!==bound)return blocked('destination_changed');
      // This is a synchronous single-use ticket, never a preflight check.
      if(permit()!==true)return blocked('not_permitted');
      attempted=true;
      const result=await call(args,prompt,target==='codex'?90000:45000);
      if(result.ok!==true)return unknown();
      if(target==='claude'){
        if(!claudeQueued(result.out,r.session))return unknown();
        return {state:'waiting',remoteId:r.session,reason:'claude_queued'};
      }
      const match=/^https:\/\/chatgpt\.com\/codex\/tasks\/(task_[\w-]+)$/.exec(result.out.trim());
      if(!match||!codexId(match[1]))return unknown();
      return {state:'waiting',remoteId:match[1],reason:'codex_queued'};
    });
  }catch{return attempted?unknown():blocked('subscription_or_preflight_unconfirmed')}
}

async function inspect(route,remoteId,exec=execute){
  try{
    destination(route);
    if(route.target!=='codex'){
      if(remoteId!==(route.remote.session||route.remote.conversation))return unknown();
      return {state:'waiting',remoteId,reason:'manual_observation_required'};
    }
    if(!codexId(remoteId))return unknown();
    const bound=identity(route);
    return await client(route,exec,async call=>{
      destination(route);
      if(identity(route)!==bound)return unknown();
      const result=await call(['cloud','status',remoteId]);
      const observed=/^\[(PENDING|READY|APPLIED|ERROR)\](?: |$)/.exec(result.out.split(/\r?\n/,1)[0])?.[1];
      // codex-cli 0.172.0 exits 1 for every non-READY status.
      if(!observed||(observed==='READY'?result.ok!==true:result.ok!==false||result.code!==1))return unknown();
      const row={state:'waiting',remoteId,observed,reason:'codex_'+observed.toLowerCase()};
      if(observed!=='READY')return row;
      try{
        destination(route);
        if(identity(route)!==bound)return unknown();
        const diff=await call(['cloud','diff',remoteId,'--attempt','1']);
        if(diff.ok===true&&typeof diff.out==='string'&&diff.out.trim()){
          return {...row,reason:'codex_diff_only',diff:{bytes:Buffer.byteLength(diff.out),sha256:hash(diff.out)}};
        }
      }catch{}
      return {...row,reason:'codex_ready_no_verified_diff'};
    });
  }catch{return unknown()}
}

// Remote Agents currently exclude --print and may fall back to a default
// project. Never automate that combination. The operator checks both IDs in
// the native UI before sending anything and returns only the approved answer.
function agyHandoff(route){
  destination(route);
  check(route.target==='agy','require_agy');
  const {project,conversation}=route.remote;
  return ['--remote-agent','--project',project,'--conversation',conversation,'--model',route.model,
    '--mode','plan','--settings',JSON.stringify({modelProvider:'',useG1Credits:false})];
}
const counts=new Set(['input_tokens','output_tokens','total_tokens','cached_input_tokens','reasoning_tokens',
  'thinking_tokens','cache_read_tokens','cache_write_tokens','inputTokens','outputTokens','totalTokens',
  'reasoningTokens','cacheReadInputTokens','cacheCreationInputTokens',
  'reasoning_output_tokens','cache_read_input_tokens','cache_creation_input_tokens','prompt_tokens','completion_tokens',
  'promptTokenCount','candidatesTokenCount','thoughtsTokenCount','cachedContentTokenCount','totalTokenCount']);
function agyReceipt(route,raw,{confirmed=false,id:localId,frozen}={}){
  // A local inbound receipt never needs an outbound billing or online gate.
  // Existing callers without a ledger snapshot still need a valid destination.
  if(!frozen)agyHandoff(route);
  const {projectHash,conversation,model,effort}=frozen||{projectHash:hash(route.remote.project),
    conversation:route.remote.conversation,model:route.model,effort:route.effort};
  check(confirmed===true&&id(localId)&&typeof raw==='string'&&Buffer.byteLength(raw)<=1024*1024,
    'verified_manual_receipt_required');
  const a=parseStrictJson(raw);
  check(a&&allowed(a,['localId','project','conversation_id','status','response','model','effort','usage'])&&
    a.localId===localId&&id(a.project)&&hash(a.project)===projectHash&&id(conversation)&&a.conversation_id===conversation&&
    a.status==='SUCCESS'&&typeof a.response==='string'&&a.response.trim()&&
    (a.model===undefined||a.model===model)&&(a.effort===undefined||a.effort===effort),'invalid_manual_receipt');
  const tokens=Object.fromEntries(Object.entries(a.usage||{}).filter(([k,v])=>counts.has(k)&&Number.isSafeInteger(v)&&v>=0));
  return {state:'returned',remoteId:a.conversation_id,output:a.response,tokens,reportedModel:a.model,receiptSource:'manual'};
}
module.exports={validate,send,inspect,agyHandoff,agyReceipt};
