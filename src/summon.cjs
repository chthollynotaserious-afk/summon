#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {execFile} = require('node:child_process');
const {prompt,receipt} = require('./wish.cjs');

const home = os.homedir();
const sessions = process.env.SUMMON_SESSIONS || path.join(home,'.summon','relay');
const configured = require('./paths.cjs').locate('local_config');
const config = configured || path.resolve(__dirname,'../config/local.json');
const read = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const expand = s => s.replace(/^~(?=[\\/])/,home);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

const proxyNames=['HTTP_PROXY','HTTPS_PROXY','NO_PROXY'];
// Only model subprocesses get these values. Never include them in dispatch data.
function cliEnv(){
  const env=systemEnv();
  for(const name of proxyNames){
    const value=process.env[name]??process.env[name.toLowerCase()];
    if(value)env[name]=value;
  }
  return env;
}
function checkProxyEcho(raw,env=process.env){
  const text=String(raw).replaceAll('\\/','/');
  for(const name of ['HTTP_PROXY','HTTPS_PROXY']){
    const value=env[name]??env[name.toLowerCase()];
    if(!value)continue;
    let proxy;
    try{proxy=new URL(value.includes('://')?value:'http://'+value)}catch{continue}
    if(!proxy.password)continue;
    let password=proxy.password;
    try{password=decodeURIComponent(password)}catch{}
    // Short secrets are meaningful only inside a credentialed proxy address.
    const address=proxy.username+':'+proxy.password+'@'+proxy.host;
    const decoded=proxy.username+':'+password+'@'+proxy.host;
    if(text.includes(value)||text.includes(address)||text.includes(decoded)||
       ([...password].length>=8&&(text.includes(password)||text.includes(proxy.password))))
      throw Error('invalid client output');
  }
}
function systemEnv() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    /^(SYSTEMROOT|WINDIR|SYSTEMDRIVE|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|COMSPEC|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|PROGRAMDATA|ALLUSERSPROFILE|PUBLIC|USERNAME|USER|HOME|SHELL|LANG|LC_ALL|LC_CTYPE|TERM|XDG_CONFIG_HOME|OS|PATHEXT)$/i.test(k)));
  if (process.platform==='win32') env.Path = [path.join(process.env.SystemRoot,'System32'),process.env.SystemRoot].join(';');
  else env.PATH = process.env.PATH;
  return env;
}
function command(q,cwd,prior,plugins=false) {
  if(plugins&&(!q.disposable||prior||q.retain||q.share||q.mode!=='raw'))throw Error('Lead requires a disposable turn');
  const env=cliEnv();
  if(plugins&&process.platform==='win32')env.Path=process.env.Path;
  if(q.target==='codex')return require('./codex.cjs').command(q,env,plugins);
  const c = q.target==='claude';
  const cfg = configured||fs.existsSync(config) ? read(config)[q.target] : {};
  const exe = expand(cfg?.executable || (process.platform==='win32'
    ? path.join(home,'.local','bin',q.target+'.exe') : q.target));
  const selection = ['--model',q.model,'--effort',q.effort];
  if (c) {
    Object.assign(env,{CLAUDE_CONFIG_DIR:expand(cfg?.config_dir || path.join(home,'.claude')),
      CLAUDE_CODE_SAFE_MODE:'1',CLAUDE_CODE_MAX_RETRIES:'0',DISABLE_EXTRA_USAGE_COMMAND:'1'});
    const session = prior ? ['--resume',prior] : q.retain ? ['--session-id',randomUUID()] : ['--no-session-persistence'];
    if(plugins){
      delete env.CLAUDE_CODE_SAFE_MODE;
      return {exe,env,args:['--print',...selection,'--output-format','json',...session],input:prompt(q)};
    }
    return {exe,env,args:['--print',...selection,'--output-format','json','--restricted',
      '--strict-mcp-config','--tools','','--disable-slash-commands',...session],input:prompt(q)};
  }
  const settings = cwd+'.json';
  fs.writeFileSync(settings,JSON.stringify({modelProvider:'',useG1Credits:false,...(plugins?{}:{toolPermission:'strict',
    allowNonWorkspaceAccess:false,permissions:{allow:[],deny:[],ask:[]}})}),{flag:'wx',mode:0o600});
  return {exe,env,settings,args:['--settings',settings,...selection,...(prior?['--conversation',prior]:[]),
    ...(plugins?[]:['--mode','plan','--disable-slash-commands']),'--input-format','stream-json','--output-format','stream-json','--print-timeout','240s'],
    input:JSON.stringify({event:'user',message:{content:prompt(q)}})+'\n'};
}

