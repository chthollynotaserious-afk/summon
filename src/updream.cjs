'use strict';
// No arbitrary flags, uploads, prompt overrides, new nodes or credential passthrough.
// Only a pre-approved single-output model with a verified upper price is eligible.
const path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {check,hash}=require('./store.cjs');
const projectId=s=>typeof s==='string'&&/^[1-9]\d{0,19}$/.test(s);
const validId=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(s);
const ratio=s=>typeof s==='string'&&/^[1-9]\d?:[1-9]\d?$/.test(s);
function normalize(p){
  const keys=['kind','project','node','model','prompt','count','params','max_credits','ceiling_credits'];
  check(p&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k)),'invalid plan fields');
  const {kind,project,node,model,prompt,count,params,max_credits,ceiling_credits}=p;
  check(['video','image'].includes(kind)&&projectId(project)&&projectId(node)&&count===1,'one existing node required');
  check([ceiling_credits,max_credits].every(v=>Number.isSafeInteger(v)&&v>0)&&ceiling_credits<=max_credits,'unverified or excessive cost');
  check(typeof model==='string'&&/^[A-Za-z0-9][\w.-]{0,99}$/.test(model),'invalid model');
  check(typeof prompt==='string'&&prompt===prompt.trim()&&prompt.length>0&&prompt.length<=4000&&
    !/^-|[\0-\x1f]|:\/\/|[a-z]:\\|PRIVATE KEY|Bearer\s|sk-[\w-]{10}|api[_-]?key|password\s*[:=]/iu.test(prompt),'use approved public text only');
  check(params&&typeof params==='object'&&!Array.isArray(params),'invalid parameters');
  let values;
  if(kind==='video'){
    const {duration,resolution,aspect_ratio}=params;
    check(Object.keys(params).length===3&&Number.isSafeInteger(duration)&&duration>0&&duration<=120&&
      typeof resolution==='string'&&/^[1-9]\d{2,3}p$/i.test(resolution)&&ratio(aspect_ratio),'invalid video parameters');
    values={duration,resolution,aspect_ratio};
  }else{
    const {image_resolution,ratio:aspect}=params;
    check(Object.keys(params).length===2&&typeof image_resolution==='string'&&
      /^[1-9]\d{0,3}[Kp]?$/i.test(image_resolution)&&ratio(aspect),'invalid image parameters');
    values={image_resolution,ratio:aspect};
  }
  return {kind,project,node,model,prompt,count,params:values,max_credits,ceiling_credits};
}
function invoke(project,args){
  const exe=process.platform==='win32'?path.join(os.homedir(),'AppData/Local/Programs/UpdreamCLI/updream.exe'):
    path.join(os.homedir(),'.local/bin/updream');
  const output=execFileSync(exe,['--base-url','https://www.updream.cn/api','--project',project,...args],{
    env:require('./summon.cjs').systemEnv(),encoding:'utf8',windowsHide:true,timeout:45000,
    maxBuffer:2*1024*1024,stdio:['ignore','pipe','ignore']});
  const reply=JSON.parse(output);
  check(reply?.schema==='updream.cli/v1'&&reply.ok===true&&reply.data,'unverified provider reply');
  return reply.data;
}
function parse(data,op,refresh,link=false){
  const obj=data.task??data;
  const id=data.task_id??obj.task_id;
  check(validId(id)&&(!refresh||id===op.task_id),'unexpected task id');
  const key=data.idempotency_key??obj.idempotency_key;
  check(refresh&&!link&&key===undefined||key===op.operation_id,'unexpected idempotency key');
  for(const row of [data,obj]){
    if(row.task_id!=null)check(row.task_id===id);
    if(row.idempotency_key!=null)check(row.idempotency_key===op.operation_id);
    if(row.node_id!=null)check(String(row.node_id)===op.node);
    if(row.project_id!=null)check(String(row.project_id)===op.project);
    if(row.node_created!=null)check(row.node_created===false);
  }
  const status=obj.status??data.status;
  if(status==='completed'){
    const urls=obj.result_urls;
    if(!Array.isArray(urls)||urls.length!==1||typeof urls[0]!=='string'||!/^https:\/\/\S+$/.test(urls[0]))
      return {state:'unconfirmed',task_id:id,error:'verify_output_count'};
    return {state:'completed',task_id:id,count:1,result_ref_digest:hash(urls[0])};
  }
  if(['failed','cancelled','canceled'].includes(status))return {state:'failed',task_id:id};
  return {state:'submitted',task_id:id};
}
function submit(op){
  const p=normalize(op.plan);
  return parse(invoke(p.project,['generate',p.kind,'--node',p.node,'--model',p.model,'--prompt',p.prompt,
    '--idempotency-key',op.operation_id,...Object.entries(p.params).flatMap(([k,v])=>['--param',k+'='+v])]),op,false);
}
function refresh(op,link=false){
  check(validId(op.task_id)&&projectId(op.project));
  return parse(invoke(op.project,['task','get',op.task_id]),op,true,link);
}
module.exports={normalize,submit,refresh};
