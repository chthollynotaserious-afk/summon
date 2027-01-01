'use strict';
// Shows the same numeric tickets and avatars as an ordinary chat.
const path=require('node:path');
const {hash}=require('../../store.cjs');
const {TOOLS}=require('./plan.cjs');
const clip=(s,n)=>{s=String(s||'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1).toWellFormed()+'…':s};
const steps=r=>r.rounds.flatMap(x=>x.steps||[]);
function usage(u){
  return u?'召集 '+u.members+' 位成员，模型调用 '+u.calls+' 次，输入 '+u.input+'，输出 '+u.output+' tokens，耗时 '+u.seconds+' 秒，账单 '+u.cost:'';
}
// What the user must know before trusting the result. The host writes it.
function open(r,name=()=>''){
  const rows=r.unmet||[];
  if(!rows.length&&!r.open)return '';
  const who=x=>x.kind==='review'?(name(x.seat)||'成员')+' 的独立复核':x.kind==='look'?(name(x.seat)||'成员')+' 查看 '+x.files.join('、'):TOOLS[x.kind]+(x.files.length?' '+x.files.join('、'):'');
  return [rows.length?'注意　有 '+rows.length+' 项检查没有通过，成果仍然交付了。':'',
    ...rows.slice(0,5).map(x=>'· '+who(x)+'，'+x.result+(x.points.length?'。'+x.points.join('；'):'')+(x.later?'。之后又有修改，没有对应的复查':'')),
    rows.length>5?'· 另有 '+(rows.length-5)+' 项，见技术记录里的完整原始记录':'',
    r.open?'Desk 的说明　'+r.open:''].filter(Boolean).join('\n');
}
function card(r,name){
  const title=r.phase==='delivered'?'任务完成，已交付':r.phase==='stop'?'该任务不建议继续':r.phase==='decision'?'任务需要你决策':'任务进行中';
  const done=steps(r).filter(s=>s.receipt).length;
  const body=r.phase==='delivered'?[open(r,name),r.summary,r.products.length?'成果　'+r.products.map(p=>p.path).join('、')+'\n位置　'+(r.driveFolder||path.join(r.base,'deliver')):'',...(r.corrected||[]).map(x=>'更正过的检查　'+x.from+' 未通过，Desk 判断是检查写错，改用 '+x.to+'。'+clip(x.why,160))].filter(Boolean).join('\n\n'):
    r.phase==='running'?r.label+(steps(r).length?' · 已完成 '+done+' / '+steps(r).length+' 步':''):[r.reason,r.retry&&open(r,name)].filter(Boolean).join('\n\n');
  return {key:'work-'+r.id,local:true,title:'Desk',handoff:true,body:title+'\n'+body,origin:'',full:''};
}
const label=s=>s.id+' '+TOOLS[s.tool]+'　'+(s.receipt?s.receipt.ok?'完成':'未通过 '+(s.receipt.note||''):'等待');
function project(r,state,jobs){
  if(state.group!==r.room)return;
  const mine=jobs.filter(j=>j.task===r.task&&j.group===r.room).sort((a,b)=>a.number-b.number);
  const name=seat=>state.members.find(x=>x.key===seat)?.title||seat;
  let top,provider;
  for(const t of mine){
    const row=state.jobs.find(x=>x.key===String(t.number));
    if(!row)continue;
    top??=row;if(t.position==='triage')provider=row.provider;
    const live=['reserved','waiting','running'].includes(t.state),j=r.jobs.find(x=>x.step===t.step&&x.seat===t.position);
    const round=j?.role==='desk'&&r.rounds.find(x=>x.ticket===t.number),step=j&&j.role!=='desk'&&steps(r).find(s=>s.id===j.tag.split('~')[0]);
    let body='',hide=false;
    if(t.number===r.rootNumber)body='收到，按工单执行。';
    else if(live)body='';
    else if(t.state!=='returned')body=t.state==='blocked'?'未发出。':'回件尚未核实，未采纳。';
    else if(round){
      if(round.invalid)body='这次安排无法执行，已退回。';
      else if(round.plan?.action==='run')body=clip(round.plan.why,160)+'\n\n'+round.steps.map(s=>s.tool==='member'?'@'+name(s.seat)+'　'+clip(s.ask,90):TOOLS[s.tool]+'　'+clip(s.args?.join(' ')||s.page||s.url||s.path,80)).join('\n');
      else if(round.plan?.action==='release'){hide=r.phase==='delivered'&&!round.refused;body=round.refused?'暂不能交付，'+round.refused:'正在交付。'}
      else body=clip(round.plan?.reason,200);
    }else if(step)body=clip(step.receipt?.reply,260)||'已交回，等待核对。';
    const note=j?.role==='desk'?'正在核对和安排':j?.role==='review'?'正在独立复核':'正在处理任务';
    Object.assign(row,{body,origin:t.number===r.rootNumber?r.goal:'',said:'',full:'',actual:'',hiddenChat:hide,quotable:false,enabled:false,
      subtitle:j?.role==='desk'?'分工与验收':j?.role==='review'?'独立复核':step?.id||'受理',tag:live?'进行中':t.state==='returned'?'已提交':'待核实',thinking:live,busy:live,doing:live?note:''});
    const m=state.members.find(y=>y.key===t.position);
    if(live&&m)m.doing=note.replace(/^正在/,'');
  }
  const task=state.tasks.find(x=>x.key===String(r.rootNumber));
  if(task){
    const end=card(r).body.split('\n')[0];
    Object.assign(task,{title:clip(r.goal,32),route:r.phase==='running'?r.label:end,tag:r.phase==='delivered'?'已交付':end,busy:r.phase==='running',origin:'Desk',subtitle:'',
      mood:r.phase==='delivered'?'ok':r.phase==='running'?'busy':'wait'});
  }
  const summary=card(r,name);
  if(provider)summary.provider=provider;
  const at=Math.max(-1,...mine.map(j=>j.number)),i=state.jobs.findIndex(x=>!x.local&&Number(x.key)<=at);
  state.jobs.splice(i<0?0:i,0,summary);
}
function section(title,origin,body,key='section'){return {key,title,origin,body,subtitle:body}}
const result=s=>!s.receipt?'等待':s.receipt.ok?s.receipt.verdict==='FAIL'?'完成，结论是不通过':'完成':'未通过'+(s.receipt.note?'，'+clip(s.receipt.note,160):'');
// One readable line for each step. Long program text stays in the saved file.
function line(s,name){
  const what=s.tool==='member'?(name(s.seat)||'成员')+'　'+clip(s.ask,70):
    TOOLS[s.tool]+(s.page||s.url||s.path||s.args?.[0]&&!/^-/.test(s.args[0])?'　'+clip(s.page||s.url||s.path||s.args[0],90):'');
  return '· '+what+'　'+result(s);
}
function report(r,name=()=>''){
  const c=card(r,name),v=require('../desktop-reports.cjs').document(c.body.split('\n')[0],c.body.split('\n').slice(1).join('\n').trim(),r.id);
  v.technical[0].title='工单编号';v.technical[0].origin='Order';
  for(const p of r.products||[]){
    const link=r.links.find(x=>x.name===p.path);
    v.fields.push(section('成果 · '+p.path,p.path,(link?({bundle:'在成果包里 ',document:'可读副本，原件在成果包里 '}[link.form]||'')+link.url:path.join(r.base,'deliver',...p.path.split('/')))));
  }
  if(r.basis)v.fields.push(section('验收依据','Acceptance',r.basis));
  if(r.usage)v.fields.push(section('用量','Usage',usage(r.usage)));
  for(const [i,x] of r.rounds.entries())v.technical.push(section('第 '+(i+1)+' 轮','Round '+(i+1),
    [x.plan?.why||x.plan?.basis||x.plan?.reason||(x.invalid?'安排格式有误，已退回重写':''),x.refused?'没有放行，'+x.refused:'',(x.steps||[]).map(s=>line(s,name)).join('\n')].filter(Boolean).join('\n\n'),'record'));
  if(r.changed?.length)v.technical.push(section('改动的文件','Changed files',r.changed.slice(0,60).join('\n')+(r.changed.length>60?'\n另有 '+(r.changed.length-60)+' 份':''),'record'));
  if(r.products?.length)v.technical.push(section('文件校验','File checks',r.products.map(p=>p.path+'　'+p.bytes+' B\nSHA-256 '+p.sha).join('\n'),'record'));
  v.technical.push(section('完整原始记录','Full record',r.phase==='running'?'任务结束后保存在 '+r.base:path.join(r.base,'report.json'),'record'));
  return v;
}
function receipt(r,j,name=()=>''){
  const mine=r.jobs.find(x=>x.step===j.step&&x.seat===j.position),step=mine&&steps(r).find(s=>s.id===mine.tag.split('~')[0]),round=r.rounds.find(x=>x.ticket===j.number);
  if(!mine&&j.number!==r.rootNumber)return;
  const sound=j.state==='returned'&&typeof j.output==='string'&&hash(j.output)===j.digest;
  const body=!sound?'回件待核实，未采纳。':step?j.output:round?[round.plan?.why||round.plan?.basis||round.plan?.reason||(round.invalid?'安排格式有误，已退回重写':''),(round.steps||[]).map(s=>line(s,name)).join('\n')].filter(Boolean).join('\n\n'):'已受理为工单。';
  const v=require('../desktop-reports.cjs').document('#'+j.number+' · '+(name(j.position)||'Desk'),body,[j.target,j.provider?.model||'UNKNOWN',j.provider?.effort||'UNKNOWN',j.state].join(' · '));
  if(step)v.technical.push(section('分到的工作','Assignment',[step.ask,step.reads?.length?'能看的文件　'+step.reads.join('、'):'',step.writes?.length?'要交的文件　'+step.writes.join('、'):'','结果　'+result(step)].filter(Boolean).join('\n\n'),'record'));
  if(sound)v.technical.push(section('原始回件','Original return',j.output,'record'));
  return v;
}
module.exports={card,project,report,receipt,usage};
