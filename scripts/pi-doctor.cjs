#!/usr/bin/env node
'use strict';
// Local gate only. No provider command, network probe, database creation,
// reservation, quota update or output of paths, destination IDs or prompts.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const args=process.argv.slice(2),demo=args.includes('--demo');
const result={version:1,demo,host:'UNKNOWN',ledger:'UNKNOWN',routes:[],blockers:[],
  liveAcceptance:'NOT_RUN',externalCalls:0};
function inspect(){
  const required=new Set();
  for(let i=0;i<args.length;i++){
    if(args[i]==='--require'&&/^[\w.-]+(?:,[\w.-]+)*$/.test(args[i+1]||'')){
      for(const id of args[++i].split(','))required.add(id);
    }else if(!['--json','--demo'].includes(args[i]))throw Error('arguments');
  }
  const [major,minor]=process.versions.node.split('.').map(Number);
  if(major<22||major===22&&minor<19)result.blockers.push('node_too_old');
  const host=path.resolve(__dirname,'../pi-host/node_modules/@earendil-works/pi-coding-agent');
  if(fs.existsSync(path.join(host,'dist/bundle/cli.js'))){
    const version=JSON.parse(fs.readFileSync(path.join(host,'package.json'),'utf8')).version;
    result.host=version==='1.12.0'?version:'UNVERIFIED';
  }
  if(result.host!=='1.12.0')result.blockers.push('install_locked_pi_host');
  if(demo){
    process.env.SUMMON_ROOM_HOME=path.join(os.homedir(),'.summon','pi-demo');
    process.env.SUMMON_PI_CONFIG=path.resolve(__dirname,'../config/pi.demo.example.json');
  }
  const {root}=require('../src/store.cjs');
  const {controller}=require('../src/pi/control.cjs'),{readConfig}=require('../src/pi/config.cjs');
  const {clientState}=require('../src/pi/client.cjs');
  const config=readConfig();
  result.demo=config.demo;
  if(config.clientError)result.blockers.push(config.clientError);
  const file=path.join(root,'room.sqlite');
  const exists=fs.existsSync(file);
  result.ledger=exists?'UNVERIFIED':'ABSENT';
  const status=controller(config).status({readOnly:true});
  if(exists)result.ledger='READ_ONLY';
  if(status.paused)result.blockers.push('paused');
  if(status.conflict)result.blockers.push('memory_unresolved');
  if(status.pending.some(x=>!x.background))result.blockers.push('foreground_pending');
  for(const [i,r] of config.routes.entries()){
    const s=status.routes[i];
    const client=config.demo?'demo':r.online?clientState(r):'unchecked';
    const mode=config.demo?'demo':r.manual?'manual':r.target==='kimi'?'final_only':r.location;
    const reason=r.blocker||(!s||s.state!=='idle'?s?.reason||'unavailable':
      client==='unknown'?'verify_custom_client':'eligible');
    result.routes.push({index:i+1,target:r.target,mode,client,reason,...(r.cli?{
      roleAccess:r.cli.roles,protocol:r.cli.protocol,quota:'UNKNOWN',login:'UNVERIFIED',
      readOnly:r.readOnlyVerified?'USER_DECLARED':'UNKNOWN',subscription:r.noExtraCost?'USER_DECLARED':'UNKNOWN'}:{})});
    if(reason==='eligible')required.delete(r.id);
  }
  if(required.size)result.blockers.push('required_route_unavailable');
  if(!result.routes.some(r=>r.reason==='eligible'&&r.mode!=='final_only'))result.blockers.push('no_work_route');
}
try{inspect()}catch{result.blockers.push('check_arguments_configuration_or_ledger')}
result.verdict=result.blockers.length?'BLOCKED':result.demo?'DEMO_READY':'LOCAL_CHECKS_PASSED';
process.exitCode=result.blockers.length?2:0;
if(args.includes('--json'))console.log(JSON.stringify(result));
else{
  console.log(result.verdict+' · Pi '+result.host+' · ledger '+result.ledger);
  for(const r of result.routes)console.log('#'+r.index+' '+r.target+' '+r.mode+' · '+r.reason+' · client '+r.client+(r.protocol?' · '+r.protocol+' · 额度 UNKNOWN · 只读 '+r.readOnly+' · 订阅 '+r.subscription:''));
  for(const reason of result.blockers)console.log('BLOCKED '+reason);
  console.log('本地检查 · 外部调用 0 · 登录、计费、远端身份和真实任务仍需独立核实');
}
