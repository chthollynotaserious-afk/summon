'use strict';
const path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const room=require('./room.cjs');
const q=JSON.parse(process.env.SUMMON_BRIDGE_GRANT);
delete process.env.SUMMON_BRIDGE_GRANT;
const ops=room.job(q,j=>j.ops,q.background===true);
function call(name,args){
  if(!ops.includes(name)||Object.keys(args||{}).length)throw Error();
  if(q.background===true){
    if(name!=='generate_one'||ops.length!==1)throw Error();
    const {operation_id,state,count}=require('./generation.cjs').consume(q);
    return JSON.stringify({operation_id,state,count});
  }
  const receipt=room.operation(q,name);
  if(receipt)return JSON.stringify(receipt);
  const cli=process.platform==='win32'?path.join(os.homedir(),'AppData/Local/Programs/UpdreamCLI/updream.exe'):'updream';
  const flags={version:['--version'],models:['model','list','--type','video'],video_help:['generate','video','--help']}[name];
  const out=execFileSync(cli,flags,{encoding:'utf8',windowsHide:true,timeout:45000,maxBuffer:8388608,stdio:['ignore','pipe','ignore']});
  const text=name==='models'?JSON.stringify(JSON.parse(out).data.models.map(m=>({model:m.value,types:m.generate_types,durations:m.durations,resolutions:m.resolutions}))):out.trim();
  room.job(q,(j,r,g,log)=>log({id:q.id,type:'cli_returned',name,bytes:text.length}));
  return text;
}
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  let m;
  try{
    m=JSON.parse(line);
    if(m.id==null)return;
    let result;
    if(m.method==='initialize')result={protocolVersion:m.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'room',version:'1.0'}};
    else if(m.method==='tools/list')result={tools:ops.map(name=>({name,description:name==='generate_one'?
      'Submit the approved single paid Updream request once. Immutable parameters. Never retry.':
      name==='simulate_one'?'Simulate one item only. No real generation.':'Updream read only '+name,inputSchema:{type:'object',properties:{},additionalProperties:false}}))};
    else if(m.method==='tools/call')result={content:[{type:'text',text:call(m.params.name,m.params.arguments)}]};
    else if(m.method==='ping')result={};
    else throw Error();
    console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
  }catch{if(m?.id!=null)console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32600,message:'denied or unavailable'}}))}
});
