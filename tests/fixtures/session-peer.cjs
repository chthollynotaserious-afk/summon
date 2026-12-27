'use strict';
// Deterministic protocol fixture, copied outside the project. Never run on
// a default profile or launch another program.
const fs=require('node:fs'),path=require('node:path'),input=require('node:readline');
const cwd=process.cwd(),root=process.env.HOME,options=process.argv.slice(2);
if(!fs.existsSync(path.join(root,'summon-synthetic-only'))||process.env.SUMMON_TEST_TOKEN)process.exit(101);
const mode=()=>fs.readFileSync(path.join(root,'mode'),'utf8');
const threadId='11223344-aaaa-7abc-9000-123456789abc',wrong='22334455-bbbb-7123-a123-cccccccccccc';
const id=n=>'01020304-ff00-7555-8181-'+String(n).padStart(12,'0');
let num=1,live=options.includes('proxy'),running=live&&!mode().startsWith('idle');
const turn=()=>({id:id(mode()==='switch'?num+10:num),status:running?'inProgress':'completed'});
const detail=()=>({id:threadId,model:'leaf',reasoningEffort:'low',updatedAt:1625540330,
  status:{type:live?(running?'active':'idle'):'notLoaded'},cwd,preview:'SHOULD NOT DISPLAY'});
const write=r=>process.stdout.write(JSON.stringify(r)+'\n');
function event(method,t){write({method,params:{threadId,turn:t}})}
function finish(status='completed'){
  if(!running)return;
  running=false;
  event('turn/completed',{id:id(num),status,items:[{text:'DO NOT STORE ORIGINAL'}]});
}
if(options.includes('agents')){
  write(mode()==='busy'?[{sessionId:threadId,cwd,status:'busy',name:'private'}]:[]);
}else if(options.includes('--resume')){
  fs.readFileSync(0,'utf8');
  fs.appendFileSync(path.join(root,'calls'),'--resume '+options[1]+'\n');
  write({type:'result',subtype:'success',is_error:false,modelUsage:{leaf:{}},session_id:mode()==='mismatch'?wrong:options[1]});
}else input.createInterface({input:process.stdin}).on('line',line=>{
  const r=JSON.parse(line),p=r.params,m=r.method;
  const reply=result=>write({id:r.id,result});
  if(m==='initialize')return reply(options.includes('acp')?{protocolVersion:1,agentCapabilities:{sessionCapabilities:{list:{},resume:{}}}}:
    {codexHome:mode()==='profile'?cwd:process.env.CODEX_HOME});
  if(m==='initialized')return;
  if(m==='session/list'){
    if(mode()==='anonymous')return write({id:r.id,error:{code:-32000,message:'PRIVATE PROVIDER ERROR'}});
    return reply({sessions:[{sessionId:threadId,cwd},{sessionId:wrong,cwd:root}]});
  }
  if(m==='thread/loaded/list')return reply({data:live?[threadId]:[]});
  if(m==='thread/list')return reply({data:[detail(),{...detail(),id:wrong,cwd:root}]});
  if(p.threadId!==threadId)process.exit(102);
  if(m==='thread/read')return reply({thread:detail()});
  if(m==='thread/turns/list')return reply({data:[turn()]});
  if(m==='thread/resume'){
    if(p.excludeTurns!==true||p.history||p.path)process.exit(103);
    live=true;
    return reply({thread:detail(),model:'leaf',reasoningEffort:'low',cwd,approvalPolicy:'never',
      runtimeWorkspaceRoots:[cwd],sandbox:{type:mode()==='unsafe'?'workspaceWrite':'readOnly',networkAccess:false}});
  }
  fs.appendFileSync(path.join(root,'calls'),[m,p.threadId,p.expectedTurnId||p.turnId||'-'].join(' ')+'\n');
  if(m==='turn/interrupt'){reply({});return finish('interrupted')}
  if(m==='turn/start'){
    if(running)process.exit(104);
    running=true;num++;event('turn/started',turn());
  }else if(m!=='turn/steer'||p.expectedTurnId!==id(num)||!running)process.exit(105);
  if(mode()==='disconnect')process.exit(106);
  if(mode()==='late')finish();
  reply(m==='turn/start'?{turn:turn()}:{turnId:mode()==='mismatch'?wrong:id(num)});
  if(mode()!=='hold')setTimeout(finish,170);
});
