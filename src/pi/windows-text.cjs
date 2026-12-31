'use strict';
// Compatibility only for explicitly named Windows local review seats.
// No provider discovery, commands, approval or credentials via route JSON.
// The private mapping and the old project config are separate inputs.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {check,hash}=require('../store.cjs');
const {parseStrictJson}=require('../strict-json.cjs');
const {absolute,external,proposed,windowsRoute,programKind,preset}=require('./clients.cjs');
const {environment,run,safeOutput}=require('./cli-adapter.cjs');
const {flags,matches,Mismatch}=require('../selection.cjs');
const codex=require('../codex.cjs');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const name=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(x);
const shape=(obj,keys)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).every(k=>keys.includes(k)),'invalid Windows fields');
const text=bytes=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);
const proofOf=obj=>hash(JSON.stringify(obj));
const kind='summon-windows-text-v1';
const untrusted='windows_review_unavailable_or_changed';

function read(file,type){
  check(absolute(file),'absolute Windows path required');
  const st=type?external(file,type):fs.lstatSync(file);
  check(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&st.size<=65536&&
    fs.realpathSync.native(file).toLowerCase()===file.toLowerCase(),'invalid Windows file');
  const bytes=fs.readFileSync(file);
  return {value:parseStrictJson(text(bytes)),digest:hash(bytes)};
}
function parameters(r){
  return r.target==='codex'?codex.readOnlyArgs(r):
    ['--print','--model',r.model,...flags(r),'--output-format','json','--restricted',
      '--strict-mcp-config','--max-turns','1','--tools','','--disable-slash-commands','--setting-sources','','--no-session-persistence'];
}
function inspect(env=process.env){
  check(process.platform==='win32','Windows required');
  const file=env.SUMMON_PI_WINDOWS,config=env.SUMMON_PI_CONFIG;
  const {value:raw,digest:configHash}=read(config);
  const {value:input,digest:mappingHash}=read(file,'manifest');
  const root=env.SUMMON_PROJECT_ROOT;
  if(root)check(absolute(root)&&fs.statSync(root).isDirectory()&&
    fs.realpathSync.native(root).toLowerCase()===root.toLowerCase(),'invalid Windows project path');
  shape(input,['version','project','clients']);
  const {project,clients}=input;
  check(input.version===1&&name(project)&&project===raw.project&&!raw.demo&&Array.isArray(raw.routes)&&
    Array.isArray(clients)&&[1,2].includes(clients.length),'invalid Windows project');
  const seats=new Set(),homes=new Set();
  const programs=clients.map(c=>{
    shape(c,['route','position','target','home','profile','executable','script','accountSha256']);
    const {route,position,target,profile,home,executable,script,accountSha256}=c;
    const found=raw.routes.filter(r=>r.id===route),r=found[0];
    check(name(route)&&found.length===1&&['codex','claude'].includes(target)&&target===r.target&&
      ['review','review.b'].includes(position)&&!seats.has(position)&&
      r.location==='local'&&!r.remote&&!r.cli&&!r.manual&&!r.globalSwitch&&
      name(r.model)&&name(r.effort)&&r.authorized===true&&r.online===true&&!r.disabled&&
      r.readOnlyVerified===true&&r.billing==='subscription'&&Array.isArray(r.tools)&&
      r.tools.length===1&&r.tools[0]==='text'&&(!r.profile||r.profile===profile),'invalid Windows review route');
    check(absolute(home)&&!homes.has(home.toLowerCase())&&sha(accountSha256)&&
      (script===undefined||typeof script==='string'&&/\.cjs$/i.test(script)),'invalid Windows profile');
    if(root)for(const item of [file,home,executable,script].filter(Boolean))
      check(!require('./desktop-project.cjs').within(root,item),'keep clients outside the project');
    seats.add(position);homes.add(home.toLowerCase());
    const kind=programKind(executable,script);
    check(!kind||kind===target,'Windows program and approved client differ');
    const args=preset(kind,r.model,r.effort);
    return {id:'win-'+target,profile,home,executable,script,protocol:'text',roles:['review'],
      variants:[{id:'fixed',model:r.model,effort:r.effort,tier:1,...(args?{args}:{})}]};
  });
  const native=proposed(file,{version:1,project,clients:programs});
  // This mapping verifies its own exact argument vector, including the
  // account check. Keep the interpreter prefix only, never two presets.
  for(const [i,entry] of native.entries.entries()){
    const count=programs[i].variants[0].args?.length;
    if(count)entry.exec.args=entry.exec.args.slice(0,-count);
  }
  const view=clients.map((c,i)=>{
    const {executable,script}=c,r=native.entries[i].route;
    return {...c,model:r.model,effort:r.effort,exeSha256:native.digests.get(executable),
      scriptSha256:native.digests.get(script),check:c.target==='codex'?['app-server','account/read']:['auth','status','--json'],
      args:parameters({...r,target:c.target})};
  });
  const proof=proofOf([kind,config,configHash,root,mappingHash,native.proof,view]);
  return {file,raw,entries:native.entries,review:{project,root,config,configHash,mappingHash,view,proof}};
}
function approval(file){
  const {value:a}=read(file+'.trusted','approval');
  shape(a,['kind','proof','stamp']);
  check(a.kind===kind&&sha(a.proof)&&typeof a.stamp==='string'&&/^[a-f0-9-]{36}$/.test(a.stamp),untrusted);
  return a;
}
// Only invoked by the standalone operator tool. Never replace an older
// approval. Revoking works even if the config, binary or mapping disappeared.
function trust(proof,env=process.env){
  const {file,review}=inspect(env);
  check(review.proof===proof,'review the current Windows digest first');
  fs.writeFileSync(file+'.trusted',JSON.stringify({kind,proof,stamp:randomUUID()}),{flag:'wx',mode:0o600});
}
function revoke(env=process.env){
  const file=env.SUMMON_PI_WINDOWS;
  check(process.platform==='win32'&&absolute(file),'Windows required');
  approval(file);
  fs.unlinkSync(file+'.trusted');
}

