'use strict';
const path=require('node:path'),fs=require('node:fs');
const {check}=require('../store.cjs');
const {parseStrictJson}=require('../strict-json.cjs');
const {valid,targets}=require('./control.cjs');
const {windowsReview}=require('./clients.cjs');
const cloud=require('./cloud.cjs'),go=require('./go.cjs');
function configure(raw,env=process.env){
  check(valid(raw?.project),'set project id');
  let windows;
  const {project,budget=8,workspace=[project],timezone,demo=false}=raw;
  check(Number.isSafeInteger(budget)&&budget>0&&budget<=1000,'invalid budget');
  check(Array.isArray(workspace)&&workspace.includes(project)&&workspace.every(valid),'invalid workspace');
  if(timezone)new Intl.DateTimeFormat('en',{timeZone:timezone});
  check(typeof demo==='boolean'&&(!demo||!raw.routes),'cannot mix demo and live routes');
  const routes=demo?['codex','claude','agy'].map(target=>({id:'demo-'+target,target,
    model:'offline',effort:'none',location:'cloud',authorized:true,billing:'subscription',online:true,tools:['text']})):
    (raw.routes||[]).map(input=>{
      check(!input.cli&&valid(input.id)&&targets.includes(input.target),'invalid route');
      const route={...input,noExtraCost:false,creditsOff:false,balanceOff:false};
      delete route.clientIssue;delete route.pluginLead;delete route.blocker;delete route.localLead;delete route.pinnedReview;
      delete route.windowsText; // Runtime capability, never supplied by a project.
      try{
        check(route.manual===undefined||route.manual===false||
          (route.manual===true&&route.target==='agy'&&route.location==='cloud'),'invalid_manual_mode');
        check(env.SUMMON_PI_ENABLE?.split(',').includes(route.id),'not_enabled');
        check(env.SUMMON_PI_SUBSCRIPTION==='no-overage','verify_subscription');
        route.noExtraCost=true;
        route.creditsOff=env.SUMMON_PI_CLAUDE==='credits-and-recharge-off';
        route.balanceOff=env.SUMMON_PI_GO==='balance-off';
        check(route.online===true&&route.authorized===true&&route.billing==='subscription'&&
          route.tools?.length===1&&route.tools[0]==='text','text_scope_required');
        check(route.readOnlyVerified===true,'verify_read_only_environment');
        if(route.target==='claude')check(route.creditsOff,'verify_credits');
        if(['ds','kimi'].includes(route.target))go.validate(route);
        else if(route.target==='agy'&&route.location==='local'){
          check(!route.remote&&env.SUMMON_PI_LOCAL_AGY===project&&valid(route.model)&&valid(route.effort)&&
            (route.model==='gemini-4-neon-'+route.effort||env.SUMMON_PI_AGY_MODELS===project),'require_authorized_local_neon');
          route.localLead=true;
          // The legacy grant covered Neon only. A broader grant must come from the launcher.
          route.agyCatalog=env.SUMMON_PI_AGY_MODELS===project;
        }else if(windowsReview(route)&&env.SUMMON_PI_WINDOWS===project&&project==='summon-desktop-opt-in'){
          // Preserve the two pre-existing pinned rc.6 seats only. Never fall back from an rc.8 manifest.
          check(env.SUMMON_PI_PIN_FILE&&path.isAbsolute(env.SUMMON_PI_PIN_FILE)&&route.pinnedOnly===true&&
            !route.remote&&!route.materials&&!route.manual&&!route.globalSwitch&&valid(route.model)&&valid(route.effort)&&
            route.id===(route.target==='claude'?'opus':'astra'),'requires_authorized_windows');
          route.pinnedReview=route.target==='claude'?'review':'review.b';
        }else if(windowsReview(route)){
          check(env.SUMMON_PI_WINDOWS,'requires_authorized_windows');
          windows??=require('./windows-text.cjs').catalog(env,raw);
          const entry=windows.get(route.id);
          check(entry,'requires_authorized_windows');
          Object.assign(route,{windowsText:true,pinnedOnly:true,cli:entry.cli});
        }else if(route.location==='cloud'){
          if(route.target==='agy'&&route.manual===true)cloud.agyHandoff(route);
          else cloud.validate(route);
        }else{
          check(!route.remote&&route.location==='linux'&&process.platform==='linux'&&
            env.SUMMON_PI_LINUX===project,'requires_authorized_linux');
          check(valid(route.model)&&valid(route.effort),'verify_model');
          if(route.target==='agy')check(route.model==='gemini-4-neon-'+route.effort,'Linux AGY grant covers Neon only');
        }
      }catch(e){route.online=false;route.blocker=e.message}
      if(process.platform==='win32'&&project==='summon-desktop-opt-in'&&env.SUMMON_PI_LEAD_PLUGINS===project&&
        route.online&&env.SUMMON_PI_PIN_FILE&&path.isAbsolute(env.SUMMON_PI_PIN_FILE)&&(route.localLead||route.pinnedReview))
        route.pluginLead=true;
      return route;
    });
  check(new Set(routes.map(r=>r.id)).size===routes.length,'duplicate route');
  // The launcher alone may pin a verifier. Neither route JSON, job input
  // nor a reply can select a program. No preset means no in-Pi execution.
  const suite=!demo&&env.SUMMON_PI_SUITE&&env.SUMMON_PI_SUITE_SHA256?
    {file:env.SUMMON_PI_SUITE,sha256:env.SUMMON_PI_SUITE_SHA256,profile:env.SUMMON_PI_SUITE_PROFILE||''}:undefined;
  // Ordered, verified provider variants. Never infer ordinal levels from names.
  const levels=env.SUMMON_PI_LEVELS?parseStrictJson(env.SUMMON_PI_LEVELS):{};
  check(levels&&typeof levels==='object'&&!Array.isArray(levels)&&
    Object.values(levels).every(xs=>Array.isArray(xs)&&xs.length&&xs.every(valid)&&new Set(xs).size===xs.length),'invalid effort levels');
  return {project,budget,workspace,timezone,demo,routes,...(env.SUMMON_PI_LEVELS?{levels}:{}),
    ...(env.SUMMON_PI_TRIAGE===project?{triage:true}:{}),...(suite?{suite}:{})};
}
function readConfig(){
  const file=process.env.SUMMON_PI_CONFIG;
  check(file&&path.isAbsolute(file),'set absolute SUMMON_PI_CONFIG');
  check(fs.statSync(file).size<=65536,'configuration too large');
  const config=configure(parseStrictJson(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')));
  if(!config.demo)for(const r of config.routes){
    if(r.online===true&&require('./client.cjs').clientState(r)==='missing'){
      r.online=false;r.blocker='client_missing';
      if(process.env.SUMMON_PI_PIN_FILE&&r.location==='local'&&!r.cli)r.clientIssue=require('./windows-pin.cjs').issue(r.target);
    }
  }
  if(!config.demo&&process.env.SUMMON_PI_CLIENTS){
    const catalog=require('./clients.cjs').snapshot(config.project);
    config.clientsEnabled=true;
    if(catalog.error||catalog.routes.some(x=>config.routes.some(r=>r.id===x.id||r.id.toLowerCase()===x.target))){
      config.clientError=catalog.error||'duplicate_client_route';
    }else{
      config.routes.push(...catalog.routes);
      if(catalog.routes.some(r=>r.cli.roles.includes('desk')))config.triage=true;
      config.clientRevision=catalog.revision;
    }
  }
  // A deployment can pin the OpenCode Go DeepSeek effort it has verified.
  const effort=process.env.SUMMON_PI_GO_EFFORT;
  if(effort&&!config.demo){
    check(/^[a-z][a-z0-9_-]{0,31}$/.test(effort),'invalid Go effort');
    for(const route of config.routes)if(route.target==='ds'&&route.pool==='go'&&route.balanceOff&&route.noExtraCost)route.effort=effort;
  }
  return config;
}
module.exports={configure,readConfig};
