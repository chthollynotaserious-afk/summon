'use strict';
const G=require('./group.cjs'),X=require('./workspace-group.cjs');
const {check,hash}=require('../store.cjs');
const json=JSON.stringify;
const instructions='无法继续可交 {"status":"partial","text":"未完成草稿","remaining":"剩余工作"}。仅缺工具时交 {"status":"blocked","text":"草稿","help":{"action":"node-check","input":"draft","reason":"原因","expected":"退出码"}}。node-check 仅检查 JS 语法，sha256 仅校验文本。完整 edits 可附 help，input 为获准写入的文件名。不得在未完成时交 edits。receipt 是宿主回执。';
function options(parts,list,blind,fixed){
  const backups=new Set();
  for(const p of parts){
    const raw=require('./mentions.cjs').visible(p.ask).text;
    if(!/\[fallback/i.test(raw))continue;
    const m=/\s+\[fallback=([\w.-]+(?:\+[\w.-]+)*)\]$/i.exec(raw);
    check(m&&!fixed.extra&&!/必须|不得改派|仅限|\bmust\b/i.test(raw)&&raw.match(/\[fallback/ig).length===1,
      '请在职责末尾指定替补 / End with [fallback=lead]');
    const names=m[1].toLowerCase().split('+');
    check(names.every(n=>n!==p.seat&&!blind.some(b=>b.seat===n)&&list.some(x=>x.name===n))&&new Set(names).size===names.length,
      '替补不可用或与盲审冲突 / Unavailable fallback or reviewer conflict');
    p.fallback=names;
    for(const n of names)backups.add(n);
  }
  return [...backups];
}
function interrupted(g){
  for(const i of g.items)if(i.action?.state==='started'){
    i.action.state='unknown';G.event(g,'tool-unknown',i.id,'host');
  }
  g.reason=status(g);
}
function rework(g,x,by,number,text,reason){
  if(!x.fallback||x.handoff||!by||!number)return;
  const next={...x,by,number,partial:text};
  if(transfer(g,next,reason))Object.assign(x,next);
}
function transfer(g,x,reason,remaining){
  // An approved native task may try each named substitute at most once.
  // A failed or unverifiable read never justifies going back to the first seat.
  const pool=x.fallback||(g.meta.native&&!x.seat&&!x.helper?g.members:[]);
  const remainingSeats=pool.filter(m=>m!==x.by&&g.members.includes(m)&&!x.tried?.includes(m));
  if(!remainingSeats.length||x.handoff&&!g.meta.native||(x.action&&!x.receipt)||g.paused||g.uncertain||g.meta.patch?.revoked||
    !G.capacity(g,2+g.items.filter(i=>i.id!==x.id&&['waiting','ready'].includes(i.status)).length))return false;
  if(remaining!==undefined&&!G.safe(remaining))return false;
  if(g.meta.native){
    x.tried=[...(x.tried||[]),x.by];
    x.fallback=remainingSeats;
  }
  x.handoff={from:x.by,number:x.number,reason,remaining:remaining||'按原要求补全 / Complete original task',
    draft:x.partial?'未核实 / Unverified':'原文缺失 / No draft'};
  delete x.retrySeat;x.takeover=true;x.status='ready';x.version++;
  G.event(g,'takeover-ready',x.id,x.by);
  return true;
}
// Host-owned operations only. No agent command, plugin session or executable path.
function adapter(action){
  if(action==='node-check')return {label:'Node --input-type=module --check · 仅解析 / Parse only',run(input){
    const p=require('node:child_process').spawnSync(process.execPath,['--input-type=module','--check'],{
      input,windowsHide:true,timeout:5000,env:{SystemRoot:process.env.SystemRoot||''},stdio:['pipe','ignore','ignore']});
    check(!p.error&&[0,1].includes(p.status));
    return {exit:p.status};
  }};
  if(action==='sha256')return {label:'Node SHA-256 · 仅计算摘要 / Digest only',run:input=>({sha256:hash(input)})};
}
function request(g,x,l,d,reason){
  const {action,input,reason:why,expected}=d.help,afterWrite=!reason&&!!g.meta.patch;
  check(typeof action==='string'&&/^[a-z][a-z0-9-]{0,47}$/.test(action),'工具名无效 / Invalid tool name');
  check(!x.action&&!x.helped&&!x.helper&&(reason||afterWrite)&&[action,input,why,expected].every(v=>G.safe(v,400)&&!X.SECRET.test(v)));
  check(afterWrite?g.meta.patch.paths.includes(input)&&JSON.parse(d.text).some(e=>e.path===input&&e.new!==null):
    input==='draft'&&!X.SECRET.test(d.text));
  G.settle(g,l,d.text,reason);
  if(reason)x.partial=d.text;
  x.helped=true;
  x.action={action,input,why,expected,afterWrite,number:l.number,author:l.seat,version:g.version,
    state:module.exports.adapter(action)?'requested':'unsupported'};
  G.event(g,'tool-'+x.action.state,x.id,l.seat);
}
function status(g){
  return g.items.filter(i=>i.action&&!i.receipt).map(i=>{
    const a=i.action;
    return a.action+' · '+a.state+(a.state==='requested'?' · 核对 / Confirm /group '+g.id+' tool '+i.id:
      a.state==='unsupported'?' · 无受限工具 / No scoped adapter':' · 核对原单，不重派 / Inspect original, no replay');
  }).join('\n');
}
function snapshot(g,item,room){
  const x=g.items.find(i=>i.id===item),a=x?.action;
  check(g.room===room&&g.phase==='work'&&!g.paused&&!g.uncertain&&!g.sealed&&a?.state==='requested'&&
    g.version===a.version&&x.by===a.author&&x.number===a.number&&(!g.meta.patch||X.allowed(g))&&
    (!a.afterWrite||X.verify(g))&&!G.running(g)&&!g.retired.length,'请求失效或未就绪 / Request stale or not ready');
  check(G.capacity(g,2+g.items.filter(i=>i!==x&&['ready','waiting'].includes(i.status)).length),'预算不足 / Insufficient budget');
  const tool=module.exports.adapter(a.action);
  const input=a.afterWrite?new Map(X.files(g.meta.patch)).get(a.input):x.partial;
  check(tool&&typeof input==='string'&&input.length&&input.isWellFormed()&&!X.SECRET.test(input),'输入或工具无效 / Invalid input or tool');
  const digest=hash(input);
  return {tool,input,digest,key:hash(json([g.id,g.meta.task,g.version,g.meta.generation,g.meta.bindings,g.meta.workspace,
    g.events.length,item,x.version,a,digest,tool.label,process.execPath]))};
}
async function run(id,item,room,confirm,valid,schedule){
  valid();
  const g=G.read(id),first=snapshot(g,item,room),a=g.items.find(i=>i.id===item).action;
  const expires=Date.now()+60000;
  const yes=await confirm('仅一次 / Once · Summon host · '+first.tool.label+
    '\n输入 / Input '+a.input+' · SHA-256 '+first.digest+
    '\n本机内存，无上传、脚本执行、付费算力 / Local memory, no upload, script execution or charge',
    '#'+a.number+' · '+a.why+' → '+a.expected+'\n'+first.input);
  valid();
  const job=G.update(id,o=>{
    const now=snapshot(o,item,room);
    check(Date.now()<expires&&now.key===first.key,'授权内容变化 / Approval changed');
    const q=o.items.find(i=>i.id===item).action;
    q.key=now.key;q.digest=now.digest;q.executor='host';q.state=yes?'started':'denied';
    G.event(o,yes?'tool-approved':'tool-denied',item,'host');
    if(yes)G.event(o,'tool-started',item,'host');
    return now;
  });
  if(!yes){schedule();return '已拒绝 / Denied'}
  // Commit the start before invoking. A crash leaves a non-repeatable record.
  let result;
  try{
    result=await job.tool.run(job.input);
    check(result&&typeof result==='object'&&!Array.isArray(result)&&G.safe(json(result),1500)&&!X.SECRET.test(json(result)));
    valid();
  }catch{result=null}
  G.update(id,o=>{
    const x=o.items.find(i=>i.id===item),q=x?.action;
    if(q?.key!==job.key||q.state!=='started')return;
    const fresh=result&&o.version===q.version&&!o.paused&&o.phase==='work'&&
      (!o.meta.patch||X.allowed(o))&&(!q.afterWrite||X.verify(o));
    q.state=!fresh?'unknown':result.failed?'failed':'completed';
    G.event(o,'tool-'+q.state,item,'host');
    if(!fresh||result.failed)return;
    const receipt={...result,action:q.action,inputDigest:q.digest};
    q.receipt=receipt;
    if(q.afterWrite)G.revise(o,item,'依据回执继续 / Continue with receipt',true);
    else {x.status='ready';delete x.reason;x.retrySeat=q.author}
    x.receipt=receipt;delete o.reason;
  });
  schedule();return status(G.read(id))||'回执已关联 / Receipt linked';
}
module.exports={interrupted,rework,options,transfer,instructions,adapter,request,status,run};
