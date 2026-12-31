'use strict';
const {execFile}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {root,check,tx,hash}=require('../store.cjs');
const {cliEnv}=require('../summon.cjs');
const {parseStrictJson}=require('../strict-json.cjs');
const {poolOf,balance}=require('./routing.cjs');
const bucket=t=>['ds','kimi'].includes(t)?'go':t;
const gate=target=>'pi:quota:'+bucket(target)+':gate';
const exhausted=(get,target='agy')=>get(gate(target))?.exhausted===true;
// Positive percentages only influence ranking. A refill, however, can
// remove a hard gate. A rolled-back clock must not use a future refill.
const clockUncertain=(get,target,now)=>{
  const s=get(gate(target));
  return (s?.refillAt??s?.at)>now;
};
const key=(project,target)=>'pi:quota:'+bucket(target)+':'+hash(project);
function read(){
  if(process.env.SUMMON_PI_PIN_FILE)check(require('./windows-pin.cjs').approved('agy'),'AGY client changed');
  const exe=process.platform==='win32'?path.join(os.homedir(),'.local','bin','agy.exe'):'agy';
  return new Promise((resolve,reject)=>{
    const p=execFile(exe,['usage','--json'],{env:cliEnv(),cwd:root,windowsHide:true,timeout:20000,maxBuffer:65536},
      (err,out)=>err?reject(Error('usage metadata unavailable')):resolve(out));
    p.stdin?.end();
  });
}
const ttl=t=>t==="claude"?900000:300000;
const timely=(at,windows,now,target)=>now>=at&&now-at<ttl(target)&&windows.every(x=>x.resetAt==null||now<x.resetAt);
function current(get,project,now=Date.now(),target='agy'){
  const r=get(key(project,target));if(!r)return null;
  const global=get(gate(target));
  const latest=!global||global.at<r.at||(global.at===r.at&&
    (global.digest?global.digest===hash(JSON.stringify(r.windows)):global.exhausted===r.windows.some(w=>!w.remaining)));
  const empty=r.windows.some(x=>x.remaining===0),held=Boolean(global?.exhausted&&!empty);
  return {...r,fresh:latest&&!held&&r.windows.length>0&&timely(r.at,r.windows,now,target),
    ...(held?{held:true}:{}),exhausted:empty||held};
}
// Compare fractions directly. For example, .29 * 100 is slightly below
// 29 in binary floating point. Do not round a lower balance up to the line.
const belowWeeklyFloor=(remaining,line)=>remaining<line/100;
// A later five-hour-only observation must not clear a weekly stop.
// Preserve the last comparable fraction independently of display freshness.
const weeklyKey=(project,target)=>key(project,target)+':last-week';
function weeklyRemaining(get,project,target){
  const last=get(weeklyKey(project,target));
  return last?.remaining??get(key(project,target))?.windows.find(w=>w.id.endsWith('weekly'))?.remaining;
}
// Preserve a stop until a positive reading of the same window replaces it.
function limits(get,project,target,weekly,five,finish=0,inclusive=false){
  const data=current(get,project,Date.now(),target);
  const windows=[...(data?.windows||[])];
  for(const [suffix,k] of [['weekly',weeklyKey(project,target)],['5h',key(project,target)+':last-five']]){
    const previous=get(k);
    if(previous&&!windows.some(w=>w.id.endsWith(suffix)))windows.push({...previous,id:suffix});
  }
  const holds=[];
  for(const w of windows){
    const short=w.id.endsWith('5h'),week=w.id.endsWith('weekly');
    const line=short?five:week?weekly:0;
    const hard=w.remaining===0||belowWeeklyFloor(w.remaining,line)||(inclusive&&w.remaining===line/100);
    const reserve=week&&belowWeeklyFloor(w.remaining,finish);
    if(hard||reserve)holds.push({kind:short?'五小时':week?'周':'月',reset:w.resetAt,reserve:!hard});
  }
  if((data?.held||exhausted(get,target))&&!holds.some(x=>!x.reserve))holds.push({kind:'共享',reset:null});
  return {holds,fresh:!!data?.fresh,at:data?.at};
}
function snapshot(project,now){
  if(!fs.existsSync(path.join(root,'room.sqlite')))return null;
  return tx(get=>current(get,project,now),true);
}
async function update(project,exec=read,now=Date.now()){
  const data=parseStrictJson(await exec()).command?.data;
  const buckets=data?.groups?.flatMap(g=>g.buckets)||[];
  const windows=['gemini-5h','gemini-weekly'].map(id=>{
    const rows=buckets.filter(b=>b?.id===id),remaining=rows[0]?.remaining_fraction,resetAt=Date.parse(rows[0]?.reset_time);
    check(rows.length===1&&Number.isFinite(remaining)&&remaining>=0&&remaining<=1&&resetAt>now,'unknown quota format');
    return {id,remaining,resetAt};
  });
  return save('agy',project,'agy usage --json',windows,now);
}
// Window identities survive slot moves and partial responses. Only the
// last timestamp and stop bit per window cross project boundaries.
function combineGate(prior,db,shared,windows,signals,at,arrived){
  const slots=new Map((prior?.slots||[]).map(s=>[s.id,s]));
  let refillAt=prior?.refillAt??prior?.at??0;
  function note(id,time,empty){
    const prev=slots.get(id);
    if(prev&&prev.at>time){
      if(empty&&!prev.empty)refillAt=Math.max(refillAt,prev.at);
      return;
    }
    if(prev?.at===time&&!empty)return; // zero wins ties
    if(prev?.empty&&!empty)refillAt=Math.max(refillAt,arrived);
    slots.set(id,{id,at:time,empty});
  }
  if(prior&&!prior.slots){
    // Recover the old gate from matching metadata before overwriting a
    // local reading. No prompts, jobs or account identifiers are queried.
    const rows=db.prepare('SELECT v FROM records WHERE k GLOB ? AND k<>?');
    for(const {v} of rows.iterate(shared.slice(0,-'gate'.length)+'*',shared)){
      const r=JSON.parse(v);
      if(r?.at!==prior.at||!Array.isArray(r.windows)||
        prior.digest&&prior.digest!==hash(JSON.stringify(r.windows)))continue;
      for(const w of r.windows)note(w.id,r.at,w.remaining===0);
    }
    if(prior.exhausted&&![...slots.values()].some(s=>s.empty)){
      const ids=shared===gate('codex')?['5h','weekly']:['gemini-5h','gemini-weekly'];
      for(const id of ids)note(id,prior.at,true);
    }
  }
  for(const w of windows)note(w.id,at,w.remaining===0);
  for(const [id,empty] of signals)note(id,at,empty);
  const rows=[...slots.values()];
  const newest=!prior||prior.at<at||prior.at===at&&windows.some(w=>w.remaining===0);
  return {at:Math.max(at,prior?.at??0),exhausted:rows.some(w=>w.empty),refillAt,slots:rows,
    digest:newest?hash(JSON.stringify(windows)):prior.digest};
}
function save(target,project,source,windows,now,signals=[]){
  const shared=gate(target);
  return tx((get,put,del,db)=>{
    // Ordering uses the start of the observation. Its validity is checked
    // again at write time, after provider I/O and waiting for the lock.
    const arrived=Date.now();
    check(stamp(now)&&stamp(arrived)&&now<=arrived,'quota clock changed');
    if(!timely(now,windows,arrived,target))return {source,at:now,windows,fresh:false,
      exhausted:windows.some(w=>w.remaining===0),ignored:'expired'};
    const local=key(project,target),old=get(local);
    if(old?.at===now){
      // Never display a later, more permissive result for a tied observation.
      // Keep an exhausted window even if a contradictory reply arrives last.
      const prior=new Map(old.windows.map(w=>[w.id,w]));
      for(const w of windows){
        const prev=prior.get(w.id);
        if(!prev||prev.remaining>w.remaining)prior.set(w.id,w);
      }
      windows=[...prior.values()];
    }
    put(shared,combineGate(get(shared),db,shared,windows,signals,now,arrived));
    if(!old||old.at<=now){
      const week=windows.filter(w=>w.id.endsWith('weekly')).sort((a,b)=>a.remaining-b.remaining)[0];
      const prior=weeklyRemaining(get,project,target);
      if(week||prior!==undefined)put(weeklyKey(project,target),week||get(weeklyKey(project,target))||{remaining:prior});
      const short=windows.find(w=>w.id.endsWith('5h'));
      if(short)put(local+':last-five',short);
      put(local,{source,at:now,windows});
    }
    return current(get,project,arrived,target);
  });
}
function codexLimits(){
  if(process.env.SUMMON_PI_PIN_FILE)check(require('./windows-pin.cjs').approved('codex'),'Codex client changed');
  const {spawn}=require('node:child_process');
  const env=cliEnv();
  if(process.env.CODEX_HOME)env.CODEX_HOME=process.env.CODEX_HOME;
  const exe=require('../paths.cjs').locate('codex_cli')||(process.platform==='win32'?null:'codex');
  check(exe,'set CODEX_CLI');
  return new Promise((resolve,reject)=>{
    const p=spawn(exe,['app-server'],{cwd:root,env,windowsHide:true,stdio:['pipe','pipe','ignore']});
    const timeout=setTimeout(()=>{p.kill();fail()},20000);
    const fail=()=>{clearTimeout(timeout);reject(Error('rate limits unavailable'))};
    p.once('error',fail);p.once('exit',fail);p.stdin.on('error',fail);
    const send=o=>p.stdin.write(JSON.stringify(o)+'\n');
    let buf='',requested=false;
    p.stdout.setEncoding('utf8');
    p.stdout.on('data',chunk=>{
      buf+=chunk;
      if(buf.length>262144){p.kill();fail();return}
      const lines=buf.split('\n');buf=lines.pop();
      for(const line of lines){
        let x;try{x=parseStrictJson(line)}catch{continue}
        if(x?.id===1&&!requested&&x.result){
          requested=true;
          send({method:'initialized',params:{}});send({id:2,method:'account/rateLimits/read',params:{}});
        }
        if(x?.id===2&&requested){
          p.stdin.end();
          // A multi-bucket report must identify this client's bucket.
          const map=x.result?.rateLimitsByLimitId;
          const value=map==null?x.result?.rateLimits:map.codex;
          if(value)resolve(value);else fail();
        }
      }
    });
    send({id:1,method:'initialize',params:{clientInfo:{name:'summon_quota_check',version:'1'}}});
  });
}
async function updateCodex(project,exec=codexLimits,now=Date.now()){
  const r=await exec();
  check(r.limitId==null||r.limitId==='codex','unexpected quota bucket');
  const signals=[];
  if(r.rateLimitReachedType!==undefined){
    check(r.rateLimitReachedType===null||typeof r.rateLimitReachedType==='string'&&r.rateLimitReachedType,'unknown server limit');
    signals.push(['server',r.rateLimitReachedType!==null]);
  }
  if(r.spendControlReached!=null){
    check(typeof r.spendControlReached==='boolean','unknown spend state');
    signals.push(['spend',r.spendControlReached]);
  }
  const windows=[r.primary,r.secondary].filter(w=>w!=null).map(w=>{
    const {windowDurationMins:m,usedPercent:u,resetsAt:t}=w;
    check(Number.isSafeInteger(m)&&m>0&&Number.isFinite(u)&&u>=0&&u<=100&&
      Number.isSafeInteger(t)&&t*1000>now&&t*1000<8.64e15,'unknown rate limit format');
    return {id:m===10080?'weekly':m===300?'5h':m+'min',remaining:(100-u)/100,resetAt:t*1000};
  });
  check(new Set(windows.map(w=>w.id)).size===windows.length,'duplicate duration');
  check(windows.length||signals.some(([,empty])=>empty),'no windows');
  return save('codex',project,'codex account/rateLimits/read',windows,now,signals);
}
module.exports={limits,save,ttl,bucket,belowWeeklyFloor,weeklyRemaining,snapshot,update,updateCodex,current,exhausted,clockUncertain,remember,policies,constrain,policyChanged};

