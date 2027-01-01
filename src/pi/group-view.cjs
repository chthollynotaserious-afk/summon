'use strict';
// Only redact display copies. The controller checks digests against the original.
const hide=value=>String(value??'').replace(/(?:[a-z]:[\\/]|\\\\|\/(?:home|Users|root|mnt|tmp)\/|~\/)[^\s'"\x60]*/gi,'[…]');

function sourceStatus(g){
  const notes=(g.sourceCalls||[]).filter(x=>x.version===g.version).map(x=>'#'+x.number+' '+x.seat+' · '+hide(x.info));
  if(g.meta?.sourceNote)notes.push(g.meta.sourceNote);
  if(g.meta?.material&&!notes.length)notes.push(require('./gather.cjs').unseen('尚无材料送达回执 / No delivery receipt'));
  return notes.join('\n');
}
function bubble(g,en=false){
  const label=(cn,eng)=>en?eng:cn??eng;
  const phase={plan:'组队',exception:'核对阻塞',work:'施工',review:'独立盲审',accept:'等待 Desk 验收',paused:'已暂停',published:'交付就绪',blocked:'阻塞',archived:'已归档'};
  const state={ready:'可领',running:'进行中',waiting:'等待依赖',done:'已交付',blocked:'阻塞'};
  const cmd='/group '+g.id+' ';
  const rows=(g.items||[]).map(x=>[x.id,(x.by||x.lease?.seat||x.seat)===x.id?'':x.by||x.lease?.seat||x.seat||label('共享','pool'),label(state[x.status],x.status),x.after?.length?'← '+x.after.join(','):'',hide(x.reason)].filter(Boolean).join(' · '));
  const full=[(g.result?'Result':'Group')+' '+g.id+' v'+g.version+' · '+label(phase[g.paused?'paused':g.phase],g.paused?'paused':g.phase)+' · '+g.spent+'/'+g.budget,
    g.meta?.patch?require('./workspace-group.cjs').summary(g):'',
    sourceStatus(g),
    g.meta?.native?label('原生权限 ','Native scope ')+g.meta.native.mode+' · '+(g.meta.native.revoked?label('已撤销','revoked'):cmd+'revoke'):'',
    ...(g.nativeCalls||[]).map(x=>'#'+x.number+' '+x.seat+' · '+hide(x.info)),
    g.reason?'⚠ '+hide(g.reason):'',
    hide(g.result?require('./gather.cjs').qualify(g.approval?.note,sourceStatus(g)?'仅文本交付 / Text only':''):g.meta?.summary),...rows,
    ...(g.items||[]).flatMap(i=>[
      i.handoff&&i.id+' · '+label('接手','Handoff')+' #'+i.handoff.number+' '+i.handoff.from+' → '+(i.takeover?i.fallback.join('/'):i.seat),
      i.receipt&&i.id+' · '+label('本机回执','Host receipt')+' '+hide(JSON.stringify(i.receipt))
    ]),
    g.messages?.some(m=>!m.stale&&!m.delivered.length)&&label('有消息待投递','Messages pending'),
    g.result?label('文本交付 · 未运行功能测试','Text delivery · functional tests not run')+' · '+(g.result.digest||'').slice(0,12):'',
    g.uncertain?cmd+'status · '+cmd+'close':g.result?cmd+'change '+(g.items?.[0]?.id||'ITEM')+' '+label('新要求','revision')+' · '+cmd+'close':cmd+(g.paused||g.phase==='blocked'?'resume':'pause')+' · '+cmd+'status'].filter(Boolean).join('\n');
  return {key:'group-'+g.id,local:true,title:'Desk',body:[...full].length>260?[...full].slice(0,259).join('')+'…':full,full,handoff:!!g.result};
}
// A project delivery is stored as exact edits; show it as a difference.
function patchText(text){
  try{return JSON.parse(text).map(e=>e.path+(e.old!=null?'\n− '+e.old:'')+(e.new!=null?'\n+ '+e.new:'')).join('\n\n')}catch{return text}
}
function report(g){
  if(!g.result)return null;
  const scope=sourceStatus(g),present=body=>hide(require('./gather.cjs').qualify(body,scope?'未验证实现 / Implementation unverified':''));
  const rows=(g.items||[]).map(x=>({number:x.number,name:x.by,label:x.id,tools:(x.proof?.run?x.proof.run+' · ':x.proof?'语法检查 exit '+x.proof.exit+' · ':'只读文本 · ')+'SHA256 '+x.digest,delivery:present(g.meta.patch?patchText(x.text):x.text),extra:hide(x.ask)+'\n'+present(g.meta.patch?patchText(x.text):x.text)}));
  if(g.review)rows.push({number:g.review.number,name:g.reviewer,label:'盲审',tools:g.review.digest,extra:present(g.review.note)});
  return {title:'Result · '+g.id,source:'v'+g.version,at:new Date(g.result.at).toISOString(),period:'Group',headline:hide(g.goal),
    metrics:[['交付',g.items.length],['调用',g.spent],['Desk',g.attempts?.triage??0],['离线测试',g.meta.patch?.runs.at(-1)?.commands?.some(c=>c.id.endsWith(':test')&&c.code===0)?'已执行':'未运行']],
    parts:[['交付',g.items.length,'#624abb'],['盲审',1,'#168679']],chart:'本版交付与复核',alerts:scope?[{text:scope,number:g.approval?.number}]:[],
    next:g.meta.patch?'在讨论串里查看修改、执行结果与撤销选项。':'请进入讨论串继续。未执行编译与功能测试。',
    schedule:'SHA256 '+g.snapshot,by:'本机 Group',rows,conclusion:g.approval&&{number:g.approval.number,text:present(g.approval.note)}};
}
module.exports={bubble,report};

