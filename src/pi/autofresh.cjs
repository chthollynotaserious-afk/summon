'use strict';
const fs=require('node:fs'),{execFile}=require('node:child_process');
const {check,tx,hash,root}=require('../store.cjs');
const q=require('./quota.cjs');
function fraction(used){
  check(Number.isFinite(used)&&used>=0&&used<=100,'invalid quota percentage');
  return (100-used)/100;
}
function claudeData(){
  const path=require('node:path');
  const dir=process.env.SUMMON_PI_CLAUDE_QUOTA_DIR||path.join(require('node:os').homedir(),'.summon','quota');
  check(path.isAbsolute(dir),'absolute quota directory required');
  const data=JSON.parse(fs.readFileSync(path.join(dir,'quota.json'),'utf8').replace(/^\uFEFF/,''));
  const at=JSON.parse(fs.readFileSync(path.join(dir,'fetch-state.json'),'utf8').replace(/^\uFEFF/,'')).claude;
  return {at,generated:Date.parse(data.generated_at_utc),row:data.providers.find(p=>p.id==='claude')};
}
async function claude(project,read=claudeData){
  const {at,generated,row}=await read();
  // The collector advances fetch-state before atomically publishing quota.json.
  if(Number.isSafeInteger(at)&&at<=Date.now()&&Date.now()-at<180000&&generated<at-1000)return {pending:true};
  check(row?.status==='ok'&&Number.isSafeInteger(at)&&generated>=at-1000&&generated<=Date.now(),'Claude 采集记录暂不可用');
  const windows=[];
  for(const [label,id] of [['本周','weekly'],['5 小时','5h'],['本周 · Opus','opus-weekly']]){
    const rows=row.bars.filter(b=>b.label===label);
    if(!rows.length&&id!=='weekly')continue;
    check(rows.length===1,'Claude quota format');
    const {used,reset}=rows[0],remaining=fraction(used);
    const resetAt=reset==null&&used===0?null:Date.parse(reset);
    check(resetAt===null||resetAt>at,'invalid Claude reset');
    windows.push({id,remaining,resetAt});
  }
  return q.save('claude',project,'Claude · 本机采集',windows,at);
}
async function goData(){
  if(process.env.SUMMON_PI_PIN_FILE)check(require('./windows-pin.cjs').approved('ds'),'OpenCode client changed');
  const env={...require('../summon.cjs').cliEnv(),OPENCODE_DISABLE_CLAUDE_CODE:'1',OPENCODE_DISABLE_PROJECT_CONFIG:'1'};
  const {stdout}=await require('node:util').promisify(execFile)(process.env.SUMMON_PI_OPENCODE||'opencode',
    ['api','GET','/api/experimental/usage/limits','--standalone'],
    {cwd:root,env,windowsHide:true,timeout:25000,maxBuffer:262144}).catch(()=>{throw Error('Go 额度读取失败')});
  return JSON.parse(stdout).data?.go;
}
async function go(project,read=goData,at=Date.now()){
  const data=await read();
  const windows=['weekly','rolling','monthly'].map(k=>{
    const w=data?.[k];
    check(typeof w?.limited==='boolean'&&Number.isSafeInteger(w.resetsAt)&&w.resetsAt>at,'Go 额度格式不可用');
    const remaining=fraction(w.percent);
    return {id:k==='rolling'?'5h':k,remaining:w.limited?0:remaining,resetAt:w.resetsAt};
  });
  return q.save('go',project,'OpenCode Go · usage/limits',windows,at);
}
const readers={agy:p=>q.update(p),codex:p=>q.updateCodex(p),go,claude};
async function refresh(project,name='all',auto=false){
  const names=Array.isArray(name)?name:name==='all'?Object.keys(readers):[name];
  return Promise.all(names.map(async id=>{
    check(Object.hasOwn(readers,id),'unknown quota source');
    const key='pi:refresh:'+hash(project)+':'+id,now=Date.now();
    if(auto&&!tx((get,put)=>{
      const at=get(key);
      if(at<=now&&now-at<(id==='claude'?30000:180000))return false;
      put(key,now);return true;
    }))return;
    try{
      const r=await readers[id](project);
      if(r?.pending)return 'Claude 正在采集，暂用上次读数';
      if(r?.ignored)return id+' 读数已过期';
    }catch{return id+' 暂不可用，保留上次限制'}
  }));
}
function start(config){
  const {project,demo,routes}=config;
  if(demo)return;
  const names=[...new Set(routes.filter(r=>r.online&&r.authorized&&!r.cli&&!r.manual&&r.billing==='subscription')
    .map(r=>q.bucket(r.target)).filter(t=>Object.hasOwn(readers,t)))];
  if(!names.length)return;
  const tick=()=>refresh(project,names,true).catch(()=>{});
  const timer=setInterval(tick,30000);
  timer.unref();
  tick();
  return ()=>clearInterval(timer);
}
module.exports={go,claude,start,refresh};
