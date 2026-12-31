'use strict';
// Host checks shared by interactive teams, overnight panels and batch items.
// A counted return is a transport receipt, not an accepted product.
const {hash}=require('../store.cjs');
const bad='任务需要你决策',stop='该任务不建议继续',ok='任务完成，已交付';
const unique=a=>[...new Set(a)];
function pair(expected,jobs){
 const byNumber=new Map(),ids=new Set(),slots=new Set(),seen=new Set(),issues=[],pairs=[];
 let returned=0,unknown=0,spent=0;
 for(const j of jobs){
  if(!j||!Number.isSafeInteger(j.number)||!j.id||byNumber.has(j.number)||ids.has(j.id)){
   issues.push('原单重复或丢失');continue;
  }
  ids.add(j.id);byNumber.set(j.number,j);
 }
 for(const e of expected){
  const j=byNumber.get(e.number),name='#'+e.number;
  if(seen.has(e.number)){issues.push(name+' 重复登记');continue}
  seen.add(e.number);
  if(!j||['id','group','task','version','position','step','routeHash','watch','watchItem'].some(k=>e[k]!=null&&e[k]!==j[k])){
   issues.push(name+' 工单、版本或绑定不符');continue;
  }
  const key=JSON.stringify([j.group,j.task,j.version,j.step,j.attempt]);
  if(slots.has(key)){issues.push(name+' 重复步骤');continue}
  slots.add(key);
  if(j.dispatched)spent++;
  const item={number:j.number,seat:j.position,state:j.state,version:j.version,step:j.step};
  if(j.state==='returned'){
   if(!j.dispatched||j.stopRequested||!j.output?.trim()||hash(j.output)!==j.digest||e.digest&&j.digest!==e.digest||
      e.closed&&!j.closed||e.until&&(!j.finished||j.finished>e.until)){
    issues.push(name+' 回执未核实');continue;
   }
   item.digest=j.digest;returned++;
  }else if(!['failed','blocked'].includes(j.state)||j.stopRequested||!e.recovered){
   if(j.state==='unknown')unknown++;
   issues.push(name+(j.state==='unknown'?' 状态未知，核对原单，未重发':' 未交回有效回执'));
  }else item.recovered=true;
  pairs.push(item);
 }
 for(const n of byNumber.keys())if(!seen.has(n))issues.push('#'+n+' 未登记');
 return {expected:expected.length,spent,returned,unknown,pairs,issues:unique(issues)};
}
// Identity includes the run, revision and item. A second copy of a report
// cannot satisfy another item, even if both bodies are byte-identical.
function products(expected,actual){
 const key=x=>JSON.stringify([x.run,x.revision,x.id,x.kind]),todo=new Map(),issues=[],matched=[];
 for(const x of expected){
  if(todo.has(key(x)))issues.push('重复要求 '+x.id);
  todo.set(key(x),x);
 }
 for(const a of actual){
  const ref=todo.get(key(a));
  if(!ref||!ref.sha256||ref.sha256!==a.sha256){issues.push('交付物缺失、重复或版本不符 '+a.id);continue}
  todo.delete(key(a));matched.push(a);
 }
 return {expected:expected.length,matched:matched.length,missing:[...todo.values()].map(x=>x.id),issues};
}
function accept({ledger,items,issues=[],cancelled=false,decision=false}){
 const open=unique([...issues,...ledger.issues,...(items?.issues||[]),...(items?.missing||[]).map(id=>'缺交付物 '+id),
  ...(!ledger.expected||!ledger.returned?['缺有效回件']:[]),...(decision?['待用户决定']:[])]);
 return {verdict:cancelled?stop:open.length?bad:ok,issues:open};
}
// Resolve the actual named path (or an unambiguous filename) and each
// numbered anchor against the disclosed lines, never against the whole tree.
function citations(text,files){
 const refs=new Set(),invalid=new Set(),ambiguous=new Set();
 const rx=/(?:^|[^\w./\\-])((?:\.{0,2}[\\/])?(?:[\w.-]+[\\/])*[\w.-]+\.[a-z0-9]{1,12})[\x60* ]*(?:[:：#]|第)\s*L?(\d+)(?:\s*[-–—~至]\s*L?(\d+))?/gi;
 for(const m of text.matchAll(rx)){
  const name=m[1].replaceAll('\\','/').replace(/^\.\//,''),n=Number(m[2]),end=Number(m[3]||m[2]);
  const paths=[...files.keys()].filter(p=>name===p||!name.includes('/')&&p.endsWith('/'+name));
  if(paths.length>1){ambiguous.add(name);continue}
  const file=paths[0],lines=files.get(file);
  let valid=!!lines&&Number.isSafeInteger(n)&&Number.isSafeInteger(end)&&n>0&&end>=n&&
    end-n<lines.size&&lines.has(n)&&lines.has(end);
  // Two visible anchors do not establish a contiguous range.
  if(valid)for(let k=n+1;k<end;k++)if(!lines.has(k)){valid=false;break}
  if(!valid){invalid.add(name+':'+n+(end!==n?'-'+end:''));continue}
  refs.add(file+':'+n);
  if(end!==n)refs.add(file+':'+end);
 }
 return {references:[...refs],invalid:[...invalid,...ambiguous]};
}
function filesInto(map,rows,indexed=true){
 for(const [path,body] of rows){
  if(!body)continue;
  if(!map.has(path))map.set(path,new Set());
  const lines=map.get(path);
  for(const [i,s] of body.split('\n').entries()){
   const n=indexed?Number(/^(\d+) /.exec(s)?.[1]):i+1;
   if(Number.isSafeInteger(n)&&n>0)lines.add(n);
  }
 }
 return map;
}
function claimedExecution(s){
 const t=String(s).replace(/(?:未|不曾|没有|尚未|不得|严禁|不要|不能|不可|禁止|不应)(?:声称|宣称|说|确认)?(?:已|实际)?(?:运行|实测|执行|通过|验证|跑通|测试|部署|写入|修改|安装)/g,'');
 return /(?:我(?:们)?|本次|本轮|刚刚|确实)?已(?:经)?(?:成功)?(?:实际)?(?:运行(?:了)?(?:测试|命令)|执行(?:了)?(?:测试|命令)|实测(?:通过)?|跑通测试|提交代码|部署(?:到|了)|修改(?:了)?(?:源码|文件)|写回(?:源码|文件))|(?:本次|本轮|刚才|刚刚|实际)(?:测试|实测|验收)(?:全部)?(?:通过|成功)|\b(?:I|we) (?:ran (?:the )?tests|deployed|edited the files)\b/i.test(t);
}
function approvalLabel(entry,link){
 const verdict=entry.verdict;
 if(verdict!==ok||!entry.archiveRef)return verdict;
 if(!link?.startsWith('Drive 已核验'))return link?.includes('正在')?'成稿已保存，正在核对归档':bad;
 return verdict;
}
function summary(v){
 if(!v)return '';
 const parts=['已配对 '+v.pairs.length+' 份成员回件'];
 if(v.ledger)parts.push('全单回件 '+v.ledger.returned+'/'+v.ledger.expected);
 if(v.ledger?.unknown)parts.push('未知 '+v.ledger.unknown);
 if(v.references?.length)parts.push('原文行号命中 '+v.references.length+' 处');
 if(v.checked)parts.push('已核对 '+v.checked+' 项');
 if(v.replaced)parts.push('补交替代 '+v.replaced+' 份');
 return parts.join(' · ');
}

function details(c,ids){
 const jobs=[];
 for(let i=0;i<ids.length;i+=24)jobs.push(...c.jobDetails(ids.slice(i,i+24)));
 return jobs;
}
function ticket(j){
 const {id,number,group,task,version,position,step,routeHash}=j;
 return {id,number,group,task,version,position,step,routeHash};
}
// Link a declaration to the uses cited by that same reader, in that same
// file. Only line addresses leave the local check. Ignore ambiguous names
// and unsupported syntax, and never infer that a filter applies globally.
function ruleLinks(rows,refs){
 const known=new Set(refs),symbols=new Map(),pairs=[];
 for(const [file,excerpt] of rows){
  if(!/\.[cm]?[jt]sx?$/i.test(file))continue;
  const bucket=id=>{
   const key=file+':'+id;
   if(!symbols.has(key))symbols.set(key,{defs:new Set(),uses:new Set()});
   return symbols.get(key);
  };
  for(const row of excerpt.split('\n')){
   const match=/^(\d+) (.*)$/.exec(row);
   if(!match)continue;
   const location=file+':'+match[1],line=match[2].trim();
   if(!line||/^(?:\/\/|\/\*|\*|['"\x60])/.test(line))continue;
   const def=/^(?:export\s+)?const\s+([A-Za-z_$][\w$]{1,60})\s*=\s*(?:\/(?![*/])|new\s+(?:Set|RegExp)\s*\(|\[)/.exec(line);
   if(def)bucket(def[1]).defs.add(location);
   if(!known.has(location))continue;
   for(const m of line.matchAll(/(?:^|[^\w$.'"\x60])([A-Za-z_$][\w$]{1,60})\s*\.\s*(?:test|exec|has|includes)\s*\(/g)){
    bucket(m[1]).uses.add(location);
   }
  }
 }
 for(const {defs,uses} of symbols.values()){
  const [d]=defs;
  if(defs.size!==1||!known.has(d))continue;
  const hits=[...uses].filter(u=>u!==d);
  if(hits.length)pairs.push({定义:d,使用:hits.slice(0,4)});
 }
 return pairs.slice(0,8);
}
function ruleIssues(text,files){
 const links=files.anchors.flatMap(a=>a.规则范围||[]);
 if(!links.length)return [];
 const issues=[];
 for(const phrase of text.split(/[。！？；;\n]/)){
  // A description of a declaration alone is fine. Strong statements
  // about actual behaviour need the accompanying use, in the same claim.
  if(!/(?:仅|只)(?:能|会|可|允许|接受|接收|收|限|保留|匹配|通过|过滤|支持)|所有.{0,18}(?:均|都|一律)|一律|统一(?:要求|拒绝|允许)|\b(?:only (?:allows?|accepts?|supports?)|always (?:rejects?|requires?))\b/i.test(phrase)||
     /尚未核实|未能确认|无法确认|仅(?:为|作)?(?:声明|定义)|仅能说明|不能据此|尚不确定/.test(phrase))continue;
  const refs=new Set(citations(phrase,files.map).references);
  for(const pair of links){
   if(!refs.has(pair.定义)||pair.使用.some(x=>refs.has(x)))continue;
   const uses=unique(links.filter(l=>l.定义===pair.定义).flatMap(l=>l.使用));
   if(!uses.some(x=>refs.has(x)))issues.push('引用缺使用行 '+pair.定义+'，核对 '+uses.slice(0,3).join('、')+'，写明适用对象与限制');
  }
 }
 return unique(issues);
}
function material(c,config,p){
 const map=new Map(),issues=[],anchors=[],policy=require('./desk-policy.cjs');
 for(const x of p.got){
  if(x.replaced||x.superseded)continue;
  const j=c.job(x.number),m=j.sourceScope;
  if(m?.indexDigest){
   try{
    const rows=require('./workspace-group.cjs').boundFiles(m,p.root.task,x.seat,j.routeHash,config.projectRoot);
    const lines=filesInto(new Map(),rows),visible=[...rows];
    filesInto(map,rows);
    if(m.supplement){
     const d=m.supplement;
     const old=p.got.find(y=>y.number===d.number&&y.seat===x.seat);
     const first=require('./desk-supplement.cjs').prior(c,m,j.task,x.seat,j.routeHash,config.projectRoot,d.number);
     if(!old||old.replaced!==x.number)issues.push('#'+j.number+' 没有有效的补交关系');
     const open=require('./desk-supplement.cjs').unresolved(j.output,d.groups,lines,citations);
     if(open.length)issues.push('#'+j.number+' 缺新增原行依据 '+open.join('、'));
     // Original line locations remain usable. Superseded judgements do not.
     filesInto(lines,first.rows);filesInto(map,first.rows);visible.push(...first.rows);
    }
    const hit=citations(j.output,lines),links=ruleLinks(visible,hit.references);
    anchors.push({单号:j.number,...(links.length?{规则范围:links}:{}),原行命中:hit.references.slice(0,20),未匹配:hit.invalid.slice(0,6),
      状态:policy.success(j.output)?'文本回件，主张仍需判断':'有缺口，不作完成依据'});
   }catch{issues.push('#'+j.number+' 授权或材料已变化')}
  }else if(p.source?.material?.indexDigest)issues.push('#'+j.number+' 缺检索回执');
 }
 return {map,issues,anchors};
}
function panel(c,config,p,reply,rows){
 const policy=require('./desk-policy.cjs');
 const jobs=details(c,rows.map(x=>x.number));
 const index=p.ticketIndex||jobs.map(ticket),issues=[];
 const expected=index.map(e=>{
  const repairs=new Set([e.number]);
  for(const next of index)if(next.number>e.number&&repairs.has(next.repairs)&&
     (next.position===e.position||p.backups?.[e.position]===next.position))repairs.add(next.number);
  const later=p.until&&jobs.some(j=>j.number>e.number&&j.state==='returned'&&!j.stopRequested&&j.finished<=p.until&&
    (e.position==='triage'?j.position==='triage':repairs.has(j.number)&&p.got.some(a=>a.number===j.number&&!a.blocked&&!a.issue)));
  return {...e,group:p.group,task:p.root.task,version:p.root.version??e.version,until:p.until,
   closed:e.position!=='triage',recovered:!!later};
 });
 const ledger=pair(expected,jobs),pairs=[];
 const final=jobs.find(j=>j.number===p.conclusion&&j.position==='triage');
 if(!final||final.state!=='returned')issues.push('缺 Desk 终稿');
 const effective=new Set(),sessions=new Set();
 for(const j of jobs.filter(x=>x.position!=='triage'&&x.state==='returned')){
  const x=p.got.find(a=>a.number===j.number);
  if(!x||x.seat!==j.position||!ledger.pairs.some(a=>a.number===j.number)){
   issues.push('#'+j.number+' 回件索引不符');continue;
  }
  pairs.push({number:x.number,digest:j.digest,replaced:x.replaced,superseded:x.superseded,source:j.sourceScope?.indexDigest});
  if(x.replaced||x.superseded){
   if(!p.got.some(a=>a.number>x.number&&(!x.replaced||a.number===x.replaced)&&
      (a.slot||a.seat)===(x.slot||x.seat)&&!a.blocked&&!a.issue&&!a.replaced&&!a.superseded))issues.push('#'+x.number+' 无有效补交');
   continue;
  }
  if(x.issue||x.blocked||(!p.until&&!policy.success(j.output)))issues.push('#'+j.number+' 未交回有效结论');
  if(x.digest)try{require('./desk-memory.cjs').read(c,p,x)}catch{issues.push('#'+j.number+' 回件已变化')}
  effective.add(x.slot||x.seat);
  if(j.sessionKey)sessions.add(j.sessionKey);
 }
 if(!effective.size||pairs.length!==p.got.length)issues.push('工单和回件未配对');
 if(p.fixed)for(const a of p.fixed.parts)if(!effective.has(a.seat))issues.push(a.seat+' 缺少交付');
 if(/独立盲审|独立复核|交叉审查|独立核对/.test(p.goal)&&final?.sessionKey&&sessions.has(final.sessionKey)&&sessions.size===1)
   issues.push('未取得独立复核回件');
 const fileCheck=p.source?.material?.indexDigest||pairs.some(a=>a.source);
 const files=fileCheck?material(c,config,p):null;
 const anchors=files?citations(reply,files.map):{references:[],invalid:[]};
 if(files){
  issues.push(...files.issues,...ruleIssues(reply,files));
  if(/行号|位置|证据/.test(p.goal)&&!anchors.references.length)issues.push('缺可复查的原文件行号');
  if(anchors.invalid.length)issues.push('引用未匹配 '+anchors.invalid.slice(0,4).join('、'));
 }
 if((p.until||fileCheck||p.source?.textOnly)&&claimedExecution(reply))issues.push('只读任务不能声称已经执行');
 const result=accept({ledger,issues});
 return {...result,pairs,ledger,references:anchors.references.slice(0,64),sha256:hash(reply),
  replaced:pairs.filter(x=>x.replaced||x.superseded).length,checked:p.basis?.split('\n').length,
  actual:files?.map.size,allowed:p.source?.material?.paths?.length};
}
module.exports={ruleLinks,ruleIssues,material,details,ticket,panel,ok,bad,stop,pair,products,accept,citations,filesInto,claimedExecution,summary,approvalLabel};
