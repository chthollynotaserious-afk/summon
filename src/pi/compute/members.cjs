'use strict';
// A file order uses exactly the same bindings, permits and provider workers as chat.
const {check,hash}=require('../../store.cjs');
const {routeKey,sessionKey,active}=require('../control.cjs');
const {command}=require('../../summon.cjs');
const A=require('../approval.cjs'),D=require('../demand.cjs');
async function claudeReady(pin){
  if(process.env.SUMMON_PI_CLAUDE!=='credits-and-recharge-off'||!pin)return false;
  try{
    const {model,effort}=pin,c=command({model,effort,target:'claude',mode:'raw',prompt:'subscription check'},process.cwd());
    const {stdout}=await require('node:util').promisify(require('node:child_process').execFile)(
      c.exe,['auth','status','--json'],{env:c.env,windowsHide:true,timeout:12000,maxBuffer:32768});
    const status=JSON.parse(stdout);
    return status.loggedIn===true&&status.authMethod==='claude.ai'&&['pro','max'].includes(status.subscriptionType);
  }catch{return false}
}
async function quota(project,pins){
  const a=require('../autofresh.cjs'),q=require('../quota.cjs'),result={};
  const checks={claude:a.claude,agy:q.update,go:a.go,codex:q.updateCodex};
  const observed=await Promise.all(Object.entries(checks).map(async([key,read])=>{
    try{
      const x=await read(project),w=x.windows.find(w=>w.id.endsWith('weekly'));
      const ready=key==='claude'?await claudeReady(pins.find(p=>p.target===key)):key!=='go'||process.env.SUMMON_PI_GO==='balance-off';
      const short=x.windows.find(w=>w.id.endsWith('5h'))?.remaining;
      if(w)return [key,{week:w.remaining,short,fresh:!!x.fresh,available:ready&&!!x.fresh&&!x.exhausted,at:x.at}];
    }catch{/* missing data is not a grant */}
  }));
  for(const item of observed)if(item)result[item[0]]=item[1];
  return result;
}
function inventory(runtime,g){
  const {c}=runtime,rows=require('../gather.cjs').roster(runtime);
  const pins=c.positions(),desk=pins.find(p=>p.name==='triage');
  check(desk?.target&&runtime.config.triage,'Desk 未绑定');
  const catalog=D.canonical([desk,...rows].map(p=>{
    let r;
    try{r=c.memberRoute(p.name)}catch{return {name:p.name,target:p.target,model:p.model,route:p.route,
      grant:false,free:false,why:'绑定已变化或无权执行',tools:[],session:'unavailable',profile:p.profile}}
    const grant=r&&g.routes.includes(r.id)&&r.authorized&&r.online&&r.noExtraCost&&r.billing==='subscription'&&
      r.readOnlyVerified&&!r.manual&&!r.meter&&!r.remote&&!pins.find(x=>x.name===p.name)?.grant&&r.location==='local'&&!r.cli&&
      r.tools?.length===1&&r.tools[0]==='text';
    const free=p===desk?p.state==='idle':p.free;
    return {name:p.name,route:r.id,target:r.target,pool:r.pool||r.target,model:r.model,effort:r.effort,
      stamp:routeKey(r),session:hash(sessionKey(r)),grant:!!grant,free:!!grant&&free,why:grant?p.why:'不在本次只读订阅授权中',
      tools:grant?['text']:[],profile:p.profile||D.profile(r,p),history:p.history||'UNKNOWN'};
  }));
  check(catalog.find(x=>x.name==='triage').grant,'Desk 工具或订阅未获授权');
  return catalog;
}
function eligible(pin,q){
  const reading=q[pin.pool]||q[pin.target];
  return !!(pin.grant&&pin.free&&pin.tools?.includes('text')&&reading?.available===true&&reading.fresh!==false&&
    Number.isFinite(reading.week)&&reading.week>=.15&&reading.week<=1&&
    (reading.short===undefined||Number.isFinite(reading.short)&&reading.short>0&&reading.short<=1));
}
function candidates(pins,q){
  return D.canonical(pins.filter(p=>p.name!=='triage')).map(p=>{
    const reading=q[p.pool]||q[p.target],free=!!eligible(p,q);
    const why=!p.tools?.includes('text')?'无文本工具':reading?.fresh===false?'额度读数过期':
      reading?.short===0?'五小时额度已用完':reading?.week<.15?'周额度低于保留线':'不可用或额度待核对';
    const balance=x=>reading?.fresh!==false&&Number.isFinite(x)&&x>=0&&x<=1?x:'UNKNOWN';
    return {...p,free,why:free?'':p.why||why,
      profile:{...p.profile,周余量:balance(reading?.week),五小时余量:balance(reading?.short)}};
  });
}
// Never infer completion from a process exit or a second model's description.
// After a restart adopt the exact Pi ticket reserved for this task and step.
function bridge(runtime,g,run,save,current){
  const {c}=runtime;
  const pins=()=>inventory(runtime,g);
  async function invoke(pin,prompt,job,recover=false,scope){
    const checkSame=()=>check(current()&&Date.now()<g.expires&&run.grant===hash(JSON.stringify(g))&&
      g.routes.includes(pin.route)&&routeKey(c.memberRoute(pin.name))===pin.stamp,'岗位、预算或授权已变化');
    checkSame();
    require('../commands.cjs').checkedPrompt(prompt);
    const q={task:run.task,step:job.step,position:pin.name,expectRoute:pin.route,prompt,
      phase:pin.name==='triage'?'plan':job.role==='review'?'review':'discuss',
      ...job.step==='main'?{allow:g.routes}:{parent:run.rootId,background:true}};
    const extra=scope&&!recover?scope():{};
    Object.assign(q,extra);
    check(job.step==='main'?pin.name==='triage':!!run.rootId,'缺少 Desk 原单');
    const find=()=>c.board().jobs.filter(x=>x.task===run.task&&x.step===job.step);
    let all=find();
    check(all.length<=1,'工单身份冲突');
    if(!all.length){
      if(recover)return {state:'unknown',reason:'原单尚未入账'};
      const now=pins().find(x=>x.name===pin.name);
      if(!now?.free||now.stamp!==pin.stamp)return {state:'blocked',reason:'not_started'};
      const auth={...A.scope(run.room,run.generation),seatOnly:true};
      let prepared;
      try{prepared=A.prepare(runtime,q,undefined,auth)}
      catch(e){
        // This is only the local, rolled-back preview. No submit occurred.
        // Never apply this classification to a send or a recovery.
        if(/^(?:client changed|client catalog changed, refresh required|profile or program changed)$/.test(e.message))
          return {state:'blocked',reason:'not_started',gate:'client',detail:'客户端核对失败，尚未派发'};
        throw e;
      }
      check(!prepared.paid&&!prepared.plugins&&prepared.q.position===pin.name,'费用或工具权限不符');
      // A seat-specific protocol must not change the Desk's assignment.
      // Reject a differing preview before a worker can spend quota.
      if(prepared.brief.rules||prepared.brief.files)return {state:'blocked',reason:'not_started',detail:'岗位附加指令或材料与分工不一致，未发送'};
      checkSame();
      try{await runtime.submit(prepared.q)}catch(e){
        if(!find().length)return {state:'blocked',reason:'not_started',detail:String(e.message).slice(0,120)};
      }
      all=find();
    }
    check(all.length===1&&all[0].group===run.room&&all[0].position===pin.name,'未找到唯一原单');
    const n=all[0].number;
    const original=()=>{
      const j=c.job(n);
      check(j.group===run.room&&j.step===job.step&&j.task===run.task&&j.position===pin.name&&
        j.material===hash(prompt)&&j.routeHash===pin.stamp&&(!job.number||job.number===n),'原单与材料不一致');
      return j;
    };
    let j=original();
    job.number=n;job.original=j.id;
    if(job.step==='main')run.rootId=j.id;
    save();
    // Editing files in an isolated copy may use its whole fifteen minute grant.
    const deadline=Math.min(j.started+(j.nativeGrant?.mode==='execute'?900000:330000),g.expires);
    while(active(j)&&j.state!=='unknown'&&Date.now()<deadline){
      if(!current())return {state:'unknown',reason:'stopped'};
      await require('node:timers/promises').setTimeout(400);
      c.reconcileWorkers();j=original();
    }
    const state=j.state==='returned'&&j.dispatched&&!j.stopRequested&&j.digest===hash(j.output||'')?'returned':
      j.state==='blocked'&&!j.dispatched?'blocked':
      j.state==='failed'&&j.reason==='tool_request_unexecuted'&&
      ['dsml','tool_markup','tool_json'].includes(j.diagnostic)&&j.dispatched&&
      Number.isInteger(j.finished)&&j.finished>=j.started&&
      typeof j.remoteId==='string'&&!!j.remoteId.trim()&&!j.stopRequested&&!j.output&&!j.nativeGrant&&
      ['work','lead','review'].includes(job.role)&&pin.name!=='triage'&&!!j.id?'rejected':'unknown';
    return {state,number:n,original:j.id,remoteId:j.remoteId,provider:j.provider,tokens:j.tokens,source:j.source,
      output:state==='returned'?j.output:undefined,...(scope&&state==='returned'?{edits:j.nativeEdits,evidence:j.nativeEvidence}:{}),...(scope&&j.state==='failed'?{closed:true}:{}),reason:j.reason,started:j.started,finished:j.finished};
  }
  return {pins,invoke,quota:project=>quota(project,c.positions())};
}
module.exports={claudeReady,quota,inventory,candidates,eligible,bridge};
