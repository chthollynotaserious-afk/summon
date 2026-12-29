'use strict';
// One explicit send => at most one hidden worker. No daemon, scheduling, IDE
// connection, automatic model selection or implicit forwarding of replies.
const {spawn}=require('node:child_process');
const path=require('node:path');
const {tx,check,hash,root}=require('./store.cjs');
const db=require('./room.cjs'),work=require('./work.cjs'),relay=require('./summon.cjs');
const generation=require('./generation.cjs');
const scope=require('./scope.cjs');
const implementation=require('./implementation.cjs');
const now=()=>new Date().toISOString();
const MAX_TEXT=4096;

function notStarted(token){
  // Only a reservation that nobody claimed may be settled this way.
  try{db.finish(token,{state:'failed',local:'not_started',error:'launch_failed'},true,true);}
  catch{/* Already claimed or storage unavailable. Never dispatch a replacement. */}
}
async function input(){
  let raw='';
  process.stdin.setEncoding('utf8');
  for await(const chunk of process.stdin){
    raw+=chunk;
    check(raw.length<=1024*1024,'request too large');
  }
  return JSON.parse(raw.replace(/^\uFEFF/,''));
}
async function worker(){
  const token=await input();
  const control=new AbortController();
  for(const s of ['SIGINT','SIGTERM'])process.once(s,()=>control.abort());
  try{await relay.shared(token,control.signal,true);}
  catch{notStarted(token);}
}
function launch(token){
  const env={...relay.cliEnv(),SUMMON_ROOM_HOME:path.resolve(root)};
  const config=require('./paths.cjs').localConfigEnv();
  if(config)env.SUMMON_LOCAL_CONFIG=path.resolve(config);
  for(const name of ['CODEX_HOME','CODEX_CLI'])
    if(process.env[name])env[name]=path.resolve(process.env[name]);
  return new Promise(resolve=>{
    let child;
    const failed=()=>{
      notStarted(token);
      resolve({id:token.id,state:'unconfirmed'});
    };
    try{
      // The one-use ticket goes over a private pipe, never argv or the environment.
      child=spawn(process.execPath,[__filename,'_worker'],{env,cwd:__dirname,
        windowsHide:true,detached:true,stdio:['pipe','ignore','ignore']});
      child.once('error',failed);
      child.stdin.once('error',failed);
      child.stdin.end(JSON.stringify(token),err=>{
        if(err)return failed();
        child.unref();
        resolve({id:token.id,state:'queued'});
      });
    }catch{failed();}
  });
}
function summarize(r,get){
  const stale=db.staleIds(r,get);
  const done=new Map(r.events.filter(e=>e.type==='receipt').map(e=>[e.id,e]));
  return r.events.filter(e=>e.type==='grant').map(e=>{
    const job=get('job:'+e.id),receipt=done.get(e.id);
    const result=receipt?.result;
    const pending=job.state==='queued'||job.state==='running';
    const state=pending&&Date.now()>=job.expires?'unconfirmed':stale.has(e.id)?
      (pending?'stopping':'stale'):result?.state??job.state;
    const room=job.request.room;
    const draft=implementation.inspect(get,room,e.id);
    if(draft?.state==='staged'){
      const offline=require('./offline.cjs').summary(get,{room,revision:r.revision,id:e.id,candidate:draft.candidate});
      if(offline)draft.offline=offline;
    }
    return {id:e.id,target:e.target,model:e.model,effort:e.effort,feedback:e.feedback,
      parent:e.parent,step:e.step,resume:e.resume,depends:e.depends,
      draft,
      children:e.children?{...e.children,used:r.events.filter(x=>x.type==='grant'&&x.parent===e.id).length}:undefined,
      files:e.aliases,state,queued:e.at,finished:receipt?.at,
      provider:result?.provider,tokens:result?.tokens,cleanup:result?.localSession,
      local:result?.local,remote:result?.remote,error:result?.error,
      digest:result?.output?hash(result.output):undefined,
      evidence:result?.evidence?.map(({name,kind,sha256,transport,via,seconds,source,timing,tool_events})=>({
        name,kind,sha256,transport,via,seconds,source,actual:timing?.actual,
        frame:timing?.frame,pts:timing?.pts,time_base:timing?.time_base,
        read_file_seen:tool_events?.includes('read_file')===true,perception:'unverified'
      }))};
  });
}
function decision(q){
  const {conclusion='',basis='',adopted=[]}=q;
  check(q.authorized===true&&[conclusion,basis].every(s=>typeof s==='string'&&s.length<=MAX_TEXT));
  check(Array.isArray(adopted)&&new Set(adopted).size===adopted.length&&(!adopted.length||conclusion.trim()));
  return {conclusion,basis,adopted};
}
function local(action,q){
  const {room,revision,id}=q;
  check(['status','result','stop','close','trace','handoff','recover'].includes(action),'unknown action');
  return tx((get,put,del)=>{
    const key=db.roomKey(room,true),saved='trace:'+room,archive=get(saved);
    if(archive){
      check(archive.revision===revision,'wrong revision');
      if(action==='trace')return {...archive,current:work.current(get,archive.binding),generation:generation.status(get,room)};
      if(action==='close')check(JSON.stringify(archive.decision)===JSON.stringify(decision(q)),'different decision already recorded');
      return {room,state:'closed'};
    }
    const r=get(key);
    check(r&&r.revision===revision,'unknown exchange or wrong revision');
    const turns=summarize(r,get);
    if(action==='handoff'||action==='recover')return scope.handoff(action,q,r,get,put,turns);
    if(action==='status')return {room,revision,state:work.current(get,r.binding)?'open':'stale',turns,
      budget:r.budget?{limit:r.budget,used:turns.length}:undefined,handoff:scope.status(r,get),generation:generation.status(get,room)};
    if(action==='trace')return {room,state:'open'};
    const selected=turns.find(t=>t.id===id);
    if(action==='result'){
      check(q.authorized===true&&selected,'no such turn');
      if(selected.state!=='returned')return {id,state:selected.state};
      return r.events.find(e=>e.id===id&&e.type==='receipt').result;
    }
    if(action==='stop'){
      check(q.authorized===true&&selected,'no such turn');
      const j=get('job:'+id);
      if(!j.cancelled){
        j.cancelled=true;
        if(selected.draft?.offline)require('./offline.cjs').revoke(get,put,selected.draft.candidate);
        if(j.generation)generation.revoke(get,put,room,id);
        r.events.push({type:'grant_revoked',id,at:now()});
        if(j.state==='queued'){
          j.state='finished';
          work.end(get,put,j.work,id,'stopped','not_started');
          delete j.request.prompt;
          delete j.request.context;
          r.events.push({type:'receipt',id,at:now(),target:j.request.target,
            result:{state:'stopped',local:'not_started'}});
        }
        put('job:'+id,j);
        put(key,r);
      }
      return {id,state:j.state==='running'?'stopping':'stale'};
    }
    const accepted=decision(q);
    check(accepted.adopted.every(v=>turns.some(t=>t.id===v&&t.state==='returned')),'cannot adopt an invalid turn');
    // A crash is not evidence of cancellation. Unresolved work stays inspectable
    // until the local work-control reconciliation has explicitly cleared it.
    const binding=get(r.binding.key);
    for(const t of turns){
      const job=get('job:'+t.id);
      implementation.checkClose(get,room,t.id,accepted.adopted.includes(t.id));
      check(job?.request.room===room,'wrong exchange');
      check(!binding?.active[hash(t.id)],'work still running or unconfirmed');
      if(job.state!=='finished')check(binding?.reconciled>job.work.epoch,'unconfirmed job');
      if(job.generation&&accepted.adopted.includes(t.id))
        check(generation.completed(get,room,t.id),'generation not verified');
      if(!accepted.adopted.includes(t.id))require('./candidates.cjs').drop(get,put,del,job,t.id);
      put('spent:'+hash(t.id),true);
      del('job:'+t.id);
    }
    // Commit the final record and discard temporary contents in one transaction.
    if(get('generation:'+room)?.state==='ready')generation.revoke(get,put,room);
    put(saved,{room,revision,binding:r.binding,closed:now(),turns,decision:accepted,budget:r.budget,
      handoff:r.handoff?{seq:r.handoff.seq,digest:r.handoff.digest,used:r.handoff.used}:undefined});
    del('files:'+room);
    del(key);
    return {room,state:'closed',turns:turns.length};
  },!['stop','close','handoff'].includes(action));
}
function recent(){
  if(!require('node:fs').existsSync(path.join(root,'room.sqlite')))return [];
  // Recover the scope after restarting without ever listing prompts, replies,
  // other histories, subscription details or material paths.
  return tx((_get,_put,_del,db)=>db.prepare(`
    SELECT substr(k,instr(k,':')+1) AS room, json_extract(v,'$.revision') AS revision,
           CASE WHEN k GLOB 'trace:*' THEN 'closed' ELSE 'open' END AS state,
           json_extract(v,'$.closed') AS closed
    FROM records WHERE k GLOB 'background:*' OR k GLOB 'trace:*'
    ORDER BY rowid DESC LIMIT 25`).all(),true);
}
async function run(action,q,signal){
  if(action?.startsWith('offline_'))return require('./offline.cjs').run(action,q,signal);
  if(action==='list')return recent();
  if(['stage','draft','verify','discard','recover_draft'].includes(action))return implementation.run(action,q);
  if(['preview','approve','revoke','refresh'].includes(action))return generation.local(action,q);
  if(action==='open'){
    check(q.authorized===true&&!(q.file&&q.files),'choose a single media source or a file list');
    if(q.file)return require('./frames.cjs')(q,true);
    return db.publish({...q,files:q.files??[]},undefined,true);
  }
  if(action==='send'||action==='find'){
    check(!q.checkpoint&&!q.retain&&!q.ops?.length&&!q.cache_result&&!q.lookup_only,'background turns are isolated');
    if(action==='find')return db.grant({...q,id:q.id??require('node:crypto').randomUUID()},true,true);
    if(q.generation)check(q.mode==='raw'&&typeof q.generation==='string','invalid generation scope');
    const ticket=db.grant(q,true);
    return ticket.state?ticket:launch(ticket);
  }
  return local(action,q);
}
module.exports={run,worker};
if(require.main===module){
  const cmd=process.argv[2];
  const control=new AbortController();
  if(cmd==='offline_run'){
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>control.abort());
  }
  const main=cmd==='_worker'?worker():(cmd==='list'?run(cmd):input().then(q=>run(cmd,q,control.signal))).then(v=>console.log(JSON.stringify(v)));
  main.catch(e=>{
    // Never echo malformed JSON, provider errors, local paths or grant data.
    const message=e.constructor===Error&&/^[a-z0-9 ,.:_-]{1,120}$/i.test(e.message)?e.message:'request or storage error';
    if(cmd!=='_worker')console.error(JSON.stringify({state:'rejected',error:message}));
    process.exitCode=1;
  });
}
