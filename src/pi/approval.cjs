'use strict';
const {randomUUID}=require('node:crypto');
const {hash,check}=require('../store.cjs');
const catalog=require('./model-catalog.cjs');

const scope=(group,generation)=>({nonce:randomUUID(),group,generation,expires:Date.now()+60000});
// The text, variant, profile, role, group, version and authority epochs used
// in the preview are checked again by the actual reservation transaction.
function prepare(runtime,q,prior,auth,queued=false){
  if(runtime.clients?.bound(q.position))runtime.clients.verify(q.position);
  const plan=runtime.c.preview({...q,viaPi:true,uiApproval:auth},prior,queued);
  auth.plan=hash(JSON.stringify(plan));
  const route=runtime.config.routes.find(r=>r.id===plan.route);
  if(route?.meter)auth.paid=route.cli.seal;
  const charge=route?.meter&&require('./metered.cjs').label(route.meter)+' · 预留 '+require('./metered.cjs').cost(route.meter,plan.text)/1e6;
  const description=[charge,plan.position,plan.route,plan.target,plan.client,plan.profile&&'profile '+plan.profile,
    plan.model,plan.effort,plan.location,plan.phase,'v'+plan.version].filter(Boolean).join(' · ');
  const details=description+'\n材料　'+(plan.materials.length?JSON.stringify(plan.materials):'仅文本')+'\n'+plan.text;
  // Structured facts for the short approval card. The full text stays one click away.
  const brief={seat:plan.position||'',target:plan.target||'',client:[plan.client||plan.target,plan.profile].filter(Boolean).join(' / '),
    model:plan.model||'',effort:plan.effort||'',cloud:plan.location==='cloud'&&!runtime.config?.demo,
    plugins:!!plan.pluginLead,files:plan.materials.length,rules:plan.text!==q.prompt};
  return {paid:!!charge,brief,plugins:!!plan.pluginLead,q:{...q,uiApproval:auth},description,details,sessionKey:plan.sessionKey};
}

