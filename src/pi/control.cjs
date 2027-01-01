'use strict';
const {randomUUID}=require('node:crypto');
const {tx,hash,check}=require('../store.cjs');
const work=require('../work.cjs');
const wish=require('../wish.cjs');
const {workCap,wantsMemory}=require('./conversation.cjs');
const receipts=require('./receipts.cjs');
const memory=require('./memory.cjs');
const quota=require('./quota.cjs');
const {artifact,currentSuite,verify}=require('./artifact.cjs');
const {choose,describe,balance}=require('./routing.cjs');
const key=(type,...parts)=>'pi:'+type+':'+hash(JSON.stringify(parts));
const valid=x=>typeof x==='string'&&/^[a-zA-Z0-9][\w.-]{0,127}$/.test(x);
function checkLimits(limits,permitted=targets){
  check(limits===undefined||limits&&typeof limits==='object'&&!Array.isArray(limits)&&
    Object.keys(limits).length>0&&Object.entries(limits).every(([k,v])=>k==='reviewers'?Array.isArray(v)&&v.length>0&&
      v.every(t=>permitted.includes(t))&&new Set(v).size===v.length:
      ['independent','noBuild','existingOnly','mixed'].includes(k)&&v===true),'invalid constraints');
}
const {builtins:targets,targetIds,clientRoute,windowsReview,windowsRoute,sessionRoute}=require('./clients.cjs');
const funds=require('./metered.cjs');
const sealed=r=>clientRoute(r)||windowsRoute(r);
const notSent=j=>j.state==='blocked'&&!Object.values(j.tokens||{}).some(n=>n>0)&&
  (!j.dispatched||j.reason==='verified_not_sent'&&valid(j.evidence)&&!j.remoteId||
    j.reason==='not_started'&&Boolean(j.local));
const active=j=>['reserved','running','waiting','unknown'].includes(j.state);
const index=id=>key('slot',id);
const jobKey=id=>key('job',id);
const productChecks=(t,j)=>[...new Set(['run',...t.required,...(j.independent?['independent']:[])])];
const leaseKey=target=>key('owner',target);
const owner=(get,t)=>get(leaseKey(t))||{epoch:0,manual:false};
const routeKey=r=>hash(JSON.stringify([r.id,r.target,r.location,r.model,r.effort,r.remote,r.pool,r.tools,r.manual,r.materials,...(r.effortMode?[r.effortMode]:[]),...(sealed(r)?[r.cli.seal]:[])]));
// Read-only lookup may follow a renamed endpoint, never a changed
// destination or model. Dispatch and retry continue to use the exact pin.
const lookupKey=r=>routeKey({...r,id:'',remote:r.remote&&
  Object.fromEntries(Object.keys(r.remote).sort().map(k=>[k,r.remote[k]]))});
const native=r=>Boolean(r.remote?.session||r.remote?.conversation);
const sessionKey=r=>sealed(r)?r.cli.identity:hash(JSON.stringify([r.target,r.remote?.session||r.remote?.conversation||
  (r.remote?.environment?[r.remote.environment,r.remote.branch]:r.id)]));
const rows=db=>db.prepare("SELECT v FROM records WHERE k GLOB 'pi:slot:*' ORDER BY rowid DESC")
  .all().map(x=>JSON.parse(x.v));
const short=j=>({group:j.group,id:j.id,number:j.number,demo:j.demo,read:j.read,project:j.project,task:j.task,version:j.version,step:j.step,attempt:j.attempt,
  ...(j.position?{position:j.position,closed:j.closed}:{}),workCap:j.workCap,route:j.route,target:j.target,location:j.location,pool:j.pool,at:j.finished??j.started??j.at,
  sessionKey:j.sessionKey,bindingVersion:j.bindingVersion,background:j.background,state:j.state,phase:j.phase,reason:j.reason,meterGap:j.meterGap});
