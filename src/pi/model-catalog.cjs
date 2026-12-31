'use strict';
// Read-only discovery. No PATH scan, inference, credentials or mutation of CLI settings.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFile,spawn}=require('node:child_process');
const {hash,check}=require('../store.cjs');
const pins=require('./windows-pin.cjs');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const valid=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_./:-]{0,127}$/i.test(x)&&!/(?:^|\/)\.\.?(?:\/|$)|sk-|ghp_|bearer|password|secret|token/i.test(x);
const level=x=>typeof x==='string'&&!/^(?:default|auto-default)$/i.test(x)&&/^[a-z][a-z0-9_-]{0,30}$/i.test(x);
const levels=xs=>[...new Set((Array.isArray(xs)?xs:[]).filter(level))];
const go=r=>['ds','kimi'].includes(r.target);
const client=r=>r.cli?[r.cli.label,r.cli.profile].filter(Boolean).join(' / '):go(r)?'OpenCode Go':({codex:'Codex CLI',claude:'Claude Code',agy:'Antigravity CLI'})[r.target]||r.target;
const issues={
  path:'程序路径与授权不符 / Executable path changed',
  fingerprint:'程序指纹与授权不符 / Executable fingerprint changed',
  account:'账号配置或目录与授权不符 / Verify the account profile and directory',
  policy:'程序授权记录缺失或不可用 / Approval record unavailable'
};
function context(r){
  const env=process.env;
  // Identity only. We never read a login database or credential file.
  const home=r.target==='codex'?env.CODEX_HOME:env.HOME||os.homedir();
  const stamp=p=>{try{const stat=fs.statSync(p,{bigint:true});return [String(stat.dev),String(stat.ino)]}catch{return null}};
  return hash(JSON.stringify([r.target,r.location,r.pool,r.billing,r.cli?.identity,r.cli?.seal,r.agyCatalog,
    r.profile,r.account,r.provider,r.cli?.profile,r.meter?.account,env.SUMMON_PI_PIN_FILE,env.SUMMON_LOCAL_CONFIG,
    home,stamp(home),r.target==='codex'?env.CODEX_CLI:go(r)?env.SUMMON_PI_OPENCODE:os.homedir()]));
}
function codex(data){
  return data.filter(x=>x&&!x.hidden&&x.visibility!=='hide'&&valid(x.model||x.slug)).map(x=>({
    model:x.model||x.slug,levels:levels((x.supportedReasoningEfforts||x.supported_reasoning_levels||[]).map(e=>e.reasoningEffort||e.effort)),
    known:!!(x.supportedReasoningEfforts||x.supported_reasoning_levels),recommend:x.defaultReasoningEffort||x.default_reasoning_level}));
}
function claude(data){
  const rows=new Map();
  for(const x of data){
    for(const model of [x.value,x.resolvedModel]){
      if(!valid(model)||model==='default'||rows.has(model))continue;
      rows.set(model,{model,alias:['opus','sonnet','haiku','fable'].includes(model),known:x.supportsEffort===false||Array.isArray(x.supportedEffortLevels),
        levels:x.supportsEffort===false?[]:levels(x.supportedEffortLevels),recommend:x.defaultEffort});
    }
  }
  return [...rows.values()];
}
function agy(raw,help){
  const rows=new Map(),flags=require('./workspace-tier.cjs').helpLadder(help);
  for(const line of raw.split(/\r?\n/)){
    const [id,...name]=line.trim().split(/\s+/);
    if(!valid(id)||!name.length||/^(?:fetching|loading|available|usage|models?|id|name|warning|error|provider):?$/i.test(id))continue;
    // Require both a matching CLI effort name in the label and the exact listed ID.
    const label=/\((?:(effort)\s*[:=]\s*)?([\w-]+)\)$/i.exec(name.join(' '));
    const value=label?.[2]?.toLowerCase();
    const effort=level(value)&&(label[1]||flags.includes(value))&&id.endsWith('-'+value)?value:null;
    const model=effort?id.slice(0,-effort.length-1):id;
    if(!valid(model))continue;
    const item=rows.get(model)||{model,levels:[],ids:{},required:true,known:false};
    if(effort){
      item.ids[effort]=id;item.known=true;if(!item.levels.includes(effort))item.levels.push(effort);
    }else{
      item.required=false;
      // Base-ID clients may enumerate supported values inline.
      const declared=/efforts?\s*[:=]\s*([\w,| -]+)/i.exec(line)?.[1];
      if(declared){
        const supported=levels(declared.split(/[,| ]+/)).filter(x=>flags.includes(x));
        item.levels=levels([...item.levels,...supported]);item.known=item.known||supported.length>0;
      }
    }
    const recommended=/\bdefault(?:\s+effort)?\s*[:=]\s*([\w-]+)/i.exec(line)?.[1];
    if(level(recommended))item.recommend=recommended;
    rows.set(model,item);
  }
  return [...rows.values()];
}
function opencode(data,providers,global=[]){
  const rows=new Map(),disabled=new Set(providers.filter(x=>x.activation==='disabled'||x.enabled===false).map(x=>x.id||x.providerID));
  for(const x of data){
    const model=x.providerID+'/'+x.modelID;
    if(!valid(x.providerID)||!valid(x.modelID)||!valid(model))continue;
    rows.set(model,{model,provider:x.providerID,variant:true,known:Array.isArray(x.variants),
      levels:levels(Array.isArray(x.variants)?x.variants.filter(v=>v&&v.enabled!==false).map(v=>typeof v==='string'?v:v.id):[]),recommend:x.experimental?.defaultVariant,
      restricted:disabled.has(x.providerID)||x.enabled===false||x.status==='deprecated'});
  }
  for(const model of global)if(valid(model)&&model.includes('/')&&!rows.has(model))
    rows.set(model,{model,provider:model.split('/')[0],variant:true,levels:[],global:true});
  return [...rows.values()];
}
function rpc(exe,opts){
  return new Promise(resolve=>{
    const p=spawn(exe,['app-server','--listen','stdio://'],{...opts,stdio:['pipe','pipe','ignore']});
    const send=o=>p.stdin.write(JSON.stringify(o)+'\n');
    let id=1,buf='',data=[],done=false;
    function finish(result){if(done)return;done=true;p.stdin.end();p.kill();resolve(result)}
    p.on('error',()=>finish([]));p.on('exit',()=>finish([]));p.stdin.on('error',()=>finish([]));
    p.stdout.setEncoding('utf8').on('data',s=>{
      buf+=s;if(buf.length>4000000)return finish([]);
      const lines=buf.split('\n');buf=lines.pop();
      for(const line of lines)try{
        const o=JSON.parse(line);if(o.id!==id||done)continue;
        if(!o.result)return finish([]);
        if(id===1)send({method:'initialized',params:{}});
        else{
          data.push(...o.result.data);
          if(!o.result.nextCursor)return finish(codex(data));
          if(id>20)return finish([]);
        }
        send({method:'model/list',id:++id,params:{cursor:o.result.nextCursor||null}});
      }catch{return finish([])}
    });
    send({id,method:'initialize',params:{clientInfo:{name:'summon',title:'Summon',version:'1'}}});
  });
}
async function read(target,exe,env){
  const opts={env,cwd:os.tmpdir(),timeout:14000,maxBuffer:16*1024*1024,windowsHide:true};
  function ask(args,input=''){
    return new Promise(resolve=>{
      const p=execFile(exe,args,opts,(err,out,stderr)=>resolve(err?'':out||(args[0]==='--help'?stderr:'')));
      p.stdin.on('error',()=>{});p.stdin.end(input);
    });
  }
  if(target==='codex'){
    const list=await rpc(exe,opts);
    if(list.length)return list;
    try{
      const file=path.join(env.CODEX_HOME||path.join(os.homedir(),'.codex'),'models_cache.json');
      const st=fs.lstatSync(file);
      if(!st.isFile()||st.nlink!==1||st.size>16000000)return [];
      return codex(JSON.parse(fs.readFileSync(file,'utf8')).models).map(x=>({...x,cache:true}));
    }catch{return []}
  }
  if(target==='claude'){
    const text=await ask(['--safe-mode','--print','--no-session-persistence','--strict-mcp-config','--tools=','--input-format','stream-json','--output-format','stream-json','--verbose'],
      JSON.stringify({type:'control_request',request_id:'models',request:{subtype:'initialize'}})+'\n');
    for(const line of text.split('\n'))try{
      const o=JSON.parse(line);
      if(o.type==='control_response'&&o.response?.request_id==='models')return claude(o.response.response.models);
    }catch{}
    return [];
  }
  if(target==='agy')return agy(...await Promise.all([ask(['models']),ask(['--help'])]));
  const api=async name=>{try{return JSON.parse(await ask(['api','--standalone',name])).data||[]}catch{return []}};
  return opencode(...await Promise.all([api('model.list'),api('provider.list'),ask(['models','--standalone']).then(s=>s.trim().split(/\r?\n/))]));
}
// The global OpenCode catalog can include other providers. Only the
// allowlisted, isolated Go view used at launch can enable a Go option.
function goCatalog(rows,ids){
  if(!ids.length||!ids.every(id=>valid(id)&&id.startsWith('opencode-go/')))return rows;
  const visible=new Set(ids);
  const index=new Map(rows.map(row=>[row.model,row]));
  for(const model of visible)if(!index.has(model))index.set(model,{model,provider:'opencode-go',levels:[],variant:true});
  return [...index.values()].map(row=>row.provider!=='opencode-go'?row:visible.has(row.model)?
    {...row,global:false,goListed:true}:{...row,restricted:true});
}
async function goList(exe,env,target,model){
  if(!valid(model)||!model.startsWith('opencode-go/'))return [];
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'summon-models-'));
  let file;
  try{
    file=require('./go.cjs').isolate(cwd,env,{target,model});
    return await new Promise(resolve=>{
      const p=execFile(exe,['models','--standalone'],{cwd,env,timeout:14000,windowsHide:true,maxBuffer:1024*1024},
        (err,out)=>resolve(err?[]:out.trim().split(/\r?\n/)));
      p.stdin?.on('error',()=>{});p.stdin?.end();
    });
  }catch{return []}
  finally{
    if(file)try{fs.unlinkSync(file);fs.rmdirSync(path.dirname(file))}catch{}
    try{fs.rmdirSync(cwd)}catch{}
  }
}
async function trusted(target,custom,checkOnly,goModel){
  if(custom){
    const clients=require('./clients.cjs'),snapshot=clients.snapshot(custom.project),program=snapshot.programs?.get(custom.route);
    check(program&&snapshot.revision===custom.revision,'client_changed');
    if(checkOnly)return [];
    const kind=clients.programKind(program.executable);
    // Only native executables with fixed, approved read-only presets. Never probe a bridge.
    if(!['opencode','codex','claude'].includes(kind))return [];
    const env=require('./cli-adapter.cjs').environment(program.home,custom.profile);
    if(kind==='opencode')env.OPENCODE_DISABLE_PROJECT_CONFIG='1';
    else if(kind==='claude'){
      if(program.home)env.CLAUDE_CONFIG_DIR=path.join(program.home,'.claude');
      env.CLAUDE_CODE_SAFE_MODE='1';
    }else if(program.home)env.CODEX_HOME=path.join(program.home,'.codex');
    return read(kind,program.executable,env);
  }
  check(pins.approved(target),'client_changed');
  if(checkOnly)return [];
  const env=require('../summon.cjs').cliEnv();
  if(target==='codex'&&process.env.CODEX_HOME)env.CODEX_HOME=process.env.CODEX_HOME;
  if(target==='claude')env.CLAUDE_CONFIG_DIR=JSON.parse(fs.readFileSync(require('../paths.cjs').locate('local_config'),'utf8')).claude.config_dir;
  if(target==='agy')env.AGY_CLI_DISABLE_AUTO_UPDATE='true';
  const exe=pins.executable(target);
  if(go({target})){
    env.OPENCODE_DISABLE_PROJECT_CONFIG='1';
    env.OPENCODE_DISABLE_CLAUDE_CODE='1';
    const [rows,ids]=await Promise.all([read(target,exe,env),goList(exe,{...env},target,goModel)]);
    return goCatalog(rows,ids);
  }
  return read(target,exe,env);
}
// Hashing a large Windows binary also belongs off the desktop event loop.
function discover(r,config,checkOnly=false){
  const custom=r.location==='cli'&&(checkOnly||r.cli.protocol==='text')&&{project:config.project,route:r.id,revision:config.clientRevision,profile:r.cli.profile};
  if(!custom&&(r.location!=='local'||r.cli||!process.env.SUMMON_PI_PIN_FILE))return Promise.resolve([]);
  return new Promise((resolve,reject)=>{
    const w=new Worker(__filename,{workerData:{target:r.target,custom,checkOnly,goModel:go(r)?r.model:null,discovery:true}});
    // Child process calls also have their own, shorter deadlines.
    const timer=setTimeout(()=>{reject(Error('discovery_timeout'));void w.terminate()},18000);
    w.once('exit',()=>clearTimeout(timer));
    w.once('message',m=>m.error?reject(Error(m.error)):resolve(m.rows));
    w.once('error',()=>reject(Error('unverified')));w.once('exit',()=>resolve([]));
  });
}
if(!isMainThread&&workerData?.discovery)trusted(workerData.target,workerData.custom,workerData.checkOnly,workerData.goModel).then(rows=>parentPort.postMessage({rows}),
  e=>parentPort.postMessage({error:e.message==='client_changed'?'client_changed':'unverified'}));
function family(r){
  if(r.target==='agy'&&(r.effortMode==='encoded'||!r.effortMode&&r.model==='gemini-4-neon-'+r.effort)&&r.model.endsWith('-'+r.effort))
    return r.model.slice(0,-r.effort.length-1);
  return r.model;
}
function validate(base,v){
  check(base.location==='local'&&!base.cli&&base.readOnlyVerified&&base.authorized&&base.noExtraCost&&base.billing==='subscription'&&
    valid(v.model)&&(v.effort==='default'||level(v.effort)),'需要重新确认授权 / Verify local authorization');
  if(go(base))return require('./go.cjs').validate({...base,...v});
  if(base.target==='agy')return check(base.localLead&&(!v.manual||v.model===base.model)&&(base.agyCatalog||v.model==='gemini-4-neon-'+v.effort),'原授权仅限 Neon / Neon-only grant');
  check(['codex','claude'].includes(base.target)&&base.pinnedReview&&(base.target!=='claude'||base.creditsOff),'固定路线须重新授权 / Fixed route needs approval');
}
module.exports={issues,family,valid,level,levels,client,go,context,codex,claude,agy,opencode,goCatalog,read,discover,validate};
