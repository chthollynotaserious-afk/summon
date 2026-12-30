'use strict';
// Free discussion runs every model call at logical tier 4. Tier 1 is the
// first level above off in a verified, ordered ladder. Never guess a tier
// from a level's name, and never treat the last of some options as the 4th.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFile}=require('node:child_process');
const TIER=4;
const words=(zh,en)=>({zh,en});
const OFF=/^(?:none|off)$/i;
const ladder=list=>Array.isArray(list)?list.filter(x=>typeof x==='string'&&x&&!OFF.test(x)):[];

// --- what the installed clients themselves report ---------------------------
function local(){
  const file=require('../paths.cjs').locate('local_config')||path.resolve(__dirname,'../../config/local.json');
  try{return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))}catch{return {}}
}
function executable(target){
  if(target==='codex')return require('../paths.cjs').locate('codex_cli')||(process.platform==='win32'?undefined:'codex');
  const cfg=local()[target];
  return (cfg?.executable||(process.platform==='win32'?path.join(os.homedir(),'.local','bin',target+'.exe'):target))
    .replace(/^~(?=[\\/])/,os.homedir());
}
const asked=new Map();
function ask(exe,args){
  // One question per program file. A replaced client is asked again.
  let stamp='';try{const s=fs.statSync(exe);stamp=s.mtimeMs+':'+s.size}catch{}
  const key=JSON.stringify([exe,args,stamp]),known=asked.get(key);
  if(known&&Date.now()-known.at<10*60000)return known.out;
  const out=new Promise(resolve=>{
    const {systemEnv,cliEnv}=require('../summon.cjs');
    const child=execFile(exe,args,{env:args[0]==='--help'?systemEnv():cliEnv(),cwd:os.tmpdir(),windowsHide:true,timeout:20000,maxBuffer:1024*1024},
      (error,stdout,stderr)=>resolve(error?'':String(stdout||'')+String(stderr||'')));
    child.stdin?.on('error',()=>{});child.stdin?.end();
  });
  asked.set(key,{at:Date.now(),out});
  out.then(x=>{if(!x)asked.delete(key)});
  return out;
}
// "--effort <level>  ... (low, medium, high, xhigh, max)" or "(none|low|...)".
function helpLadder(help){
  const at=help.search(/--effort(?![\w-])/);
  if(at<0)return [];
  const found=/\(([a-z]+(?:\s*[,|]\s*[a-z]+){1,11})\)/i.exec(help.slice(at,at+300));
  return found?found[1].split(/\s*[,|]\s*/):[];
}
// Returns {levels, model(level), source} or undefined when nothing provable.
async function catalog(route,env=process.env){
  if(route.target==='codex'){
    const home=env.CODEX_HOME||path.join(os.homedir(),'.codex');
    let data;try{data=JSON.parse(fs.readFileSync(path.join(home,'models_cache.json'),'utf8'))}catch{return}
    const model=data.models?.find(m=>m.slug===route.model);
    const levels=model?.supported_reasoning_levels?.map(x=>x.effort);
    return levels?.length?{levels,source:words('Codex 客户端模型清单','Codex client model catalog')}:undefined;
  }
  const exe=['claude','agy'].includes(route.target)&&executable(route.target);
  if(!exe)return;
  if(route.target==='claude'){
    // The list is the client's, not per model. Only the families it is
    // documented for; anything else needs an explicit SUMMON_PI_LEVELS entry.
    if(!/^(?:(?:claude-)?(?:opus|sonnet|fable)(?:$|-))/i.test(route.model))return;
    const levels=helpLadder(await ask(exe,['--help']));
    return levels.length?{levels,source:words('Claude 客户端 --effort 清单','Claude client --effort list')}:undefined;
  }
  const family=route.model.endsWith('-'+route.effort)?route.model.slice(0,-route.effort.length-1):'';
  if(!family)return;
  const [help,models]=await Promise.all([ask(exe,['--help']),ask(exe,['models'])]);
  const listed=new Set(models.split(/\r?\n/).map(line=>line.trim().split(/\s+/)[0]));
  const levels=helpLadder(help).filter(level=>listed.has(family+'-'+level));
  return levels.length?{levels,model:level=>family+'-'+level,source:words('AGY 客户端模型清单','AGY client model list')}:undefined;
}

