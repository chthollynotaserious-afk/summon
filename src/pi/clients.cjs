'use strict';
// The launcher owns the trust root. Neither a project route, chat command nor
// a provider reply can supply a path, interpreter, flag or environment override.
const fs=require('node:fs'),path=require('node:path');
const {createHash,randomUUID}=require('node:crypto');
const {parseStrictJson}=require('../strict-json.cjs');
const {check,hash}=require('../store.cjs');

const builtins=Object.freeze(['codex','claude','agy','ds','kimi']);
const reserved=new Set([...builtins,'auto','lead','work','review','triage','desk','constructor','prototype']);
const slug=x=>typeof x==='string'&&/^[a-z][a-z0-9_-]{0,30}$/.test(x);
const clientId=x=>slug(x)&&!reserved.has(x);
const clientRoute=r=>r?.location==='cli'&&clientId(r.target)&&r.cli?.id===r.target&&/^[a-f0-9]{64}$/.test(r.cli.seal);
const sessionProtocols=Object.freeze(['codex-proxy','codex-stdio','claude-resume','agy-acp']);
const sessionRoute=r=>clientRoute(r)&&sessionProtocols.includes(r.cli.protocol);
const targetIds=routes=>[...new Set([...builtins,...routes.filter(clientRoute).map(r=>r.target)])];
const windows=process.platform==='win32';
// Local review stays on its original target and quota pool. It never becomes
// a generic catalog entry, even if an unrelated catalog is refreshed.
const windowsReview=r=>windows&&r?.location==='local'&&['codex','claude'].includes(r.target);
const windowsRoute=r=>windowsReview(r)&&r.windowsText===true&&r.cli?.protocol==='windows-text'&&/^[a-f0-9]{64}$/.test(r.cli.seal);
const token=x=>typeof x==='string'&&/^[\w][\w./:-]{0,79}$/.test(x);
const publicName=x=>typeof x==='string'&&!/(?:sk-|gh[pousr]_|bearer |api[-_]?key|password|secret|token)[\w-]{5,}/i.test(x);
const shape=(obj,keys)=>check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&
  Object.keys(obj).every(k=>keys.includes(k)),'invalid client fields');

