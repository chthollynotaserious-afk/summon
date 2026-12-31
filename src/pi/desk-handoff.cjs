'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {hash,root,check}=require('../store.cjs');
const {summaryDecision}=require('./commands.cjs');
const night=require('./night-progress.cjs');
const base=process.env.NODE_TEST_CONTEXT?path.join(root,'handoffs'):path.join(os.homedir(),'.summon','desk-handoffs');
const name=j=>j.position==='triage'?'Desk · '+j.model:({ds:'DS',kimi:'Kimi',agy:'Gemini',codex:'Codex',claude:'Claude'}[j.target]||j.position);
const states={returned:'已交回',failed:'失败',cancelled:'已取消',blocked:'未发出',running:'进行中',waiting:'等待中',unknown:'未收到回件',reserved:'已排队',stale:'已过期'};
const at=t=>new Date(t).toLocaleString('zh-CN',{hour12:false});
const clean=value=>String(value||'').replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,'[已隐藏]')
  .split(/\r?\n/).map(line=>/(?:bearer\s+|password|passwd|secret|authorization|api[_ -]?key|cookie|access[_-]?token|token\s*["']?\s*[:=]|private[_ -]?key|密钥|口令|密码|令牌|私钥|凭据|sk-[\w-]{8}|gh[pousr]_|github_pat_|AKIA[A-Z0-9]{12}|https?:\/\/\S+[@?]|[A-Za-z0-9_/-]{48,})/i.test(line)?'[已隐藏敏感行]':line)
  .join('\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'')
  .replace(/已验证|通过(?:测试|验收)?|测试成功|已实测/gu,'[仅为陈述，未实测]');
const plain=s=>clean(s).replace(/[#＃]\d+/g,'').replace(/[\s]+/g,' ').replace(/[<>*_\[\]\x60|]/g,'').trim();
const cut=(s,n)=>s.length>n?s.slice(0,n-1).toWellFormed()+'…':s;
const literal=s=>clean(s).split('\n').map(x=>'    '+x).join('\n');
function balances(c){
  const s=c.status();
  return [['Go（Kimi、DS）',s.goQuota],['Claude',s.claudeQuota],['Codex',s.codexQuota],['Gemini',s.agyQuota]]
    .map(([who,v])=>who+' '+(v?.fresh&&v.windows.length?v.windows.map(w=>
      (w.id.endsWith('5h')?'五小时':w.id==='weekly'?'周':w.id==='monthly'?'月':w.id)+' '+(Number.isFinite(w.remaining)?+(w.remaining*100).toFixed(2)+'%':'未知')).join(' / '):'未知')).join(' · ');
}
function stop(c,p,reason){
  return {time:Date.now(),reason:reason||(p.closing?'提前收尾':p.stalled>=2?'连续两轮没有新进展，已收尾':p.missing.some(x=>x.includes('收尾线'))?'达到额度收尾线，已汇总现有材料':'已交回只读结论'),balances:[balances(c),...new Set(c.positions().map(x=>c.feeLabel?.(x.route)).filter(Boolean))].join(' · '),
    tickets:c.board().jobs.filter(j=>j.group===p.group&&j.task===p.root.task).map(j=>j.number).reverse()};
}
function render(c,p,requirements){
  const end=p.ending;
  const jobs=end.tickets.map(n=>c.job(n));
  check(jobs.every(j=>j.task===p.root.task&&(j.group||'default')===p.group),'交接单号不匹配');
  const members=jobs.filter(j=>j.position!=='triage'&&j.state==='returned'&&j.output);
  const final=jobs.find(j=>j.number===p.conclusion&&j.position==='triage'&&j.state==='returned');
  const reply=final?summaryDecision(final.output).reply:'';
  const lines=reply.split('\n').map(s=>s.trim()).filter(Boolean);
  const remarks=lines.filter(x=>!/^R\d+\s|^(?:建议|待决定|未核实)[：:]/.test(x));
  const advice=lines.filter(x=>/^建议[：:]/.test(x)).map(x=>plain(x.slice(3)));
  const choices=lines.filter(x=>/^待决定[：:]/.test(x)).map(x=>plain(x.slice(4)));
  const gaps=lines.filter(x=>/^未核实[：:]/.test(x)).map(x=>plain(x.slice(4)));
  const items=requirements(p.goal).map((req,i)=>{
    const row=(p.basis?p.basis.split('\n'):lines).find(x=>x.startsWith('R'+(i+1)+' '))||'';
    const evidence=members.filter(j=>new RegExp('#'+j.number+'(?!\\d)').test(row));
    const claim=plain(row.replace(/^R\d+\s+(?:(?:完成|部分完成|未完成|没做到)\s+)?/,''));
    const external=evidence.some(j=>/https?:\/\/[^\s]+/i.test(clean(j.output)));
    const issue=night.active(p)&&night.assess(p,row,req);
    const missing=issue||!final||!claim||/无法|缺少|未能|不足|待核|未核|未完成|部分完成|没做到/.test(row);
    const needsTest=/实测|跑测试|部署|验收|执行测试|运行测试|写文件|安装/.test(req);
    const status=!row||!claim||/未完成|没做到|无法完成/.test(row)||/缺少关联回件/.test(row)||!evidence.length&&missing?'没做到':needsTest||missing||!evidence.length?'部分完成':'完成';
    const why=issue&&claim?issue:claim||(members.length?'回件尚未形成逐项结论':'没有可用的逐项结论');
    const grade=!evidence.length?'证据不足':external?'有来源可查':'成员的判断';
    return {req:plain(req),status,why:why+(needsTest?'，本单未执行测试或操作':''),grade,evidence};
  });
  const conclusion=reply?cut(plain(remarks.join(' ')||items.map(x=>x.why).join('；')).replace(/^结论[：: ]*/,''),260)||'没有结论':'没有结论';
  const title=night.active(p)&&end.blocked?'未完成 · '+cut(plain(end.reason).replace(/^未完成 · /,'')+(reply?' · '+conclusion:' · 没有结论'),260):conclusion;
  const warnings=[...jobs.filter(j=>j.position!=='triage'&&j.state!=='returned').map(j=>name(j)+' · '+(states[j.state]||'未交回')),...items.filter(x=>x.status!=='完成'||x.grade==='证据不足').map(x=>x.req+' · '+x.why),
    ...gaps,...new Set([...p.missing,...p.failed,...(p.queue||[]).map(x=>x.seat+' 尚未开始')].map(plain))];
  const todo=advice.length?advice:items.filter(x=>x.status!=='完成').map(x=>'先看「'+x.req+'」现有证据和缺口');
  const out=['# 结论','',title,'','## 怎么停的','',plain(end.reason)+' · '+at(end.time),'',end.balances,'',
    '## 我的每条要求','',...items.map(x=>'- '+x.status+' · '+cut(x.req,90)+' — '+cut(x.why,100)+'（'+x.grade+'）'),'',
    '## 下次接手','',...(todo.length?todo:['查看下方回件及其来源']).map((x,i)=>(i+1)+'. '+cut(x,120)),'',
    '## 需要我决定的','',...(choices.length?choices:[p.stopReason?'是否继续这项任务':'暂无明确决策项']),'',
    '## 没做到和没核实的','','- 只读分析，未运行测试，未独立验收。来源和成员判断仍需核对。',
    ...warnings.map(x=>'- '+cut(x,120)),'','---','','## 详情','','### 结论与依据','',
    final?'Desk · '+final.model+' 汇总 #'+final.number:'没有结论。已交回 '+members.length+' 份成员材料。','',
    ...items.map((x,i)=>'- R'+(i+1)+' '+x.req+' · '+(x.evidence.map(j=>'#'+j.number+' '+name(j)).join('、')||'无关联回件')),
    ...(p.verification?['','### 交付核对','',require('./desk-quality.cjs').summary(p.verification),
      ...p.verification.issues.map(s=>'- '+plain(s)),...p.verification.pairs.map(a=>'- #'+a.number+
       (a.replaced||a.superseded?' 已由补交替代':'')+' · SHA-256 '+a.digest),'']:[]),
    '','### 进度小结','',literal([p.memo?.进度,p.memo?.上轮判断,p.memo?.本轮问题,...(p.memo?.待核对||[])].filter(Boolean).join('\n')||'未形成小结'),'',
    '### 调用与时间线',''];
  const sent=jobs.filter(j=>j.dispatched);
  out.push('账本已派发 '+sent.length+' 次，其中 Desk '+sent.filter(j=>j.position==='triage').length+' 次，成员 '+sent.filter(j=>j.position!=='triage').length+' 次。未发出 '+(jobs.length-sent.length)+' 次。','');
  for(const j of jobs)out.push('- #'+j.number+' '+name(j)+' '+(j.funds?j.funds.description+' · ':'')+(states[j.state]||'待核对')+' · '+at(j.started)+(j.finished?' → '+at(j.finished):''));
  if(p.events?.length){
    out.push('','### 值守记录','',p.fixed?'指定分工 · '+p.fixed.parts.map(x=>x.seat).join('、'):'Desk 按需分工','');
    for(const e of p.events)out.push('- '+at(e.time)+' · 第 '+e.round+' 轮 · '+plain(e.kind)+(e.seat?' · '+e.seat:'')+(e.number?' #'+e.number:''));
  }
  out.push('','### 原始回件','','以下为只读回件，敏感行和实测断言已遮蔽。','');
  for(const j of jobs.filter(j=>j.output&&j.state==='returned')){
    out.push('#### #'+j.number+' '+name(j),'',literal(j.output),'');
  }
  return {title,markdown:out.join('\n')};
}
function file(task,time){
  return path.join(base,new Date(time).toISOString().slice(0,10)+'-Desk-'+hash(task).slice(0,24)+'.md');
}
function publish(c,p,requirements,record){
  const existing=file(p.root.task,p.ending.time);
  if(p.ending.digest&&fs.existsSync(existing)){
    check(!fs.lstatSync(base).isSymbolicLink()&&fs.lstatSync(existing).isFile()&&hash(fs.readFileSync(existing))===p.ending.digest,'交接文件已变化');
    return {title:p.ending.title,time:p.ending.time};
  }
  const {title,markdown}=render(c,p,requirements),dest=file(p.root.task,p.ending.time);
  fs.mkdirSync(base,{recursive:true,mode:0o700});
  check(!fs.lstatSync(base).isSymbolicLink(),'交接目录不可用');
  const data=Buffer.from('\uFEFF'+markdown,'utf8');
  p.ending.digest=hash(data);p.ending.title=title;record();
  if(!fs.existsSync(dest)){
    const tmp=dest+'.'+require('node:crypto').randomUUID()+'.tmp';
    fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600,flush:true});
    try{fs.linkSync(tmp,dest)}finally{fs.unlinkSync(tmp)}
  }
  check(fs.lstatSync(dest).isFile()&&fs.readFileSync(dest).equals(data),'交接文件已存在且内容不同');
  return {title,time:p.ending.time};
}
function read(entry){
  const dest=entry.file||file(entry.task,entry.time);
  check((entry.file||!fs.lstatSync(base).isSymbolicLink())&&fs.lstatSync(dest).isFile(),'找不到交接文件');
  const bytes=fs.readFileSync(dest);
  if(entry.fileDigest)check(hash(bytes)===entry.fileDigest,'交接文件已变化，未打开');
  return bytes.toString('utf8').replace(/^\uFEFF/,'');
}
function open(entry,onError){
  const dest=file(entry.task,entry.time);
  check(!fs.lstatSync(base).isSymbolicLink()&&fs.lstatSync(dest).isFile(),'找不到交接文件');
  if(entry.fileDigest)check(hash(fs.readFileSync(dest))===entry.fileDigest,'交接文件已变化，未打开');
  const child=require('node:child_process').spawn(path.join(process.env.SystemRoot,'System32','notepad.exe'),[dest],{shell:false,stdio:'ignore',detached:true});
  child.once('error',()=>onError(dest));child.unref();
}
module.exports={file,stop,render,publish,open,read};
