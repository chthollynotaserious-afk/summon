'use strict';
// One child for the currently approved unattended work, never an OS startup
// entry. Only the normal desktop service can submit jobs. This child reads
// counters, detects a missing heartbeat and can restart that same service.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {root,hash,tx,check}=require('../store.cjs');
const projectId=config=>hash(JSON.stringify([config.project,!!config.demo]));
const period=5000;
const id=value=>hash(value).slice(0,20);
function snapshot(project,known=[],batchId){
  check(/^[a-f0-9]{64}$/.test(project));
  const key='pi:desktop:'+project;
  return tx(get=>{
    const items=[];
    for(const p of batchId?[]:get(key+':panels')||[]){
      if(!p.until||!p.continuous)continue;
      items.push({id:id(p.root.task),until:p.until,round:p.round,spent:p.spent,received:p.got.length,
        open:p.pending?.length||0,queued:p.queue.length,running:p.parts.length+(p.final?1:0),
        state:p.ending?'publishing':p.wait==='已暂停'?'paused':p.wait?'waiting':'working'});
    }
    const batch=get('pi:watch11:'+(batchId?'hosted:':'project:')+project);
    const run=batch&&get('pi:watch11:'+batch.id);
    if(run?.supervised&&(!batchId||run.hosted&&run.runId===batchId)&&(!run.end||known.includes(id(run.runId)))){
      items.push({id:id(run.runId),until:run.until,spent:run.calls.length,received:run.items.filter(x=>x.state==='accepted').length,
        samples:run.observation?.samples,gaps:run.observation?.gaps,checks:run.observation?.probes.length,
        state:run.end?(run.state==='completed'?'delivered':'incomplete'):'batch'});
    }
    if(known.length){
      const results=get(key+':outcomes')||[];
      for(const task of known.filter(t=>!items.some(x=>x.id===t))){
        const result=results.find(x=>x.handoff&&id(x.task)===task);
        items.push({id:task,state:!result?'unaccounted':result.blocked?'incomplete':'delivered'});
      }
    }
    return items;
  },true);
}
const live=x=>!['incomplete','delivered','unaccounted'].includes(x.state);
function active(project,approved,now=Date.now(),batchId){
  return snapshot(project,[],batchId).some(x=>live(x)&&x.until>now&&approved.includes(x.id));
}
function journal(project,code,items,depth=0){
  const folder=path.join(root,'night-logs');
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  check(fs.lstatSync(folder).isDirectory()&&!fs.lstatSync(folder).isSymbolicLink());
  const at=new Date().toISOString();
  const file=path.join(folder,at.slice(0,10)+'-'+project.slice(0,16)+'.jsonl');
  if(fs.existsSync(file)){
    const stat=fs.lstatSync(file);
    check(stat.isFile()&&stat.nlink===1&&stat.size<16*1024*1024,'值守日志不可用');
  }
  fs.appendFileSync(file,JSON.stringify({at,code,depth,items})+'\n',{mode:0o600,flag:'a',flush:true});
  return file;
}
function environment(){
  // The service reopens its local profile using the original paths. Do not
  // forward arbitrary environment variables, tokens, plugin state or hooks.
  const env=require('../summon.cjs').systemEnv();
  const keep=/^SUMMON_(?:PI_(?:CONFIG|ENABLE|SUBSCRIPTION|CLAUDE|CLAUDE_QUOTA_DIR|GO|LINUX|WINDOWS|TRIAGE|CLIENTS|LEVELS|LOCAL_AGY|AGY_MODELS|PIN_FILE|LEAD_PLUGINS|SUITE|SUITE_SHA256|SUITE_PROFILE)|PROJECT_ROOT|WORKSPACE_HOME|WORKSPACE_LAUNCHER|GIT|NODE_HOME|RUST_BIN|LINK_BIN|DESKTOP_BIN|DESKTOP_OFFLINE)$/;
  for(const [k,v] of Object.entries(process.env))if(keep.test(k))env[k]=v;
  for(const k of ['CODEX_HOME','CODEX_CLI','SUMMON_PI_OPENCODE','SUMMON_LOCAL_CONFIG'])
    if(path.isAbsolute(process.env[k]||''))env[k]=process.env[k];
  env.SUMMON_ROOM_HOME=root;
  return env;
}
function stamp(){
  const fields=[root,process.env.SUMMON_PROJECT_ROOT||'',process.env.SUMMON_PI_CONFIG||''];
  for(const f of [process.env.SUMMON_PI_CONFIG,__filename,path.resolve(__dirname,'../../scripts/desktop.cjs')]){
    if(f)fields.push(hash(fs.readFileSync(f)));
  }
  return hash(JSON.stringify(fields));
}
function post(channel,message){
  try{if(channel.connected)channel.send(message,()=>{})}catch{}
}
function supervisor(config,args,refresh,note,depth=0){
  const project=projectId(config);
  const batchId=args[0]==='--batch'?args[1]:undefined;
  let child,timer,attempts=0,closed=false,seen='',synced=0;
  function stop(){
    clearInterval(timer);timer=undefined;
    if(child)post(child,{op:'finish'});
    child=undefined;seen='';
  }
  function sync(){
    if(closed)return;
    try{
      const tasks=snapshot(project,[],batchId).filter(live);
      // A clean handoff ends this crash budget. A desktop can host more than
      // three independent shifts before the user closes the window.
      if(!tasks.length){stop();attempts=0;return}
      if(!child){
        if(attempts>=3)return;
        attempts++;
        const profile=stamp();
        const proc=spawn(process.execPath,[__filename,'--observe'],{env:environment(),cwd:path.resolve(__dirname,'../..'),
          stdio:['ignore','ignore','ignore','ipc'],windowsHide:true,detached:true,shell:false});
        child=proc;seen='';synced=0;
        const gone=()=>{
          if(child!==proc||closed)return;
          child=undefined;
          if(attempts<3)setTimeout(sync,1000).unref();
          else note('独立守护不可用，当前核心仍在按原单推进。');
        };
        proc.once('error',gone);proc.once('exit',gone);
        proc.on('message',m=>{
          if(proc!==child||closed)return;
          if(m?.op==='wake')refresh();
          if(m?.op==='log-error')note('值守日志不可写，请核对本机目录。');
        });
        proc.unref();proc.channel?.unref();
        post(proc,{op:'start',project,args,profile,depth,owner:process.pid});
        if(!timer){timer=setInterval(sync,period);timer.unref()}
      }
      const now=Date.now(),sig=JSON.stringify(tasks);
      if(sig!==seen||now-synced>=period-100){
        post(child,{op:'beat'});synced=now;seen=sig;
      }
    }catch{note('守护暂时无法核对本机账本，保留原单。')}
  }
  return {sync,close(){closed=true;stop()}};
}
function validate(message,config,batchId){
  const {project,profile,approved,depth}=message||{};
  check(project===projectId(config)&&profile===stamp()&&Array.isArray(approved)&&Number.isInteger(depth)&&
    depth>=1&&depth<=2&&active(project,approved,Date.now(),batchId),'原值守已结束、授权范围变化或恢复次数已用尽。');
}
function absent(pid){
  try{process.kill(pid,0);return false}catch(e){return e.code==='ESRCH'}
}
function observe(){
  check(process.send,'仅由桌面核心启动');
  let info,ended=false,timer,known=[],lastBeat=Date.now(),lastLog=0,lastState='',warned=false;
  function log(code,items){
    if(!info)return;
    try{journal(info.project,code,items,info.depth);lastLog=Date.now()}
    catch{if(!warned)post(process,{op:'log-error'});warned=true}
  }
  function finish(code,items){
    if(ended)return;
    ended=true;clearInterval(timer);log(code,items);
    if(process.connected)process.disconnect();
  }
  function poll(code){
    if(!info||ended)return;
    let items;
    try{items=snapshot(info.project,known,info.args[0]==='--batch'?info.args[1]:undefined)}
    catch{if(Date.now()-lastLog>60000)log('ledger-unavailable',[]);return}
    const sig=JSON.stringify(items);
    if(code||sig!==lastState||Date.now()-lastLog>=60000)log(code||'sample',items);
    lastState=sig;
    if(items.some(x=>x.state==='unaccounted'))log('missing-outcome',items);
    known=items.filter(live).map(x=>x.id);
    if(!known.length&&items.length)return finish('settled',items);
    if(items.length&&items.every(x=>!live(x)||x.until+60000<Date.now()))return finish('deadline',items);
    if(Date.now()-lastBeat>3*period){
      log('heartbeat-overdue',items);
      post(process,{op:'wake'});
    }else if(known.length)post(process,{op:'wake'});
  }
  process.on('message',m=>{
    if(ended)return;
    if(m?.op==='start'&&!info){
      if(!Array.isArray(m.args)||!Number.isSafeInteger(m.owner)||m.owner<=0||m.owner!==process.ppid||
        !Number.isInteger(m.depth)||m.depth<0||m.depth>2||!/^([a-f0-9]{64})$/.test(m.project))return finish('invalid',[]);
      info=m;timer=setInterval(poll,period);poll('observing');
    }else if(m?.op==='beat'){lastBeat=Date.now();poll()}
    else if(m?.op==='finish'){poll();finish('owner-closed',[])}
  });
  process.once('disconnect',()=>{
    if(ended)return;
    clearInterval(timer);
    if(!info)return;
    poll('owner-disconnected');
    if(ended)return;
    const {project,args,owner,profile,depth}=info;
    const approved=[...known];
    let tries=0;
    function recover(){
      if(ended)return;
      try{
        if(!absent(owner)){
          if(++tries<5)return setTimeout(recover,1000);
          return finish('owner-still-alive',[]);
        }
        if(depth>=2||profile!==stamp()||!active(project,approved,Date.now(),args[0]==='--batch'?args[1]:undefined))return finish('recovery-withheld',[]);
        const main=path.resolve(__dirname,'../../scripts/desktop.cjs');
        const proc=spawn(process.execPath,[main,'--recover',...args],{cwd:path.resolve(__dirname,'../..'),env:environment(),
          stdio:['ignore','ignore','ignore','ipc'],windowsHide:true,detached:true,shell:false});
        proc.unref();
        const pending=setTimeout(()=>finish('recovery-unconfirmed',[]),30000);
        const done=code=>{clearTimeout(pending);finish(code,[])};
        proc.once('error',()=>done('recovery-launch-error'));
        proc.once('exit',()=>done('recovery-exited'));
        proc.once('message',reply=>done(reply==='recovered'?'recovered':reply==='owned'?'already-owned':'recovery-declined'));
        post(proc,{project,approved,profile,depth:depth+1});
      }catch{finish('recovery-check-failed',[])}
    }
    setTimeout(recover,1000);
  });
}
if(require.main===module&&process.argv[2]==='--observe')observe();
module.exports={supervisor,validate,projectId,snapshot,stamp,active,journal,environment};
