'use strict';
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {hash,check,tx}=require('./store.cjs');
const work=require('./work.cjs');
const project=require('./project.cjs');
const candidates=require('./candidates.cjs');
const scope=require('./scope.cjs');
// Room tools, simulation and paid generation are build-specific and live only
// in this fixed sibling module. Its public form offers none of them.
const generation=require('./generation.cjs');
const sourceText=new Set(['.txt','.md','.py','.js','.mjs','.cjs','.ts','.tsx','.jsx','.css','.go','.rs','.java','.c','.cpp','.h','.diff','.patch']);
// MCP text requests share the same transaction and ID namespace as room grants.
// A crash leaves an unresolved reservation. Never infer that a retry is safe.
const textKey=id=>'text:'+hash(id);
const sessionKey=checkpoint=>'session:'+hash(checkpoint);
// A retained turn depends on the earlier conversation, never on later turns.
// Only the first invalid turn number is needed, even for a long conversation.
function obsolete(get,entry,id){
  if(entry.state==='stale'||!work.current(get,entry.work??work.original(id)))return true;
  const from=entry.session&&get(entry.session)?.invalidFrom;
  return from!==undefined&&from!==null&&(entry.turn??0)>=from;
}
function reserveText(q,assets){
  check(typeof q.id==='string'&&q.id.trim()===q.id&&q.id.length>0&&q.id.length<=256,'invalid task id');
  check(q.authorized===true&&(!q.disposable||!q.cache_result&&!q.retain&&!q.checkpoint),'invalid authorization or retention');
  const key=textKey(q.id);
  const fingerprint=hash(JSON.stringify([q.target,q.model,q.effort,q.mode,q.prompt,
    !!q.retain,!!q.disposable,q.checkpoint??null,!!q.credits_off_confirmed,!!q.cache_result,
    ...(q.work?[[q.work.id,q.work.epoch]]:[]),...(assets?[assets]:[]),...(q.allocation?[q.allocation]:[])]));
  return tx((get,put,del,db)=>{
    // An explicitly shared work scope also catches exact replays with a new ID.
    // Unrelated work and distinct models are intentionally independent.
    const link=q.work&&!q.checkpoint?'same:'+fingerprint:null;
    const original=link&&get(link);
    const own=get(key);
    if(!own&&(get('job:'+q.id)||get('spent:'+hash(q.id))))return {state:'conflict'};
    const old=own||(original&&get(original));
    if(old){
      if(old.fingerprint!==fingerprint)return {state:'conflict'};
      if(obsolete(get,old,q.id))return {state:'stale'};
      return {state:'duplicate',previous:old.state,...(old.result?{existing:old.result}:{})};
    }
    if(q.lookup_only===true)return {state:'miss'};
    const previous=q.checkpoint&&get(sessionKey(q.checkpoint));
    if(previous){
      if(!work.current(get,previous.work)||previous.invalid)return {state:'stale'};
      if(previous.busy)return {state:'busy'};
      if(q.work&&(previous.work.key!=='work:'+hash(q.work.id)||previous.work.epoch!==q.work.epoch))
        return {state:'conflict'};
    }
    if(q.local_reason&&['claude','agy'].includes(q.target)){
      const policy=require('./policy.cjs');
      try{policy.capacity(db,q.target,q.allocation)}
      catch(e){if(!policy.isCapacity(e))throw e;return {state:'blocked',error:e.message,local:'not_started',fallback:false}}
    }
    const ref=previous?.work||work.bind(get,q);
    work.begin(get,put,ref,q.id);
    const session=q.checkpoint?sessionKey(q.checkpoint):undefined;
    const turn=session?(previous?.turn??0)+1:q.retain?0:undefined;
    if(session)put(session,{work:ref,busy:true,turn});
    put(key,{fingerprint,state:'unresolved',work:ref,session,turn});
    if(q.local_reason)require('./monitor.cjs').mark(put,q,'running');
    if(link)put(link,key);
    return null;
  });
}
function finishText(id,result,cache){
  return tx((get,put)=>{
    const key=textKey(id),entry=get(key);
    if(!entry||!['stale','unresolved'].includes(entry.state))return {state:'stale'};
    work.end(get,put,entry.work,id,result.state,result.local);
    if(result.checkpoint)entry.session=sessionKey(result.checkpoint);
    const stale=obsolete(get,entry,id);
    if(entry.session){
      const previous=get(entry.session);
      put(entry.session,{work:entry.work,turn:entry.turn,invalidFrom:previous?.invalidFrom,
        invalid:stale||previous?.invalid===true||result.state!=='returned'||!result.checkpoint});
    }
    if(stale)result={state:'stale'};
    entry.state=result.state;
    const tracked=get('monitor:'+hash(id));
    if(tracked)require('./monitor.cjs').mark(put,tracked,result.state);
    if(cache&&result.state==='returned'&&result.output?.trim())entry.result=result;
    put(key,entry);
    return result;
  });
}
function textStatus(id,invalidate=false,stop=false){
  return tx((get,put)=>{
    const key=textKey(id),entry=get(key);
    if(!entry)return {state:'unknown'};
    if(invalidate){
      entry.state='stale';
      delete entry.result;
      if(entry.session){
        const old=get(entry.session)||{};
        put(entry.session,{...old,work:entry.work,invalid:true,
          invalidFrom:Math.min(old.invalidFrom??Infinity,entry.turn??0)});
      }
      put(key,entry);
    }else if(stop&&entry.state==='unresolved'){
      entry.stop=true;
      put(key,entry);
    }
    // An ID alone is not sufficient to retrieve a saved answer across processes.
    return obsolete(get,entry,id)?{state:'stale'}:
      entry.stop&&entry.state==='unresolved'?{state:'stopping'}:
      {state:'unknown',previous:entry.state,reusable:!!entry.result};
  });
}
function textActive(id){
  return tx(get=>{
    const entry=get(textKey(id));
    return entry?.state==='unresolved'&&!entry.stop&&work.current(get,entry.work)&&
      (!entry.session||!get(entry.session)?.invalid);
  },true);
}
async function runText(q,signal,assets){
  const denied=require('./policy.cjs').local(q);
  if(denied)return denied;
  const relay=require('./summon.cjs').relay;
  if(q.id===undefined){
    check(!q.work&&!q.cache_result&&!q.lookup_only&&!q.checkpoint,'task id required');
    return relay(q,signal);
  }
  const prior=reserveText(q,assets);
  if(prior)return prior;
  let result;
  try{result=await work.watch(signal,()=>textActive(q.id),s=>relay(q,s));}
  catch{result={state:'unknown',error:'launch_or_cleanup_failed'};}
  return finishText(q.id,result,q.cache_result&&!q.disposable);
}
function snapshot(files){
  check(Array.isArray(files)&&files.length<=24);
  let total=0;
  return files.map(({file,kind,source,seconds},i)=>{
    const ext=path.extname(file).toLowerCase();
    const mime=sourceText.has(ext)?'text/plain':
      ({'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.mp4':'video/mp4','.wav':'audio/wav'})[ext];
    const st=fs.lstatSync(file);
    check(mime&&st.isFile()&&st.size>0&&(total+=st.size)<=32*1024*1024,'unsupported or oversized file');
    const b=fs.readFileSync(file);
    check(b.length===st.size);
    if(mime==='text/plain'){
      const t=new TextDecoder('utf-8',{fatal:true}).decode(b);
      check(!path.basename(file).startsWith('.')&&b.length<=64000&&!/\0|PRIVATE KEY|Bearer\s+\S+|(?:password|api[_-]?key|token|client_secret)["']?\s*[:=]|sk-[\w-]{16}/i.test(t),'sensitive or long text');
    }else check(mime==='image/png'?b.subarray(0,8).toString('hex')==='89504e470d0a1a0a':
      mime==='image/jpeg'?b[0]===255&&b[1]===216:mime==='video/mp4'?b.toString('ascii',4,8)==='ftyp':b.toString('ascii',8,12)==='WAVE','format mismatch');
    if(kind)check(kind==='frame'&&mime.startsWith('image/')&&/^[a-f0-9]{64}$/.test(source)&&Number.isFinite(seconds)&&seconds>=0);
    return {name:'asset'+i+ext,mime,kind:kind||mime.split('/')[0],...(kind?{source,seconds}:{}),sha256:hash(b),data:b.toString('base64')};
  });
}
// A distinct key namespace keeps CLI-only exchanges invisible even to an
// already running older IDE plugin that does not know about background work.
const roomKey=(id,background)=> (background?'background:':'room:')+id;
function publish(q,media,background=false){
  check(q.authorized===true);
  if(background&&q.budget!==undefined)check(Number.isSafeInteger(q.budget)&&q.budget>0&&q.budget<=1000,'invalid call limit');
  check(q.project===undefined&&q.project_pin===undefined,'declare project on turn');
  const required=project.required(q.required_rules);
  const files=snapshot(q.files);
  if(media)for(const [i,f] of files.entries()){
    if(f.kind==='frame'){
      const {position,frame,actual,pts}=media.positions[i];
      f.timing={position,frame,actual,pts,time_base:media.time_base,origin_pts:media.origin_pts};
    }
    if(f.kind==='audio')Object.assign(f,{source:media.source,conversion:'mono 16000 Hz PCM'});
  }
  const manifest=files.map(({data,...m})=>m);
  const declaration=required.length?{required_rules:required}:{};
  const header={manifest,...(media?{media}:{}),...declaration};
  const revision=hash(JSON.stringify(media||required.length?header:manifest)),room=randomUUID();
  header.revision=revision;
  return tx((get,put)=>{
    put('files:'+room,files);
    const binding=background?work.bind(get,{id:room,work:q.work}):undefined;
    put(roomKey(room,background),{...header,events:[],closed:false,binding,budget:background?q.budget:undefined});
    return {room,...header,...(background?{work:q.work??{id:room,epoch:0}}:{})};
  });
}
function access(q,fn,background=false){
  return tx((get,put)=>{
    const k=roomKey(q.room,background),r=get(k);
    check(r&&r.revision===q.revision,'unknown room or stale revision');
    const log=e=>{r.events.push({at:new Date().toISOString(),...e});put(k,r)};
    return fn(r,get,put,log);
  });
}
// A grant can only cite earlier feedback. One forward pass covers all descendants,
// including grants created before a source was invalidated.
function staleIds(r,get){
  const ids=new Set(r.events.filter(e=>e.type==='grant_revoked').map(e=>e.id));
  for(const e of r.events)if(e.type==='grant'&&(r.closed||!work.current(get,e.work??work.original(e.id))||
    (e.parent&&ids.has(e.parent))||e.depends?.some(id=>ids.has(id))||e.feedback?.some(id=>ids.has(id))))ids.add(e.id);
  return ids;
}
function inspect(q){return access(q,(r,get)=>{
  const stale=staleIds(r,get);
  for(const e of r.events)if(e.type==='receipt'&&stale.has(e.id))e.result={...e.result,state:'stale'};
  return r;
})}
function revoke(q){return access(q,(r,g,p,log)=>{
  if(!r.closed){
    r.closed=true;
    require('./dialogue.cjs').closeRoom(q.room,g,p);
    log({type:'revoked'});
  }
  return {closed:true};
})}
function read(q){return access(q,(r,get,p,log)=>{
  check(!r.closed);
  const f=get('files:'+q.room).find(x=>x.name===q.name);
  check(f&&hash(Buffer.from(f.data,'base64'))===f.sha256);
  log({type:'codex_fetch',name:f.name,sha256:f.sha256});
  return f;
})}
function cancel(q){
  return job(q,(j,r,g,log)=>{
    j.cancelled=true;
    log({type:'grant_revoked',id:q.id});
    return {cancelled:true,previous:j.state};
  });
}
function note(q){
  check(q.authorized===true&&typeof q.text==='string'&&q.text.trim()&&q.text.length<=8000);
  return access(q,(r,g,p,log)=>{
    check(!r.closed);
    log({type:'note',id:randomUUID(),target:'codex',text:q.text});
    return r.events.at(-1);
  });
}
function purge(q){
  check(q.authorized===true);
  return tx((get,put,del)=>{
    const k='room:'+q.room,r=get(k);
    check(r&&r.closed&&r.revision===q.revision,'revoke this revision first');
    for(const e of r.events.filter(e=>e.type==='grant')){
      const key='job:'+e.id,j=get(key);
      check(j?.request?.room===q.room&&j.state!=='running','active or unresolved job');
      put('spent:'+hash(e.id),true);
      del(key);
    }
    require('./dialogue.cjs').closeRoom(q.room,get,put,del);
    del('files:'+q.room);
    del('simulation:'+q.room);
    del(k);
    return {purged:true};
  });
}
function selectedFiles(q,r,background){
  const aliases=q.include===undefined?(background?[]:r.manifest.map(f=>f.name)):q.include;
  check(Array.isArray(aliases)&&new Set(aliases).size===aliases.length&&aliases.every(n=>r.manifest.some(f=>f.name===n)),'invalid file selection');
  return aliases;
}
function project_preview(raw,background=false){
  check(raw.authorized===true,'explicit local read required');
  const q=project.task(raw);
  if(q.room!==undefined){
    check(q.files===undefined&&q.file===undefined,'invalid project source');
    return tx(get=>{
      const r=get(roomKey(q.room,background));
      check(r&&r.revision===q.revision&&!r.closed&&(!background||work.current(get,r.binding)),'unknown room or stale revision');
      const aliases=selectedFiles(q,r,background);
      return project.build(q,r.manifest.filter(f=>aliases.includes(f.name)),r.revision,r.required_rules,true);
    },true);
  }
  check(!background&&q.include===undefined&&q.revision===undefined&&q.file===undefined,'invalid project source');
  const files=onceFiles(q);
  return project.build(q,files,onceRevision(files),[],true);
}
function grant(q,background=false,lookup=false){
  check(!Object.hasOwn(q,'projectInfo'),'invalid project source');
  q=project.task(q);
  if(!lookup){const denied=require('./policy.cjs').local({...q,lookup_only:false});check(!denied,denied?.error)}
  check(!lookup||background&&!q.generation,'invalid lookup');
  check(q.authorized===true&&(['claude','agy'].includes(q.target)||background&&q.target==='codex')&&typeof q.id==='string'&&/^[\w-]{1,80}$/.test(q.id));
  const ops=q.ops||[];
  check(typeof q.prompt==='string'&&q.prompt.length<=120000&&new Set(ops).size===ops.length);
  check(Array.isArray(ops)&&ops.every(n=>generation.tools.includes(n))&&(!ops.length||generation.toolsAllowed(q)));
  check([q.model,q.effort,q.prompt].every(s=>typeof s==='string'&&s.trim()&&!s.startsWith('-'))&&['raw','creative','engineering'].includes(q.mode));
  check(lookup||q.target!=='claude'||q.credits_off_confirmed===true,'confirm credits first');
  return access(q,(r,get,put,log)=>{
    check(!r.closed&&!get('spent:'+hash(q.id))&&!get(textKey(q.id)),'closed or duplicate');
    const taken=get('job:'+q.id);
    if(!background)check(!taken,'closed or duplicate');
    const aliases=selectedFiles(q,r,background);
    if(background){
      check(!ops.length&&r.binding&&work.current(get,r.binding),'work taken over or superseded');
      if(!q.generation)check(get('generation:'+q.room)?.id!==q.id,'reserved generation turn');
      if(q.work){
        const ref=work.bind(get,q);
        check(ref.key===r.binding.key&&ref.epoch===r.binding.epoch,'wrong work scope');
      }
    }
    if(project.active(q)||r.required_rules?.length){
      check(q.files===undefined&&q.file===undefined,'invalid project source');
      q=project.build(q,r.manifest.filter(f=>aliases.includes(f.name)),r.revision,r.required_rules);
    }
    const feedback=q.feedback||[];
    check(Array.isArray(feedback)&&feedback.length<=8);
    const stale=staleIds(r,get);
    const context=feedback.map(id=>{
      const e=r.events.find(x=>x.id===id&&(x.type==='note'||x.type==='receipt'&&x.result.state==='returned'));
      check(e&&!stale.has(id),'feedback unavailable');
      if(background&&get('job:'+id)?.generation)check(generation.completed(get,q.room,id),'generation not verified');
      return {id,target:e.target,text:e.text||e.result.output};
    });
    check(JSON.stringify(context).length<=64000);
    const ticket=randomUUID();
    const plan=generation.simulation(q,ops);
    const planHash=hash(JSON.stringify([q.revision,plan?.model||'mock',plan?.prompt||q.prompt,1,...(background&&q.generation?[q.generation]:[])]));
    const {room,revision,id,target,model,effort,prompt,mode,credits_off_confirmed}=q;
    const ref=background?r.binding:work.bind(get,q);
    const children=background?scope.policy(q):undefined;
    const signature=(q.work||background)?hash(JSON.stringify([ref,target,model,effort,mode,prompt,
      [...aliases].sort(),feedback,[...ops].sort(),planHash,...(q.projectInfo?[q.projectInfo.pin]:[]),...(q.allocation?[q.allocation]:[]),
      ...(background&&(children||q.parent!==undefined||q.resume!==undefined)?[children,q.parent,q.step,q.resume]:[])])):undefined;
    if(background&&taken&&!r.events.some(e=>e.type==='grant'&&e.id===id&&e.signature===signature))
      return {state:'conflict',id};
    if(signature&&!lookup){
      const same=r.events.findLast(e=>e.type==='grant'&&e.signature===signature);
      if(same){
        const previous=get('job:'+same.id);
        if(stale.has(same.id))return {state:'stale',id:same.id};
        if(background||previous?.state!=='ready'||previous.expires>Date.now()){
          const receipt=r.events.find(e=>e.type==='receipt'&&e.id===same.id)?.result;
          return {state:'duplicate',id:same.id,previous:receipt?.state??previous?.state??'unknown',
            ...(!background&&receipt?.state==='returned'&&previous.expires>Date.now()?{existing:receipt}:{})};
        }
      }
    }
    let hint,tools=ops;
    if(background){
      const note=scope.validate(q,r,get,aliases,feedback,stale);
      if(note)context.push(note);
      check(JSON.stringify(context).length<=64000,'context too long');
      if(q.generation)tools=generation.bind(get,q,r);
      else{
        hint=q.projectInfo?null:candidates.prepare(q,ref,aliases,feedback);
        const review=candidates.review(get,q,r,hint,staleIds,lookup);
        if(review)return review;
        candidates.add(get,put,hint,room,id);
      }
      if(note)r.handoff.used=id;
      check(!r.budget||r.events.filter(e=>e.type==='grant').length<r.budget,'room call budget spent');
      work.begin(get,put,ref,id);
    }
    put('job:'+id,{ticket,ops:tools,planHash,plan,work:ref,hintKey:hint?.key,peerHintKey:hint?.peerKey,
      generation:background?q.generation:undefined,state:background?'queued':'ready',
      expires:background&&q.parent?Math.min(get('job:'+q.parent).expires,Date.now()+900000):Date.now()+900000,
      request:{projectInfo:q.projectInfo,allocation:q.allocation,local_reason:q.local_reason,no_extra_cost_confirmed:q.no_extra_cost_confirmed,aliases,context,room,revision,id,target,model,effort,prompt,mode,children,credits_off_confirmed,authorized:true,disposable:background}});
    require('./monitor.cjs').mark(put,q,background?'queued':'ready');
    log({type:'grant',id,target,model,effort,project:q.projectInfo,aliases,feedback,ops:tools,work:ref,signature,
      ...(background?{children,parent:q.parent,step:q.step,resume:q.resume,depends:q.resume?r.handoff.verified:undefined}:{})});
    return {room,revision,id,ticket};
  },background);
}
function job(q,fn,background=false){return access(q,(r,get,put,log)=>{
  const k='job:'+q.id,j=get(k);
  check(j&&j.ticket===q.ticket&&j.request.room===q.room&&j.request.revision===q.revision,'invalid grant');
  const result=fn(j,r,get,log,put);
  put(k,j);
  return result;
},background)}
function roomStatus(q){return access(q,(r,get)=>{
  const j=get('job:'+q.id);
  check(j&&j.ticket===q.ticket&&j.request.room===q.room&&j.request.revision===q.revision,'invalid grant');
  if(r.closed||j.cancelled||staleIds(r,get).has(q.id))return {state:'stale'};
  if(j.state==='ready')return j.expires>Date.now()?null:{state:'expired'};
  const result=r.events.find(e=>e.type==='receipt'&&e.id===q.id)?.result;
  return {state:'duplicate',previous:result?.state??'unresolved',
    ...(result?.state==='returned'&&j.expires>Date.now()?{existing:result}:{})};
})}
// CLI only. Check current local inputs, including the inputs behind quoted
// feedback. No source paths are saved and no provider can request this read.
function reuse(q){
  check(q.authorized===true,'explicit local read required');
  const needed=access(q,(r,get)=>{
    const j=get('job:'+q.id);
    check(j&&j.ticket===q.ticket&&j.request.room===q.room&&j.request.revision===q.revision,'invalid grant');
    if(staleIds(r,get).has(q.id))return {state:'stale'};
    if(j.expires<=Date.now())return {state:'expired'};
    if(j.state!=='finished')return {state:j.state==='ready'?'miss':'unresolved'};
    const want=new Set([q.id]),names=new Set();
    for(const e of [...r.events].reverse())if(e.type==='grant'&&want.has(e.id)){
      for(const id of e.feedback||[])want.add(id);
      for(const name of e.aliases??r.manifest.map(f=>f.name))names.add(name);
    }
    return r.media&&names.size?[{name:'source',sha256:r.media.source}]:r.manifest.filter(f=>names.has(f.name));
  });
  if(!Array.isArray(needed))return needed;
  const changed=[];
  for(const f of needed){
    const file=q.current?.[f.name];
    try{
      check(typeof file==='string');
      const st=fs.lstatSync(file);
      check(st.isFile()&&st.size<=512*1024*1024&&hash(fs.readFileSync(file))===f.sha256);
    }catch{changed.push(f.name);}
  }
  if(changed.length)return {state:'baseline_mismatch',unverified:changed};
  // Recheck cancellation, work version and expiry after local IO.
  return roomStatus(q)??{state:'miss'};
}
function roomActive(q,background=false){
  return tx(get=>{
    const r=get(roomKey(q.room,background)),j=get('job:'+q.id);
    return r&&r.revision===q.revision&&!r.closed&&j&&j.ticket===q.ticket&&j.state==='running'&&
      !j.cancelled&&(!background||j.expires>Date.now())&&!staleIds(r,get).has(q.id);
  },true);
}
function claim(q,background=false){return job(q,(j,r,get,log,put)=>{
  check(!staleIds(r,get).has(q.id)&&!r.closed&&!j.cancelled&&j.state===(background?'queued':'ready')&&j.expires>Date.now(),'spent, expired or revoked');
  // A ticket from another build may name tools this build lacks. Refuse before
  // the job is marked running, so it stays cancellable and nothing is consumed.
  check(j.generation||j.ops.every(n=>generation.tools.includes(n)),'room tools unavailable');
  if(j.generation)generation.bind(get,{...j.request,generation:j.generation},r);
  const files=get('files:'+q.room).filter(f=>!j.request.aliases||j.request.aliases.includes(f.name));
  check(files.every(f=>hash(Buffer.from(f.data,'base64'))===f.sha256));
  j.state='running';
  j.work??=work.original(q.id);
  if(!background)work.begin(get,put,j.work,q.id);
  log({id:q.id,type:'claimed'});
  const request={...j.request};require('./monitor.cjs').mark(put,request,'running');
  if(background){
    delete j.request.prompt;
    delete j.request.context;
  }
  return {request,files,ops:j.ops};
},background)}
function finish(q,result,background=false,unclaimed=false){return job(q,(j,r,get,log,put)=>{
  check(unclaimed?background&&j.state==='queued'&&result.local==='not_started':j.state==='running');
  j.state='finished';
  work.end(get,put,j.work,q.id,result.state,result.local);
  if(j.generation&&get('generation:'+q.room)?.state==='ready')generation.revoke(get,put,q.room,q.id);
  if(r.closed||j.cancelled||staleIds(r,get).has(q.id))result={...result,state:'stale',...(background?{output:undefined}:{})};
  if(background){
    delete j.request.prompt;
    delete j.request.context;
  }
  require('./monitor.cjs').mark(put,j.request,result.state);
  if(j.request.projectInfo)result={...result,project:{...j.request.projectInfo,
    transmission:result.state==='returned'?'provider_returned':result.local==='not_started'?'not_started':'unverified'}};
  log({id:q.id,type:'receipt',target:j.request.target,result});
  return result.state==='stale'?{state:'stale'}:result;
},background)}
function operation(q,name){return job(q,(j,r,get,log,put)=>{
  check(!r.closed&&!j.cancelled&&!staleIds(r,get).has(q.id)&&j.state==='running'&&j.expires>Date.now()&&j.ops.includes(name),'denied');
  return generation.operation(name,q,j,get,put,log);
})}
function onceFiles(q){
  const seen=new Set();
  return (q.files===undefined?[]:snapshot(q.files)).filter(f=>{
    if(f.kind==='frame')return true;
    const k=f.mime+':'+f.sha256;
    if(seen.has(k))return false;
    seen.add(k);
    return true;
  });
}
const onceRevision=files=>files.length?hash(JSON.stringify(files.map(({data,...meta})=>meta))):undefined;
async function once(q,signal){
  check(q.authorized===true&&!q.retain&&!q.checkpoint&&!q.share&&!q.cache_result&&!q.ops?.length,'temporary jobs cannot resume or operate');
  const files=onceFiles(q),revision=onceRevision(files);
  const opted=project.active(q);
  if(opted){
    check(q.include===undefined&&q.room===undefined&&q.revision===undefined&&q.file===undefined,'invalid project source');
    q=project.build(project.task(q),files,revision);
  }
  const {target,model,effort,mode,prompt,authorized,credits_off_confirmed,id,work,lookup_only}=q;
  const request={allocation:q.allocation,local_reason:q.local_reason,no_extra_cost_confirmed:q.no_extra_cost_confirmed,target,model,effort,mode,prompt,authorized,credits_off_confirmed,id,work,lookup_only,disposable:true};
  if(files.length)Object.assign(request,{revision,share:{files,ops:[]}});
  const result=await runText(request,signal,request.revision);
  return !opted?result:{...result,project:{...q.projectInfo,transmission:result.state==='returned'?'provider_returned':
    result.local==='not_started'||result.state==='miss'?'not_started':'unverified'}};
}
module.exports={project_preview,reserveText,finishText,textStatus,textActive,runText,roomStatus,roomActive,reuse,once,purge,cancel,note,publish,inspect,revoke,read,grant,claim,finish,operation,job,staleIds,roomKey};
if(require.main===module){
  const cmd=process.argv[2];
  check(['project_preview','once','purge','cancel','note','publish','inspect','revoke','grant','read','run','reuse'].includes(cmd));
  const q=JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,''));
  Promise.resolve(cmd==='run'?(roomStatus(q)??require('./summon.cjs').shared(q)):module.exports[cmd](q))
    .then(v=>console.log(JSON.stringify(v))).catch(e=>{console.error(e.message);process.exitCode=1});
}