function decode(q,stdout,key,prior,plugins) {
  const c = q.target==='claude';
  const events = c && !q.share ? [JSON.parse(stdout)] : stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s));
  if(q.target==='codex')return require('./codex.cjs').decode(q,events,plugins);
  const end = c && q.share ? events.findLast(e=>e.type==='result') : c ? events[0] : events.findLast(e=>e.event==='result')?.result;
  const text = c ? end?.result : end?.response;
  if (typeof text!=='string' || (c ? end.is_error || end.subtype!=='success' : end.status!=='SUCCESS'))
    return {state:'failed',error:'no_valid_provider_reply'};
  if(!receipt(text).output.trim())return {state:'failed',error:'empty_body'};
  const models = Object.keys(end.modelUsage||{});
  const result = {state:'returned',...receipt(text),
    provider:{model:end.model ?? (models.length===1 ? models[0] : null),effort:end.effort ?? null},
    tokens:Object.fromEntries(Object.entries(end.usage||{}).filter(([k,v])=>/token/i.test(k)&&Number.isSafeInteger(v)))};
  if(q.share)result.evidence=require('./media.cjs').evidence(q,events);
  if (q.retain || prior) {
    const ids = new Set(events.flatMap(e=>[e,e.init,e.result].flatMap(v=>
      [v?.session_id,v?.conversation_id,v?.conversationId])).filter(Boolean));
    const [session] = ids;
    if (ids.size===1 && (!prior || prior===session) && typeof session==='string' && !session.startsWith('-')) {
      if (!prior) {
        fs.mkdirSync(sessions,{recursive:true,mode:0o700});
        fs.writeFileSync(path.join(sessions,key),JSON.stringify({target:q.target,session}),{flag:'wx',mode:0o600});
      }
      result.checkpoint = key;
    }
  }
  return result;
}