function catalog(env=process.env,expected){
  try{
    const {file,raw,entries,review}=inspect(env),a=approval(file);
    check(a.proof===review.proof&&(!expected||JSON.stringify(expected)===JSON.stringify(raw)),untrusted);
    const result=new Map();
    for(const [i,c] of review.view.entries()){
      const {target,position,accountSha256,profile}=c,{exec}=entries[i];
      const cli={protocol:'windows-text',roles:['review'],identity:proofOf([target,accountSha256]),profile,
        label:'Windows '+target,position,seal:proofOf([a,c.route])};
      result.set(c.route,{cli,project:review.project,program:exec,details:c});
    }
    return result;
  }catch{throw Error(untrusted)}
}
function verify(project,r,env=process.env){
  const entry=catalog(env).get(r.id);
  check(entry?.project===project&&windowsRoute(r)&&entry.cli.seal===r.cli.seal&&
    entry.details.target===r.target&&entry.details.model===r.model&&entry.details.effort===r.effort&&
    entry.cli.position===r.cli.position&&entry.cli.profile===r.cli.profile&&entry.cli.identity===r.cli.identity&&
    env.SUMMON_PI_ENABLE?.split(',').includes(r.id)&&env.SUMMON_PI_SUBSCRIPTION==='no-overage'&&
    (r.target!=='claude'||r.creditsOff===true&&env.SUMMON_PI_CLAUDE==='credits-and-recharge-off')&&
    !r.remote&&r.readOnlyVerified===true&&r.authorized===true&&r.noExtraCost===true&&r.billing==='subscription',untrusted);
  return entry;
}

