'use strict';
// Read only launcher-selected config. Never accept an executable, argv, profile
// or approval manifest from MCP. A selection identifies one immutable variant.
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {hash,check}=require('../store.cjs');
const {readConfig}=require('./config.cjs');
const {clientRoute,windowsRoute,sessionRoute}=require('./clients.cjs');
const {routeKey,pluginPin}=require('./control.cjs');
const approval=require('./approval.cjs');

function position(r){
  if(clientRoute(r)){
    if(r.cli.roles.includes('review'))return 'review.plugin';
    if(r.cli.roles.includes('work')&&r.cli.tier===1)return 'work';
    if(r.cli.roles.includes('lead'))return 'lead.plugin';
    if(r.cli.roles.includes('desk'))return 'triage';
    return;
  }
  if(windowsRoute(r))return r.cli.position;
  if(r.pinnedReview)return r.pinnedReview;
  if(r.target==='kimi')return 'triage';
  if(r.target==='agy'&&r.localLead)return 'lead.plugin';
  return 'review.plugin';
}
const token=(config,r)=>hash(JSON.stringify([config.project,routeKey(r),r.cli&&config.clientRevision]));
function inventory(config){
  if(config.demo)return [];
  return config.routes.filter(r=>r.online&&r.authorized&&r.readOnlyVerified&&r.noExtraCost&&
    r.billing==='subscription'&&!r.disabled&&!r.meter&&!r.manual&&!r.globalSwitch&&!sessionRoute(r)&&
    (clientRoute(r)||['local','linux','cloud'].includes(r.location))&&position(r));
}
function list(){
  if(!process.env.SUMMON_PI_CONFIG)return {models:[],reason:'project_not_configured'};
  const config=readConfig();
  return {models:inventory(config).map(r=>({target:r.target,model:r.model,effort:r.effort,route:token(config,r)})),...(config.clientError?{reason:'catalog_unavailable'}:{})};
}
function select(q){
  const config=readConfig();
  const r=inventory(config).find(x=>token(config,x)===q.route);
  check(r&&r.target===q.target&&r.model===q.model&&r.effort===q.effort&&(!r.cli||!config.clientError));
  return async (_,signal)=>{
    let rt,job,plan;
    try{
      if(signal.aborted)return {state:'stopped'};
      rt=require('./runtime.cjs').runtime(config);
      const request={task:randomUUID(),step:'main',phase:'discuss',background:true,
        position:position(r),[pluginPin]:{route:r.id,hash:routeKey(r)},expectRoute:r.id,
        ...(r.location==='linux'?{reason:'local-cli'}:{}),
        model:r.model,effort:r.effort,prompt:q.mode==='engineering'?require('../wish.cjs').prompt(q):q.prompt};
      const auth={...approval.scope('default',rt.c.board().generation),seatOnly:true};
      plan=approval.prepare(rt,request,undefined,auth);
      check(!plan.paid&&!plan.plugins&&plan.brief.target===r.target&&plan.brief.model===r.model&&plan.brief.effort===r.effort);
    }catch{return {state:'blocked',error:'project_preflight_failed'}}
    try{
      job=await rt.submit(plan.q);
    }catch{return {state:'unknown',error:'check_project_ledger'}}
    const ref={projectJob:job.id,requested:{model:r.model,effort:r.effort}};
    for(let poll=1;;poll++){
      if(poll%20===0)rt.c.reconcileWorkers();
      const j=poll%10===0?await rt.inspect(job.id):rt.c.job(job.id);
      if(!['reserved','running'].includes(j.state))return {...ref,state:j.state,reason:j.reason,
        ...(j.state==='returned'?{output:j.output,provider:j.provider}:{} )};
      if(signal.aborted){rt.c.pause(true,j.id,true);return {...ref,state:'stopped',remote:'unknown'}}
      await delay(300);
    }
  };
}
module.exports={list,select};