function extras(runtime,spec,list){
  if(spec.parts.length>=6)return [];
  const {sessionKey}=require('./control.cjs');
  const occupied=new Set(spec.parts.map(x=>sessionKey(runtime.c.memberRoute(x.seat))));
  return list.filter(x=>(x.free||x.waitable)&&!spec.parts.some(p=>p.seat===x.name)&&
    (!spec.source?.bindings||spec.source.bindings[x.name])&&
    !occupied.has(sessionKey(runtime.c.memberRoute(x.name)))).map(x=>x.name);
}
function adjustable(r,source){
  return !source?.bindings&&!r.remote&&!r.windowsText&&!r.manual&&!r.meter&&!!r.noExtraCost&&
    !require('./clients.cjs').sessionRoute(r)&&['local','cli'].includes(r.location);
}
// A team suggestion contains facts and a digest, never a usable ticket
// approval. Each preview is rolled back. Only coordinator.send can ask for
// a short-lived nonce immediately before reserving a real turn.
function proposal(runtime,spec,skip=()=>false){
  const {c,config}=runtime,panel=require('./gather.cjs');
  const {group,parts,goal,root,source,spent,selections}=spec;
  const id=randomUUID();
  const board=c.board(),prefs=c.settings(),parent=c.job(root.id);
  check(!board.paused&&board.groups.some(g=>g.id===group&&!g.deleted&&!g.archived)&&
    (parent.group||'default')===group&&!parent.teamApproval&&!c.job(spec.at).arranged&&parent.task===root.task&&parent.version===root.version&&
    parent.position==='triage'&&parent.state==='returned'&&!parent.stopRequested&&
    !board.jobs.some(j=>j.task===root.task&&j.number>spec.at),'原任务已变或已有工单，请核对原单 / Task changed');
  const list=panel.roster(runtime,skip),cast=parts.map(x=>x.seat);
  const split=config.project==='summon-desktop-opt-in'||!!c.preferences().deskSettings;
  const limits=split?{members:prefs.day,kimi:Math.min(prefs.kimi,prefs.day+4),finish:0}:undefined;
  const budget=split?limits.members+limits.kimi:config.budget??8;
  const alone=!spec.managed&&parts.length===1&&(!spec.more||budget-spent<2||limits?.kimi===spent);
  check(parts.length&&parts.length<=6&&new Set(cast).size===cast.length,'请选择不同的岗位 / Choose distinct seats');
  check(parts.length<=(limits?.members??Infinity)&&budget-spent>=parts.length+(alone?0:1)&&
    (!limits||limits.kimi>=spent+(alone?0:1)),'剩余调用预算不足 / Insufficient call budget');
  for(const x of parts){
    const seat=list.find(y=>y.name===x.seat);
    check(seat&&(seat.free||seat.waitable),x.seat+' · '+(seat?.why||'成员授权不可用 / Member unavailable'));
    check(!x.see?.length,'初始计划不可引用其他任务 / No cross-task references');
  }
  panel.decision({action:'gather',parts:parts.map(({seat,ask,after,blind,why})=>({seat,ask,after,blind,why}))},require('./commands.cjs').text);
  const bindings=require('./coordinator.cjs').bindings(runtime,['triage',...cast]);
  const pins=c.modelSnapshot().pins;
  const approvedPins=Object.fromEntries(['triage',...cast].map(name=>[name,c.pinTag(pins[name])]));
  const desk=c.memberRoute('triage');
  check(bindings.triage===parent.routeHash,'Desk 路线已改变，请重新规划 / Desk binding changed');
  if(source?.bindings)check(source.generation===board.generation&&cast.every(name=>source.pins[name]===approvedPins[name]&&
    source.bindings[name]===bindings[name]),'材料授权对象或版本已变化，请重新授权 / File grant changed');
  if(source?.native){
    const N=require('./workspace-native.cjs');
    check(N.active(source.native),'原生授权已过期，需重新授权 / Native grant expired');
    N.contents(source.native);
  }
  const requests=panel.requests(parts,{...spec,alone,list,proposalId:id},runtime);
  const prepared=requests.map(q=>{
    require('./commands.cjs').checkedPrompt(q.prompt);
    q.teamTurn={id,pin:approvedPins[q.position],generation:board.generation};
    if(limits)q.panelLimits=limits;
    return prepare(runtime,q,undefined,{...scope(group,board.generation),seatOnly:true},true);
  });
  check(!prepared.some((p,i)=>parts[i].blind&&p.sessionKey===parent.sessionKey)&&
    new Set(prepared.map(p=>p.sessionKey)).size===parts.length,'共用客户端会话，不能独立处理或盲审。请调整分工 / Shared session');
  check(!prepared.some(p=>p.plugins||p.paid)&&!desk.meter,'需单独核对费用或工具权限 / Separate approval required');
  const seats=prepared.map(({brief},i)=>{
    const p=parts[i],x=list.find(y=>y.name===p.seat),route=c.memberRoute(p.seat,selections?.[p.seat]);
    return {...brief,client:catalog.client(route),ask:p.ask,after:p.after||[],blind:!!p.blind,why:p.why||'',web:!!requests[i].web,
      route:route.id,adjustable:adjustable(route,source),billing:route.billing,waiting:x.waitable?x.why:''};
  });
  const material=source?.material?(source.material.indexDigest?'只读检索 · 获准 '+source.material.paths.length+' 个，实际摘取 '+source.material.included.length+' 个 · ':'手选只读 / Selected · ')+(source.material.included||source.material.paths).join('、')+' · '+source.material.bytes+' UTF-8 bytes':
    source?.native?(source.native.mode==='execute'?'隔离候选 · ':'原生只读 / Native read · ')+source.native.paths.join('、'):source?.web?'仅公开网页搜索':source?.note||'仅本单文字 / Task text only';
  const until=source?.material?.until||source?.native?.until;
  const calls=alone?1:budget-spent;
  const view={id,available:extras(runtime,spec,list),text:goal,reply:spec.say||'请核对本次分工 / Review this team',seats,calls,
    material:material+(until?' · '+new Date(until).toLocaleString():''),facts:spec.facts,
    desk:[catalog.client(desk),desk.model,desk.effort==='default'?'CLI':desk.effort,desk.billing].join(' · '),
    locked:!!source?.bindings,blocked:false,notice:''};
  const generation=board.generation;
  const mark=hash(JSON.stringify([spec,bindings,approvedPins,limits,budget,alone,generation,desk.billing,
    seats.map(({waiting,...x})=>x),prepared.map(x=>x.q.uiApproval.plan)]));
  return {spec,view,mark,generation,bindings,approvedPins,limits,budget,alone};
}
// Keep broken dependencies visible instead of silently deleting them.
// A partially edited card has no preview digest and cannot be accepted.
function revise(runtime,d,change,skip){
  const panel=require('./gather.cjs'),list=panel.roster(runtime,skip);
  const {op,seat}=change;
  const parts=d.spec.parts.map(x=>({...x})),selections={...d.spec.selections};
  const names=()=>parts.map(x=>x.seat);
  function add(name){
    check(extras(runtime,{...d.spec,parts},list).includes(name),'共用会话、岗位受限或材料未授权该成员，请调整 / Unavailable seat, shared session or file scope');
    parts.push({seat:name,ask:''});
  }
  if(op==='remove'){
    check(names().includes(seat),'岗位已变化 / Seat changed');
    parts.splice(names().indexOf(seat),1);delete selections[seat];
  }else if(op==='choice'){
    check(names().includes(seat)&&adjustable(runtime.c.memberRoute(seat),d.spec.source),
      '原生会话或材料授权绑定了原路线 / Fixed session or file grant');
    selections[seat]=change.choice;
  }else if(op==='add')add(seat);
  else check(op==='edit','请重新选择 / Unknown edit');
  for(const x of change.edits||(op==='add'&&change.ask?[change]:[])){
    if(!names().includes(x.seat))add(x.seat);
    const part=parts.find(p=>p.seat===x.seat);
    if(x.ask){
      const ask=x.ask.trim();
      check(ask&&ask.length<=600&&ask===require('./commands.cjs').text(ask)&&ask.isWellFormed(),'请把单人职责写在 600 字内 / Up to 600 characters per assignment');
      part.ask=ask;delete part.why;
      if(x.blind||/盲审|blind review/i.test(ask))part.blind=true;
    }
    if(x.after)part.after=x.after;
    if(x.why)part.why=x.why;
  }
  const spec={...d.spec,parts,selections};
  if(op!=='choice')spec.say='已按你的修改更新本次分工。 / Updated for this task only.';
  if(!spec.source&&panel.needsSource([spec.goal,...parts.map(p=>p.ask)].join('。')))
    spec.source={note:panel.unseen('本次修改未授权源码，请选择材料并重新发起 / Select files and request a new grant')};
  const problems=[];
  if(!parts.length)problems.push('请添加成员 / Add a member');
  for(const x of parts){
    if(!x.ask)problems.push(x.seat+' · 请在对话框指定职责 / Enter an assignment in chat');
    const missing=x.after?.filter(n=>!names().includes(n));
    if(missing?.length)problems.push(x.seat+' · '+x.ask+' · 缺少前置成员 / Missing '+missing.join(', '));
  }
  if(!problems.length){
    const next=proposal(runtime,spec,skip);
    next.view.notice=d.mark?difference(d.view,next.view):'已重新检查，请确认 / Ready for review';
    return next;
  }
  const seats=parts.map(p=>{
    const r=runtime.c.memberRoute(p.seat,selections[p.seat]);
    return {route:r.id,client:catalog.client(r),billing:r.billing,model:r.model,effort:r.effort,
      adjustable:adjustable(r,spec.source),seat:p.seat,ask:p.ask,blind:!!p.blind,why:p.why||'',after:p.after||[]};
  });
  return {spec,view:{...d.view,id:randomUUID(),seats,available:extras(runtime,spec,list),blocked:true,
    notice:problems.join('\n'),reply:spec.say}};
}
function difference(old,next){
  const names=new Set([...old.seats,...next.seats].map(x=>x.seat));
  const delta=[];
  for(const name of names){
    const a=old.seats.find(x=>x.seat===name),b=next.seats.find(x=>x.seat===name);
    if(!a||!b){delta.push((a?'− ':'+ ')+name);continue}
    for(const key of ['route','client','model','effort','billing','ask','after','why','blind','web']){
      const show=v=>Array.isArray(v)?v.join(', '):String(v??'');
      if(show(a[key])!==show(b[key]))delta.push(name+' · '+key+' · '+(show(a[key])||'—')+' → '+(show(b[key])||'—'));
    }
  }
  for(const key of ['material','desk','calls','text','facts'])if(old[key]!==next[key])delta.push(key+' · '+old[key]+' → '+next[key]);
  return '条件已改变，请重新确认 / Review changes\n'+(delta.join('\n')||'成员配置或授权版本更新 / Settings or authorization changed');
}
function accepted(d){
  const {spec,bindings,limits,budget,alone,generation}=d;
  const {group,root,goal,source,context,facts,at,parts,workCap,spent,fixed}=spec;
  return {managed:!!spec.managed,group,root,goal,blindGoal:spec.blindGoal,source,context,facts,at,workCap,spent,fixed,bindings,limits,budget,alone,
    queue:parts,cast:parts.map(x=>x.seat),parts:[],failed:[],round:1,got:[],missing:[],asked:0,
    desk:spec.desk,approvedGeneration:generation,approvedPins:d.approvedPins,proposalId:d.view.id,
    selections:spec.selections,say:spec.say};
}
module.exports={prepare,scope,proposal,revise,difference,accepted};