function fingerprint(email){
  check(typeof email==='string'&&/^[^@\s\x00-\x1f]{1,128}@[^@\s\x00-\x1f]{1,128}$/u.test(email),'invalid Windows account');
  return hash(email.toLowerCase());
}
function isolated({home},r){
  const env=environment(home,r.cli.profile);
  return Object.assign(env,r.target==='codex'?{CODEX_HOME:home,CODEX_DISABLE_UPDATE_CHECK:'1'}:
    {CLAUDE_CONFIG_DIR:home,CLAUDE_CODE_SAFE_MODE:'1',CLAUDE_CODE_MAX_RETRIES:'0',DISABLE_EXTRA_USAGE_COMMAND:'1',
      CLAUDE_CODE_DISABLE_AUTO_MEMORY:'1',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1'});
}
// Read account metadata only from the approved client. A directory identity
// alone cannot detect logout or another account signing into the same home.
async function account({program:p,details:d},r,signal){
  if(r.target==='claude'){
    const a=await run({...p,args:[...p.args,...d.check],timeoutMs:15000},isolated(p,r),'',signal,
      ()=>true,bytes=>parseStrictJson(text(bytes)));
    return a?.loggedIn===true&&a.authMethod==='claude.ai'&&a.apiProvider==='firstParty'&&
      ['pro','max'].includes(a.subscriptionType)&&fingerprint(a.email)===d.accountSha256&&a.email;
  }
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'summon-account-'));
  let pipe;
  const abort=()=>pipe?.close();
  try{
    const route={cli:{protocol:'codex-stdio',profile:d.profile}};
    pipe=require('./session-io.cjs').rpc({root,route,program:{...p,sessionRoot:p.home}},['app-server']);
    signal.addEventListener('abort',abort,{once:true});
    await pipe.call('initialize',{clientInfo:{name:'summon_windows_check',version:'1'}});
    pipe.notify('initialized');
    const {account:a}=await pipe.call('account/read',{refreshToken:false});
    return a?.type==='chatgpt'&&['plus','pro','team','business','enterprise','edu'].includes(a.planType)&&
      fingerprint(a.email)===d.accountSha256&&a.email;
  }finally{
    signal.removeEventListener('abort',abort);pipe?.close();
    try{fs.rmdirSync(root)}catch{}
  }
}
function decode(bytes,r,privateValues){
  const body=text(bytes);
  let result;
  if(r.target==='codex'){
    const events=body.trim().split(/\r?\n/).map(line=>parseStrictJson(line));
    result=codex.decode({},events);
    check(result.state==='returned');
    const done=events.find(e=>e.type==='turn.completed');
    check(done.profile===undefined||done.profile===r.cli.profile);
  }else{
    const a=parseStrictJson(body);
    check(a?.type==='result'&&a.subtype==='success'&&!a.is_error&&(a.num_turns===undefined||a.num_turns===1)&&
      (a.profile===undefined||a.profile===r.cli.profile));
    const models=Object.keys(a.modelUsage||{});
    check(models.length<=1&&(!a.model||!models.length||a.model===models[0]));
    result={state:'returned',output:a.result,provider:{model:a.model??models[0]??null,effort:a.effort??null},
      tokens:Object.fromEntries(Object.entries(a.usage||{}).filter(([k,v])=>/token/i.test(k)&&Number.isSafeInteger(v)&&v>=0))};
  }
  const {output,provider}=result;
  const bodyText=safeOutput(output).toLowerCase().replaceAll('\\','/');
  check(!privateValues.some(x=>x&&bodyText.includes(x.toLowerCase().replaceAll('\\','/'))));
  if(!matches(r,provider)){
    const actual=JSON.stringify(provider).toLowerCase().replaceAll('\\','/');
    check(!privateValues.some(x=>x&&actual.includes(x.toLowerCase().replaceAll('\\','/'))));
    throw new Mismatch(provider);
  }
  const tokens=Object.fromEntries(Object.entries(result.tokens).filter(([k,n])=>
    /^(?:input|output|total|reasoning|reasoning_output|cached_input|cache_read_input|cache_creation_input)_tokens$/.test(k)&&
    Number.isSafeInteger(n)&&n>=0));
  return {state:'returned',output,provider,tokens};
}
async function send(project,r,{signal,permit,prompt,preflight,effort,native}){
  if(native)return {state:'blocked',reason:'native_scope_unavailable'};
  if(effort!==undefined&&effort!==r.effort)return {state:'blocked',reason:untrusted};
  if(signal.aborted||!preflight())return {state:'blocked',reason:'not_permitted'};
  let entry;
  try{entry=verify(project,r)}catch{return {state:'blocked',reason:untrusted}}
  const login=await account(entry,r,signal).catch(()=>false);
  if(!login)return {state:'blocked',reason:'windows_account_unverified'};
  // Auth may have waited for another process. Check all digests, the approval
  // epoch and the live permit again before any part of the prompt can leave.
  try{entry=verify(project,r)}catch{return {state:'blocked',reason:untrusted}}
  const {program:p,details:d}=entry;
  // A free discussion asks the approved program for another level of the same
  // model. The program, account and approval verified above are unchanged.
  const asked=effort?{...r,effort}:r;
  return run({...p,args:[...p.args,...(effort?parameters(asked):d.args)]},isolated(p,r),prompt,signal,permit,
    bytes=>decode(bytes,asked,[login,d.accountSha256,d.executable,d.home,d.script]));
}
module.exports={isolated,inspect,trust,revoke,catalog,verify,fingerprint,send};