function absolute(s,win=windows){
  const p=win?path.win32:path.posix;
  return typeof s==='string'&&s.length<1024&&p.isAbsolute(s)&&!/[<>"\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(s)&&
    (!win||/^[a-z]:[\\/]/i.test(s)&&!s.slice(2).includes(':')&&!/[. ](?:[\\/]|$)/.test(s))&&p.normalize(s)===s;
}
function external(name,kind){
  check(absolute(name),'absolute client path required');
  const real=fs.realpathSync.native(name),stat=fs.lstatSync(name);
  check((windows?real.toLowerCase()===name.toLowerCase():real===name)&&!stat.isSymbolicLink(),'client links forbidden');
  const directory=kind==='home'||kind==='directory';
  check(directory?stat.isDirectory():stat.isFile()&&stat.nlink===1,'invalid client file');
  if(!windows){
    check((stat.mode&0o022)===0,'client files must not be writable by other users');
    if(['manifest','approval','directory','home'].includes(kind))
      check(stat.uid===process.getuid()&&!(stat.mode&0o077),'use private client directory and files');
  }
  for(let dir=directory?real:path.dirname(real);;dir=path.dirname(dir)){
    const git=path.join(dir,'.git');
    check(dir!==path.resolve(__dirname,'../..')&&!fs.existsSync(path.join(git,'HEAD'))&&
      !fs.statSync(git,{throwIfNoEntry:false})?.isFile(),'keep clients outside repositories');
    if(dir===path.dirname(dir))break;
  }
  return stat;
}
function read(file,kind){
  check(external(file,kind).size<=65536,'client file too large');
  return parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(file)));
}
function digest(file,kind,cache){
  if(cache.has(file))return cache.get(file);
  const stat=external(file,kind);
  check(stat.size>0&&stat.size<=512*1024*1024,'invalid client file size');
  const h=createHash('sha256'),buf=Buffer.alloc(128*1024),fd=fs.openSync(file,'r');
  try{
    let n=0;
    while(n<stat.size){
      const size=fs.readSync(fd,buf,0,Math.min(stat.size-n,buf.length),null);
      check(size>0,'client changed');n+=size;h.update(buf.subarray(0,size));
    }
  }finally{fs.closeSync(fd)}
  const value=h.digest('hex');
  cache.set(file,value);return value;
}
function programKind(executable,script){
  const file=(script||executable).replace(/\\/g,'/').toLowerCase();
  if(/\/claude(?:\.exe)?$/.test(file))return 'claude';
  if(/\/opencode(?:\.exe)?$/.test(file))return 'opencode';
  if(/\/(?:kimi(?:[-_](?:cli|code))?(?:\.exe)?|@moonshot-ai\/kimi-(?:cli|code)\/.+)$/.test(file))return 'kimi';
  if(/\/(?:qwen(?:\.exe)?|@qwen-code\/qwen-code\/cli(?:-entry)?\.js)$/.test(file))return 'qwen';
  if(/\/(?:codex(?:\.exe)?|@openai\/codex\/bin\/codex\.js)$/.test(file))return 'codex';
}
function preset(kind,model,effort='default'){
  if(!['codex','claude','qwen','opencode'].includes(kind))return;
  check(slug(effort),'invalid effort');
  if(kind==='opencode'){
    check(token(model)&&publicName(model)&&/^[a-z0-9][a-z0-9_-]*\/[a-z0-9]/i.test(model)&&!/^opencode-go\//i.test(model),'Go must use an authorized Go seat');
    return ['run','--standalone','--model',model+(effort==='default'?'':'#'+effort),'--format','json','--agent','summon-text'];
  }
  check(token(model)&&publicName(model)&&/^[a-z0-9]/i.test(model),'请填写有效型号。');
  if(kind==='codex')return require('../codex.cjs').readOnlyArgs({model,effort});
  if(kind==='claude')return ['--print','--model',model,...require('../selection.cjs').flags({target:'claude',model,effort}),
    '--output-format','json','--restricted','--strict-mcp-config','--tools=','--disable-slash-commands','--no-session-persistence'];
  if(kind==='qwen')
    return ['--model',model,'--approval-mode','plan','--output-format','text','--telemetry=false','--core-tools','none'];
}
function argv(args){
  check(Array.isArray(args)&&args.length<=32&&args.every(s=>s==='--strict-mcp-config'||typeof s==='string'&&s.length<=160&&
    /^[a-z0-9_.-][a-z0-9_.,+=:@/-]*$/i.test(s)&&
    !/(?:^|[-_])(?:token|password|secret|auth|key|api[-_]?key|eval|command|shell|exec|require|import|loader|inspect|config|env|profile|login|unsafe|dangerously|bypass)(?:[-_=]|$)|^-[cerp]$|sk-[\w-]{12}/i.test(s)),
    'unsafe client argument');
  return args;
}

function inspect(file){
  external(path.dirname(file),'directory');
  return proposed(file,read(file,'manifest'));
}
// A native form is an untrusted proposal. Validate it using precisely the
// same path, protocol, argument and binary rules as the operator tool.
function proposed(file,input){
  check(absolute(file),'absolute client path required');
  external(path.dirname(file),'directory');
  const seen=new Set(),profiles=new Set(),cache=new Map();
  shape(input,['version','project','clients']);
  check(input.version===1&&token(input.project)&&Array.isArray(input.clients)&&input.clients.length<=24,'invalid client manifest');
  const entries=[];
  for(const c of input.clients){
    shape(c,['id','label','profile','home','executable','script','protocol','args','roles','variants','timeoutMs',
      'enabled','readOnly','subscription','sessionRoot','meter']);
    const {id,profile,executable,script,protocol,roles,home,timeoutMs=90000,label=id}=c;
    check([id,label,profile].every(publicName)&&clientId(id)&&!seen.has(id)&&slug(profile)&&typeof label==='string'&&/^[\p{L}\p{N} ._-]{1,42}$/u.test(label),'invalid client identity');
    seen.add(id);
    check(profile==='default'||home,'private profile home required');
    // Profile contents belong to the CLI. Bind the root, not credential
    // files. Replacing a profile directory requires fresh local approval.
    const homeStat=home&&external(home,'home');
    const login=home?[home,homeStat.dev,homeStat.ino]:[require('node:os').homedir(),process.env.APPDATA,process.env.XDG_CONFIG_HOME];
    const native=sessionProtocols.includes(protocol);
    check(native?home&&c.sessionRoot:!Object.hasOwn(c,'sessionRoot'),'session clients require explicit private home and profile roots');
    if(native){
      const st=external(c.sessionRoot,'home');
      login.push(c.sessionRoot,st.dev,st.ino);
    }
    check((native||['text','json-v1'].includes(protocol))&&Number.isInteger(timeoutMs)&&timeoutMs>=200&&timeoutMs<=600000,'invalid client protocol');
    check(Array.isArray(roles)&&roles.length>0&&roles.every(x=>['lead','work','review'].includes(x)||!native&&x==='desk')&&
      Array.isArray(c.variants)&&c.variants.length>0&&c.variants.length<=12,'invalid client capabilities');
    const exeHash=digest(executable,'executable',cache);
    fs.accessSync(executable,fs.constants.X_OK);
    const base=path.basename(executable).toLowerCase().replace(/\.exe$/,'');
    check((!windows||/\.exe$/i.test(executable))&&!/^(?:(?:ba|da|tc|fi|k|z|c|pw|a)?sh|cmd|powershell.*|wscript|cscript|mshta|rundll32|env|busybox|sudo|start|explorer|wsl|osascript)$/.test(base),'shell clients forbidden');
    const node=/^(node|nodejs)$/.test(base),python=/^python(?:3(?:\.\d+)?)?$/.test(base);
    check(script?(node&&/\.[cm]?js$/i.test(script)||python&&/\.py$/i.test(script)):!node&&!python,'use a fixed external script');
    const kind=programKind(executable,script);
    check(kind!=='kimi','暂不支持 Kimi Code，非交互只读未确认。');
    const scriptHash=script?digest(script,'script',cache):undefined;
    const identity=hash(JSON.stringify([executable,script,login]));
    check(!profiles.has(identity),'duplicate client profile');profiles.add(identity);
    const meter=c.subscription==='metered'?require('./metered.cjs').policy(c.meter):undefined;
    check(meter?!native:!c.meter,'invalid billing mode');
    if(meter){
      for(const {route} of entries){
        const a=route.meter;
        if(a?.account===meter.account&&a.currency===meter.currency)
          check(a.source===meter.source&&a.floor===meter.floor,'同一账户和币种须使用同一个底线与来源。');
        if(a?.source==='deepseek'&&meter.source==='deepseek')
          check(a.account===meter.account,'DeepSeek 余额查询仅支持一个账户代号。');
      }
    }
    const seal=hash(JSON.stringify([c,identity,exeHash,scriptHash,...(meter?[meter]:[])]));
    const names=new Set();
    for(const v of c.variants){
      shape(v,['id','model','effort','tier','args']);
      check([v.id,v.model,v.effort].every(publicName)&&slug(v.id)&&!names.has(v.id)&&token(v.model)&&slug(v.effort)&&Number.isInteger(v.tier)&&v.tier>=1&&v.tier<=8,'invalid client variant');
      names.add(v.id);
      if(kind==='opencode')check(protocol==='text'&&v.model.split('/')[0]===c.variants[0].model.split('/')[0],'another provider requires separate billing approval');
      const fixed=!native&&preset(kind,v.model,v.effort);
      const exact=fixed&&!c.args?.length&&JSON.stringify(v.args)===JSON.stringify(fixed);
      // Historic Codex manifests are still readable for a deliberate upgrade.
      // Their sandbox allowed shell reads and is never run in discussion mode.
      const legacy=!exact&&kind==='codex'&&!native&&!c.args?.length&&JSON.stringify(v.args)===
        JSON.stringify(['exec','--ephemeral','--ignore-user-config','--sandbox','read-only','--skip-git-repo-check','--color','never','--model',v.model,'-']);
      const legacyClaude=kind==='claude'&&!native&&!exact;
      check(!fixed||exact||legacy||legacyClaude,'Codex、Claude、OpenCode 和 Qwen Code 仅支持固定只读参数。');
      const args=[...(script?(python?['-I',script]:[script]):[]),...argv(c.args??[]),...(exact?fixed:legacy?v.args:argv(v.args??[]))];
      // Session commands have a fixed protocol vocabulary, reviewed with
      // the executable. Only a verified native id or project can vary.
      if(native)check(!c.args?.length&&!v.args?.length,'session flags are fixed');
      const cli={id,label,profile,protocol,roles,tier:v.tier,identity,seal,...(kind?{kind,overnightConsent:true,...(script?{wrapper:true}:{})}:{}),...(legacy||legacyClaude?{legacyPreset:true}:{})};
      const route={id:id+'.'+v.id,target:id,location:'cli',model:v.model,effort:v.effort,cli,tools:['text'],
        pool:'cli-'+identity.slice(0,24),pinnedOnly:true,authorized:c.enabled===true,readOnlyVerified:c.readOnly===true,
        ...(meter?{meter}:{}),billing:meter?'metered':c.subscription==='no-overage'?'subscription':'unknown'};
      entries.push({route,exec:{executable,args,home,timeoutMs,...(native?{sessionRoot:c.sessionRoot}:{})}});
    }
  }
  return {entries,digests:cache,project:input.project,proof:hash(JSON.stringify([file,input,entries.map(e=>e.route.cli.seal)]))};
}

// The standalone operator tool only records trust after a manual review.
// Recalculate the digest including binaries and bridge scripts before writing.
function trust(file,proof){
  const next=inspect(file);
  check(next.proof===proof,'review the current client digest first');
  const stamp=randomUUID(),tmp=file+'.'+stamp;
  fs.writeFileSync(tmp,JSON.stringify({proof,stamp}),{flag:'wx',mode:0o600});
  fs.renameSync(tmp,file+'.trusted');
  return stamp;
}
function snapshot(project,env=process.env,managed){
  const file=env.SUMMON_PI_CLIENTS;
  if(!file)return {configured:false,routes:[]};
  try{
    if(managed)check(file===managed.file&&project===managed.project,'managed project changed');
    const manifest=inspect(file),approval=read(file+'.trusted','approval');
    // A standalone review does not grant this managed workspace the
    // subscription declaration from an earlier desktop approval.
    if(managed&&manifest.entries.length)check(approval.desktop===project&&approval.subscription==='no-overage',
      'desktop approval required');
    const next=approved(project,manifest,approval,env);
    if(managed)check(next.routes.every(r=>r.online),'desktop authorization changed');
    return next;
  }catch{
    // Never include native filesystem diagnostics, profile paths or arguments.
    return {configured:true,error:'client_manifest_unavailable_or_changed',routes:[]};
  }
}
function approved(project,manifest,approval,env){
    check(project===manifest.project&&approval.proof===manifest.proof&&typeof approval.stamp==='string','untrusted client change');
    const revision=hash(JSON.stringify(approval)),programs=new Map();
    const routes=manifest.entries.map(({route,exec})=>{
      const blocker=!route.authorized?'disabled':!route.readOnlyVerified?'read_only_unknown':
        route.meter?(approval.metered?.includes(route.cli.seal)?undefined:'billing_unknown'):
        route.billing!=='subscription'||env.SUMMON_PI_SUBSCRIPTION!=='no-overage'?'subscription_unknown':undefined;
      const r={...route,online:!blocker,noExtraCost:!blocker&&!route.meter,blocker};
      if(!blocker)programs.set(r.id,exec);
      return r;
    });
    return {configured:true,revision,routes,programs};
}
module.exports={programKind,preset,builtins,sessionRoute,sessionProtocols,targetIds,clientId,clientRoute,windowsReview,windowsRoute,absolute,inspect,trust,snapshot,external,proposed,approved};

// Only the summaries below are exposed to the UI. Commands can inspect or
// reload this single launcher-selected source. They cannot change trust.
function manager(config,c){
  const {project}=config;
  const enabled=!!config.clientsEnabled&&!config.demo;
  function install(next){
    try{
      check(next.revision&&!next.error,'client catalog unavailable');
      c.installClients(next.routes,next.revision);
      return true;
    }catch(e){
      config.clientError=e.message==='client busy or awaiting acceptance'?'client_busy':'client_not_verified';
      return false;
    }
  }
  if(enabled&&!config.clientError)install({routes:config.routes.filter(clientRoute),revision:config.clientRevision});
  const list=()=>({enabled,error:config.clientError,items:config.routes.filter(clientRoute).map(r=>({
    id:r.target,route:r.id,label:r.cli.label,profile:r.cli.profile,model:r.model,effort:r.effort,tier:r.cli.tier,
    roles:r.cli.roles,protocol:r.cli.protocol,quota:'UNKNOWN',login:'UNVERIFIED',state:config.clientError||r.blocker||'approved',
    readOnly:r.readOnlyVerified?'USER_DECLARED':'UNKNOWN',subscription:r.noExtraCost?'USER_DECLARED':'UNKNOWN'
  }))});
  function refresh(){
    if(enabled)install(snapshot(project,process.env,config.managed));
    return list();
  }
  function pinned(position){
    const pin=position&&c.positions().find(p=>p.name===position);
    return pin&&config.routes.find(x=>x.id===pin.route);
  }
  function verify(position){
    const r=pinned(position);
    if(r?.pinnedReview){
      check((position===r.pinnedReview||position==='lead'&&r.pluginLead||config.triage&&['triage','lead','work','review'].includes(position)&&r.readOnlyVerified&&r.noExtraCost)&&require('./windows-pin.cjs').approved(r.target),'client changed');
      return;
    }
    if(windowsRoute(r)){
      require('./windows-text.cjs').verify(project,r);
      return;
    }
    const next=enabled&&snapshot(project,process.env,config.managed);
    if(!next?.revision||next.revision!==config.clientRevision)config.clientError='client_catalog_changed';
    check(!config.clientError,'client catalog changed, refresh required');
  }
  function bound(position){
    if(!position||!enabled&&!config.routes.some(x=>x.pinnedReview||windowsRoute(x)))return false;
    const r=pinned(position);
    return !!r?.pinnedReview||windowsRoute(r)||enabled&&clientRoute(r);
  }
  return {enabled,list,refresh,bound,verify};
}
module.exports.manager=manager;