// One anonymous subscription constraint per canonical pool in this ledger.
// Persist observations separately from a tentative reservation: a rejected
// request must not roll back the very reading that caused the rejection.
const policyKey=r=>'pi:pool:'+hash(poolOf(r));
const stamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8.64e15;
function snapshotOf(quota,now){
  if(!quota||balance([{quota}],[],now).reason==='quota_invalid')return;
  const {remaining,limit,resetAt,observedAt,source,unit='calls',maxAgeMs=300000}=quota;
  return {remaining,limit,resetAt,observedAt,source,unit,maxAgeMs};
}
function same(a,b){
  return ['remaining','limit','resetAt','observedAt','unit','maxAgeMs'].every(k=>a[k]===b[k]);
}
// Undated deadlines are ceilings, not proof of renewal. Keep each distinct
// ceiling until a verified observation strictly later than that deadline.
// The local route's own earlier cutoff is still enforced by constrain().
function mergeExpiry(p,r,now){
  const at=r.subscriptionObservedAt;
  const unknown=new Set(p.undated||[]);
  if(stamp(p.expiresAt)&&!p.undated){
    if(stamp(p.asOf))p.datedExpiresAt=p.expiresAt;
    else unknown.add(p.expiresAt);
  }
  if(stamp(at)&&at<=now){
    if(!stamp(p.asOf)||at>p.asOf){
      p.asOf=at;p.datedExpiresAt=r.expiresAt;
    }else if(at===p.asOf)p.datedExpiresAt=Math.min(p.datedExpiresAt,r.expiresAt);
  }else unknown.add(r.expiresAt);
  p.undated=[...unknown].filter(t=>t>=(p.asOf??0)).sort((a,b)=>a-b);
  p.expiresAt=Math.min(p.undated[0]??Infinity,p.datedExpiresAt??Infinity);
}
// Stable under retries and switches between config files. A timestamp that
// was in the future when first seen is never promoted by the passage of time.
// Only the fingerprint and the first local rejection time are retained.
function doubt(p,kind,value,at){
  const id=hash(JSON.stringify([kind,value]));
  if(!p.rejected?.includes(id)){
    p.rejected=[...(p.rejected||[]),id];
    p[kind+'Hold']=Math.max(p[kind+'Hold']??0,at);
  }
}
function merge(p,r,seen,now){
  const at=r.subscriptionObservedAt;
  if(stamp(r.expiresAt)){
    // An already accepted observation can be ahead after a clock rollback.
    // Don't disqualify it forever. The clock gate below still applies.
    if(stamp(at)&&at>seen&&!(p.asOf>=at))doubt(p,'subscription',at,seen);
    const denied=p.rejected?.includes(hash(JSON.stringify(['subscription',at])));
    mergeExpiry(p,denied?{...r,subscriptionObservedAt:undefined}:r,Math.max(now,p.asOf??0));
  }else if(r.expiresAt!==undefined)doubt(p,'subscription','invalid',seen);
  if(r.quota!==undefined){
    const at=r.quota?.observedAt;
    const q=snapshotOf(r.quota,stamp(at)?at:now);
    if(!q)doubt(p,'quota',['invalid',hash(JSON.stringify(r.quota))],seen);
    else if(at>seen&&!(p.quota?.observedAt>=at))doubt(p,'quota',at,seen);
    else if(!p.rejected?.includes(hash(JSON.stringify(['quota',at])))){
      if(!p.quota||p.quota.observedAt<at){
        p.quota=q;delete p.conflict;
      }else if(p.quota.observedAt===at&&!same(q,p.quota))p.conflict=true;
    }
  }
}
// Remember only crossed boundaries, not a clock tick on each UI refresh.
// An omitted config still crosses those boundaries for a known pool.
function elapsed(p,now){
  const q=p.quota;
  if(stamp(p.expiresAt)&&p.expiresAt<=now)p.elapsed=Math.max(p.elapsed??0,p.expiresAt);
  if(q&&(now>=q.resetAt||now-q.observedAt>(q.maxAgeMs??300000)))
    p.staleThrough=Math.max(p.staleThrough??0,q.observedAt);
}
// A read-only view must never enroll its input. If an ALREADY enrolled
// window elapsed while previewing, remember only that boundary for the
// next local transaction. A separate doctor process cannot write history.
const crossed=new Map();
function enrolled(key,p,now,preview){
  const prior=crossed.get(key);
  if(prior){
    if((p.elapsed??-1)>=prior.elapsed&&(p.staleThrough??-1)>=prior.staleThrough)crossed.delete(key);
    else for(const k of ['elapsed','staleThrough'])if(prior[k]>(p[k]??-1))p[k]=prior[k];
  }
  if(preview){
    const {elapsed:until,staleThrough}=p;
    elapsed(p,now);
    if(until!==p.elapsed||staleThrough!==p.staleThrough)
      crossed.set(key,{elapsed:p.elapsed??-1,staleThrough:p.staleThrough??-1});
  }
  return p;
}
// One reducer for read-only preflight and writable enrollment. Re-read under
// BEGIN IMMEDIATE before merging concurrent files. No I/O inside this reducer.
function policies(get,routes,seen,now,put){
  const pools=new Map();
  for(const r of routes){
    const key=policyKey(r);
    if(!pools.has(key))pools.set(key,enrolled(key,get(key)||{},now,!put));
    if(r.authorized===true&&r.billing==='subscription')merge(pools.get(key),r,seen,now);
  }
  for(const [key,p] of pools){
    elapsed(p,now);
    if(put&&JSON.stringify(p)!==JSON.stringify(get(key)||{}))put(key,p);
  }
  return key=>pools.get(key);
}
// The display can share a read snapshot with a writer if enrollment
// would be a no-op. Use the very same reducer, including crossed clocks.
// Never commit the preview. The writer re-reads bindings and constraints.
function policyChanged(get,routes,seen,allowed){
  const now=Date.now(),active=routes.filter(r=>allowed(get,r));
  const preview=policies(get,active,Math.min(seen,now),now);
  return active.some(r=>{
    const key=policyKey(r);
    return JSON.stringify(preview(key))!==JSON.stringify(get(key)||{});
  });
}
function remember(routes,seen=Date.now(),allowed=()=>true){
  if(routes.length)tx((get,put)=>policies(get,routes.filter(r=>allowed(get,r)),Math.min(seen,Date.now()),Date.now(),put));
}
function constrain(get,r,now=Date.now()){
  const p=get(policyKey(r));if(!p)return r;
  const next={...r};
  // The merged clock gate below supersedes the raw preflight check.
  delete next.subscriptionObservedAt;
  const q=p.quota;
  if(q){
    next.quota=q;
    if(p.conflict)next.quotaConflict=true;
    if(q.observedAt<=p.staleThrough)next.staleQuota=true;
  }
  if(p.quotaHold!==undefined&&!(q?.observedAt>p.quotaHold))next.quotaConflict=true;
  if(stamp(p.expiresAt)){
    // Enforce an older route's own deadline on that route alone. It cannot
    // undo a verified renewal on another member of the same pool.
    next.localExpired=r.expiresAt!==undefined&&(!stamp(r.expiresAt)||r.expiresAt<=now||r.expiresAt<=p.elapsed);
    next.expiresAt=p.expiresAt<=p.elapsed?0:p.expiresAt;
  }
  if(p.asOf>now||p.subscriptionHold!==undefined&&!(p.asOf>p.subscriptionHold))next.unverified=true;
  return next;
}
