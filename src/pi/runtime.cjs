'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const bg=require('../background.cjs');
const {hash,root,check}=require('../store.cjs');
const {pluginPin,controller,digestText,routeKey,lookupKey,active}=require('./control.cjs');
const cloud=require('./cloud.cjs'),go=require('./go.cjs');
const {cliEnv}=require('../summon.cjs');
const {poolPolicy}=require('./routing.cjs');
const {windowsRoute}=require('./clients.cjs');

// No resident process. The only payload sent to a hidden worker is a single
// reserved text turn and its selected route, on a private pipe.
function launch(payload){
  return new Promise(resolve=>{
    const env={...cliEnv(),SUMMON_ROOM_HOME:path.resolve(root)};
    if(payload.route.pluginLead&&process.platform==='win32')env.Path=process.env.Path;
    if(windowsRoute(payload.route)){
      for(const key of ['SUMMON_PI_WINDOWS','SUMMON_PI_CONFIG','SUMMON_PROJECT_ROOT','SUMMON_PI_ENABLE','SUMMON_PI_CLAUDE','SUMMON_PI_SUBSCRIPTION'])
        if(process.env[key])env[key]=process.env[key];
    }else if(payload.route.cli){
      env.SUMMON_PI_CLIENTS=process.env.SUMMON_PI_CLIENTS;
      env.SUMMON_PI_SUBSCRIPTION=process.env.SUMMON_PI_SUBSCRIPTION;
    }
    if(!payload.route.cli)for(const key of ['SUMMON_PI_PIN_FILE','CODEX_HOME','CODEX_CLI','SUMMON_LOCAL_CONFIG','SUMMON_PI_OPENCODE'])
      if(process.env[key])env[key]=path.resolve(process.env[key]);
    const child=spawn(process.execPath,[__filename,'worker'],{env,cwd:__dirname,
      windowsHide:true,detached:true,stdio:['pipe','ignore','ignore']});
    child.on('error',()=>resolve(false));child.stdin.on('error',()=>resolve(false));
    child.stdin.end(JSON.stringify(payload),err=>{child.unref();resolve(!err)});
  });
}
async function localRead(c,j){
  const ref={...j.local,id:j.id};
  const s=await bg.run('status',ref);
  const t=s.turns.find(t=>t.id===j.id);
  if(!t||['running','queued'].includes(t.state))return null;
  if(t.state==='returned'){
    const r=await bg.run('result',{...ref,authorized:true});
    if(r.state==='returned')return c.receive(j.id,{...r,source:'linux-cli',completedAt:Date.parse(t.finished)});
  }
  // An unconfirmed CLI exit need not mean zero usage. Keep the original
  // turn's counters for a future terminal observation, never its partial text.
  const tokens=t.tokens;
  const noStart=t.local==='not_started'&&!Object.values(tokens||{}).some(n=>n>0);
  return c.receive(j.id,noStart?{state:'blocked',reason:'not_started'}:
    {state:'unknown',reason:'verify_linux_worker',source:'linux-cli',tokens,provider:t.provider});
}
async function openLocal(route,j){
  const fs=require('node:fs');
  check(routeKey(route)===j.routeHash,'invalid local material binding');
  const files=j.materials.map(({name,sha256})=>{
    const m=route.materials.find(x=>x.name===name);
    check(m.upload===true&&m.sha256===sha256&&path.isAbsolute(m.file)&&
      /\.(txt|md|js|cjs|mjs|py|ts|diff|patch)$/.test(m.file),'invalid local material');
    const s=fs.lstatSync(m.file);
    check(s.isFile()&&s.nlink===1&&s.size<=64000&&hash(fs.readFileSync(m.file))===sha256,'material changed');
    return {file:m.file};
  });
  const ref=await bg.run('open',{authorized:true,budget:1,files});
  check(ref.manifest.length===j.materials.length&&ref.manifest.every((m,i)=>m.sha256===j.materials[i].sha256),'frozen material mismatch');
  return ref;
}
async function worker({project,id,prompt,route,poolPolicy:policy=[],demo,clientRevision,projectRoot}){
  const c=controller({project,routes:[route,...policy],demo,clientRevision,projectRoot});
  const j=c.job(id);
  check(routeKey(route)===j.routeHash&&j.material===digestText(prompt,j.materials),'binding changed');
  if(j.acceptance||j.target==='kimi'&&!j.position)check(j.acceptance&&j.previewDigest===j.material,'unverified final preview');
  if(!c.claim(id,process.pid))return;
  let workspace,stage='preflight',shared={};
  const permit=()=>c.permit(id);
  function finish(result){
    if(!workspace)return c.receive(id,result);
    stage='evidence';
    let receipt;
    try{receipt=workspace.finish(result)}
    catch(e){
      if(result.state!=='returned')throw e;
      // A provider reply arrived but failed the local proof. Discard its
      // body, edits and raw exception. Keep transport and accounting facts.
      const reason=e.message==='missing native write event'||e.message==='unverified edit'?'native_write_unverified':
        e.message==='unexpected native write'?'native_read_violation':
        e.message==='sensitive native output'?'native_sensitive_output':
        /Grant or files changed|native_scope_changed/.test(e.message)?'native_scope_changed':
        /候选过大/.test(e.message)?'native_candidate_large':/候选新文件过多/.test(e.message)?'native_candidate_many':
        /candidate|候选|edit span/i.test(e.message)?'native_candidate_invalid':'native_evidence_invalid';
      const {tokens,provider,source,completedAt,semantics}=result;
      receipt={state:'failed',reason,tokens,provider,source,completedAt,semantics};
    }
    stage='record';
    return c.receive(id,receipt);
  }
  const q={id,prompt,permit,preflight:()=>{c.checkBinding(id);return true},phase:j.phase,acceptance:j.acceptance,triage:j.position==='triage',positioned:!!j.position,web:j.web===true};
  try{
    if(demo){
      check(route.model==='offline'&&permit());
      await delay(900);
      const reply=require('./demo.cjs').demoReply(j,prompt);
      return c.receive(id,{state:'returned',output:'[DEMO '+route.target+'] '+reply,source:'demo'});
    }
    if(route.location==='local'&&!route.cli&&(route.pinnedReview||process.env.SUMMON_PI_PIN_FILE)){
      check(require('./windows-pin.cjs').approved(route.target),'client changed');
    }
    if(j.nativeGrant){
      const N=require('./workspace-native.cjs');
      check(!N.capability(route,j.nativeGrant.mode)&&!j.pluginLead&&!j.nativeSearch&&!j.web&&
        (route.cli||process.env.SUMMON_PI_PIN_FILE),'native_scope_unavailable');
      if(route.pinnedReview&&!await require('../selection.cjs').nativeVersion(route.target,
        require('./windows-pin.cjs').executable(route.target),cliEnv(),require('node:os').tmpdir()))
        return c.receive(id,{state:'blocked',reason:'native_scope_unavailable'});
      workspace=N.prepare(j.nativeGrant,()=>c.nativeLive(id));
      q.native=workspace.native;
    }
    if(j.orderGrant?.images.length){
      const G=require('./general/grant.cjs');
      check(G.sees(route)&&!j.nativeGrant&&!j.pluginLead&&!j.nativeSearch&&!j.web,'image_scope_unavailable');
      shared={share:G.share(j.orderGrant)};
    }
    if(route.location==='linux'){
      check(process.platform==='linux'&&route.authorized&&route.noExtraCost&&route.billing==='subscription');
      const ref=await openLocal(route,j);
      c.bindRoom(id,ref);
      if(!permit())return c.receive(id,{state:'blocked',reason:'not_permitted'});
      const sent=await bg.run('send',{...ref,id,authorized:true,target:j.target,model:j.model,effort:j.effort,effortMode:route.effortMode,
        mode:'raw',prompt,include:ref.manifest.map(m=>m.name),credits_off_confirmed:route.creditsOff});
      if(sent.state!=='queued')return c.receive(id,{state:'unknown',reason:'verify_local_room'});
      // Bounded ledger-only observation. A later /summon check can also recover it.
      for(let i=0;i<320;i++){
        await delay(1000);
        if(!active(c.job(id))||await localRead(c,c.job(id)))return;
      }
      return c.receive(id,{state:'unknown',reason:'inspect_local_room'});
    }
    const plugin=route.location==='cli',windows=windowsRoute(route);
    const lead=j.position==='lead'&&route.pluginLead===true&&project==='summon-desktop-opt-in';
    const textSeat=(route.pinnedReview||windows)&&(j.acceptance||['triage','work','lead','review'].includes(j.position))&&!j.pluginLead;
    const plugins=lead&&j.pluginLead===true&&!j.privateContext;
    if(route.location==='local'&&['codex','claude'].includes(j.target))
      check(textSeat||lead&&route.pinnedReview||(route.pinnedReview&&j.position===route.pinnedReview||windows&&j.position===route.cli.position)&&j.position.split('.')[0]==='review','invalid Windows review');
    const adapter=windows?require('./windows-text.cjs'):plugin?require('./cli-adapter.cjs'):route.location==='local'?go:cloud;
    // The dispatched worker owns its child. Never kill a PID read from disk.
    let timer,result;
    stage='transport';
    if(adapter===go||plugin||windows){
      const stop=new AbortController();
      q.signal=stop.signal;
      timer=setInterval(()=>{
        try{if(j.watchUntil&&Date.now()>=j.watchUntil||c.job(id).stopRequested||workspace&&!q.native.valid())stop.abort()}catch{stop.abort()}
      },300);
    }
    try{
      if(route.location==='local'&&route.pinnedReview){
        check(process.platform==='win32'&&['codex','claude'].includes(j.target)&&j.target===route.target&&
          route.online&&route.authorized&&route.noExtraCost&&route.readOnlyVerified&&route.pinnedOnly&&
          route.billing==='subscription'&&!route.remote&&(textSeat||lead||j.position===route.pinnedReview)&&project==='summon-desktop-opt-in'&&
          (j.target!=='claude'||route.creditsOff),'unverified Windows route');
        if(!permit())return c.receive(id,{state:'blocked',reason:'not_permitted'});
        const a=await require('../summon.cjs').relay({target:j.target,model:j.model,effort:j.effort,effortMode:route.effortMode,...shared,...(q.native?{native:q.native}:{}),
          authorized:true,credits_off_confirmed:route.creditsOff,nativeSearch:j.nativeSearch===true,disposable:true,mode:'raw',prompt},q.signal,plugins);
        const ok=a.state==='returned'&&require('../selection.cjs').matches(route,a.provider);
        return finish(ok?{...a,source:'windows-cli'}:{state:'unknown',source:'windows-cli',reason:require('./native-tools.cjs').failure(a),
          provider:require('../selection.cjs').observed(a.provider),tokens:a.tokens});
      }
      if(route.location==='local'&&j.target==='agy'){
        check(route.localLead&&route.noExtraCost&&(j.position?.split('.')[0]==='lead'||
          route.readOnlyVerified&&(j.acceptance||['triage','work','review'].includes(j.position))||
          j.grantId&&j.position.startsWith('work.'))&&
          (route.agyCatalog||route.model==='gemini-4-neon-'+route.effort)&&!route.remote,'invalid local Lead');
        if(!permit())return c.receive(id,{state:'blocked',reason:'not_permitted'});
        const a=await require('../summon.cjs').relay({target:'agy',model:j.model,effort:j.effort,effortMode:route.effortMode,...shared,...(q.native?{native:q.native}:{}),
          authorized:true,disposable:true,mode:'raw',prompt},q.signal,plugins,code=>c.agyProgress(id,code));
        const valid=a.state==='returned'&&require('../selection.cjs').matches(route,a.provider);
        return finish({...a,state:valid?'returned':'unknown',source:'agy-local',
          ...(!valid?{reason:a.state==='returned'?'agy_mismatch':a.error==='invalid_receipt'?'agy_receipt':
            Object.hasOwn(require('./agy-tools.cjs').errors,a.error)?a.error:'inspect_original_lead'}:{})});
      }
      result=plugin||windows?await adapter.send(project,route,q,clientRevision):await adapter.send(route,q);
    }finally{clearInterval(timer)}
    return finish({...result,source:windows?'windows-cli':plugin?'local-cli':route.location==='local'?'opencode':'official-cloud'});
  }catch{
    const latest=c.job(id);
    const reason=!j.nativeGrant?'check_original':stage==='preflight'?'native_scope_changed':'native_'+stage+'_unknown';
    if(active(latest))c.receive(id,{state:latest.dispatched?'unknown':'blocked',reason});
  }finally{workspace?.close()}
}
function runtime(config){
  const {project,routes,demo}=config,c=controller(config);
  const clients=require('./clients.cjs').manager(config,c);
  function bound(j,lookup=false,pin){
    // A single MCP choice is scoped to the approved route, independent of saved seats.
    if(pin){
      const selected=routes.find(r=>r.online===true&&r.id===pin.route&&r.id===j.route&&routeKey(r)===j.routeHash&&j.routeHash===pin.hash);
      check(selected,'original plugin route unavailable');
      return selected;
    }
    const r=(j.position||j.acceptance&&c.positions().some(x=>x.name==='triage')?[c.memberRoute(j.position||'triage',j.taskChoice)]:routes).find(r=>r.online===true&&(routeKey(r)===j.routeHash||
      lookup&&j.lookupHash&&lookupKey(r)===j.lookupHash));
    check(r,'original route unavailable');
    return r;
  }
  async function submit(request,prior){
    c.reconcileWorkers();
    if(request.acceptance&&clients.bound('triage'))clients.verify('triage');
    if(clients.bound(request.position))clients.verify(request.position);
    if(request.acceptance||request.target==='kimi')check(request.acceptance===true&&typeof request.prompt==='string'&&
      request.step==='final-'+request.candidate&&request.previewDigest===hash(request.prompt),'unverified final preview');
    if(request.uiApproval?.paid){
      const paid=routes.find(x=>x.cli?.seal===request.uiApproval.paid);
      if(paid?.meter?.source==='deepseek')await require('./metered.cjs').refresh(paid.meter);
    }
    const j=c.reserve({...request,viaPi:true},prior),route=bound(j,false,request[pluginPin]);
    const {id,prompt}=j;
    if(request.sessionRef)return require('./native-session.cjs').dispatch(c,j,request,route);
    if(route.manual){
      check(j.target==='agy'&&request.handoff===true&&c.claim(id),'manual approval required');
      let argv;
      try{argv=cloud.agyHandoff(route)}catch{return c.receive(id,{state:'blocked',reason:'invalid_handoff'})}
      if(!c.permit(id))return c.receive(id,{state:'blocked',reason:'not_permitted'});
      return {id,task:j.task,state:'waiting',argv,prompt,manual:true};
    }
    const queued=await launch({id,project,prompt,route,...(j.sourceScope?{projectRoot:config.projectRoot}:{}),poolPolicy:poolPolicy(routes,route),demo,clientRevision:route.cli?config.clientRevision:undefined}).catch(()=>false);
    if(!queued&&c.claim(id))c.receive(id,{state:'blocked',reason:'launch_failed'});
    return {id,number:j.number,task:j.task,step:j.step,...(j.position?{position:j.position,route:j.route,effort:j.effort}:{}),target:j.target,state:c.job(id).state,location:j.location};
  }
  async function inspect(id){
    const j=c.job(id);
    if(!active(j)||demo)return j;
    c.checkBinding(j.id);
    if(j.local)return (await localRead(c,j))||j;
    if(!j.manual&&j.location==='cloud'&&j.remoteId){
      const r=await cloud.inspect(bound(j,true),j.remoteId);
      return c.receive(j.id,r);
    }
    return j;
  }
  function manual(id,raw){
    const j=c.job(id);
    check(j.manual&&j.target==='agy'&&j.remoteId&&['waiting','returned','stale'].includes(j.state),'no manual task');
    c.checkBinding(j.id);
    let frozen=j.manualIdentity;
    if(!frozen){
      // RC1 did not persist an inbound snapshot. Match its original, pinned
      // destination even if the route has since been disabled or expired.
      const r=routes.find(r=>r.id===j.route&&routeKey(r)===j.routeHash);
      check(r?.manual&&r.remote?.conversation===j.remoteId,'original route unavailable');
      frozen={projectHash:hash(r.remote.project),conversation:j.remoteId,model:j.model,effort:j.effort};
    }
    const receipt=cloud.agyReceipt(null,raw,{confirmed:true,id:j.id,frozen});
    if(j.state!=='waiting')check(j.digest===hash(receipt.output),'receipt already closed');
    return c.receive(j.id,{...receipt,source:'manual'});
  }
  async function recover(){
    if(demo)return [];
    const pending=c.status().pending.map(s=>c.job(s.id)).filter(j=>j.local||
      (j.target==='codex'&&j.location==='cloud'&&j.remoteId));
    // One bounded startup pass only. Reopening the host is not consent to resubmit.
    return Promise.allSettled(pending.slice(0,4).map(j=>inspect(j.id)));
  }
  const local=require('./local-context.cjs').contextReader(project,demo?undefined:process.env.SUMMON_PI_CONTEXT);
  // Optional, explicit one-shot local read. No shell, model, disk scan or
  // periodic sampling. This capability is never available to a worker.
  const readMemory=demo||!['win32','linux'].includes(process.platform)?undefined:()=>{
    const os=require('node:os');
    return {total:os.totalmem(),free:os.freemem()};
  };
  // General facts about this computer, for any request that depends on them.
  const machine=readMemory&&(()=>require('./machine.cjs').facts({memory:readMemory}));
  return {c,config,submit,inspect,manual,recover,local,clients,readMemory,machine};
}
module.exports={runtime,worker,openLocal};
if(require.main===module&&process.argv[2]==='worker'){
  (async()=>{
    let input='';process.stdin.setEncoding('utf8');
    for await(const part of process.stdin){input+=part;check(input.length<=256*1024)}
    await worker(JSON.parse(input));
  })().catch(()=>{process.exitCode=1});
}
