'use strict';
// What really happened in one chat, read from its own tickets. Nothing here
// is stored, guessed or written by a model: a reopened window shows the same.
const {triageDecision,summaryDecision}=require('./commands.cjs');

const running=j=>['reserved','running','waiting'].includes(j.state);

const maxTasks=5;
const decided=(output,step='')=>{try{return (step.startsWith('summary')?summaryDecision:triageDecision)(output)}catch{}};
// The members who truly got a ticket from this message of Kimi's.
function sent(j,parts,all){
  const later=all.filter(x=>x.task===j.task&&x.position==='triage'&&x.number>j.number).map(x=>x.number);
  const next=Math.min(...later);
  return {again:later.length>0,parts:parts.map(p=>{
    const x=all.find(x=>x.task===j.task&&x.position===p.seat&&x.number>j.number&&x.number<next);
    return {...p,number:x?.number,target:x?.target};
  })};
}
// Kimi's hand-out as a chat message. Each line is the ask in a real ticket.
function handout(j,output,all,role,arranged){
  const d=arranged||(j.position==='triage'&&output?decided(output,j.step):undefined);
  if(d?.action==='declined')return '已拒绝本次组队，未派发。';
  if(d?.plain)return d.reply;
  if(d?.action!=='gather')return;
  const {again,parts}=sent(j,d.parts,all);
  if(!parts.some(p=>p.number))return again?'这次安排没有发出去，我重新排一下。':'安排好了，还没有发出。';
  return [d.say||(parts.length>1?'我们分头来看。':'我请一位来看。'),...parts.map(p=>
    '@'+role(p.seat)+(p.number?' '+p.ask+(p.why?'\n选择理由　'+p.why:''):'（没有发出）'))].join('\n\n');
}
// Tickets whose full record is needed: every ticket of the latest tasks.
function groups(own){
  const tasks=new Map();
  for(const j of own)tasks.set(j.task,[...(tasks.get(j.task)||[]),j]);
  return [...tasks.values()].filter(list=>list.some(j=>j.position!=='triage')).slice(0,maxTasks);
}
function build({own,detail,role,said,live,clip,reason}){
  const tasks=[],events=[],asks=new Map();
  const lists=groups(own),notes=own.filter(j=>j.position==='triage'&&decided(detail.get(j.number)?.output)?.action==='note');
  const roots=lists.map(list=>Math.min(...list.map(j=>j.number)));
  for(const [i,list] of lists.entries()){
    const jobs=[...list].sort((a,b)=>a.number-b.number),first=jobs[0],key=String(first.number),out=[];
    let title='',open=false,concluded=false;
    const add=(j,at,phrase,tag='',mood='',names='',body='')=>out.push({at:at||0,row:{key:String(j.number),provider:j.target||'',
      title:j.position==='triage'?(detail.get(j.number)?.target==='kimi'||j.target==='kimi'?'Kimi':'Desk · '+(detail.get(j.number)?.model||j.target)):j.position?role(j.position):j.target,route:phrase,subtitle:names,body:clip(body,200),tag,mood,origin:key,enabled:j.position!=='triage'&&!j.closed&&!j.accepted}});
    const from=detail.get(first.number)?.intake;
    if(from&&first.position!=='triage')add({number:from,position:'triage',target:detail.get(from)?.target},detail.get(first.number).at,'转交给','','',role(first.position));
    for(const j of jobs){
      const x=detail.get(j.number)||{},start=x.started||x.at||j.at,end=x.finished||j.at;
      if(j.position==='triage'){
        const d=x.arranged||x.output&&decided(x.output,j.step);
        if(running(j))add(j,start,j===first?'正在安排':'正在看大家的回复','进行中','busy');
        else if(d?.action==='gather'){
          const {again,parts}=sent(j,d.parts,own),went=parts.filter(p=>p.number);
          for(const p of went)asks.set(p.number,p.ask);
          title||=d.title||'';
          if(went.length)add(j,end,j===first||j.step==='replan'?'拆好任务，请来':'看完回复，又请','','',went.map(p=>role(p.seat)).join('、'),d.say);
          else add(j,end,again?'的安排没发出去，重新排':'排好了，还没发出',again?'已退回':'',again?'wait':'');
          open=went.length>0&&(d.parts.length>1||d.more||jobs.some(k=>k.position==='triage'&&k.step.startsWith('summary')));
        }else if(d?.reply){concluded=true;open=false;add(j,end,'汇总了结论','已有结论','ok')}
        else if(j!==first)add(j,end,'没给出可用的结论','已退回','wait');
        continue;
      }
      const redo=j.phase==='rework';
      if(redo)add(j,start,'的结果被退回，重新做','已退回','wait');
      else add(j,start,'开始做',running(j)?'进行中':'',running(j)?'busy':'','',asks.get(j.number));
      if(running(j)){if(redo)add(j,start,'开始做','进行中','busy');continue}
      const why=x.reason||j.reason,member=asks.has(j.number);
      if(j.state==='unknown')add(j,end,'没收到结果','已阻塞','bad');
      else if(why==='abandoned')add(j,end,'没有结果，你不等了','已结束');
      else if(!x.output)add(j,end,'没做成','已阻塞','bad','',reason(why||''));
      else{
        const wait=!member&&!j.closed&&!j.accepted;
        add(j,end,'交回了结果',wait?'待验收':'已提交',wait?'wait':'ok');
        const v=x.verification;
        if(v?.state==='passed')add(j,v.at||end,'的结果通过了检查','','ok');
        else if(v?.state==='failed')add(j,v.at||end,'的结果没通过检查','已退回','bad');
        if(j.accepted)add(j,(v?.at||end)+1,'的结果通过验收','已通过','ok');
        else if(!member&&j.closed)add(j,end+1,'的任务已结束，没有验收','已结束');
      }
    }
    const until=Math.min(...roots.filter(n=>n>first.number));
    for(const n of notes)if(n.number>first.number&&n.number<until&&first.position==='triage')
      add(n,detail.get(n.number).finished,'记下了你补充的话','','','',said(n.number));
    out.sort((a,b)=>a.at-b.at||Number(a.row.key)-Number(b.row.key));
    const busy=jobs.some(running)||live(first.task);
    // Replies came back, but nobody read them: the window was closed or stopped.
    if(open&&!busy)add({number:first.number,position:'triage',target:first.target},out.at(-1).at,'还没有汇总','已阻塞','bad','','窗口中途关过，或者已经停下。各自的回复还在，没有自动重发。');
    const members=jobs.filter(j=>j.position!=='triage'),waiting=members.some(j=>j.state==='returned'&&!asks.has(j.number)&&!j.closed&&!j.accepted);
    const [tag,mood]=busy?['进行中','busy']:members.some(j=>j.state==='unknown')||open?['已阻塞','bad']:waiting?['待验收','wait']:
      concluded?['已有结论','ok']:members.at(-1).accepted?['已通过','ok']:['已结束',''];
    const last=out.at(-1).row;
    title||=clip(said(from||first.number)||jobs.map(j=>asks.get(j.number)).find(Boolean)||'',30)||'#'+key;
    tasks.push({key,title,tag,mood,busy,origin:last.title,route:last.route,subtitle:last.subtitle,provider:last.provider});
    events.push(...out.map(x=>({at:x.at,...x.row})));
  }
  return {tasks,events,asks};
}
module.exports={build,groups,handout};