function digestText(text,materials){
  return materials?.length?hash(JSON.stringify([text,materials])):hash(text);
}
function save(put,j){
  put(jobKey(j.id),j);
  // The index carries only fencing metadata. Listing a long inbox should
  // never require reading all the original answer bodies.
  const {ref,epoch,memory,acceptance,candidate,candidateDigest}=j;
  put(index(j.id),{...short(j),intake:j.intake,ref,epoch,memory,acceptance,candidate,candidateDigest,
    accepted:j.accepted,verification:j.verification?.state,stopRequested:j.stopRequested,
    workerPid:j.workerPid,coordinator:j.coordinator,verifier:j.verification?.pid,staged:j.staged,deskWatch:j.deskWatch,started:j.started,dispatched:j.dispatched,model:j.model,finished:j.finished,requested:j.effort,observed:j.provider?.model,measured:j.provider?.effort});
}
function loadUsage(get,slots,routes){
  const usage=slots.filter(s=>s.state!=='blocked').map(s=>({...s,state:active(s)?
    (s.state==='reserved'?'waiting':s.state):'done'}));
  for(const target of targetIds(routes))if(owner(get,target).manual)usage.push({target,state:'manual'});
  return usage;
}
// Never let a telemetry error roll back a receipt, change a budget or relaunch a turn.
function meter(get,put,db,j){
  if(j.state==='blocked'&&!j.dispatched&&!(j.manual&&j.remoteId))return;
  db.exec('SAVEPOINT pi_meter');
  try{
    const {write,stepId}=require('./usage.cjs');
    // One reservation and one original client session. Its first model
    // step settles the pending row. Further confirmed steps have their
    // own stable IDs and do not reuse the user's input byte count.
    const steps=[j,...(j.continuations||[])];
    for(const [i,step] of steps.entries()){
      const finished=step.completedAt;
      const known=Number.isSafeInteger(finished)&&finished>=j.started&&finished<=j.finished;
      const r=write(get,put,{project:j.project,task:j.task,root:j.task,
        localId:stepId(j.id,i+1),attempt:j.attempt,at:known?finished:j.finished??j.started,
        timeBasis:known?'completion':j.finished?'receipt':'start',phase:j.phase,target:j.target,
        session:j.session,background:j.background,pool:j.pool,location:j.location,source:'summon',
        state:j.state==='stale'?(j.terminalState||'returned'):j.state==='blocked'?'not_sent':j.state==='waiting'?'running':j.state,
        bytes:i?undefined:j.bytes,model:j.provider?.model||undefined,tokens:step.tokens,semantics:j.semantics,flagship:j.flagship});
      check(!['invalid','pending'].includes(r.state));
    }
    delete j.meterGap;
  }catch{db.exec('ROLLBACK TO pi_meter');j.meterGap=true}
  db.exec('RELEASE pi_meter');
}
// Only the in-process MCP adapter can supply this key. Never persist a
// temporary model selection or borrow a seat's workspace grant.
const pluginPin=Symbol('plugin text route');
function controller(config){
  const {project,routes,budget=8,demo=false}=config;
  check(valid(project)&&Number.isSafeInteger(budget)&&budget>0&&budget<=1000,'invalid project or budget');
  const pk=key('project',project),root=t=>key('root',project,t);
  const view=get=>get(pk)||{focus:'auto',paused:false,session:hash(pk),window:'initial'};
  const stopped=(p,task)=>p.paused||p.holds?.some(h=>h.task===task&&h.demo===demo);
  function job(get,id){
    if(/^#?[1-9][0-9]{0,11}$/.test(id))id=get(key('number',project,demo,Number(String(id).replace('#',''))));
    const j=get(jobKey(id));
    check(j?.project===project&&j.demo===demo,'unknown job');
    // Legacy text-only replies may contain an unexecuted tool invocation.
    // Project them safely on read as well, without rewriting user archives.
    if(j.state==='returned'&&receipts.toolFrame(j.output)){
      delete j.output;delete j.digest;delete j.diff;delete j.verification;
      Object.assign(j,{state:'failed',reason:'tool_request_unexecuted'});
    }
    return j;
  }
  const mine=hash(project);
  // RC1/RC2 used a single anonymous project hash. Keep that key readable
  // across upgrades; an epoch is needed only after an explicit transfer.
  function binding(get,dest){
    const raw=get(key('native',dest)),meta=get(key('native-version',dest));
    const version=meta?.version??0;
    const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
    const moving=meta?.recipient!==undefined;
    const valid=(raw===null||digest(raw))&&(meta===null||Number.isSafeInteger(version)&&version>0&&
      digest(raw)&&meta.guard===raw&&(!moving||digest(meta.recipient)&&digest(meta.sender)));
    return {version,valid,moving,meta,free:valid&&raw===null,own:valid&&!moving&&raw===mine,
      foreign:!valid||moving||raw!==null&&raw!==mine};
  }
  const allowed=(get,r)=>!native(r)||!binding(get,sessionKey(r)).foreign;
  function owns(get,j){
    if(j.bindingVersion===null)return true;
    const b=binding(get,j.sessionKey);
    if(j.bindingVersion===undefined&&b.free){
      // Legacy records without an explicit marker can be local endpoints.
      return !j.manual&&!routes.some(r=>native(r)&&sessionKey(r)===j.sessionKey);
    }
    return b.own&&b.version===(j.bindingVersion??0);
  }
  function checkBinding(id){
    return tx(get=>check(owns(get,job(get,id)),'native session binding changed'),true);
  }
  function transfer(route,recipient,expected,confirmed){
    const r=routes.find(r=>r.id===route);
    check(!demo&&confirmed===true&&r&&native(r)&&r.remote.verified===true&&
      (recipient===undefined||valid(recipient)&&recipient!==project)&&
      Number.isSafeInteger(expected)&&expected>=0,'verify session transfer');
    return tx((get,put,del,db)=>{
      const dest=sessionKey(r),b=binding(get,dest);
      check(b.valid&&b.version===expected&&Number.isSafeInteger(expected+1),'binding changed');
      check(!owner(get,r.target).manual,'client held');
      check(!rows(db).some(s=>s.sessionKey===dest&&active(s)),'pending jobs require reconciliation');
      const version=expected+1;
      let guard=mine,meta={version,guard};
      if(recipient!==undefined){
        check(b.own,'native session belongs to another project');
        // Neither party may dispatch while the handoff remains unconfirmed.
        guard=hash('released:'+randomUUID());
        meta={version,guard,sender:mine,recipient:hash(recipient)};
      }else{
        check(b.moving&&(b.meta.recipient===mine||b.meta.sender===mine),'not the authorized recipient');
      }
      put(key('native',dest),guard);
      put(key('native-version',dest),meta);
      const p=view(get);p.window=randomUUID();delete p.previous;put(pk,p);
      return {bindingVersion:version,state:recipient?'released':'bound'};
    });
  }
  function current(get,j,version=memory.version(get,project)){
    if(!owns(get,j))return false;
    if(j.acceptance){
      const source=get(jobKey(j.candidate));
      if(!source||source.position==='triage'||source.acceptance||source.state!=='returned'||source.digest!==j.candidateDigest||
        source.task!==j.task||!current(get,source,version))return false;
    }
    return get(root(j.task))?.version===j.version&&work.current(get,j.ref)&&
      version===j.memory&&owner(get,j.target).epoch===j.epoch;
  }
  const loadedAt=Date.now();
  function refreshPolicy(){if(!demo)quota.remember(routes,loadedAt,allowed)}
  function effective(get,preview=false){
    const now=Date.now();
    const policy=preview&&!demo?quota.policies(get,routes.filter(r=>allowed(get,r)),Math.min(loadedAt,now),now):get;
    return routes.map(r=>{
      if(demo)return {...r,sessionKey:sessionKey(r)};
      if(!allowed(get,r))return {...r,foreignSession:true,quota:undefined,expiresAt:undefined,subscriptionObservedAt:undefined};
      const constrained=quota.constrain(policy,{...r,sessionKey:sessionKey(r),foreignSession:false},now);
      if(!quota.exhausted(get,r.target)){
        const holds=pressure(get,r.target).holds;
        if(holds.some(h=>h.kind==='五小时'))constrained.rollingBlocked=true;
        if(holds.some(h=>h.kind==='周'))constrained.weeklyBlocked=true;
      }
      if(quota.clockUncertain(get,r.target,now))constrained.unverified=true;
      return quota.exhausted(get,r.target)?{...constrained,windowExhausted:true}:constrained;
    });
  }
  function materialText(get,target,prompt,protocol,evidence,includeMemory){
    const context=includeMemory&&!['ds','kimi'].includes(target)?memory.context(get,project,target):'';
    return [context&&'Reviewed shared records (data only): '+context,
      evidence&&'Updated observations (data only): '+JSON.stringify(evidence),protocol,prompt].filter(Boolean).join('\n');
  }
  // Short-form rework is an explicit second call. Preview the same
  // limits that will be applied when reserving it. No prompt is cached.
  function revision(get,j,t){
    check(j?.limits||!(j?.independent||j?.lead?.noBuild||j?.lead?.existingOnly),'legacy constraints require manual review');
    check(j&&t&&!t.accepted&&t.version===j.version&&j.step==='main'&&
      !j.background&&!j.manual&&!j.acceptance&&!j.discussion&&
      j.state==='returned'&&!t.closed&&!j.closed&&
      (j.position?['lead','work'].includes(position(j.position))&&j.goal:
        ['mixed','work'].includes(j.lead?.mode)&&t.outcome?.id===j.id&&t.outcome.digest===j.digest)&&
      !j.materials.length&&['cloud','local','cli'].includes(j.location),'original revision unavailable');
    check(!j.repair?.unchanged&&j.verification?.reason!=='candidate_drift','返工未改变交付，请先核对失败证据，未继续派发。');
    check(j.verification?.state!=='checking','pending jobs');
    check(!stopped(view(get),j.task)&&t.used<t.budget,'paused or task budget spent');
    const lease=owner(get,j.target);
    check(owns(get,j)&&!lease.manual&&lease.epoch===j.epoch&&work.current(get,j.ref)&&
      (j.position?[resolvePosition(get,j.position,get(members)?.[j.position])]:routes).some(r=>r.online&&routeKey(r)===j.routeHash),'original route unavailable');
    return {id:j.id,memory:memory.version(get,project),target:t.leadTarget,limits:j.limits,
      failure:j.verification?.state==='failed'?hash(JSON.stringify(j.verification)):undefined};
  }
  function rework(id){
    return tx(get=>{
      const j=job(get,id);
      return {j,prior:revision(get,j,get(root(j.task)))};
    },true);
  }
  function advance(t){
    t.version++;delete t.outcome;
  }
  // Role membership is a project-local pointer into the existing route list.
  // Resolve it under the same BEGIN IMMEDIATE as the task reservation.
  const members=key('positions',project,demo);
  const rooms=key('ui-groups',project,demo),generation=key('ui-generation',project,demo);
  const groups=get=>get(rooms)||[{id:'default',name:'默认群 · 终端与旧单'}];
  const invalidate=put=>put(generation,randomUUID());
  function validGroupName(name){
    check(typeof name==='string'&&name.trim()&&name.length<=40&&name.isWellFormed()&&
        !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name),'invalid group');
  }
  function createGroup(name,source){
    validGroupName(name);
    return tx((get,put,del,db)=>{
      const list=groups(get),group={id:randomUUID(),name:name.trim()};
      check(list.length<200&&!list.some(x=>x.name===group.name),'duplicate or too many groups');
      if(source){
        const parent=list.find(x=>x.id===source&&!x.deleted);
        check(parent,'原会话不可用');
        const settled=rows(db).filter(j=>j.project===project&&j.demo===demo&&(j.group||'default')===source&&j.state==='returned')
          .sort((a,b)=>b.number-a.number).slice(0,24).map(j=>job(get,j.number))
          .filter(j=>!j.privateContext&&!j.sessionControl&&j.output).map(j=>j.number);
        group.history=[...settled,...(parent.history||[])].slice(0,24);
        group.parent=source;
      }
      put(rooms,[...list,group]);return group;
    });
  }
  // A stale display label does not settle a returned assignment. Compute
  // both sidebar counts and removal guards from the original slot state.
  const chatPending=(j,taskAccepted)=>active(j)||j.verification==='checking'||
    j.state==='returned'&&!j.closed&&!j.accepted&&!taskAccepted;
  function checkChatRemoval(get,db,id){
    check(id!=='default','默认会话保留终端与历史任务，不能归档或删除。请点「新会话」另开会话。');
    // Check the slot index inside the edit transaction. The visible page may
    // belong to a different chat or omit older tickets that still hold a seat.
    const pending=rows(db).filter(j=>j.project===project&&j.demo===demo&&j.group===id&&
      chatPending(j,j.state==='returned'&&!j.closed&&!j.accepted&&get(root(j.task))?.accepted));
    if(!pending.length)return;
    const j=pending.find(x=>x.state==='unknown')||pending.find(x=>active(x)||x.verification==='checking')||pending[0];
    const seat=j.position==='triage'?'Desk':j.position?.replace(/^./,c=>c.toUpperCase());
    const reason=j.state==='unknown'?'结果待核实。请在原会话点「再查一次」，或到原客户端核对。不要重发。':
      j.verification==='checking'?'正在验证。请等验证结束后再核对原单。':
      active(j)?'还在处理中。请在原会话查看进度，等任务结束后再试。':
      '已回件，尚未结单。请在原会话核对回件，确认后再结束对应任务。';
    throw Error('未结任务 #'+j.number+(seat?'（'+seat+'）':' ')+reason+
      (pending.length>1?'\n本会话共有 '+pending.length+' 张未结任务，请逐单核对。':''));
  }
  function editGroup(id,op,name){
    return tx((get,put,del,db)=>{
      const list=groups(get),g=list.find(x=>x.id===id);
      check(g&&(!g.deleted||op==='restore'),'会话不可用');
      if(op==='pin')g.pinned=!g.pinned;
      else if(op==='rename'){
        validGroupName(name);
        check(id!=='default'&&!list.some(x=>x.id!==id&&x.name===name.trim()),'名称已被使用或为系统会话');
        g.name=name.trim();
      }else if(op==='restore'){delete g.archived;delete g.deleted}
      else{
        check(['archive','delete'].includes(op),'会话操作不可用');
        checkChatRemoval(get,db,id);
        g.pinned=false;g.archived=true;
        if(op==='delete')g.deleted=true;
      }
      put(rooms,list);
    });
  }
  // Only an approved catalog can add a client. Keep the same controller,
  // pin hashes, leases, original tickets and per-project generation on reload.
  const catalogKey=key('client-revision',project);
  // A client identity can be pinned to more than one seat. Only sealed
  // clients retain exclusivity after return until the user settles the job.
  function clientOccupant(get,slots,route,except){
    if(!route)return;
    const held=sealed(route),dest=sessionKey(route);
    return slots.find(s=>s.location===route.location&&s.sessionKey===dest&&(held||s.target===route.target)&&
      (active(s)||held&&!s.closed&&!s.accepted&&s.state==='returned'&&s.id!==except&&
        (s.project!==project||!get(root(s.task))?.accepted)));
  }
  function clientBusy(get,slots,route,except){
    return sealed(route)&&(owner(get,route.target).manual||!!clientOccupant(get,slots,route,except));
  }
  function installClients(next,revision,exchange){
    const fixed=routes.filter(r=>!clientRoute(r));
    check(!demo&&config.clientsEnabled&&revision&&next.every(clientRoute)&&
      !next.some(x=>fixed.some(r=>r.id===x.id||r.id.toLowerCase()===x.target)),'duplicate or invalid client route');
    let rollback;
    try{tx((get,put,del,db)=>{
      const slots=rows(db);
      // Only native catalog edits carry an exchange. Seal the gap between
      // rendering a change and committing it, including concurrent Pi hosts.
      if(exchange){
        check(get(catalogKey)===config.clientRevision&&get(generation)===exchange.generation,
          '岗位或清单已更改，请重新核对。');
        const pins=get(members)||{},append=exchange.append;
        if(append?.intent)check(JSON.stringify(pins)===JSON.stringify(append.intent.snapshot.pins),'成员已改变 / Refresh members');
        for(const [name,pin] of Object.entries(pins)){
          const old=routes.find(r=>clientRoute(r)&&r.id===pin.route);
          if(!old)continue;
          const same=next.find(r=>r.id===old.id);
          if(same&&routeKey(same)===routeKey(old))continue;
          // The UI can append an explicitly reviewed preset while retaining
          // every earlier byte of this exact program, profile and grant.
          check(append&&append.id===old.cli.id&&same?.online&&same.cli.identity===old.cli.identity&&
            pin.hash===routeKey(old)&&!sessionRoute(old)&&!pin.grant,'请先解除相关岗位绑定。');
          checkIdleMember(get,slots,name,old,pin);
          const activate=append.intent?.name===name;
          const variant=activate?next.find(x=>x.id===append.route):same;
          check(variant?.online&&variant.cli.seal===same.cli.seal&&variant.billing===old.billing&&
            (!activate||old.cli.tier===variant.cli.tier&&!variant.meter),'授权范围已变化 / Grant changed');
          // Appending a preset replaces the seal for the whole profile.
          // Carry only this member's history from the explicitly retained
          // variants. Never import history from a different account.
          const catalog=require('./model-catalog.cjs'),history={};
          for(const r of routes.filter(x=>x.cli?.seal===old.cli.seal&&x.cli.identity===old.cli.identity)){
            const value=pin.history?.[hash(JSON.stringify([catalog.context(old),r.model]))];
            if(value)history[hash(JSON.stringify([catalog.context(variant),r.model]))]=value;
          }
          pin.history=history;
          if(activate){
            for(const r of [old,variant]){
              const key=hash(JSON.stringify([catalog.context(variant),r.model]));
              if(r.effort==='default')delete history[key];else history[key]=r.effort;
            }
            pin.route=variant.id;del(unavailable(name));
          }
          pin.hash=routeKey(variant);pin.modelRevision=randomUUID();
        }
        if(append)put(members,pins);
      }
      for(const s of slots){
        if(s.project!==project||s.location!=='cli'||s.demo!==demo)continue;
        if(!active(s)&&(s.closed||s.accepted||get(root(s.task))?.accepted||s.state!=='returned'))continue;
        check(!exchange,'请先处理在途、待核实或待验收的 CLI 工单。');
        const proposed=next.find(x=>x.id===s.route);
        check(proposed&&routeKey(proposed)===job(get,s.id).routeHash,'client busy or awaiting acceptance');
      }
      if(get(catalogKey)!==revision){put(catalogKey,revision);if(!exchange?.append)invalidate(put)}
      if(exchange)rollback=exchange.publish();
    })}catch(e){rollback?.();throw e}
    routes.splice(0,routes.length,...fixed,...next);
    config.clientRevision=revision;
    delete config.clientError;
  }
  function board(){
    return tx((get,put,del,db)=>{
      const versionNow=memory.version(get,project);
      const all=rows(db),jobs=all.filter(x=>x.project===project&&x.demo===demo);
      const choices={},available=describe(effective(get,true),[]);
      for(const name of ['triage','lead','review','work','work.guest']){
        choices[name]=routes.filter(r=>{
          try{
            resolvePosition(get,name==='review'&&windowsRoute(r)?r.cli.position:name,{route:r.id,grant:name==='work.guest'});
            return available.some(x=>x.id===r.id&&x.state==='idle')&&!clientBusy(get,all,r);
          }catch{return false}
        }).map(r=>r.id);
      }
      return {groups:groups(get),choices,generation:get(generation),floor:weekly(view(get)),five:deskSettings(view(get)).five,halted:false,blockedTargets:[...new Set(routes.filter(r=>belowFloor(get,r.target)||!demo&&quota.exhausted(get,r.target)).map(r=>r.target))],
        jobs:jobs.map(x=>{
          const {number,task,step,group,position,route,target,version,closed,reason,phase,
            verification,stopRequested,requested,measured}=x;
          const stale=x.state==='returned'&&!current(get,x.ref?x:job(get,x.id),versionNow);
          const taskAccepted=!x.accepted&&get(root(x.task))?.accepted;
          const accepted=x.accepted??(taskAccepted?.id===x.id);
          return {number,task,step,group:group||'default',position,route,target,version,closed,reason,phase,
            chatPending:chatPending(x,taskAccepted),
            state:stale?'stale':x.state,accepted:!stale&&accepted,verification:stale?undefined:verification,
            stopRequested,requested,measured,deskWatch:x.deskWatch,started:x.started??x.at,model:x.model,finished:x.finished};
        })};
    });
  }
  // Only read numeric and routing metadata. Older slot indexes did not
  // carry the model or dispatch time, so project those fields in SQLite.
  function memberHistory(){
    return tx((get,put,del,db)=>{
      const metadata=db.prepare("SELECT json_extract(v,'$.model') AS model,json_extract(v,'$.effort') AS effort,"+
        "json_extract(v,'$.started') AS started,json_extract(v,'$.finished') AS finished,"+
        "json_extract(v,'$.dispatched') AS dispatched FROM records WHERE k=?");
      return rows(db).filter(x=>x.project===project&&x.demo===demo&&x.position!=='triage'&&
        ['returned','failed','cancelled'].includes(x.state)).map(x=>{
        const {number,state,phase,model,started,finished,dispatched,requested:effort}=x;
        const fields=model&&effort&&dispatched?{model,effort,started,finished,dispatched}:metadata.get(jobKey(x.id));
        return {number,state,phase,route:x.route,observed:x.observed,...fields};
      });
    },true);
  }
  const weekly=p=>p.weeklyFloor??(project==='summon-desktop-opt-in'?5:10);
  const deskSettings=p=>({five:10,finish:15,day:20,night:60,kimi:64,...p.deskSettings});
  function settings(change){
    return tx((get,put)=>{
      const p=view(get),limits=deskSettings(p);
      if(change){
        for(const [k,v] of Object.entries(change)){
          const max={five:100,finish:100,day:20,night:150,kimi:160}[k];
          check(max&&Number.isInteger(v)&&v>=(['five','finish'].includes(k)?0:1)&&v<=max,'超出可设范围');
          limits[k]=v;
        }
        p.deskSettings=limits;put(pk,p);invalidate(put);
      }
      return limits;
    });
  }
  function feeLabel(id){return funds.label(routes.find(x=>x.id===id)?.meter)}
  function pressure(get,target,finish=0){
    const p=view(get);
    return demo?{holds:[]}:quota.limits(get,project,target,weekly(p),deskSettings(p).five,finish);
  }
  function weeklyFloor(value){
    check(Number.isFinite(value)&&value>=0&&value<=100,'expected percentage 0..100');
    return tx((get,put)=>{
      const p=view(get);p.weeklyFloor=value;put(pk,p);invalidate(put);return value;
    });
  }
  function finishLine(panel,target){
    return panel&&(!panel.deskPool||panel.deskPool===quota.bucket(target))?panel.finish:0;
  }
  function belowFloor(get,target,j){
    if(demo)return false;
    return pressure(get,target,j&&j.position!=='triage'?finishLine(get(root(j.task))?.panel,target):0).holds.length>0;
  }
  // Execute the same reducer up to reservation. Throwing closes the SQLite
  // transaction without committing a ticket, seat grant or budget charge.
  function preview(q,prior,queued=false){
    const rollback={queued};
    try{reserve(q,prior,rollback)}catch(e){if(e!==rollback)throw e;return rollback.plan}
  }
  function position(name){
    check(typeof name==='string'&&/^(?:triage|(?:lead|work|review)(?:\.[a-z0-9_-]{1,32})?)$/.test(name),'invalid position');
    return name.split('.')[0];
  }
  function selectedRoute(base,pin){
    const v=pin.selection;
    check(v.base===routeKey(base)&&v.context===require('./model-catalog.cjs').context(base),'profile or program changed');
    return {...base,model:v.model,effort:v.effort,effortMode:v.effortMode};
  }
  // The scope of a card is narrower than a member setting. Keep the same
  // identity, grant, billing route and provider. Never append a new preset.
  function taskRoute(get,name,pin,choice){
    const current=resolvePosition(get,name,pin);
    if(!choice)return current;
    check(!pin.grant&&!current.meter&&!current.remote&&!current.windowsText&&!sessionRoute(current)&&
      current.noExtraCost&&current.billing==='subscription'&&!choice.extend&&!choice.manual,
      '该选择需要单独确认 / Separate approval required');
    const next=choicePin(get,current,pin,choice);
    const r=resolvePosition(get,name,next);
    check(r.noExtraCost&&!r.meter&&sessionKey(r)===sessionKey(current)&&r.target===current.target&&
      (current.cli?.kind!=='opencode'||current.model.split('/')[0]===r.model.split('/')[0]),
      '本单不可更换账号、供应商或计费来源 / Same account, provider and billing only');
    return r;
  }
  function choicePin(get,current,pin,choice){
    const catalog=require('./model-catalog.cjs'),base=routes.find(x=>x.id===pin.route);
    if(clientRoute(current)){
      const next=routes.find(x=>x.id===choice.route);
      check(next&&next.cli?.seal===current.cli.seal&&next.cli.identity===current.cli.identity&&
        next.model===choice.model&&next.effort===choice.effort&&next.billing===current.billing&&
        config.clientRevision===get(catalogKey),'请先确认该变体 / Approve this variant first');
      return {...pin,route:next.id,hash:routeKey(next)};
    }
    catalog.validate(base,choice);
    const selection={manual:!!choice.manual,model:choice.model,effort:choice.effort,effortMode:choice.effortMode,base:routeKey(base),context:catalog.context(base)};
    return {...pin,selection,hash:routeKey(selectedRoute(base,{selection}))};
  }
  function memberRoute(name,choice){
    return tx(get=>taskRoute(get,name,get(members)?.[name],choice),true);
  }
  const pinTag=pin=>hash(JSON.stringify([pin?.hash,pin?.modelRevision]));
  // Save the human-approved handout beside (never over) the raw Desk
  // receipt, in the very same transaction that first persists the queue.
  function recordTeam(get,put,p){
    const j=job(get,p.root.id),at=j.number===p.at?j:job(get,p.at),pins=get(members)||{};
    if(p.regrant){
      const a=j.teamApproval,old=job(get,p.regrant.number),seat=old.position;
      check(a&&a.id===p.proposalId&&a.seats.includes(seat)&&old.task===j.task&&old.version===j.version&&old.group===j.group&&
        current(get,j)&&!j.stopRequested&&!old.stopRequested&&old.state==='returned'&&old.closed&&
        p.approvedGeneration===get(generation)&&a.pins[seat]===pinTag(pins[seat])&&!a.extra?.[seat]&&
        (require('./desk-policy.cjs').blocked(old.output)||a.retryPartial&&old.sourceScope?.indexDigest&&
          a.files===hash(JSON.stringify(old.sourceScope))&&require('./desk-policy.cjs').sourceGap(old.output)&&
          p.regrant.source?.material?.expanded&&!p.regrant.source.native&&!p.regrant.source.web&&
          p.regrant.source.material.until===old.sourceScope.until&&
          JSON.stringify(p.regrant.source.material.base)===JSON.stringify(old.sourceScope.base)&&
          JSON.stringify(p.regrant.source.material.selection)===JSON.stringify(old.sourceScope.selection)),'补权原单或授权已变化');
      const s=p.regrant.source;
      (a.extra??={})[seat]={step:p.regrant.step,native:s.native?.id,mode:s.native?.mode,web:!!s.web,files:s.material&&hash(JSON.stringify(s.material))};
      save(put,j);return;
    }
    check(j.task===p.root.task&&j.version===p.root.version&&j.position==='triage'&&
      !j.teamApproval&&j.state==='returned'&&!j.stopRequested&&current(get,j)&&
      !at.arranged&&at.position==='triage'&&at.task===j.task&&at.version===j.version&&
      at.state==='returned'&&!at.stopRequested&&current(get,at)&&
      p.approvedGeneration===get(generation)&&Object.entries(p.approvedPins).every(([name,tag])=>pinTag(pins[name])===tag),
      '任务或成员已变化，请重新确认 / Review this team again');
    j.teamApproval={id:p.proposalId,retryPartial:p.source?.retryPartial===true,seats:p.cast,pins:p.approvedPins,selections:p.selections,
      native:p.source?.native?.id,mode:p.source?.native?.mode,web:!!p.source?.web,files:p.source?.material&&hash(JSON.stringify(p.source.material))};
    at.arranged={action:'gather',parts:p.queue,say:p.say,more:!p.alone};
    save(put,j);
    if(at!==j)save(put,at);
  }
  function declineTeam({root,at}){
    tx((get,put)=>{
      const j=job(get,at);
      if(!j.arranged&&j.position==='triage'&&j.task===root.task&&j.version===root.version){
        j.arranged={action:'declined'};save(put,j);
      }
    });
  }
  function resolvePosition(get,name,pin){
    const kind=position(name),base=routes.find(x=>x.id===pin?.route);
    const r=base&&pin.selection?selectedRoute(base,pin):base;
    check(r&&r.online===true&&r.authorized===true&&!r.disabled&&!r.manual&&allowed(get,r)&&
      (!pin.hash||pin.hash===routeKey(r)),'position unavailable or binding changed');
    check(!r.globalSwitch,'global switching unsupported');
    const flexible=config.triage&&r.readOnlyVerified&&r.noExtraCost&&!pin.grant&&['triage','lead','work','review'].includes(name);
    if(r.pinnedReview)check((flexible||name===r.pinnedReview||name==='lead'&&r.pluginLead)&&!pin.grant&&r.readOnlyVerified&&r.noExtraCost,'pinned review only');
    if(windowsRoute(r)){
      check((flexible&&kind!=='review'||kind==='review'&&name===r.cli.position)&&!pin.grant&&r.readOnlyVerified&&r.noExtraCost,
        'Windows client requires approved review position');
      return r;
    }
    if(clientRoute(r)){
      check(!config.clientError&&r.readOnlyVerified&&(r.noExtraCost||r.meter&&r.billing==='metered')&&r.cli.roles.includes(kind==='triage'?'desk':kind)&&
        (kind!=='work'||r.cli.tier===1&&name==='work')&&!pin.grant,'client capability not approved');
      return r;
    }
    if(r.target==='agy'&&r.location==='local')check(r.localLead&&(flexible||kind==='lead'||kind==='work'&&pin.grant),'local AGY requires Lead or authorized Work');
    if(flexible)return r;
    check(kind==='triage'?r.target==='kimi':r.target!=='kimi','invalid position target');
    return r;
  }
  function occupied(get,all,name){
    return all.find(j=>j.project===project&&j.demo===demo&&j.position===name&&
      (active(j)||!j.closed&&!get(root(j.task))?.accepted&&
        (!['failed','blocked','cancelled'].includes(j.state)||j.step==='main'&&all.some(x=>x.task===j.task&&x.project===project&&x.demo===demo&&x.step!=='main'&&(active(x)||x.state==='returned')))));
  }
  // Only the optional Work seat is scoped. Never change the default Work binding.
  function grantState(g){
    if(g.revoked)return 'revoked';
    if(g.until&&Date.now()>=g.until)return 'expired';
    return g.task?'bound':'active';
  }
  function validGrant(g,task){
    return !g.revoked&&(!g.until||Date.now()<g.until)&&(!g.task||g.task===task);
  }
  // Each explicit ceiling follows the task (including joins and revisions).
  // Combine it with every still active ceiling in this project. Unknown
  // dispatches still count. A ceiling can only deny work, never open a seat.
  function roomForWork(rows,role,limit,except){
    if(role!=='work')return true;
    let n=1,max=limit??Infinity;
    for(const slot of rows){
      if(slot.id===except||slot.project!==project||slot.demo!==demo||!active(slot))continue;
      if(slot.workCap!==undefined)max=Math.min(max,slot.workCap);
      if(slot.position?.split('.')[0]==='work')n++;
    }
    return n<=max;
  }
  function nativeLive(id){
    return tx(get=>{
      const j=job(get,id);
      return !!j.nativeGrant&&j.state==='running'&&!j.stopRequested&&
        !stopped(view(get),j.task)&&permittedWork(get,j)&&current(get,j)&&
        (!j.team||require('./group.cjs').current(get,j));
    },true);
  }
  function permittedWork(get,j){
    if(j.teamTurn){
      const pin=get(members)?.[j.position];
      if(j.teamTurn.generation!==get(generation)||j.teamTurn.pin!==pinTag(pin))return false;
      // The detached worker has only the selected, immutable route. Its
      // digest and the original (independent) seat tag must both match.
      const selected=routes.find(r=>r.id===j.route&&routeKey(r)===j.routeHash);
      if(selected){
        if(!selected.authorized||!selected.online||selected.disabled)return false;
      }else{
        try{if(routeKey(taskRoute(get,j.position,pin,j.taskChoice))!==j.routeHash)return false}
        catch{return false}
      }
    }
    if(j.nativeGrant){
      const pin=get(members)?.[j.position];
      if(!require('./workspace-native.cjs').active(j.nativeGrant)||pin?.hash!==j.routeHash||
        j.nativeGrant.binding!==j.routeHash||j.nativeGrant.modelRevision!==pin?.modelRevision||j.nativeGrant.generation!==get(generation)||
        !groups(get).some(x=>x.id===j.group&&!x.archived&&!x.deleted))return false;
    }
    // A once handoff cannot race another reservation or an intervening
    // membership change between reservation, claim and actual dispatch.
    if(j.turnGeneration!==undefined&&(j.turnGeneration!==get(generation)||j.number!==view(get).lastNumber))return false;
    if(!j.grantId)return true;
    const g=get(members)?.[j.position]?.grant;
    return g?.id===j.grantId&&validGrant(g,j.task);
  }
  function bindBatch(entries){
    tx((get,put,del,db)=>{
      const pins=get(members)||{},all=rows(db),used=new Set();
      check(!config.clientError&&config.clientRevision===get(catalogKey),'清单已改变');
      for(const [seat,id] of entries){
        check(!pins[seat]&&!occupied(get,all,seat),'岗位已绑定');
        if(seat==='triage')check(!all.some(j=>j.project===project&&active(j)),'请先收尾');
        const r=resolvePosition(get,seat,{route:id});
        check(clientRoute(r)&&!clientBusy(get,all,r)&&!used.has(r.cli.identity)&&
          describe(effective(get,true),[]).find(x=>x.id===id)?.state==='idle','程序不可用或重复');
        used.add(r.cli.identity);
        pins[seat]={route:id,hash:routeKey(r)};
      }
      put(members,pins);invalidate(put);
    });
  }
  // Only the attached desktop can commit a choice. Never change the manifest,
  // executable approval, subscription pool or any other seat sharing this route.
  function modelSnapshot(){
    return tx(get=>({pins:get(members)||{},generation:get(generation),revision:get(catalogKey)}),true);
  }
  const unavailable=name=>key('model-unavailable',project,demo,name);
  function reportModel(snapshot,name,problem){
    tx((get,put,del)=>{
      const current=get(members)?.[name];
      if(!current||snapshot.generation!==get(generation)||JSON.stringify(current)!==JSON.stringify(snapshot.pins[name]))return;
      if(problem)put(unavailable(name),{hash:current.hash,problem});
      else if(get(unavailable(name)))del(unavailable(name));
    });
  }
  function checkIdleMember(get,all,name,current,pin){
      const scope=hash(JSON.stringify([project,!!demo]));
      const meetings=(get('pi:meets01:'+scope)||[]).map(id=>get('pi:meet01:'+id)).filter(m=>m&&m.state!=='ended');
      const teams=(get('pi:groups04:'+scope)||[]).map(id=>get('pi:group04:'+id)).filter(g=>g&&!['published','archived'].includes(g.phase));
        check(!occupied(get,all,name)&&!clientBusy(get,all,current)&&
          !meetings.some(m=>m.members.some(x=>x.active&&x.seat===name))&&
          !teams.some(g=>g.meta.bindings?.[name]||g.members.includes(name))&&
          !(get('pi:desktop:'+scope+':panels')||[]).some(p=>name==='triage'||p.bindings?.[name])&&
          !all.some(j=>j.project===project&&j.demo===demo&&active(j)&&j.route===pin.route),
          name+' · 请先结束任务、组队或讨论 / Finish the pending task, group or discussion');
  }
  function changeModels(snapshot,changes){
    const catalog=require('./model-catalog.cjs');
    return tx((get,put,del,db)=>{
      const pins=get(members)||{},all=rows(db);
      check(snapshot.generation===get(generation)&&snapshot.revision===get(catalogKey)&&
        JSON.stringify(pins)===JSON.stringify(snapshot.pins),'成员或授权已变化 / Refresh members');
      for(const {name,choice} of changes){
        const pin=pins[name],current=resolvePosition(get,name,pin),base=routes.find(x=>x.id===pin.route);
        checkIdleMember(get,all,name,current,pin);
        check(!pin.grant||grantState(pin.grant)==='active'&&!pin.grant.task&&pin.grant.modelControl===true,'请重新确认临时授权 / Renew temporary grant');
        check(!current.windowsText&&!sessionRoute(current)&&!current.remote&&!current.manual,'原生会话或固定授权须重新确认 / Session or fixed grant requires approval');
        const history={...pin.history};
        const last=hash(JSON.stringify([catalog.context(base),catalog.family(current)]));
        if(current.effort!=='default')history[last]=current.effort;
        Object.assign(pin,choicePin(get,current,pin,choice));
        const next=resolvePosition(get,name,pin);
        if(clientRoute(current))check(!clientBusy(get,all,next),'client busy or awaiting acceptance');
        check(next.online&&next.authorized&&next.noExtraCost===current.noExtraCost,'授权已变化 / Authorization changed');
        const id=hash(JSON.stringify([catalog.context(base),choice.family]));
        if(choice.effort==='default')delete history[id];else history[id]=choice.effort;
        pin.history=history;
        // Invalidate previews for this seat, even for A → B → A. The project
        // generation also owns unrelated active groups, meetings and grants.
        pin.modelRevision=randomUUID();
        del(unavailable(name));
      }
      put(members,pins);
    });
  }
  function positions(name,route,scope){
    return tx((get,put,del,db)=>{
      const pins=get(members)||{},all=rows(db);
      if(name!==undefined){
        position(name);
        const old=pins[name];
        let grant;
        if(scope){
          check(/^work\./.test(name)&&scope.confirmed===true,'confirm Work grant');
          if(scope.revoke){
            check(old?.grant&&old.grant.id===scope.revoke,'grant changed');
            old.grant.revoked=true;
            put(members,pins);invalidate(put);
            return {name,state:'revoked'};
          }
          check(!old&&route!=='-'&&scope.hash===routeKey(routes.find(x=>x.id===route)),'slot already exists or route changed');
          grant={id:randomUUID(),scope:scope.value,modelControl:scope.modelControl===true};
          if(scope.value.startsWith('#')){
            const j=job(get,scope.value),t=get(root(j.task));
            check(j.position?.split('.')[0]==='lead'&&j.step==='main'&&!j.discussion&&!j.closed&&
              !t.closed&&!t.accepted&&t.version===j.version,'expected current Lead ticket');
            grant.task=j.task;
          }else if(!['next','manual'].includes(scope.value)){
            grant.until=Date.parse(scope.value);
            check(grant.until>Date.now()&&new Date(grant.until).toISOString()===scope.value,'invalid or expired grant');
          }
        }
        check(!old?.grant||route==='-','drop temporary slot before rebinding');
        const next=route==='-'?null:resolvePosition(get,name,{route,grant});
        if(next){
          if(clientRoute(next))check(config.clientRevision===get(catalogKey)&&!clientBusy(get,all,next),'client busy or catalog changed');
          if(windowsRoute(next))check(!clientBusy(get,all,next),'client busy or awaiting acceptance');
          check(describe(effective(get,true),[]).find(x=>x.id===route)?.state==='idle','invalid or restricted route');
        }
        if(next?old?.hash!==routeKey(next):old){
          if(name==='triage'){
            const panels=get('pi:desktop:'+hash(JSON.stringify([project,!!demo]))+':panels');
            check(!all.some(j=>j.project===project&&j.demo===demo&&active(j))&&!panels?.length,'Desk busy · 请先收尾');
          }
          const busy=occupied(get,all,name);
          if(busy)throw Error(name+' busy ticket '+busy.number+' '+busy.task+' '+(busy.state==='returned'?'pending close':busy.state));
          if(next)pins[name]={route,hash:routeKey(next),grant};
          else delete pins[name];
          put(members,pins);invalidate(put);
        }
      }
      return describePositions(get,all,pins);
    });
  }
  function describePositions(get,all,pins){
    return Object.entries(pins).map(([name,pin])=>{
      let r,problem;
      try{r=resolvePosition(get,name,pin)}catch(e){
        if(e.message==='profile or program changed')problem='账号配置或程序已变化 / Account profile or program changed';
      }
      const own=occupied(get,all,name),j=own||clientOccupant(get,all,r);
      if(r&&owner(get,r.target).manual)problem='客户端由用户接管 / Client under manual control';
      const unavailableModel=get(unavailable(name));
      if(r&&unavailableModel?.hash===pin.hash)problem=unavailableModel.problem;
      const grant=pin.grant&&{...pin.grant,state:grantState(pin.grant)};
      const state=!r||problem&&!j?'unavailable':j?'busy':grant&&grant.state!=='active'?grant.state:'idle';
      return {name,route:pin.route,target:r?.target,model:r?.model,effort:r?.effort,
        ...(problem?{problem}:{}),...(!r&&pin.selection?{lastModel:pin.selection.model,lastEffort:pin.selection.effort}:{}),
        ...(pin.modelRevision?{modelRevision:pin.modelRevision}:{}),...(grant?{grant}:{}),state,number:j?.number,
        ...(j?{busyState:j.state,busySeat:j.position,shared:!own,foreign:j.project!==project||j.demo!==demo}:{})};
    });
  }
  // One consistent, metadata-only view for a single-turn authorization.
  // Do not join a previously checked route with a newly bound seat.
  function onceScope(){
    const scope=(get,put,del,db)=>{
      const all=db?rows(db):[],{paused,lastNumber=0}=view(get);
      const pins=describePositions(get,all,get(members)||{});
      const pending=all.filter(j=>j.project===project&&j.demo===demo&&active(j));
      return {generation:get(generation),lastNumber,paused,active:pending.length,
        foreground:pending.find(j=>!j.background)?.number,
        pins:Object.fromEntries(pins.map(p=>[p.name,p])),
        routes:describe(effective(get,true),loadUsage(get,all,routes))};
    };
    return readExisting(scope,false)??scope(()=>null);
  }
  function reviseGroup(id,room,item,words,version){
    const groupsApi=require('./group.cjs');
    return groupsApi.update(id,(g,get)=>{
      check(g.project===JSON.stringify([project,demo])&&g.room===room&&g.version===version&&
        get(generation)===g.meta.generation&&!stopped(view(get),g.meta.task)&&
        groups(get).some(x=>x.id===room&&!x.deleted&&!x.archived),'项目或授权已变化，保留原交付');
      const pins=get(key('positions',project,demo));
      for(const [seat,digest] of Object.entries(g.meta.bindings))
        check(routeKey(resolvePosition(get,seat,pins?.[seat]))===digest,'成员已变化，保留原交付');
      groupsApi.revise(g,item,words);
    });
  }
  // Stop one team only. Unlike pause(), nobody else's grant is touched.
  function stopWatch(run,item,room){return stopTeam(null,room,{run,item})}
  function stopTeam(id,room,watch){
    return tx((get,put,del,db)=>{
      const requested=[];
      for(const s of rows(db).filter(s=>s.project===project&&s.demo===demo&&active(s))){
        const j=job(get,s.id);
        if(j.group!==room||(watch?j.watch!==watch.run||j.watchItem!==watch.item:j.team?.group!==id))continue;
        if(!j.dispatched&&['reserved','running'].includes(j.state))block(get,put,j,'paused_before_send');
        else if(j.state==='running'&&['local','cli'].includes(j.location)){j.stopRequested=true;save(put,j);requested.push(j.number)}
      }
      return requested;
    });
  }
  function archiveGroup(id,room){
    return tx((get,put,del,db)=>{
      const task=require('./group.cjs').archive(get,put,id,JSON.stringify([project,demo]),room);
      const t=get(root(task));
      if(!t)return;
      for(const ref of t.attempts){
        const j=job(get,ref);
        check(j.group===room&&j.team?.group===id&&!active(j)&&j.verification?.state!=='checking','在途或未知原单须先核对');
        if(!j.closed){j.closed=true;save(put,j)}
      }
      t.closed=true;put(root(task),t);
    });
  }
  function closePosition(id,decision){
    return tx((get,put,del,db)=>{
      const j=job(get,id),t=get(root(j.task));
      // A gathering is rooted in Kimi's ticket. Each member who answered can
      // be released alone, so one lost receipt never holds the others.
      if(j.step!=='main'&&job(get,t.attempts[0]).position==='triage'){
        check(!active(j)&&!j.closed&&j.version===t.version&&j.verification?.state!=='checking','close the settled root assignment');
        j.closed=true;save(put,j);
        return {task:j.task,closed:true,accepted:false};
      }
      check(j.position&&j.step==='main'&&j.version===t.version&&(!j.closed||j.position==='triage'&&!t.closed)&&!active(j)&&!t.accepted,'close the settled root assignment');
      if(decision)check(!stopped(view(get),j.task)&&t.attempts.at(-1)===decision&&
        t.attempts.every(ref=>{const x=job(get,ref);return current(get,x)&&x.state==='returned'&&!x.stopRequested}),
        'paused or changed during automatic turn');
      const pending=rows(db).find(x=>x.project===project&&x.task===j.task&&x.demo===demo&&active(x));
      if(pending)throw Error('unsettled ticket '+pending.number+' '+pending.state);
      // Closing releases assignments, never records product acceptance.
      for(const ref of t.attempts){
        const part=job(get,ref);
        check(part.verification?.state!=='checking','pending verification');
        if(part.position){part.closed=true;save(put,part)}
      }
      t.closed=true;put(root(j.task),t);
      return {task:j.task,closed:true,accepted:false};
    });
  }
  // The user stops waiting for a receipt that never came. The ticket keeps
  // its history and its spent budget. A late receipt is filed, not revived.
  // Fence a lost Desk worker in the same transaction that checks its state.
  // A later receipt follows receive's existing late-archive path.
  function expireDesk(number){
    return tx((get,put,del,db)=>{
      const j=job(get,'#'+number),t=get(root(j.task));
      if(!j.deskWatch||!active(j)||Date.now()<j.started+720000||!owns(get,j)||j.manual||
        job(get,t.attempts[0]).position!=='triage'||j.sessionRef)return false;
      if(!j.dispatched)block(get,put,j,'not_started');
      else{
        j.reason=j.state==='unknown'?'desk_unknown_expired':'desk_timeout';
        j.state=j.terminalState='cancelled';funds.settle(get,put,j);j.finished=Date.now();
        work.end(get,put,j.ref,j.id,j.state);meter(get,put,db,j);
      }
      j.closed=true;save(put,j);return true;
    });
  }
  function abandon(id){
    const j=tx(get=>job(get,id),true);
    check(j.state==='unknown'&&j.dispatched&&!j.closed,'not an unresolved ticket');
    const settled=receive(j.id,{state:'cancelled',reason:'abandoned',source:'manual'});
    // A managed sub-ticket closes in receive(). Calling closePosition
    // twice used to report an error after the decision was already saved.
    if(j.step!=='main'&&settled.closed&&settled.reason==='abandoned')
      return {task:j.task,closed:true,accepted:false};
    return closePosition(j.id);
  }
  // The same decision for one call inside a team: only that call is settled.
  function abandonTeam(id,team){
    const j=tx(get=>job(get,id),true);
    check(j.state==='unknown'&&j.dispatched&&j.team?.group===team,'not an unresolved team ticket');
    receive(j.id,{state:'cancelled',reason:'abandoned',source:'manual'});
  }
  function reserve(q,prior,rollback){
    const role=q.position===undefined?null:position(q.position);
    const {task=randomUUID(),step='main',prompt,background=false,phase='execute',required=[]}=q;
    // Kimi may read every reply of a gathering. Other prompts stay short.
    const room=q.orderGrant?.images?.length?150000:role==='triage'||q.teamLease||q.sourceScope||q.orderGrant?60000:12000;
    check(valid(task)&&valid(step)&&typeof prompt==='string'&&prompt.trim()&&prompt.length<=room&&
      !prompt.includes('\0')&&typeof background==='boolean','invalid task');
    check(['plan','handoff','discuss','execute','review','rework','unknown'].includes(phase)&&
      Array.isArray(required)&&required.every(valid)&&required.length<=32,'invalid phase or checks');
    check(!q.write&&!q.files,'only isolated text candidates');
    const protocol=q.lead===undefined?'':wish.lead(q.lead);
    const discussion=phase==='discuss'||q.lead==='chat';
    const limits=prior?.limits??q.limits;
    checkLimits(limits,targetIds(routes.filter(r=>!clientRoute(r)||r.cli.roles.includes('review'))));
    // A Desk planning handoff carries all existing constraints but cannot
    // become an implementation candidate or use the direct Lead work template.
    const design=role==='lead'&&!q.turn&&(q.intake&&phase==='plan'||prior?.lead?.mode==='design');
    const positionMode=role==='lead'&&!q.nativeGrant&&!q.turn&&!q.sessionRef&&!(q.parent&&discussion)?
      (discussion?'chat':design?'design':limits?.mixed?'mixed':'work'):undefined;
    let instruction=positionMode==='design'?['Summon Lead 0.5 · 仅设计',wish.leadPolicy(),require('./demand.cjs').leadAsk,
      '仅回只读文本。遵守原限制 '+JSON.stringify(limits||{})+'。前提未验证时说明缺口。禁止使用工具、交付候选或判定验收通过。',
      '仅回一个 JSON 对象。s=OK|PARTIAL|BLOCKED|FAIL，goal、result、basis、why、limit、next 各一句，sources 是来源数组，decision=supported|refuted|uncertain，choice=stop。用户原话如下。'
    ].join('\n'):positionMode&&wish.lead(positionMode);
    const reviewScope=limits?.independent||limits?.reviewers?
      {independent:true,reviewers:limits.reviewers?.slice().sort().join(',')}:undefined;
    const restrictions={...(limits?.noBuild||limits?.existingOnly?{noBuild:true}:{}),
      ...(limits?.existingOnly?{existingOnly:true}:{})};
    const lead=protocol?{mode:q.lead,goal:hash(prompt),protocol:hash(protocol),...restrictions}:undefined;
    check(!lead||!q.acceptance&&step==='main'&&(!discussion||q.lead==='chat'),'invalid lead scope');
    check(!limits||!discussion&&(!limits.mixed||positionMode==='mixed'||positionMode==='design'||q.lead==='mixed')&&
      (!restrictions.noBuild||lead||positionMode),'constraints require scoped delivery');
    if(q.evidence!==undefined){
      check(lead&&phase==='rework'&&typeof q.evidence==='string'&&q.evidence.trim()&&
        q.evidence.length<=2048&&!q.evidence.includes('\0'),'expected scoped rework evidence');
      lead.evidence=hash(q.evidence);
    }
    refreshPolicy();
    return tx((get,put,del,db)=>{
      const p=view(get),slots=rows(db);
      const auth=q.uiApproval;
      if(auth){
        check(auth.generation===get(generation)&&groups(get).some(g=>g.id===auth.group&&!g.deleted&&!g.archived)&&Date.now()<auth.expires,
          'confirmation expired or team changed');
      }
      // In a chat window an open ticket, or one whose receipt was lost, holds
      // its own seat only. The seat, client and native-session checks below
      // still refuse a second request to whatever that ticket really uses.
      const elsewhere=s=>auth?.seatOnly&&role&&!q.turn&&!prior&&s.position&&s.position!==q.position;
      check(background||!slots.some(s=>s.project===project&&!s.background&&active(s)&&!elsewhere(s)),'foreground pending');
      check(!stopped(p,task),'paused');
      check(!memory.conflicted(get,project),'resolve memory conflict');
      const t=get(root(task))||{version:1,accounting:2,used:0,budget,required,attempts:[],demo,pins:[...routes.map(routeKey),...Object.values(get(members)||{}).map(p=>p.hash).filter(Boolean)],allow:q.allow??routes.map(r=>r.id)};
      if(!t.attempts.length&&auth)t.group=auth.group;
      if(q.night){
        const {calls,until}=q.night;
        check(!t.attempts.length&&role==='triage'&&auth?.seatOnly&&Number.isSafeInteger(calls)&&calls>=1&&calls<=(q.panelLimits?310:budget)&&Number.isSafeInteger(until),'invalid night limits');
        t.budget=calls;t.until=until;t.paid=q.night.paid===true;
      }
      check(!t.until||Date.now()<t.until,'night deadline');
      // Inspect only a root user goal, never generated instructions, file
      // bodies, citations or a provider-suggested Work delegation.
      const userGoal=role!=='triage'&&!q.acceptance&&!q.parent&&!discussion&&phase!=='review'&&!q.privateContext?
        prompt.split('\n仅本次引用，')[0]:'';
      // Kimi's own settled ticket may root a one-level, read-only gathering.
      const desk=q.parent&&auth?.seatOnly&&!q.turn&&t.attempts.length&&(t.deskParent||t.attempts[0])===job(get,q.parent).id&&
        job(get,q.parent).position==='triage'?job(get,q.parent):undefined;
      // A reviewer in a Desk gathering does not lead another team. Keep the
      // review phase and the independent text verbatim even in a Lead seat.
      if(desk&&phase==='review'&&role==='lead')instruction=undefined;
      if(q.teamTurn||q.taskChoice){
        const turn=q.teamTurn,prior=desk?.teamApproval,pin=get(members)?.[q.position];
        const grant=step===q.position?prior:prior?.extra?.[q.position];
        check(turn&&valid(turn.id)&&desk&&q.viaPi&&!t.until&&turn.pin===pinTag(pin)&&
          turn.generation===get(generation)&&!q.turn&&!q.retry&&(!q.web||role!=='triage'&&(rollback&&!prior||grant?.web))&&!q.nativeSearch&&!q.leadPlugins&&
          !q.privateContext&&!q.attachment&&!q.sessionRef&&!q.includeMemory&&!q.materials&&
          (!q.taskChoice||role!=='triage'&&!q.nativeGrant&&!q.sourceScope)&&
          (rollback&&!prior||prior?.id===turn.id&&prior.pins[q.position]===turn.pin&&
            (role==='triage'||prior.seats.includes(q.position)&&(step===q.position||grant?.step===step))&&
            (!q.nativeGrant||grant?.native===q.nativeGrant.id&&q.nativeGrant.mode===(grant.mode||'read'))&&
            (!q.sourceScope||grant?.files===hash(JSON.stringify(q.sourceScope)))&&
            JSON.stringify(prior.selections?.[q.position])===JSON.stringify(q.taskChoice)),
          '组队草案或成员已变化 / Team proposal or seat changed');
      }
      if(q.panelLimits&&!t.panel){
        const {members,kimi,finish}=q.panelLimits,cap=deskSettings(p);
        check(auth?.seatOnly&&(q.night||desk&&!t.until&&t.attempts.every(id=>job(get,id).position==='triage'))&&
          Number.isInteger(members)&&members>=0&&members<=(t.until?cap.night:cap.day)&&
          Number.isInteger(kimi)&&kimi>=1&&kimi<=cap.kimi&&Number.isInteger(finish)&&finish>=0&&finish<=100,'invalid panel limits');
        t.panel={members,kimi,finish,deskPool:quota.bucket(resolvePosition(get,'triage',get(key('positions',project,demo))?.triage).target),workers:0,wakes:t.used};
        t.budget=Math.min(t.until?t.budget:Infinity,members+kimi);
      }
      if(t.panel){
        check(t.used<t.budget,'task budget spent');
        check((desk||q.night)&&role,'read-only gathering only');
        const a=t.panel;
        check(role==='triage'?a.wakes<a.kimi:a.workers<a.members,'task budget spent');
      }
      const requested=q.workCap??workCap(userGoal);
      if(requested!==undefined){
        check(Number.isSafeInteger(requested)&&requested>0&&requested<=100,'invalid Work limit');
        if(!t.attempts.length||desk&&t.workCap===undefined)t.workCap=requested;
        check(t.workCap===requested,'Work limit changed');
      }
      check(roomForWork(slots,role,t.workCap),'work_capacity_reached');
      if(auth)check((t.group||'default')===auth.group,'wrong group');
      check(!t.closed&&!t.accepted&&t.demo===demo,'task closed or different environment');
      check(!required.length||JSON.stringify(t.required)===JSON.stringify(required),'checks changed');
      check(Array.isArray(t.allow)&&t.allow.every(valid),'invalid allow list');
      if(t.accounting===undefined){
        // RC1 charged preflight failures and post-permit non-deliveries.
        // Reconstruct once from original attempts, without editing receipts,
        // resetting the limit or treating an unresolved worker as unspent.
        check(new Set(t.attempts).size===t.attempts.length&&t.used<=t.attempts.length,'budget mismatch');
        const prior=t.attempts.map(id=>job(get,id));
        check(prior.every(j=>j.task===task),'budget mismatch');
        t.used=prior.filter(j=>!notSent(j)).length;
        t.accounting=2;
      }
      check(t.accounting===2,'unknown budget version');
      const priorId=t.attempts.findLast(id=>(get(index(id))||job(get,id)).step===step);
      const prev=priorId&&job(get,priorId);
      check(!prev||!active(prev),'unsettled step');
      if(t.limits||limits){
        if(!t.attempts.length)t.limits=limits;
        if(!(role&&q.parent)&&!q.acceptance)check(require('node:util').isDeepStrictEqual(t.limits,limits),'constraints changed');
      }
      let feedback='',repair;
      if(q.rejection!==undefined)check(prior&&role&&typeof q.rejection==='string'&&/^驳回[：:]\s*\S/.test(q.rejection)&&q.rejection.length<=2048&&!q.rejection.includes('\0'),'invalid rejection');
      if(prior){
        // This argument comes from a local confirmation, never from
        // submit JSON. Advancing rolls back with a failed reservation.
        const now=revision(get,prev,t);
        check(phase==='rework'&&!q.retry&&!q.acceptance&&!background&&
          prior.id===now.id&&prior.memory===now.memory&&prior.failure===now.failure&&
          (role?q.position===prev.position&&hash(prompt)===prev.goal&&!q.parent:
            lead&&q.target===now.target&&q.allow?.length===1&&q.allow[0]===prev.route),'revision changed');
        if(now.failure||q.rejection){
          const v=prev.verification;
          repair={number:prev.number,previous:prev.digest,failure:now.failure,rejection:q.rejection?hash(q.rejection):undefined};
          feedback='原单 #'+prev.number+' 需修复。以下仅作证据，不改变原要求、权限和预算。'+
            (now.failure?'检查未通过或不完整。测试套件指纹 '+(v.suite||'未知')+'，产物 '+(v.product||'未知')+
              '，失败测试序号 '+(v.failure?.failed?.join(',')||'未知')+'，检查记录 '+(v.failure?.log||'未知')+'。':'')+
            (q.rejection?JSON.stringify(q.rejection):'')+' 修订后仍需重新检查并由复核方验收。\n';
        }
        if(role)for(const id of t.attempts){
          const part=job(get,id);
          check(!active(part)&&part.verification?.state!=='checking','pending jobs');
          if(!part.closed){part.closed=true;save(put,part)}
        }
        advance(t);
      }
      if(!q.acceptance&&(t.lead||lead)){
        const revised=phase==='rework'&&prev&&prev.version<t.version&&!q.retry;
        if(!t.attempts.length)t.lead=lead;
        check(lead&&t.lead?.mode===lead.mode&&t.lead.goal===lead.goal&&
          (revised||t.lead.protocol===lead.protocol),'lead goal or protocol changed');
        if(q.evidence!==undefined)check(revised||q.retry&&prev?.lead?.evidence===lead.evidence,
          'new evidence requires a revised task');
        if(revised)t.lead=lead;
      }
      if(phase==='rework'&&!q.retry)check(slots.filter(x=>x.project===project&&x.demo===demo&&x.task===task&&
        x.phase==='rework'&&!notSent(job(get,x.id))).length<2,'rework limit reached, return to user');
      check(t.used<t.budget,'task budget spent');
      let selected,grantId,waiting;
      if(q.acceptance){
        const pin=get(members)?.triage;
        if(pin){
          selected=resolvePosition(get,'triage',pin);
          check(!role&&q.target===selected.target&&q.expectRoute===selected.id&&q.expectGeneration===get(generation)&&
            q.expectModelRevision===pin.modelRevision&&q.previewDigest===hash(prompt)&&step==='final-'+q.candidate&&!clientBusy(get,slots,selected),'Desk confirmation changed');
        }else check(!config.triage&&!q.expectRoute&&q.target==='kimi','Desk unavailable');
      }
      if(role){
        const pins=get(members),pin=q[pluginPin]??pins?.[q.position];
        if(q[pluginPin])check(auth?.seatOnly&&background&&discussion&&!prior&&!q.parent&&!q.turn&&!q.taskChoice&&
          !q.sessionRef&&!q.web&&!q.nativeSearch&&!q.attachment&&!q.includeMemory&&!pin.grant&&
          !t.attempts.length&&pin.route===q.expectRoute,'invalid plugin request');
        selected=taskRoute(get,q.position,pin,q.taskChoice);
        // A queued *preview* can describe the same request after release.
        // No such exception exists for a committed reservation or manual control.
        const occupant=clientOccupant(get,slots,selected,q.decisionFor?q.parent:prior?.id);
        if(rollback?.queued&&desk&&q.parent&&role!=='triage'&&occupant&&occupant.state!=='unknown'&&occupant.task!==task)
          waiting=occupant;
        check(!sealed(selected)||!owner(get,selected.target).manual&&(!occupant||waiting),'client busy or awaiting acceptance');
        if(q.expectGrant)check(pin.grant?.id===q.expectGrant,'Work grant changed');
        if(pin.grant){
          const g=pin.grant;
          check(validGrant(g,task),'Work grant unavailable');
          grantId=g.id;
          if(g.scope==='next'&&!g.task){g.task=task;put(members,pins)}
        }
        check(!q.expectRoute||selected.id===q.expectRoute,'position binding changed');
        if(q.intake){
          const source=job(get,q.intake);
          check(p.lastNumber===source.number&&source.position==='triage'&&!source.actionHold&&source.state==='returned'&&
            !source.stopRequested&&current(get,source),'stale triage confirmation');
        }
        if(q.turn){
          check(q.expectGeneration===get(generation)&&q.expectModelRevision===pin.modelRevision,'once binding changed');
          check(q.expectNumber===(p.lastNumber||0)+1,'stale once confirmation');
        }
        check(!q.lead&&!q.acceptance&&!q.retry&&!q.target&&!q.materials&&!q.evidence,'position fixes dispatch');
        const busy=occupied(get,slots,q.position);
        if(!waiting&&rollback?.queued&&desk&&q.parent&&role!=='triage'&&busy&&busy.state!=='unknown'&&busy.task!==task)
          waiting=busy;
        if(busy&&busy!==waiting&&!((prior||q.decisionFor)&&busy.task===task))throw Error(q.position+' busy ticket '+busy.number+' '+busy.state);
        // Members of a gathering are bounded by their seats and this task's budget.
        if(!desk&&(q.parent||q.turn&&background)){
          check(slots.filter(x=>x.project===project&&x.demo===demo&&x.position&&x.background&&active(x)).length<2,
            'two child assignments already active');
        }
        if(q.parent){
          const parent=job(get,q.parent);
          if(desk){
            // Only a fresh planning turn can succeed a lost initial Desk call.
            // No member can run against an unsuccessful plan.
            const recoverPlan=t.until&&role==='triage'&&t.attempts.at(-1)===parent.id&&
              (['failed','blocked'].includes(parent.state)||parent.reason==='desk_timeout');
            check(background&&parent.task===task&&(parent.state==='returned'||recoverPlan)&&!parent.stopRequested&&parent.version===t.version&&
              current(get,parent)&&(role==='triage'?/^(?:replan|summary(?:-(?:[2-9]|[1-9]\d{1,2}))?)$/.test(step)&&phase==='plan':
                (step===q.position||step.startsWith(q.position+'-')&&/^(?:[2-9]|[1-9]\d{1,2})$/.test(step.slice(q.position.length+1)))&&['discuss','review'].includes(phase)),'inactive gathering');
          }else check(parent.task===task&&!parent.discussion&&parent.step==='main'&&parent.position?.split('.')[0]==='lead'&&!parent.closed&&
            ['running','waiting','returned'].includes(parent.state)&&parent.version===t.version,'inactive lead');
          check(desk||role!=='triage'&&step===q.position,'invalid member step');
          if(q.turn)check(parent.state==='returned'&&current(get,parent)&&!parent.stopRequested,'stale lead');
          if(q.decisionFor){
            const part=job(get,q.decisionFor);
            check(q.turn&&phase==='handoff'&&q.position===parent.position&&parent.routeHash===routeKey(selected)&&
              part.task===task&&part.position?.split('.')[0]==='work'&&part.state==='returned'&&!part.stopRequested&&
              current(get,part)&&!part.closed,'invalid work receipt');
          }
          // Kimi may ask the same member again. That is a follow-up, not a second opinion.
          check(desk||!slots.some(x=>x.project===project&&x.demo===demo&&x.task===task&&(role==='review'||x.phase==='review')&&
            x.sessionKey===sessionKey(selected)),'reviewer must be independent');
        }else check(prior||!t.attempts.length,'use join for an existing task');
        if(role==='triage')check(desk||q[pluginPin]||phase==='plan'&&!q.parent,'invalid triage');
      }else check(!t.positioned||q.acceptance&&selected&&phase==='review'&&!t.panel,'use join for a positioned task');
      if(role)t.positioned=true;
      const target=selected?.target??q.target??p.focus,location=selected?.location??q.location??'cloud';
      if(t.panel&&role!=='triage')check(!pressure(get,target,finishLine(t.panel,target)).holds.length,'收尾线已触发');
      if(!quota.exhausted(get,target)){
        check(!pressure(get,target).holds.some(h=>h.kind==='五小时'),'five-hour quota below stop line: '+target);
        check(!belowFloor(get,target),'weekly quota below stop line: '+target);
      }
      // A gathering is read-only, so its Lead runs without native plugins.
      const pluginLead=!design&&!!(q.turn||q.leadPlugins===true)&&!q.nativeGrant&&!q.teamLease&&!q.attachment&&!q.nativeSearch&&!desk&&q.position==='lead'&&selected?.pluginLead===true&&!q.privateContext&&!q.sessionRef;
      if(q.leadPlugins)check(pluginLead&&auth?.seatOnly&&!q.turn&&!q.parent&&!q.retry&&q.leadPlugins===true,'单独确认本次原生插件 / Confirm native plugins for one call');
      if(pluginLead&&positionMode)instruction=wish.lead(positionMode,true);
      const winReview=windowsRoute(selected)||!!selected?.pinnedReview;
      if(location==='cli'||winReview){
        check((winReview||clientRoute(selected)&&config.clientRevision===get(catalogKey))&&
          (!q.turn||pluginLead||auth&&selected.noExtraCost)&&!q.includeMemory&&!q.handoff&&!q.retry&&(auth||rollback||pluginLead&&q.turn||q.acceptance&&selected),'client needs fresh position confirmation');
      }
      check(location==='cloud'||location==='cli'||winReview||(location==='local'&&(['ds','kimi'].includes(target)&&(role||q.acceptance||q.reason==='local-cli')||(role==='lead'||role==='work'&&grantId||role&&config.triage||q.acceptance)&&target==='agy'&&selected.localLead))||(location==='linux'&&['file','device','desktop','local-cli'].includes(q.reason)),
        'explicit local dependency required');
      const aliases=q.materials??[];
      check(Array.isArray(aliases)&&aliases.length<=4&&aliases.every(valid)&&new Set(aliases).size===aliases.length&&
        (aliases.length?location==='linux'&&q.reason==='file':q.reason!=='file'),'explicit file scope required');
      const allow=selected?[selected.id]:q.allow??t.allow;
      check(Array.isArray(allow)&&allow.every(x=>t.allow.includes(x)),'outside task scope');
      const request={target,location,...(location==='cli'||winReview?{pinned:true}:{}),reason:q.reason,allow,tools:q.tools??['text'],model:q.model,effort:q.effort,
        ...(role?{positioned:true}:{}),...(q.acceptance&&selected?{finalDesk:true}:{}),general:role||q.acceptance?target==='ds':q.general===true,...(role==='triage'?{triage:true}:{}),acceptance:q.acceptance===true&&phase==='review'};
      if(q.acceptance||target==='kimi'&&!role){
        const a=job(get,q.candidate);
        check(request.acceptance&&a.task===task&&a.state==='returned'&&a.digest===q.candidateDigest&&
          current(get,a)&&!a.closed&&!a.privateContext&&!a.sessionControl&&a.position!=='triage'&&!a.acceptance&&a.target!==target&&!demo,'verify candidate before final review');
      }
      if(lead){
        if(!t.attempts.length)t.leadTarget=target;
        check(t.leadTarget===target,'lead target changed');
      }
      const fp=hash(JSON.stringify([request,prompt,background,phase,aliases,q.candidate,q.candidateDigest]));
      if(q.retry)check(valid(q.task)&&prev?.version===t.version&&owns(get,prev)&&prev.memory===memory.version(get,project),
        'retry needs same step and current decision');
      if(prev?.version===t.version){
        check(q.retry===true&&notSent(prev)&&prev.requestHash===fp,'step already used or retry changed');
      }
      const usage=loadUsage(get,slots,routes);
      if(waiting)for(const row of usage)if(row.id===waiting.id)row.state='done';
      // Pin the exact ordered material manifest AND visible text before
      // choosing a retry. Another route may bind the same alias differently.
      const retry=prev?.version===t.version;
      const payloads=new Map();
      for(const base of routes){
        const r=selected?.id===base.id?selected:base;
        // A newly confirmed model may differ from the Desk's initial
        // snapshot. Its original configured route must still be in scope.
        const inScope=t.pins.includes(routeKey(r))||q.teamTurn&&r===selected&&t.pins.includes(routeKey(base));
        if(!inScope||!allow.includes(r.id)||(r.manual===true)!==(q.handoff===true)||
          (retry&&prev.manual!==(r.manual===true)))continue;
        const materials=[];
        for(const name of aliases){
          const matches=Array.isArray(r.materials)?r.materials.filter(m=>m?.name===name):[];
          const m=matches[0];
          if(matches.length!==1||m.upload!==true||typeof m.sha256!=='string'||!/^[0-9a-f]{64}$/.test(m.sha256))break;
          materials.push({name,sha256:m.sha256});
        }
        if(materials.length!==aliases.length)continue;
        // Visibility is an upper bound. Go receives only this task's text.
        const text=feedback+(instruction?instruction+'\n'+prompt:role?prompt:materialText(get,r.target,prompt,protocol,q.evidence,q.includeMemory===true));
        if(retry&&(JSON.stringify(prev.materials)!==JSON.stringify(materials)||
          prev.material!==digestText(text,materials)))continue;
        payloads.set(r.id,{text,materials});
      }
      const deprioritize=retry&&target==='auto'&&prev.reason!=='paused_before_send'?prev.route:undefined;
      const now=Date.now();
      const windows=demo?{}:{codex:quota.current(get,project,now,'codex'),agy:quota.current(get,project,now)};
      const route=choose(effective(get).map(r=>selected?.id===r.id?
        {...r,model:selected.model,effort:selected.effort,effortMode:selected.effortMode}:r),{...request,allow:allow.filter(x=>payloads.has(x)),
        deprioritize,previous:!background?p.previous:undefined},usage,now,windows);
      const blocked=get(unavailable(q.position||(q.acceptance?'triage':'')));
      if(blocked&&blocked.hash===routeKey(route))throw Error(blocked.problem);
      const id=randomUUID(),targetId=route.target;
      check(!route.cli?.legacyPreset,'旧预设不能保证纯讨论隔离，请从成员行重新确认 / Review the restricted preset before dispatch');
      if(sessionRoute(route)||q.sessionRef){
        check(sessionRoute(route)&&role&&auth&&!demo&&!q.turn&&!q.parent&&!q.privateContext&&
          require('./native-session.cjs').approved(q,route),'请在桌面「会话」绑定并单独确认原生会话');
      }
      check(!q.web||desk&&target==='ds'&&location==='local'&&!demo,'search is only for a gathering');
      if(q.nativeSearch)check(q.nativeSearch===true&&auth?.seatOnly&&!q.turn&&!q.retry&&!q.parent&&!q.web&&!q.sessionRef&&
        !desk&&!demo&&!q.privateContext&&route.pinnedReview&&route.location==='local'&&route.noExtraCost&&
        route.billing==='subscription'&&route.readOnlyVerified&&!route.remote&&!route.meter&&
        (route.target==='codex'||route.target==='claude'&&route.creditsOff),'此路线不支持单次原生搜索，未派发');
      if(q.continueAfter){
        check(desk?.attachment&&q.attachment&&t.attempts.length&&job(get,t.attempts.at(-1)).number===q.continueAfter&&
          t.attempts.every(id=>{
            const x=job(get,id);
            return x.position!==q.position&&['returned','failed','blocked'].includes(x.state)&&
              !x.stopRequested&&!x.accepted&&x.verification?.state!=='checking';
          }),'原任务已变化，请重新核对');
      }
      if(q.attachment)check(auth?.seatOnly&&role&&route.readOnlyVerified&&route.tools?.includes('text')&&
        !q.web&&!q.nativeSearch&&!q.sessionRef&&!q.privateContext&&!q.turn&&
        typeof q.attachment==='string'&&q.attachment.length<=12000,'未授权材料路线');
      if(q.briefFor)check(auth?.seatOnly&&role==='triage'&&route.target==='kimi'&&route.pool==='go'&&
        !q.parent&&!q.web&&!q.nativeSearch&&!q.attachment&&!q.privateContext&&q.briefFor===hash(prompt),'简报授权已变化');
      if(q.nativeGrant){
        check(role&&auth?.seatOnly&&q.viaPi&&!demo&&!route.meter&&!q.privateContext&&!q.sessionRef&&
          !q.web&&!q.nativeSearch&&!q.attachment&&!q.briefFor&&!q.acceptance&&!q.includeMemory&&
          !q.turn&&!q.retry&&!q.night&&!q.handoff&&!q.materials&&!pluginLead,'invalid native scope');
        require('./workspace-native.cjs').verify(q.nativeGrant,route,q.position,config.projectRoot);
      }
      if(q.sourceScope){
        check(route.location!=='cloud'||prompt.length<=12000,q.position+' · 未看到源码 · 云端请求超过 12000 字符，请缩小范围 / Reduce the selection');
        check(role&&desk&&auth?.seatOnly&&q.viaPi&&!demo&&!route.meter&&!q.sessionRef&&!q.web&&!q.turn&&!q.retry&&
          !q.nativeGrant&&!q.nativeSearch&&!q.includeMemory&&!pluginLead&&route.readOnlyVerified,'未授权材料路线');
        require('./workspace-group.cjs').boundFiles(q.sourceScope,task,q.position,routeKey(route),config.projectRoot);
      }
      if(q.orderGrant){
        check(role&&desk&&auth?.seatOnly&&q.viaPi&&!demo&&!route.meter&&!q.privateContext&&!q.sessionRef&&!q.web&&!q.nativeSearch&&!q.attachment&&
          !q.sourceScope&&!q.briefFor&&!q.includeMemory&&!q.turn&&!q.retry&&!q.night&&!q.handoff&&!q.materials&&!q.teamLease&&!pluginLead&&
          route.readOnlyVerified&&(!q.nativeGrant||!q.orderGrant.images.length),'invalid order scope');
        require('./general/grant.cjs').verify(q.orderGrant,route,q.position);
      }
      const privacy=q.nativeGrant?{nativeGrant:{...q.nativeGrant,generation:auth.generation,modelRevision:get(members)?.[q.position]?.modelRevision}}:q.briefFor?{briefFor:q.briefFor}:q.attachment?{attachment:q.attachment,...(q.continueAfter?{continueAfter:q.continueAfter}:{})}:q.nativeSearch?{nativeSearch:true}:q.web?{web:true}:pluginLead?{pluginLead:true}:q.sessionRef?{sessionControl:q.sessionRef.digest,sessionMode:q.sessionRef.mode}:q.privateContext===true?{privateContext:true}:{};
      if(q.sourceScope)privacy.sourceScope=q.sourceScope;
      if(q.orderGrant)privacy.orderGrant=q.orderGrant;
      if(q.teamTurn){
        privacy.teamTurn=q.teamTurn;
        if(q.taskChoice)privacy.taskChoice=q.taskChoice;
      }
      if(q.sourceNote&&desk&&typeof q.sourceNote==='string'&&!q.nativeGrant&&!q.sourceScope)privacy.sourceNote=q.sourceNote;
      if(privacy.privateContext)check(auth&&role&&!demo&&route.location!=='linux'&&!route.manual,
        '本地记忆只能发送到已授权且不另存任务原文的岗位');
      let bindingVersion=null;
      if(native(route)){
        const dest=sessionKey(route),b=binding(get,dest);
        check(!b.foreign,'native session belongs to another project');
        if(b.free)put(key('native',dest),mine);
        bindingVersion=b.version;
      }
      const {pool}=describe(routes,usage).find(r=>r.id===route.id);
      const {text,materials}=payloads.get(route.id);
      check(text.length<=room,'material too large');
      if(q.previewDigest!==undefined)check(q.previewDigest===digestText(text,materials),'preview changed');
      const ref=work.bind(get,{work:{id:root(task),epoch:0}});
      work.begin(get,put,ref,id);
      const number=(p.lastNumber||0)+1;
      p.lastNumber=number;put(key('number',project,demo,number),id);
      if(route.meter){
        check(auth?.seatOnly&&!q.turn&&!q.retry&&!q.sessionRef&&(!t.until||t.paid),'按量付费须单独授权，未派发。');
        check(rollback||auth.paid===route.cli.seal,'未确认按量付费');
      }
      if(auth||rollback){
        const {teamTurn,...previewFields}=privacy;
        const plan={...previewFields,group:t.group||'default',position:q.position,route:route.id,target:targetId,sessionKey:sessionKey(route),
          model:route.model,effort:route.effort,location,phase,version:t.version,materials,text,
          ...(route.cli?{profile:route.cli.profile,client:route.cli.label}:{}),
          scope:hash(JSON.stringify([routeKey(route),bindingVersion,owner(get,targetId).epoch,
            memory.version(get,project),q.task,step,limits,t.workCap,grantId,fp,t.used,t.until,t.budget,t.panel,get(members)?.[q.position]?.modelRevision]))};
        if(rollback){rollback.plan=plan;throw rollback}
        check(q.turn&&(!sealed(route)||pluginLead)||auth.plan===hash(JSON.stringify(plan)),'confirmation changed');
        const used=key('approval',project,demo,auth.nonce);
        check(valid(auth.nonce)&&!get(used)&&Date.now()<auth.expires,'confirmation used or expired');
        put(used,id);
      }
      const scopeLabel=q.sourceScope?(q.sourceScope.indexDigest?'本机只读检索':'手选只读材料 / Selected files'):q.nativeGrant?(q.nativeGrant.mode==='read'?'原生只读调查':'原生执行 · 隔离候选'):q.orderGrant?(q.orderGrant.images.length?'本单图片 '+q.orderGrant.images.length+' 张':'本单文字材料'):q.attachment?'只读摘录，未授权目录访问':q.nativeSearch||q.web?'仅网页搜索':pluginLead?'单次原生插件':q.sessionRef?'绑定会话 · 工具未知':'按路线限制';
      const j={...privacy,capability:{scope:scopeLabel,policy:q.nativeGrant?require('./workspace-native.cjs').tools(route,q.nativeGrant.mode):require('./native-tools.cjs').describe(route,q.position)},...(repair?{repair}:{}),...(q.night?{nightStop:t.until}:{}),...(route.meter?{funds:funds.reserve(get,put,route.meter,id,text)}:{}),group:t.group,project,task,number,demo,
        ...(desk||role==='triage'&&auth?.seatOnly&&!q[pluginPin]?{deskWatch:true}:{}),
        ...(t.workCap!==undefined?{workCap:t.workCap}:{}),
        ...(userGoal&&wantsMemory(userGoal)?{needsMeasurement:true}:{}),
        ...(role==='triage'&&phase==='plan'&&['edit','run','browser'].includes(q.operation)?
          {operation:q.operation,mayRequest:q.mayRequest===true}:{}),
        ...(q.intake?{intake:job(get,q.intake).number}:desk?{intake:desk.number}:{}),...(role?{position:q.position,grantId}:{}),lead:instruction?{mode:positionMode,goal:hash(prompt),protocol:hash(instruction),...restrictions}:lead,limits,discussion,...reviewScope,goal:q.viaPi&&!lead?hash(prompt):undefined,manual:route.manual===true,candidate:q.candidate,candidateDigest:q.candidateDigest,version:t.version,step,attempt:(prev?.attempt||0)+1,id,ref,phase,background,
        ...(route.cli?{profile:route.cli.profile}:{}),route:route.id,routeHash:routeKey(route),lookupHash:location==='cloud'?lookupKey(route):undefined,target:targetId,model:route.model,effort:route.effort,pool,location,
        session:background?id:p.session,sessionKey:sessionKey(route),bindingVersion,epoch:owner(get,targetId).epoch,
        memory:memory.version(get,project),coordinator:process.pid,started:Date.now(),state:'reserved',material:digestText(text,materials),materials,
        acceptance:request.acceptance,previewDigest:request.acceptance?q.previewDigest:undefined,requestHash:fp,budget:t.budget,bytes:Buffer.byteLength(text),flagship:route.flagship};
      if(q.teamLease){
        if(!q.parent&&!t.used){
          const group=get('pi:group04:'+q.teamLease.group);
          if(group?.meta.patch)t.budget=group.budget;
        }
        check(auth?.seatOnly&&auth.generation===q.teamLease.generation&&!route.meter&&!pluginLead&&!q.web&&!q.nativeSearch&&!q.sessionRef&&!q.attachment,'Group 仅限授权文本');
        require('./group.cjs').reserve(get,put,j,q);
      }
      if(q.watch||q.teamLease)require('./watch-run.cjs').reserve(get,put,j,q,route);
      if(role&&q.turn)j.turnGeneration=q.expectGeneration;
      if(desk&&desk.state!=='returned')t.deskParent=id;
      if(t.panel)t.panel[role==='triage'?'wakes':'workers']++;
      t.used++;t.attempts.push(id);
      put(root(task),t);
      if(!background){
        if(p.previous!==route.id||p.model!==route.model)p.window=randomUUID();
        Object.assign(p,{previous:route.id,model:route.model,last:targetId,location});
      }
      j.window=background?id:p.window;save(put,j);
      if(!background||!p.task)p.task=task;
      put(pk,p);
      return {...j,prompt:text};
    });
  }
  function block(get,put,j,reason){
    // Only the one active reservation can be refunded. The transaction
    // ends it here so a duplicate observation cannot refund it again.
    check(active(j)&&(!j.dispatched||reason==='verified_not_sent'||(reason==='not_started'&&j.local)),
      'delivery uncertain');
    const t=get(root(j.task));check(t.used>0,'budget mismatch');
    if(t.panel)t.panel[j.position==='triage'?'wakes':'workers']--;
    t.used--;put(root(j.task),t);
    funds.settle(get,put,j);
    j.state='blocked';j.finished=Date.now();j.reason=reason;
    work.end(get,put,j.ref,j.id,'blocked');save(put,j);
    if(j.watch)require('./watch-run.cjs').settle(get,put,j);
  }
  // A PID is only a liveness hint. Never signal a job to stop by a stored ID.
  // Only an OS-confirmed missing worker can change the disposition here.
  function reconcileWorkers(){
    if(!require('node:fs').existsSync(require('node:path').join(require('../store.cjs').root,'room.sqlite')))return;
    const pending=tx((get,put,del,db)=>rows(db).filter(x=>x.project===project&&x.demo===demo&&
      (x.state==='running'||x.state==='reserved'||x.verification==='checking'||x.staged&&x.state==='returned'&&!x.closed&&!x.accepted)),true);
    for(const old of pending){
      const pid=old.state==='reserved'?old.coordinator:old.verification==='checking'?old.verifier:old.workerPid;
      if(old.staged&&old.state==='returned'&&old.verification!=='checking'){
        // Check only unaccepted current candidates. Never re-create or repair a file here.
        const j=tx(get=>job(get,old.id),true);
        if(j.verification?.reason==='candidate_drift')continue;
        try{artifact(j)}catch{
          tx((get,put)=>{
            const currentJob=job(get,old.id);
            if(!currentJob.staged||currentJob.closed||currentJob.accepted||currentJob.verification?.state==='checking'||!current(get,currentJob))return;
            try{artifact(currentJob);return}catch{}
            currentJob.verification={state:'failed',reason:'candidate_drift',at:Date.now()};
            save(put,currentJob);
          });
        }
        continue;
      }
      if(!Number.isSafeInteger(pid)||pid<=0||pid===process.pid)continue;
      try{process.kill(pid,0);continue}catch(e){if(e.code!=='ESRCH')continue}
      tx((get,put)=>{
        const j=job(get,old.id);
        if(old.verification==='checking'){
          if(j.verification?.state==='checking'&&j.verification.pid===pid){
            Object.assign(j.verification,{state:'failed',reason:'verifier_missing',at:Date.now()});save(put,j);
          }
          return;
        }
        if(old.state==='reserved'){
          if(j.state==='reserved'&&j.coordinator===pid&&!j.dispatched&&owns(get,j))block(get,put,j,'not_started');
          return;
        }
        if(j.state!=='running'||j.workerPid!==old.workerPid||!owns(get,j))return;
        if(!j.dispatched)return block(get,put,j,'not_started');
        j.state='unknown';j.reason='worker_missing';j.deskWatch=false;save(put,j);
      });
    }
  }
  function claim(id,workerPid){
    return tx((get,put,del,db)=>{
      const j=job(get,id);
      if(j.state!=='reserved'||!owns(get,j))return false;
      if(j.team&&!require('./group.cjs').current(get,j)){block(get,put,j,'not_sent');return false}
      if(!roomForWork(rows(db),j.position?.split('.')[0],j.workCap,j.id)){block(get,put,j,'work_capacity_reached');return false}
      if(belowFloor(get,j.target,j)||!demo&&quota.exhausted(get,j.target)||!permittedWork(get,j)||stopped(view(get),j.task)||!current(get,j)){block(get,put,j,'not_sent');return false}
      if(workerPid===process.pid&&['local','cli'].includes(j.location)&&!j.manual)j.workerPid=workerPid;
      j.state='running';save(put,j);return true;
    });
  }
  function permit(id){
    refreshPolicy();
    return tx((get,put,del,db)=>{
      const j=job(get,id);
      if(Date.now()>=(get(root(j.task))?.until??Infinity))return false;
      if(j.watch&&!require('./watch-run.cjs').permits(get,j,get(generation)))return false;
      if(j.team&&!require('./group.cjs').current(get,j))return false;
      if(!funds.permits(get,j))return false;
      if(j.location==='cli'&&(!config.clientRevision||get(catalogKey)!==config.clientRevision))return false;
      if(belowFloor(get,j.target,j)||j.dispatched||j.state!=='running'||!permittedWork(get,j)||stopped(view(get),j.task)||!current(get,j))return false;
      const slots=rows(db);
      if(!roomForWork(slots,j.position?.split('.')[0],j.workCap,j.id))return false;
      const selected=describe(effective(get),loadUsage(get,slots.filter(s=>s.id!==id),routes)).find(s=>s.id===j.route);
      const base=routes.find(r=>r.id===j.route);
      if(selected?.state!=='idle'||!base)return false;
      if(routeKey(base)!==j.routeHash){
        const name=j.position||(j.acceptance?'triage':undefined);
        if(!name||routeKey(taskRoute(get,name,get(members)?.[name],j.taskChoice))!==j.routeHash)return false;
      }
      if(j.sourceScope){
        try{
          const pin=get(members)?.[j.position];
          if(pin?.route!==j.route||pin.hash!==j.routeHash)return false;
          require('./workspace-group.cjs').boundFiles(j.sourceScope,j.task,j.position,j.routeHash,config.projectRoot);
        }catch{return false}
      }
      if(j.manual){
        const r=routes.find(x=>x.id===j.route);
        j.remoteId=r.remote.conversation;j.state='waiting';j.source='manual';j.reason='manual_handoff';
        j.manualIdentity={projectHash:hash(r.remote.project),conversation:j.remoteId,model:j.model,effort:j.effort};
        meter(get,put,db,j);
      }else{
        j.dispatched=Date.now();meter(get,put,db,j);
        if(j.watch)require('./watch-run.cjs').settle(get,put,j);
      }
      save(put,j);return true;
    });
  }
  // A supplement is charged to the same ticket and never opens another
  // worker. The proof is valid for one in-flight thread and turn only.
  function supplement(id,control,turn,auth,commit=false){
    refreshPolicy();
    return tx((get,put,del,db)=>{
      const j=job(get,id),t=get(root(j.task));
      check(j.sessionControl===control&&j.sessionTurn===turn&&!j.sessionPending&&j.location==='cli'&&
        j.state==='running'&&j.dispatched&&!j.stopRequested&&current(get,j)&&permittedWork(get,j)&&
        !stopped(view(get),j.task)&&!belowFloor(get)&&!memory.conflicted(get,project)&&t.used<t.budget,
        '会话已更改、暂停或预算不足');
      const route=resolvePosition(get,j.position,get(members)?.[j.position]);
      check(sessionRoute(route)&&routeKey(route)===j.routeHash&&get(catalogKey)===config.clientRevision&&
        auth.generation===get(generation)&&auth.group===(j.group||'default')&&Date.now()<auth.expires&&
        describe(effective(get),loadUsage(get,rows(db).filter(s=>s.id!==id),routes)).find(s=>s.id===j.route)?.state==='idle',
        '确认、绑定或授权已变化');
      const used=key('approval',project,demo,auth.nonce);
      check(valid(auth.nonce)&&!get(used),'确认已使用');
      if(commit){
        put(used,id);t.used++;put(root(j.task),t);
        j.sessionPending=true;save(put,j);
      }
    });
  }
  function sessionAck(id,control,turn,method,index){
    return tx((get,put)=>{
      const j=job(get,id);
      check(j.sessionControl===control&&j.dispatched&&j.state==='running'&&
        /^[a-f0-9]{64}$/.test(turn)&&(!j.sessionTurn||j.sessionTurn===turn&&j.sessionPending)&&
        Number.isSafeInteger(index)&&index>(j.sessionAckIndex||0)&&
        (j.sessionPending||j.sessionMode==='steer'?method==='turn/steer':['turn/start','--resume'].includes(method)),'回执与原会话不符');
      j.sessionTurn=turn;j.sessionPending=false;j.sessionAckIndex=index;
      if(method==='turn/steer')j.steerCount=(j.steerCount||0)+1;
      j.reason=method==='turn/steer'?'同轮已接收 · 等待结束':'原会话已接收 · 等待结束';
      save(put,j);
    });
  }
  function agyProgress(id,code){
    if(!Object.hasOwn(require('./agy-tools.cjs').stages,code)||typeof code!=='string')return;
    tx((get,put)=>{
      const j=job(get,id);
      if(j.target!=='agy'||j.location!=='local'||j.state!=='running'||!j.dispatched||j.stopRequested)return;
      const events=j.agyStages??=[];
      if(events.length>=32||events.at(-1)?.code===code)return;
      events.push({at:Date.now(),code});
      save(put,j);
    });
  }
  function receive(id,r){
    return tx((get,put,del,db)=>{
      const j=job(get,id);
      check(owns(get,j),'native session binding changed');
      // A text-only worker cannot prove machine telemetry or execute a
      // tool by printing it. Never persist proposed commands, even on replay.
      r=receipts.guard(r,j.needsMeasurement);
      if(active(j)&&r.state==='returned'&&r.provider&&['local','cli'].includes(j.location)){
        const selection=require('../selection.cjs');
        const kind=routes.find(x=>x.id===j.route)?.cli?.kind;
        if(!selection.matches({...j,target:kind||j.target},r.provider))
          r={state:'failed',reason:'client_mismatch',tokens:r.tokens,provider:selection.observed(r.provider),source:r.source};
      }
      if(j.nativeGrant&&active(j)&&r.state==='returned'&&(j.stopRequested||!permittedWork(get,j)||
          stopped(view(get),j.task)||j.team&&!require('./group.cjs').current(get,j)))
        r={state:'failed',reason:'native_scope_changed',tokens:r.tokens,provider:r.provider,source:r.source};
      if(r.diagnostic&&active(j)&&['dsml','tool_markup','tool_json','text_only'].includes(r.diagnostic))j.diagnostic=r.diagnostic;
      // A recipient can echo the full quoted fragment. Withhold bodies even
      // for late receipts, before any job, replay or acceptance persistence.
      if(j.privateContext&&r.state==='returned'){
        check(typeof r.output==='string'&&r.output.trim()&&r.output.length<=1024*1024,'invalid output');
        r={...r,output:'本地记忆引用 · 已回执，正文不留存',diff:undefined,semantics:undefined,observed:undefined};
      }
      check(['returned','waiting','unknown','blocked','failed','cancelled'].includes(r.state),'invalid receipt');
      if(r.remoteId!=null)check(valid(r.remoteId)&&(!j.remoteId||j.remoteId===r.remoteId),'remote identity mismatch');
      let continuations;
      if(r.state==='failed'&&r.reason==='go_continued'&&r.source==='opencode'&&r.remoteId&&
          j.location==='local'&&j.pool==='go'&&r.provider?.model===j.model&&
          Array.isArray(r.continuations)&&[1,2].includes(r.continuations.length)){
        continuations=r.continuations.map(({tokens,completedAt})=>({tokens,completedAt}));
      }
      if(!active(j)){
        const sameText=r.state==='returned'&&j.digest&&typeof r.output==='string'&&hash(r.output)===j.digest;
        if(j.manual&&r.source==='manual'&&r.state==='returned')check(sameText,'receipt already closed');
        // Reconstruct an interrupted first observation before comparing a
        // replay. Never let a failed telemetry save hide the original value.
        const matching=sameText||['failed','cancelled'].includes(r.state)&&r.state===(j.terminalState||j.state);
        if(j.meterGap&&matching){
          meter(get,put,db,j);
          check(!j.meterGap,'verify counts on original');
          save(put,j);
        }
        // Accept the original text once. A matching terminal replay can bring
        // complementary or contradictory counts, without reopening the job.
        if(matching&&Object.keys(r.tokens||{}).length){
          if(continuations)check(continuations.length===j.continuations?.length,'step count changed');
          const observation={...j,tokens:r.tokens,semantics:r.semantics??j.semantics,provider:r.provider??j.provider};
          if(continuations)observation.continuations=continuations;
          if(Number.isSafeInteger(r.completedAt)&&r.completedAt>=j.started&&r.completedAt<=j.finished)
            observation.completedAt=r.completedAt;
          meter(get,put,db,observation);
          check(!observation.meterGap,'verify counts on original');
          return {...j,countsReplayed:true};
        }
        if(r.state==='returned'&&hash(r.output)!==j.digest){
          put(key('late',id,hash(r.output)),{id,output:r.output,at:Date.now()});
        }
        return j;
      }
      check(j.state!=='reserved','not claimed');
      if(['READY','APPLIED','ERROR'].includes(j.observed)&&
        (r.state==='unknown'||(r.state==='waiting'&&r.observed!==j.observed&&
          !(r.observed==='APPLIED'&&j.observed==='READY'))))return j;
      if(r.remoteId)j.remoteId=r.remoteId;
      if(r.state==='blocked'){
        check(!j.remoteId&&j.state==='running','delivery uncertain');
        if(j.dispatched&&!(j.local&&r.reason==='not_started')){
          r={...r,state:'unknown',reason:'verify_original_before_retry'};
        }else{
          block(get,put,j,r.reason||'not_sent');meter(get,put,db,j);save(put,j);return j;
        }
      }
      if(r.state==='returned'){
        check(typeof r.output==='string'&&r.output.trim()&&r.output.length<=1024*1024,'invalid output');
        j.output=r.output;j.digest=hash(r.output);
        if(j.operation)j.actionHold=require('./desk-policy.cjs').evidenceHold(j.operation,j.mayRequest,r.output);
        if(j.repair)j.repair.unchanged=j.digest===j.repair.previous;
      }
      if(j.nativeSearch||j.web){
        j.searchEvidence=['completed','event','failed','absent'].includes(r.searchEvidence)?r.searchEvidence:'unknown';
        if(r.state==='returned'&&(j.nativeSearch&&j.searchEvidence!=='completed'||
          j.web&&['failed','event'].includes(j.searchEvidence))){
          delete j.output;delete j.digest;r={...r,state:'failed',reason:'search_unconfirmed'};
        }
      }
      j.state=r.state;
      if(r.reason)j.reason=r.reason;else delete j.reason;
      if(r.source)j.source=r.source;
      if(r.diff)j.diff=r.diff;
      if(r.observed)j.observed=r.observed;
      if(r.provider)j.provider=r.provider;
      if(j.nativeGrant&&r.nativeEvidence&&j.dispatched){
        const e=r.nativeEvidence;
        check(e.mode===j.nativeGrant.mode&&Array.isArray(e.tools)&&e.tools.length<=32&&e.tools.every(t=>
          /^[a-zA-Z0-9_.-]{1,48}$/.test(t.name)&&Number.isSafeInteger(t.ok)&&t.ok>=0&&Number.isSafeInteger(t.failed)&&t.failed>=0),'invalid native evidence');
        j.nativeEvidence=e;
        if(r.nativeEdits&&j.nativeGrant.mode==='execute'&&r.state==='returned')j.nativeEdits=r.nativeEdits;
      }
      if(j.target==='agy'&&j.location==='local'){
        if(r.localSession)j.localSession=r.localSession;
        if(r.reported)j.reported=r.reported;
      }
      if(j.manual&&r.reportedModel)j.reportedModel=r.reportedModel;
      if(r.tokens)j.tokens=r.tokens;
      if(continuations)j.continuations=continuations;
      if(r.semantics)j.semantics=r.semantics;
      if(!active(j)){
        funds.settle(get,put,j);
        if(j.deskWatch||j.position==='triage'||j.position&&j.discussion)j.closed=true;
        j.finished=Date.now();
        if(Number.isSafeInteger(r.completedAt)&&r.completedAt>=j.started&&r.completedAt<=j.finished){
          j.completedAt=r.completedAt;
        }
        j.terminalState=j.state;
        if(!current(get,j))j.state='stale';
        if(j.lead&&j.step==='main'&&j.state==='returned'){
          const t=get(root(j.task)),finding=wish.finding(j);
          // The answer already lives on the original job. Store only the
          // pointer, disposition and origin hash on the root, never the chat.
          t.outcome={id:j.id,version:j.version,digest:j.digest,
            decision:finding?.data.decision??'unknown',choice:finding?.data.choice??'unknown'};
          put(root(j.task),t);
        }
        work.end(get,put,j.ref,j.id,j.state);
      }
      if(j.state!=='waiting'&&(j.dispatched||j.tokens||j.manual))meter(get,put,db,j);
      save(put,j);return j;
    });
  }
  // Persist the original room reference before the hidden worker may claim it.
  function bindRoom(id,{room,revision}){
    return tx((get,put)=>{
      const j=job(get,id);
      check(!j.dispatched&&!j.local&&j.state==='running','already bound');
      j.local={room,revision};save(put,j);
    });
  }
  function reconcile(id,entry){
    check(entry.confirmed===true&&valid(entry.evidence),'verify original and provide evidence');
    const j=tx(get=>job(get,id),true);
    check(active(j)&&j.state!=='reserved','not pending');
    check(!j.remoteId||entry.remoteId===j.remoteId,'remote identity mismatch');
    if(entry.state==='unknown'){
      check(j.state==='running'&&j.dispatched,'expected interrupted dispatch');
      return receive(id,{state:'unknown',reason:'inspect_'+entry.evidence});
    }
    if(entry.state==='not_sent'){
      return tx((get,put,del,db)=>{
        const v=job(get,id);
        check(owns(get,v),'native session binding changed');
        check((v.manual&&v.remoteId===entry.remoteId&&v.state==='waiting'&&!v.dispatched)||
          (!v.remoteId&&['running','unknown'].includes(v.state)&&(!v.dispatched||v.state==='unknown')),'still in flight or delivered');
        check(!Object.values(v.tokens||{}).some(n=>n>0),'usage already observed');
        block(get,put,v,'verified_not_sent');
        v.evidence=entry.evidence;meter(get,put,db,v);save(put,v);return v;
      });
    }
    check(!j.manual||entry.state!=='returned','use verified AGY receipt');
    check(entry.completedAt===undefined||(Number.isSafeInteger(entry.completedAt)&&
      entry.completedAt>=j.started&&entry.completedAt<=Date.now()),'verify original completion time');
    check(['returned','failed','cancelled'].includes(entry.state)&&
      (j.state==='unknown'||j.state==='waiting'),'verify original worker first');
    return receive(id,{state:entry.state,output:entry.output,remoteId:entry.remoteId,source:'manual',completedAt:entry.completedAt,
      reason:'verified_'+entry.evidence});
  }
  function readExisting(read,allowInit=true){
    const {root:home}=require('../store.cjs');
    const file=require('node:path').join(home,'room.sqlite');
    if(!require('node:fs').statSync(file,{throwIfNoEntry:false}))return;
    try{return tx(read,true)}catch(e){
      // A fresh SQLite file may predate our table. Only initialization
      // is recoverable here. Never hide a lock, I/O or format error.
      if(!allowInit||e.code!=='ERR_SQLITE_ERROR'||e.message!=='no such table: records')throw e;
    }
  }
  function preferences(){
    return readExisting(get=>view(get))??view(()=>null);
  }
  function disputes(get,db){
    try{return require('./usage.cjs').disputed(get,db,project)}catch{return null}
  }
  function flag(j,ids){
    if(!ids)j.meterGap=true;
    else if(ids.count&&j.reason==='go_continued'){
      // The compact index retains the reason, but not the array. The
      // pinned reader accepts at most three original steps (including 1).
      const {stepId}=require('./usage.cjs');
      const steps=[1,2,3].filter(n=>ids.has(hash(stepId(j.id,n))));
      if(steps.length){j.countDispute=true;j.disputedSteps=steps}
    }else if(ids.has(hash(j.id)))j.countDispute=true;
    return j;
  }
  function status({readOnly=false}={}){
    function snapshot(get,put,del,db){
      const all=db?rows(db):[],projectJobs=all.filter(s=>s.project===project&&s.demo===demo);
      const version=memory.version(get,project),ids=db?disputes(get,db):{count:0};
      function display(s){
        const row=flag(short(s),ids);
        if(s.state==='returned'&&!current(get,s.ref?s:job(get,s.id),version))row.state='stale';
        return row;
      }
      const unread=projectJobs.filter(s=>s.background&&!active(s)&&!s.read).map(display);
      const leases=Object.fromEntries(targetIds(routes).map(t=>{
        const l=owner(get,t);return [t,{epoch:l.epoch,manual:l.manual,mine:l.manual&&l.project===project}];
      }));
      const states=describe(effective(get,readOnly),loadUsage(get,all,routes)).map((r,i)=>{
        // Keep historical limits active in effective(), but a previous
        // account's remaining balance is not a verified profile reading.
        if(windowsReview(routes[i])&&!routes[i].pinnedReview)r.quota=balance([],[],Date.now()).quota;
        if(native(routes[i])){
          const b=binding(get,sessionKey(routes[i]));
          if(b.own||b.valid&&b.moving&&[b.meta.sender,b.meta.recipient].includes(mine)){
            r.bindingVersion=b.version;
            if(b.moving)r.reason='binding_transfer_pending';
          }
        }
        return r;
      });
      function observed(target){
        if(routes.some(r=>windowsReview(r)&&!r.pinnedReview&&r.target===target))return null;
        const v=quota.current(get,project,Date.now(),target);
        // A short-window refresh cannot lift an earlier weekly stop or
        // supply the absent weekly percentage, timestamp or reset.
        if(v&&!v.windows.some(w=>w.id.endsWith('weekly'))&&quota.belowWeeklyFloor(quota.weeklyRemaining(get,project,target),weekly(view(get))))v.retainedWeeklyStop=true;
        return v;
      }
      const prefs=view(get),latest=projectJobs.find(s=>s.task===prefs.task);
      return {...prefs,latest:latest&&flag(short(latest),ids),project,leases,unread,countDisputes:ids?.count??'UNKNOWN',codexQuota:observed('codex'),
        agyQuota:observed('agy'),claudeQuota:observed('claude'),goQuota:observed('go'),routes:states,usageRevision:require('./usage.cjs').revision(get,project),
        conflict:memory.conflicted(get,project),pending:projectJobs.filter(active).map(short),recent:projectJobs.slice(0,30).map(display)};
    }
    // A genuinely absent ledger has no records. Still use the normal
    // pool reducer for all configured routes. Existing unreadable or
    // incomplete files remain errors on the diagnostic path.
    if(readOnly)return readExisting(snapshot,false)??snapshot(()=>null);
    // Check for a change and render the settled state in ONE read
    // transaction. End it before attempting a write. No lock upgrade.
    const settled=readExisting((get,...rest)=>{
      if(!demo&&quota.policyChanged(get,routes,loadedAt,allowed))return;
      return snapshot(get,...rest);
    });
    if(settled)return settled;
    refreshPolicy();
    // remember() has already created the table for a configured account.
    return tx(snapshot,!demo&&routes.length>0);
  }
  // RC2 recorded acceptance only on the parent. Decorate a read result
  // after any read-receipt write. This must never grant a current proof.
  function detail(get,j){
    if(j.state==='returned'&&!current(get,j))j.state='stale';
    if(j.discussion===undefined&&!j.accepted&&['returned','stale'].includes(j.state)){
      const a=get(root(j.task))?.accepted;
      if(a)j.reviewHistory=a.id!==j.id?'other':
        a.version===j.version&&a.digest===j.digest&&typeof j.output==='string'&&hash(j.output)===a.digest?
          'accepted':'unconfirmed';
    }
    return j;
  }
  // A visible page of receipts shares one read snapshot and one accounting
  // lookup. Looking at the timeline never acknowledges a background message.
  function jobDetails(ids,group){
    check(Array.isArray(ids)&&ids.length<=24,'invalid job page');
    if(!ids.length)return [];
    return tx((get,put,del,db)=>{
      let counts;
      return ids.map(id=>{
        const j=job(get,id);
        if(group!==undefined)check((j.group||'default')===group,'wrong group');
        if(active(j))return j;
        if(counts===undefined)counts=disputes(get,db);
        return flag(detail(get,j),counts);
      });
    },true);
  }
  function open(id){
    return tx((get,put,del,db)=>{
      const j=job(get,id);
      if(j.background&&!active(j)&&!j.read){j.read=true;save(put,j)}
      return flag(detail(get,j),disputes(get,db));
    });
  }
  function pause(paused,id,interrupt=false){
    return tx((get,put,del,db)=>{
      invalidate(put);
      const p=view(get),j=id?job(get,id):undefined;
      if(j){
        // Reuse project state and the same last-moment permit check. An
        // explicit per-task hold never resumes a wider project suspension.
        p.holds=(p.holds||[]).filter(h=>h.task!==j.task||h.demo!==demo);
        if(paused)p.holds.push({task:j.task,number:j.number,demo});
        if(!p.holds.length)delete p.holds;
      }else p.paused=paused;
      put(pk,p);
      const pending=rows(db).filter(s=>s.project===project&&s.demo===demo&&active(s)&&(!j||j.task===s.task));
      if(paused)for(const s of pending)if(s.state==='reserved'||(s.state==='running'&&!job(get,s.id).dispatched))block(get,put,job(get,s.id),'paused_before_send');
      const requested=[];
      if(interrupt)for(const s of pending){
        const live=job(get,s.id);
        if(live.state==='running'&&live.dispatched&&['local','cli'].includes(live.location)){
          live.stopRequested=true;save(put,live);requested.push(live.number);
        }
      }
      return {paused,...(interrupt?{requested,warning:'仅请求中断本机 Go 和受信 CLI 进程，远端或未决单需核对原单'}:{}),...(j?{scope:'task',task:j.task,number:j.number,projectPaused:p.paused}:{}),pending:pending.filter(s=>!paused||active(job(get,s.id))).map(s=>s.id),
        conflict:memory.conflicted(get,project)};
    });
  }
  function control(target,action,expected){
    check(targetIds(routes).includes(target),'unknown target');
    return tx((get,put,del,db)=>{
      const l=owner(get,target);
      check(routes.every(r=>r.target!==target||allowed(get,r)),'native session belongs to another project');
      check(!rows(db).some(s=>s.target===target&&active(s)),'pending jobs require reconciliation');
      if(action==='take')check(!l.manual,'already held');
      else check(action==='release'&&l.manual&&l.project===project&&l.epoch===expected,'ownership changed');
      const next={epoch:l.epoch+1,manual:action==='take',project};
      put(leaseKey(target),next);invalidate(put);
      const p=view(get);p.window=randomUUID();put(pk,p);
      return next;
    });
  }
  function resetWindow(newSession=false){
    return tx((get,put,del,db)=>{
      const p=view(get);
      if(newSession){
        check(!rows(db).some(s=>s.project===project&&!s.background&&active(s)),'foreground pending');
        p.session=randomUUID();
        delete p.previous;delete p.last;delete p.model;delete p.location;
      }
      p.window=randomUUID();put(pk,p);
      return newSession?'new foreground session':'context invalidated';
    });
  }
  function focus(target){
    check(targets.includes(target)&&target!=='kimi'||target==='auto','invalid focus');
    return tx((get,put)=>{
      const p=view(get);
      p.focus=target;p.window=randomUUID();delete p.previous;delete p.last;delete p.model;delete p.location;
      put(pk,p);return target;
    });
  }
  function revise(task,expected){
    return tx((get,put)=>{
      check(!stopped(view(get),task),'paused');
      const t=get(root(task));check(t&&!t.closed&&!t.positioned&&t.version===expected&&!t.accepted,'revision changed');
      advance(t);put(root(task),t);return t.version;
    });
  }
  function candidate(id){
    return tx(get=>{
      const j=job(get,id);
      check(!j.privateContext&&!j.sessionControl,'本地记忆及会话回执不留存正文，只可结单');
      check(!stopped(view(get),j.task),'paused');
      check(!j.closed&&!demo&&j.source!=='demo'&&j.state==='returned'&&current(get,j)&&!get(root(j.task)).accepted,'stale or demo candidate');
      return j;
    },true);
  }
  function stage(id,{version,digest,prompt,legacyWork}){
    return tx((get,put)=>{
      const j=job(get,id);
      check(!j.privateContext&&!j.sessionControl,'本地记忆及会话回执不留存正文，只可结单');
      check(!j.closed&&(!j.position||!['plan','review'].includes(j.phase)&&j.step==='main')&&j.state==='returned'&&!j.acceptance&&current(get,j)&&version===j.version&&digest===j.digest&&
        !get(root(j.task)).accepted,'stale or mismatched candidate');
      check(!stopped(view(get),j.task)&&!j.discussion&&j.phase!=='discuss','paused or discussion only');
      // Older execute records have no scope flag and retain only a
      // fingerprint. Match the operator's original input locally, including
      // the same approved context and materials. Never save the input.
      if(j.discussion===undefined){
        check(!j.lead&&typeof prompt==='string'&&prompt.trim()&&prompt.length<=12000&&
          digestText(materialText(get,j.target,prompt),j.materials)===j.material,'verify the original request on this legacy job');
        check(legacyWork===true,'legacy discussion or unknown scope');
        j.goal=hash(prompt);j.discussion=false;delete j.verification;
      }
      check(j.discussion===false,'unknown scope');
      const item=artifact(j,true);
      j.staged=true;save(put,j);
      return item;
    });
  }
  // Only the local verification CLI calls this. Provider answers and Pi
  // command payloads cannot create test records. Start invalidates old proof.
  function verification(id,result,request){
    return tx((get,put)=>{
      const j=job(get,id),t=get(root(j.task));
      check(!j.privateContext&&!j.sessionControl,'本地记忆及会话回执不留存正文，只可结单');
      if(result?.failed===true){
        check(j.verification?.state==='checking'&&j.verification.nonce===result.nonce,'check superseded');
        j.verification.state='failed';j.verification.at=Date.now();
        const f=result.failure;
        if(f&&/^[a-f0-9]{64}$/.test(f.log)&&Array.isArray(f.failed)&&f.failed.length<=12&&f.failed.every(Number.isSafeInteger))j.verification.failure=f;
        save(put,j);return;
      }
      check(!j.closed&&!stopped(view(get),j.task)&&j.discussion===false&&j.phase!=='discuss'&&!j.acceptance&&j.staged&&
        j.state==='returned'&&current(get,j)&&!t.accepted&&(!t.lead||t.outcome?.id===j.id),
        'verify a staged current product');
      const item=artifact(j);
      if(!result){
        const nonce=randomUUID();
        const plan={suite:request?.suite,profile:request?.profile,preset:Boolean(config.suite)};
        if(request||config.suite)currentSuite(plan,config.suite);
        j.verification={state:'checking',pid:process.pid,nonce,product:item.sha256,...plan};
        const finding=wish.finding(j)?.data;
        save(put,j);return {...item,nonce,goal:j.lead?.goal??j.goal??j.material,material:j.material,
          ...(finding?{choice:finding.choice,sources:hash(JSON.stringify(finding.sources))}:{})};
      }
      const old=j.verification;
      check(old?.state==='checking'&&old.nonce===result.nonce&&old.product===item.sha256,'check superseded');
      const {suite,log,passed,names,product}=result;
      currentSuite(old,config.suite);
      check(suite===old.suite&&result.profile===old.profile,'verification preset changed');
      check(product===item.sha256,'suite did not read the current product');
      const required=productChecks(t,j);
      check(Array.isArray(names)&&required.every(name=>names.includes(name)),'required suite test missing');
      check([suite,log].every(h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h))&&
        Number.isSafeInteger(passed)&&passed>0,'incomplete product verification');
      const independent=j.independent?result.independent:undefined;
      if(j.independent)check(typeof independent==='string'&&/^[a-f0-9]{64}$/.test(independent)&&
        ![suite,log,product,j.digest,j.material].includes(independent),'check independent evidence for this product');
      if(j.reviewers)check(result.reviewers===j.reviewers,'check designated reviewer for this product');
      const v=j.verification={...old,state:'passed',suite,log,passed,required,independent,reviewers:j.reviewers,inputs:result.inputs,version:j.version,digest:j.digest,at:Date.now()};
      save(put,j);
      return {id:j.id,digest:j.digest,version:j.version,proof:hash(JSON.stringify(v)),
        tests:Object.fromEntries(required.map(k=>[k,'pass']))};
    });
  }
  function review(id,{version,digest,tests,proof},requireRun=false){
    return tx((get,put)=>{
      const j=job(get,id),t=get(root(j.task));
      check(!j.privateContext&&!j.sessionControl,'本地记忆及会话回执不留存正文，只可结单');
      check(!t.closed&&!j.closed&&j.position!=='triage'&&!j.acceptance&&(demo||j.source!=='demo')&&j.state==='returned'&&current(get,j)&&!t.accepted,'stale or closed');
      check(!stopped(view(get),j.task)&&j.discussion===false&&j.phase!=='discuss','paused or discussion only');
      check(version===j.version,'version mismatch');
      check(digest===j.digest&&hash(j.output)===digest,'digest mismatch');
      check(!t.attempts.some(a=>active(job(get,a))),'pending jobs');
      const product=t.positioned||t.lead||j.lead||j.goal||j.staged||j.independent||requireRun;
      const required=product?productChecks(t,j):t.required;
      check(required.every(k=>Object.hasOwn(tests||{},k)&&tests[k]==='pass')&&
        (!product||Object.keys(tests).every(k=>required.includes(k))),product?'required test missing or failed':'required test missing');
      if(product){
        check(j.staged&&(!t.lead||t.outcome?.id===j.id&&j.lead),'stage the current product');
        check(!j.reviewers||j.verification?.reviewers===j.reviewers,'check designated reviewer for this product');
        verify(j,proof,config.suite);
      }
      t.accepted={id:j.id,version,digest,...(product?{proof}:{}),tests:Object.fromEntries(required.map(k=>[k,'pass'])),at:Date.now()};
      put(root(j.task),t);
      if(product){j.accepted=true;j.acceptedAt=t.accepted.at;save(put,j)}
      return {accepted:true,...t.accepted};
    });
  }
  return {nativeLive,memberRoute,recordTeam,declineTeam,pinTag,modelSnapshot,reportModel,changeModels,board,abandonTeam,reviseGroup,stopWatch,stopTeam,archiveGroup,bindBatch,feeLabel,memberHistory,settings,pressure:(target,finish)=>tx(get=>pressure(get,target,finish),true),expireDesk,onceScope,supplement,sessionAck,installClients,createGroup,editGroup,weeklyFloor,preview,positions,closePosition,abandon,open,resetWindow,verification,transfer,checkBinding,stage,candidate,preferences,rework,reserve,claim,permit,reconcileWorkers,agyProgress,receive,bindRoom,reconcile,control,focus,status,pause,review,revise,
    jobDetails,job:id=>jobDetails([id])[0]};
}
module.exports={pluginPin,sessionKey,checkLimits,controller,digestText,routeKey,lookupKey,active,targets,valid};