async function cleanSession(cmd,cwd,stdout){
  const ids=new Set();
  for(const line of (stdout||'').split(/\r?\n/)){
    let event;
    try{event=JSON.parse(line)}catch{continue}
    if(event.event!=='init'||typeof event.init?.cwd!=='string'||path.relative(cwd,event.init.cwd)!=='')continue;
    const id=event.conversation_id;
    if(id)ids.add(id);
  }
  const [id]=ids;
  if(ids.size!==1||typeof id!=='string'||!uuid.test(id))return 'unknown_id';
  return new Promise(resolve=>execFile(cmd.exe,['conversations','clean','--yes',id],
    {cwd,env:cmd.env,windowsHide:true,timeout:15000},err=>resolve(err?'failed':'clean_command_ok')));
}
async function relay(q,signal,plugins=false) {
  if(q.disposable&&(q.retain||q.checkpoint))throw Error('no resume');
  if (!['agy','claude','codex'].includes(q.target) || !['raw','creative','engineering'].includes(q.mode)
      || ![q.model,q.effort,q.prompt].every(v=>typeof v==='string' && v.trim())
      || [q.model,q.effort].some(v=>v.startsWith('-'))) throw Error('Supply target, model, effort, mode and prompt');
  if (q.authorized!==true || (q.target==='claude' && q.credits_off_confirmed!==true)) throw Error('Authorization required');
  const key = q.checkpoint ?? randomUUID();
  if (typeof key!=='string' || !uuid.test(key)) throw Error('Invalid checkpoint');
  const prior = q.checkpoint && read(path.join(sessions,key));
  if (prior && prior.target!==q.target) throw Error('Wrong session provider');
  const cwd = q.disposable ? require('./temporary.cjs').create() : path.join(os.tmpdir(),'summon-'+key);
  if(!q.disposable)fs.mkdirSync(cwd,{mode:0o700});
  let cmd;
  const staged=[];
  const requested = {model:q.model,effort:q.effort};
  try {
    cmd = command(q,cwd,prior?.session,plugins);
    if(q.target==='codex'&&!await require('./codex.cjs').subscription(cmd,cwd))
      return {state:'blocked',error:'chatgpt_login_unconfirmed',local:'not_started',requested};
    if(q.share)require('./media.cjs').prepare(q,cwd,cmd,staged);
    signal?.throwIfAborted();
    let raw;
    const answer=await new Promise(resolve=>{
      const child = execFile(cmd.exe,cmd.args,{cwd,env:cmd.env,windowsHide:true,...(q.share?{timeout:300000}:{}),maxBuffer:16*1024*1024},
        (error,stdout,stderr)=>{
          if(q.disposable)raw=stdout;
          if (signal?.aborted) {
            const closed=child.exitCode!=null||child.signalCode!=null;
            return resolve({state:closed?'stopped':'unknown',requested,local:closed?'cli_closed':'unconfirmed',remote:'unknown'});
          }
          if (error) return resolve({state:'unknown',requested,error:stderr?.trim()==='unsupported'?'unsupported':'cli_failed',code:error.code});
          try { checkProxyEcho(stdout,cmd.env);resolve({requested,...decode(q,stdout,key,prior?.session,plugins)}); }
          catch { resolve({state:'unknown',requested,error:'invalid_receipt'}); }
        });
      signal?.addEventListener('abort',()=>child.kill(),{once:true});
      child.stdin.on('error',()=>{}); // A CLI rejecting flags can close stdin before the write.
      child.stdin.end(cmd.input);
    });
    if(!q.disposable)return answer;
    const localSession=q.target==='agy'?await cleanSession(cmd,cwd,raw):'no_persistence_requested';
    return {...(answer.state==='returned'?answer:{state:answer.state,requested,local:answer.local,
      remote:answer.remote,error:answer.error}),localSession};
  } finally {
    if(q.disposable)require('./temporary.cjs').clean(cwd);
    else {
    for(const file of staged)fs.rmSync(file,{force:true});
    try{fs.rmdirSync(path.join(cwd,'.agents'))}catch{}
    if (cmd?.settings) fs.rmSync(cmd.settings,{force:true});
    try { fs.rmdirSync(cwd); } catch {} // Never remove files left by a provider.
    }
  }
}
async function shared({id,ticket,room,revision},signal,background=false){
  const token={id,ticket,room,revision};
  const db=require('./room.cjs');
  const {request,files,ops}=db.claim(token,background);
  let result;
  try{
    result=await require('./work.cjs').watch(signal,()=>db.roomActive(token,background),
      childSignal=>relay({...request,share:{files,ops,token:background?{...token,background:true}:token}},childSignal));
    if(result.state!=='returned')result={state:result.state,local:result.local,remote:result.remote,localSession:result.localSession,
      error:['empty_body','chatgpt_login_unconfirmed'].includes(result.error)?result.error:'no_verified_reply'};
  }catch{result={state:'unknown',error:'launch_or_cleanup_failed'}}
  return db.finish(token,result,background);
}
module.exports = {relay,shared,command,cleanSession,systemEnv,cliEnv,checkProxyEcho};
if (require.main===module) {
  const controller = new AbortController();
  process.on('SIGINT',()=>controller.abort());
  (async()=>{const q=read(0);if(q.share||q.files)throw Error('Use room run or once');return require('./room.cjs').runText(q,controller.signal)})().then(r=>{
    console.log(JSON.stringify(r));
    if (!['returned','duplicate','miss'].includes(r.state)) process.exitCode=1;
  }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
