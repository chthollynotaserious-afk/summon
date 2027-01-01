#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {execFile} = require('node:child_process');
const {nativeRoot,evidence,nativeVersion}=require('./selection.cjs');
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
  if (process.platform==='win32'){
    // Worker threads have a case-sensitive copy of the Windows environment.
    // A launcher may have normalized the key to SYSTEMROOT.
    const root=process.env.SystemRoot||process.env.SYSTEMROOT||process.env.windir||process.env.WINDIR;
    if(!root||!path.isAbsolute(root))throw Error('Windows system directory unavailable');
    env.Path=[path.join(root,'System32'),root].join(';');
  }else env.PATH = process.env.PATH;
  return env;
}
function executable(target,cfg){
  return expand(cfg?.executable || (process.platform==='win32'
    ? path.join(home,'.local','bin',target+'.exe') : target));
}
async function clientInventory(project,route){
  const target=route.target;
  try{
    if(!['codex','claude'].includes(target)||route.location!=='local'||!route.online||!route.authorized)throw Error();
    let env=systemEnv(),exe,args=[];
    if(route.windowsText){
      const win=require('./pi/windows-text.cjs');
      const {program}=win.verify(project,route);
      env=win.isolated(program,route);exe=program.executable;args=[...program.args];
    }else{
      if(!route.pinnedReview||project!=='summon-desktop-opt-in'||!require('./pi/windows-pin.cjs').approved(target))throw Error();
      if(target==='claude'){
        const cfg=configured||fs.existsSync(config)?read(config).claude:{};
        exe=executable(target,cfg);env.CLAUDE_CONFIG_DIR=expand(cfg?.config_dir||path.join(home,'.claude'));
      }else{
        exe=require('./paths.cjs').locate('codex_cli');
        if(process.env.CODEX_HOME)env.CODEX_HOME=process.env.CODEX_HOME;
      }
    }
    if(!path.isAbsolute(exe))throw Error();
    Object.assign(env,{DISABLE_AUTOUPDATER:'1',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',CODEX_DISABLE_UPDATE_CHECK:'1'});
    args.push(target==='claude'?'plugin':'mcp','list','--json');
    const stdout=await new Promise((resolve,reject)=>{
      const child=execFile(exe,args,{env,cwd:os.tmpdir(),timeout:8000,maxBuffer:524288,windowsHide:true},
        (err,out)=>err?reject(Error()):resolve(out));
      child.stdin?.on('error',()=>{});child.stdin?.end();
    });
    checkProxyEcho(stdout);
    const rows=JSON.parse(stdout);
    if(!Array.isArray(rows))throw Error();
    const names=rows.slice(0,40).map(x=>{
      const label=target==='claude'?x.id??x.name:x.name;
      if(typeof label!=='string'||!/^[\w.-]{1,56}(?:@[\w.-]{1,48})?$/.test(label)||
          /token|password|secret|^sk-|^ghp_|[\w-]{32,}/i.test(label))return '名称已隐藏';
      return label+'（'+(x.enabled===true?'启用':x.enabled===false?'停用':'状态未知')+'）';
    });
    return (target==='claude'?'插件 · ':'MCP · ')+(names.join('、')||'无')+(rows.length>40?'…':'');
  }catch{return '客户端清单未知，未切换到其他账号或客户端。'}
}
async function agyInventory(enabled){
  const tools=require('./pi/agy-tools.cjs');
  try{
    const cfg=configured||fs.existsSync(config)?read(config).agy:{};
    const exe=executable('agy',cfg),env={...systemEnv(),AGY_CLI_DISABLE_AUTO_UPDATE:'true'};
    if(!path.isAbsolute(exe)&&exe!=='agy')throw Error();
    const query=args=>new Promise(resolve=>{
      const child=execFile(exe,args,{env,cwd:home,windowsHide:true,timeout:5000,maxBuffer:262144},
        (err,out)=>resolve(err?null:out));
      child.stdin?.on('error',()=>{});child.stdin?.end();
    });
    const [mcp,plugins]=await Promise.all([query(['mcp','list']),query(['plugin','list','--json'])]);
    return tools.report(mcp,plugins,enabled);
  }catch{return tools.report(null,null,enabled)}
}
const claudeTools=n=>['Read','Glob','Grep',...(n.mode==='execute'?['Edit','Write']:[])];
function claudeWorkspaceArgs(q){
  nativeRoot(q.native);
  const tools=claudeTools(q.native);
  return ['--print','--model',q.model,...require('./selection.cjs').flags({...q,target:'claude'}),
    '--output-format','stream-json','--verbose','--restricted',
    '--settings',JSON.stringify({permissions:{blockReadsOutsideWorkingDirectories:true,blockWritesOutsideWorkingDirectories:true}}),
    '--strict-mcp-config','--tools',tools.join(','),'--permission-mode','dontAsk','--permission-prompts','none',
    ...(q.native.mode==='execute'?['--allowedTools','Edit(./**)','Write(./**)']:[]),
    '--disable-slash-commands','--setting-sources','','--no-session-persistence'];
}
function nativeEvents(q,events){
  const claude=q.target==='claude';
  const names=claude?claudeTools(q.native):['read_file','view_file','list_dir','list_directory','find_by_name',
    'grep_search','search_file_content','view_file_outline','view_code_item',
    ...(q.native.mode==='execute'?['write_file','write_to_file','replace_file_content','multi_replace_file_content']:[])];
  const proof=evidence(q.native,names),calls=new Map();
  for(const event of events){
    if(claude){
      const content=event.message?.content;
      if(!Array.isArray(content))continue;
      for(const part of content){
        if(event.type==='assistant'&&part.type==='tool_use'){
          if(!part.id||calls.has(part.id))throw Error('invalid_tool_id');
          calls.set(part.id,part.name);proof.record(part.name);
        }
        if(event.type==='user'&&part.type==='tool_result'){
          const name=calls.get(part.tool_use_id);
          if(name){
            proof.record(name,part.is_error===true?false:part.is_error===false||part.content!=null?true:null);
            calls.delete(part.tool_use_id);
          }
        }
      }
    }else{
      const step=event.step_update||event.step||event.tool_call||event.tool_result;
      const name=step?.tool_name||step?.name;
      if(!name||!step.tool_name&&!['tool_call','tool_result'].includes(event.event))continue;
      const status=String(step.status||'').toUpperCase();
      const failed=step.is_error||step.error||['FAILED','ERROR','DENIED'].includes(status);
      const ok=['DONE','COMPLETED','SUCCESS'].includes(status)||event.event==='tool_result'&&step.is_error===false;
      proof.record(name,failed?false:ok?true:null);
    }
  }
  return proof.report();
}
function command(q,cwd,prior,plugins=false) {
  if(q.native){
    if(!q.disposable||q.share||q.mode!=='raw'||plugins||q.nativeSearch||prior||q.retain)
      throw Error('invalid native scope');
    nativeRoot(q.native);
  }
  if(q.nativeSearch&&(!q.disposable||plugins||prior||q.retain||q.share||q.mode!=='raw'||!['claude','codex'].includes(q.target)))
    throw Error('invalid search scope');
  if(plugins&&(!q.disposable||prior||q.retain||q.share||q.mode!=='raw'))throw Error('Lead requires a disposable turn');
  const env=cliEnv();
  if(plugins&&process.platform==='win32')env.Path=process.env.Path;
  if(q.target==='codex')return require('./codex.cjs').command(q,env,plugins);
  const c = q.target==='claude';
  const cfg = configured||fs.existsSync(config) ? read(config)[q.target] : {};
  const exe = executable(q.target,cfg);
  const selection = ['--model',q.model,...require('./selection.cjs').flags(q)];
  if (c) {
    // Reuse only the launcher's existing subscription profile for file jobs.
    // No directory may be supplied by the member, prompt or downloaded data.
    const profile=process.env.SUMMON_COMPUTE_GRANT&&process.env.CLAUDE_CONFIG_DIR;
    Object.assign(env,{CLAUDE_CONFIG_DIR:expand(cfg?.config_dir || (profile&&path.isAbsolute(profile)?profile:path.join(home,'.claude'))),
      CLAUDE_CODE_SAFE_MODE:'1',CLAUDE_CODE_MAX_RETRIES:'0',DISABLE_EXTRA_USAGE_COMMAND:'1'});
    const session = prior ? ['--resume',prior] : q.retain ? ['--session-id',randomUUID()] : ['--no-session-persistence'];
    if(q.native){
      // Keep the built-in permission checks. Only workspace file edits
      // may be pre-authorized. A path outside cwd would require a prompt.
      return {exe,env,args:claudeWorkspaceArgs(q),input:prompt(q)};
    }
    if(plugins){
      delete env.CLAUDE_CODE_SAFE_MODE;
      return {exe,env,args:['--print',...selection,'--output-format','json',...session],input:prompt(q)};
    }
    return {exe,env,args:['--print',...selection,'--output-format',...(q.nativeSearch?['stream-json','--verbose']:['json']),'--restricted',
      '--strict-mcp-config','--tools',...(q.nativeSearch===true?['WebSearch','--allowedTools','WebSearch','--permission-mode','dontAsk']:['']),'--disable-slash-commands',...session],input:prompt(q)};
  }
  const settings = cwd+'.json';
  const edit=q.native?.mode==='execute';
  const deny=q.native?['command(*)','mcp(*)','read_url(*)','execute_url(*)','download_url(*)',
    ...(edit?[]:['write_file(*)'])]:[];
  fs.writeFileSync(settings,JSON.stringify({modelProvider:'',useG1Credits:false,...(plugins?{}:{toolPermission:'strict',
    allowNonWorkspaceAccess:false,permissions:{allow:[],deny,ask:[]}})}),{flag:'wx',mode:0o600});
  return {exe,env,settings,args:['--settings',settings,...selection,...(prior?['--conversation',prior]:[]),
    ...(plugins?[]:['--mode',edit?'accept-edits':'plan','--disable-slash-commands']),'--input-format','stream-json','--output-format','stream-json','--print-timeout','240s'],
    input:JSON.stringify({event:'user',message:{content:prompt(q)}})+'\n'};
}

function decode(q,stdout,key,prior,plugins) {
  const c = q.target==='claude';
  const events = c && !q.share && !q.nativeSearch && !q.native ? [JSON.parse(stdout)] : stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s));
  if(q.target==='codex')return require('./codex.cjs').decode(q,events,plugins);
  const end = c && (q.share||q.nativeSearch||q.native) ? events.findLast(e=>e.type==='result') : c ? events[0] : events.findLast(e=>e.event==='result')?.result;
  const text = c ? end?.result : end?.response;
  if (typeof text!=='string' || (c ? end.is_error || end.subtype!=='success' : end.status!=='SUCCESS'))
    return {state:'failed',error:'no_valid_provider_reply'};
  if(!receipt(text).output.trim())return {state:'failed',error:'empty_body'};
  const models = Object.keys(end.modelUsage||{});
  const result = {state:'returned',...receipt(text),...(q.native?nativeEvents(q,events):{}),
    provider:{model:end.model ?? (models.length===1 ? models[0] : null),effort:end.effort ?? null},
    tokens:Object.fromEntries(Object.entries(end.usage||{}).filter(([k,v])=>/token/i.test(k)&&Number.isSafeInteger(v)))};
  if(c&&q.nativeSearch){
    const ids=new Set();
    let paired=false;
    for(const event of events){
      if(!Array.isArray(event.message?.content))continue;
      for(const part of event.message.content){
        if(event.type==='assistant'&&part.type==='tool_use'&&part.name==='WebSearch'&&typeof part.id==='string'&&part.id)ids.add(part.id);
        if(event.type==='user'&&part.type==='tool_result'&&ids.has(part.tool_use_id)&&!part.is_error){
          const values=typeof part.content==='string'?[part.content]:Array.isArray(part.content)?part.content.map(v=>v.text):[];
          paired||=values.some(v=>typeof v==='string'&&/https?:\/\/[^\s"<>]+/i.test(v));
        }
      }
    }
    const requested=ids.size||end.usage?.server_tool_use?.web_search_requests>0;
    const proof=events.some(e=>e.type==='assistant'&&Array.isArray(e.message?.content)&&
      e.message.content.some(x=>x.type==='web_search_tool_result'&&Array.isArray(x.content)&&x.content.some(y=>y.type==='web_search_result')));
    result.searchEvidence=proof||paired?'completed':requested?'event':'absent';
  }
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
async function relay(q,signal,plugins=false,notify) {
  const monitor=q.target==='agy'&&typeof notify==='function'?require('./pi/agy-tools.cjs'):null;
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
    if(q.native&&!await nativeVersion(q.target,cmd.exe,cmd.env,cwd))
      return {state:'blocked',error:'native_scope_unavailable',local:'not_started',requested};
    if(q.target==='codex'&&!await require('./codex.cjs').subscription(cmd,cwd))
      return {state:'blocked',error:'chatgpt_login_unconfirmed',local:'not_started',requested};
    if(q.share)require('./media.cjs').prepare(q,cwd,cmd,staged);
    signal?.throwIfAborted();
    const working=q.native?nativeRoot(q.native):cwd;
    let raw;
    const answer=await new Promise(resolve=>{
      const child = execFile(cmd.exe,cmd.args,{cwd:working,env:cmd.env,windowsHide:true,...(q.share||monitor||q.disposable?{timeout:q.native?.mode==='execute'?870000:300000}:{}),maxBuffer:16*1024*1024},
        (error,stdout,stderr)=>{
          if(q.disposable)raw=stdout;
          if (signal?.aborted) {
            const closed=child.exitCode!=null||child.signalCode!=null;
            return resolve({state:closed?'stopped':'unknown',requested,local:closed?'cli_closed':'unconfirmed',remote:'unknown'});
          }
          if(error&&monitor){
            let end;
            for(const line of (stdout||'').trim().split(/\r?\n/).reverse()){
              try{const e=JSON.parse(line);if(e.event==='result'){end=e.result;break}}catch{}
            }
            return resolve({state:'unknown',requested,error:monitor.diagnose(error,stderr,end)});
          }
          if(error&&q.disposable&&['codex','claude'].includes(q.target)){
            const code=require('./pi/agy-tools.cjs').diagnose(error,stderr);
            return resolve({state:'unknown',requested,error:code.replace(/^agy_/,'client_')});
          }
          if (error) return resolve({state:'unknown',requested,error:stderr?.trim()==='unsupported'?'unsupported':'cli_failed',code:error.code});
          try { checkProxyEcho(stdout,cmd.env);const decoded=decode(q,stdout,key,prior?.session,plugins);
            if(monitor&&decoded.state!=='returned'){
              const end=stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s)).findLast(e=>e.event==='result')?.result;
              decoded.error=end?.status==='SUCCESS'?'agy_empty':monitor.diagnose(null,stderr,end);
            }
            resolve({requested,...decoded}); }
          catch { resolve({state:'unknown',requested,error:'invalid_receipt'}); }
        });
      if(monitor)monitor.observe(child,notify);
      signal?.addEventListener('abort',()=>child.kill(),{once:true});
      child.stdin.on('error',()=>{}); // A CLI rejecting flags can close stdin before the write.
      child.stdin.end(cmd.input);
    });
    if(!q.disposable)return answer;
    const localSession=q.target==='agy'?await cleanSession(cmd,working,raw):'no_persistence_requested';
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
module.exports = {decode,claudeWorkspaceArgs,clientInventory,agyInventory,relay,shared,command,cleanSession,systemEnv,cliEnv,checkProxyEcho};
if (require.main===module) {
  const controller = new AbortController();
  process.on('SIGINT',()=>controller.abort());
  (async()=>{const q=read(0);if(q.share||q.files)throw Error('Use room run or once');return require('./room.cjs').runText(q,controller.signal)})().then(r=>{
    console.log(JSON.stringify(r));
    if (!['returned','duplicate','miss'].includes(r.state)) process.exitCode=1;
  }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