// --- resolution -------------------------------------------------------------
const problem=(code,zh,en,fixZh,fixEn)=>({ok:false,code,problem:words(zh,en),fix:words(fixZh,fixEn)});
const remedy=['换一个有第 4 档的模型，或把这位移出本次讨论','Pick a model that has a tier 4, or take this member out of the discussion'];
async function resolve(route,config,{catalogOf=catalog}={}){
  if(!route)return problem('unbound','还没有绑定模型','No model is set','在设置里给这个岗位选模型','Choose a model for this seat in settings');
  if(config.demo)return {ok:true,tier:TIER,model:route.model,effort:'tier-4',levels:['tier-1','tier-2','tier-3','tier-4'],source:words('离线演示','Offline demo')};
  const listed=config.levels?.[route.model];
  // A client's explicit tier=4 variant of the same model is the strongest form.
  if(route.cli&&!route.windowsText){
    const same=config.routes.filter(r=>r.target===route.target&&r.model===route.model&&r.cli&&r.cli.tier===TIER&&r.online===true);
    const efforts=[...new Set(same.map(r=>r.effort))];
    if(efforts.length>1)return problem('ambiguous','有多个标为第 4 档的变体：'+efforts.join('、'),'Several variants are marked tier 4: '+efforts.join(', '),'只保留一个第 4 档变体','Keep only one tier-4 variant');
    if(!efforts.length)return problem('missing','这个客户端没有显式的第 4 档变体','This client has no explicit tier-4 variant',...remedy);
    if(listed&&ladder(listed)[TIER-1]!==efforts[0])return problem('conflict','两套配置冲突：客户端变体写的第 4 档是 '+efforts[0]+'，档位清单是 '+(ladder(listed)[TIER-1]||'没有第 4 档'),'Conflict: the client variant says tier 4 is '+efforts[0]+', the level list says '+(ladder(listed)[TIER-1]||'there is none'),'改到两处一致后重新检查','Make both agree, then check again');
    return {ok:true,tier:TIER,model:route.model,effort:efforts[0],routeId:same[0].id,source:words('客户端显式第 4 档变体','Explicit tier-4 client variant')};
  }
  let found;try{found=await catalogOf(route)}catch{}
  const a=listed&&ladder(listed),b=found&&ladder(found.levels);
  if(!a&&!b)return problem('unknown','没有可核实的档位清单，无法确认哪个是第 4 档','No verified level list, so tier 4 cannot be identified',...remedy);
  if(a&&b){
    // A short list that the client extends is still a disagreement, unless
    // neither source has a 4th level at all.
    if(a[TIER-1]!==b[TIER-1])return problem('conflict','两套配置冲突：本机档位清单 '+a.join('/')+'，客户端清单 '+b.join('/'),'Conflict: local level list '+a.join('/')+', client list '+b.join('/'),'改到两处一致后重新检查','Make both agree, then check again');
  }
  const levels=a||b,effort=levels[TIER-1];
  if(!effort)return problem('missing','只有 '+levels.length+' 档（'+levels.join('/')+'），没有第 4 档','Only '+levels.length+' levels ('+levels.join('/')+'), no tier 4',...remedy);
  const model=found?.model?found.model(effort):route.model;
  // AGY keeps the level in the model name; without its list we cannot switch.
  if(route.target==='agy'&&!found?.model)return problem('unknown','读不到 AGY 模型清单，无法确认第 4 档对应的模型','AGY model list unavailable, so the tier-4 model cannot be confirmed','检查 AGY 客户端后重新检查','Check the AGY client, then check again');
  return {ok:true,tier:TIER,model,effort,levels,source:a?words('本机已核实档位清单','Verified local level list'):found.source};
}
module.exports={TIER,resolve,catalog,helpLadder,executable,forget:()=>asked.clear()};
