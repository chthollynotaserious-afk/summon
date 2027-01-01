'use strict';
// Use the same numeric tickets and avatars as an ordinary chat. The file
// controller owns any retry, so a projected receipt has no manual redo action.
const {hash}=require('../../store.cjs');
const labels={plan:'分工',lead:'Lead · 设计',work:'Work · 实施',review:'Review · 独立复核',accept:'验收'};
function excerpt(s,n){
  s=String(s||'').replace(/https?:\/\/\S+/gi,'（链接见原单）').replace(/\s+/g,' ').trim();
  if(/(?:^|\s)function\s+(?:compute|audit)\s*\(|^\x60\x60\x60|^[[{]/.test(s))return '';
  if(s.length<=n)return s;
  const part=s.slice(0,n-1),end=part.lastIndexOf('。');
  const boundary=Math.max(end,part.lastIndexOf('，'),part.lastIndexOf('；'),part.lastIndexOf('、'),part.lastIndexOf('：'));
  return end>=n/3?part.slice(0,end+1):(boundary>=n/2?part.slice(0,boundary):part.toWellFormed())+'…';
}

function sameReceipt(j,orig){
  return !!(j&&orig?.dispatched&&orig.state==='returned'&&j.state==='returned'&&
    j.step===orig.step&&j.seat===orig.position&&(!j.number||orig.number===j.number)&&(!j.original||j.original===orig.id)&&
    orig.digest&&j.digest===orig.digest&&typeof orig.output==='string'&&hash(orig.output)===orig.digest);
}
function programProof(j,proofs){
  return j.hashes&&proofs.find(p=>p.version===hash(JSON.stringify(j.hashes))&&p.replayed&&
    typeof p.summary==='string'&&hash('\uFEFF'+p.summary)===j.hashes['summary.txt']);
}
function stale(s){
  try{require('./workflow.cjs').checkSummary(s);return false}catch{return true}
}
function view(r){
  const links=r.links.filter(x=>x.verified&&/^https:\/\/drive\.google\.com\/file\/d\/[\w-]+\/view/.test(x.url));
  const details=[r.reason,'原单 '+r.id,'授权 '+JSON.stringify(r.access),'输入版本 '+r.version,
    ...(r.decisions||[]).map(d=>'调度依据 '+JSON.stringify(d)),
    ...Object.values(r.checks||{}).map(x=>'校验证据 '+JSON.stringify(x)),r.acceptance&&'Desk 核准 '+JSON.stringify(r.acceptance),
    ...r.events.map(e=>new Date(e.at).toISOString()+' '+e.note),...r.jobs.map(j=>JSON.stringify(j)),
    ...r.links.map(x=>x.name+' '+x.sha+' '+x.bytes+' B')].filter(Boolean).join('\n');
  const show=(title,body)=>({title,body,details});
  const sealed=!r.task||r.sealed?.products&&r.sealed.reports&&r.acceptance?.source&&
    r.acceptance.version===hash(JSON.stringify(r.sealed.products))&&
    r.jobs.some(j=>j.id===r.acceptance.id&&j.role==='accept'&&j.state==='returned'&&j.digest===r.acceptance.source)&&
    hash('\uFEFF'+r.summary)===r.sealed.products['summary.txt']&&
    links.length===Object.keys(r.sealed.products).length+Object.keys(r.sealed.reports).length&&
    new Set(links.map(l=>l.id)).size===links.length&&new Set(links.map(l=>l.name)).size===links.length&&
    links.every(l=>['reports','products'].includes(l.kind)&&l.sha&&r.sealed[l.kind][l.name]===l.sha);
  if(r.phase==='answered')return show('Desk',r.summary);
  if(r.phase==='decision')return show('任务需要你决策',r.ask||'请展开详情核对原单');
  if(r.phase==='stop')return show('该任务不建议继续','已保存进度，原因见详情');
  if(r.phase==='delivered'&&sealed&&r.verified===true&&links.length===r.links.length&&links.length===r.expected&&links.length>1&&links.some(x=>x.kind==='reports')){
    const count=links.filter(l=>l.kind==='reports').length;
    const usage=r.task?require('./workflow.cjs').usage(r.jobs):r.usage;
    return {...show('任务完成，已交付',(links.length-count)+' 份成果和 '+count+' 份验收报告已下载核对。\n'+usage),
      links,usage};
  }
  return show('任务进行中',r.label+' · '+r.done+' / '+r.total);
}

// An assignment is a proposal until a matching ticket exists. Never make a
// candidate appear to speak. Show text derived from the actual return only.
function groupFeed(r,state,board,details){
  if(state.group!==r.room)return;
  const rows=new Map(state.jobs.map(row=>[row.key,row]));
  const tickets=board.filter(x=>x.task===r.task&&x.group===r.room);
  const bound=tickets.map(t=>{
    // board() only exposes the ticket number. The full record supplies
    // the private job id, which sameReceipt must check against the journal.
    const j=r.jobs.find(j=>j.step===t.step&&j.seat===t.position&&(!j.number||j.number===t.number));
    const row=rows.get(String(t.number));
    const orig=details.find(v=>v?.number===t.number&&v.task===r.task&&v.group===r.room&&
      v.step===t.step&&v.position===t.position&&(!t.id||t.id===v.id));
    const matched=t.state==='returned'&&sameReceipt(j,orig);
    return {t,j,row,orig,matched};
  }).filter(x=>x.row).sort((a,b)=>a.t.number-b.t.number);
  const name=seat=>bound.find(x=>x.t.position===seat)?.row.title||state.members.find(x=>x.key===seat)?.title||seat;
  const proofs=Object.values(r.checks||{}).reverse();
  const labelsByKey=new Map();
  const first=bound[0],final=view(r);
  let hasGoal=false;
  for(const x of bound){
    const {t,j,row,orig,matched}=x;
    const action=j?.role,live=['reserved','waiting','running'].includes(t.state);
    const stage=labels[action]||'原单';
    const note=action==='plan'?'正在判断需要哪些协作':action==='accept'?'正在核对交付依据':
      action==='review'?'正在准备独立复核':action==='lead'?'正在设计方案':'正在处理任务';
    const user=j?.step==='main'&&action==='plan';
    let body='',hide=false;
    if(live)body='';
    else if(!matched)body=t.state==='blocked'&&!orig?.dispatched?'未发出。':'回件尚未核实，未采纳。';
    else if(action==='plan'){
      const d=r.decisions.find(d=>d.ticket===t.number&&d.source===j.digest);
      if(d?.invalid)body='这次分工无法执行，未派出。';
      else if(d?.plan?.action==='run'){
        const parts=d.plan.parts;
        body=['lead','work','review'].filter(k=>parts[k]).map(k=>{
          const p=parts[k],member=bound.find(y=>y.j?.tag?.startsWith('p'+r.decisions.indexOf(d)+'-')&&y.j?.seat===p.seat&&y.j.role===k);
          const reused=k==='work'&&r.reused?.['p'+r.decisions.indexOf(d)+'-work0'];
          const previous=reused&&bound.find(x=>x.j?.id===reused&&x.matched);
          const status=previous?'（复用 #'+previous.t.number+'）':member?.orig?.dispatched?'':member?.t.state==='blocked'?'（未发出）':r.phase==='running'?'（计划）':'（未新派）';
          return '@'+name(p.seat)+status+'　'+excerpt(p.ask,106);
        }).join('\n\n');
      }else if(d?.plan?.action==='answer')hide=true;
      else body=excerpt(d?.plan?.reply,140)||'未取得可执行的分工。';
    }else if(action==='lead'){
      body=excerpt(orig.output.replace(/^@work [^\n]*\n/,''),210)||'已交回设计，原文见详情。';
    }else if(action==='work'){
      const proof=programProof(j,proofs);
      if(proof){
        const text=proof.summary.split(/(?<=[。！？\n])/).filter(s=>!stale(s)).join('');
        body=(r.sealed&&r.sealed.work!==j.id?'已替换的版本\n':'')+
          (excerpt(text,186)||'程序输出已复跑，原文见交接。');
      }else body=r.jobs.some(v=>v.role==='work'&&v.attempt>j.attempt)?'程序已退回修订。':
        r.phase==='running'?'程序已交回，正在校验。':'已交回程序，未完成校验。';
    }else if(action==='review'){
      const audit=proofs.find(p=>p.audit?.review===j.id&&p.audit.version===p.version)?.audit;
      const diff=r.comparison?.review===j.id&&r.comparison.diff?.length;
      body=diff?'独立重算存在差异，未通过。':audit?(audit.pass?'':'复核未通过。')+
        (excerpt(audit.reason,192)||'检查依据见详情。'):'已交回复核程序，尚无同版核验结论。';
    }else if(action==='accept'){
      if(j.id===r.acceptance?.id&&r.acceptance.source===orig.digest){
        hide=true;
      }else{
        let decision;
        try{decision=require('./plan.cjs').json(orig.output)}catch{}
        body=decision?.action==='repair'?'退回修订。'+excerpt(decision.reason,148):
          decision?.action==='hold'?'暂停。'+excerpt(decision.reason,148):'未收到有效的验收决定。';
      }
    }
    // Keep the user line once, on its own original Desk ticket. No prompts,
    // private model traces, implementation source or partial Drive links.
    const origin=user&&!hide?r.goal:'';
    if(origin)hasGoal=true;
    Object.assign(row,{body,origin,said:'',full:'',actual:'',subtitle:stage,hiddenChat:hide,quotable:false,
      tag:live?'进行中':matched?'已提交':'待核实',enabled:false,thinking:live,busy:live,doing:live?note:'',
      since:live?orig?.started||t.at||0:0});
    labelsByKey.set(row.key,stage);
    const m=state.members.find(y=>y.key===t.position);
    if(live&&m)m.doing=note.replace(/^正在/,'');
  }
  const task=first&&state.tasks.find(x=>x.key===first.row.key);
  if(task){
    const title=excerpt(r.goal.replace(/^Desk\s*[，,：:]\s*请?/i,''),32);
    Object.assign(task,{title,route:final.links?'已核对 '+final.links.length+' 份文件':r.label,
      tag:final.links?'已交付':final.title,busy:r.phase==='running',origin:'Desk',subtitle:'',
      mood:final.links?'ok':r.phase==='running'?'busy':'wait'});
    // The general conversation parser does not understand file plans. Do
    // not leave its synthetic "no conclusion" or stale pending events.
    const events=bound.map(({t,row,matched})=>({key:row.key,origin:task.key,provider:row.provider,title:row.title,
      route:labelsByKey.get(row.key),tag:row.tag,stamp:row.stamp,busy:row.busy,enabled:false,
      mood:row.busy?'busy':matched?'ok':'wait'}));
    state.events=[...events,...state.events.filter(e=>e.origin!==task.key)];
  }
  const top=bound.at(-1)?.row,desk=bound.find(x=>x.t.position==='triage')?.row;
  const at=top?state.jobs.indexOf(top):0;
  const summary=card(r,final);
  if(hasGoal)summary.origin='';
  if(desk)summary.provider=desk.provider;
  const atTime=r.events.at(-1)?.at;
  if(r.phase!=='running'&&Number.isSafeInteger(atTime))
    summary.stamp=new Date(atTime).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
  state.jobs.splice(at,0,summary);
}
function card(r,v=view(r)){
  const body=v.links?v.body.split('\n')[0]:v.body;
  return {key:'desk-'+r.id,local:true,title:'Desk',handoff:true,body:v.title+'\n'+body,origin:r.goal,full:''};
}
function ticketReport(r,orig){
  if(!orig||orig.group!==r.room||orig.task!==r.task)return;
  const j=r.jobs.find(x=>x.step===orig.step&&x.seat===orig.position&&(!x.original||x.original===orig.id));
  if(!j)return;
  const verified=sameReceipt(j,orig);
  const decision=r.decisions.find(x=>x.ticket===orig.number&&x.source===j.digest);
  const proofs=Object.values(r.checks||{}).reverse();
  const proof=programProof(j,proofs);
  const audit=proofs.find(x=>x.audit?.review===j.id&&x.audit.version===x.version)?.audit;
  const plan=decision?.plan;
  const fields=plan?.parts?Object.values(plan.parts).map(x=>x.seat+' · '+labels[x.role]+'\n'+x.ask):[];
  const body=!verified?(['reserved','waiting','running'].includes(orig.state)?'正在处理。':'回件待核实，未采纳。'):
    j.role==='plan'?decision?.invalid||plan?.reply||fields.join('\n\n')||'分工尚待确认。':
    j.role==='work'?proof?.summary||'已交回程序，尚无可用的复跑结论。':
    j.role==='review'?r.comparison?.review===j.id&&r.comparison.diff?.length?'独立重算存在差异，未通过。':
      audit?.reason||'已交回复核程序，尚无对应的核验结果。':
    j.role==='lead'?orig.output:r.acceptance?.id===j.id?r.acceptance.reason:'此回件未作为最终核准。';
  const v=require('../desktop-reports.cjs').document('#'+orig.number+' · '+labels[j.role],body,
    [orig.target,orig.provider?.model||'UNKNOWN',orig.provider?.effort||'UNKNOWN',orig.state].join(' · '));
  const add=(title,origin,s)=>v.technical.push({key:'record',title,origin,body:s,subtitle:s});
  if(decision)add('调度依据','Dispatch',JSON.stringify(decision,null,2));
  if(verified)add('成员原始回件','Original return',orig.output);
  add('原单记录','Ticket',JSON.stringify(j,null,2));
  return v;
}
function handoff(r){
  const v=view(r);
  const report=require('../desktop-reports.cjs').document(v.title,v.body,r.id);
  const section=(title,origin,body,key='section')=>({key,title,origin,body,subtitle:body});
  if(v.links){
    if(stale(r.summary))report.fields.push(section('原件说明','Original text',
      '原文在归档前生成。文件已经下载核对，文中的待归档状态已过时。','fact'));
    report.fields.push(section('业务结论原文','Original summary',r.summary));
    for(const x of v.links)report.fields.push(section((x.kind==='reports'?'验收报告 · ':'成果 · ')+x.name,x.name,x.url));
    report.body=[v.title,v.body,r.summary,...v.links.map(x=>x.name+'\n'+x.url)].join('\n\n');
  }
  report.technical.push(section('调度与核验记录','Dispatch and verification',v.details,'record'));
  return report;
}
module.exports={view,groupFeed,handoff,card,ticketReport};
