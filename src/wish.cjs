'use strict';

// Read-only CLI adaptation of the shared, WORK and receipt clauses of 0.5.
const work = [
  '只做本单，不派单、不写入、不合并。按原话逐项核对，保留否定、例外、变更和未核实项。注明假设。授权不明或越界不执行，结果不明查原单不重发。叫停或熔断即停并留进度。',
  '正文只回短 JSON {"s":"OK|PARTIAL|FAIL|BLOCKED","result":"一句结论或所需产物","basis":"每项一条短证据及缺口"}。不复述任务、过程或整段日志。标明出处与缺口，旧版、撤销、失效或冲突未解的证据不作验收依据。状态评本单，正确判出待授权也可算复核 OK。必验未跑为 PARTIAL，外部阻塞为 BLOCKED。非 OK 另加 handover 字符串，简述已做、保留范围、阻塞和续接点。不伪造实测。',
].join('\n');
const header = '请在答复首行单独写 @work {"model":"自身模型名","effort":"自身思考档位"}，仅填自己能确认的实际值，未知填 UNKNOWN，不猜测。下一行起写正文。';
function prompt(q) {
  const note=q.children?['可向 Lead 请求受限子任务，给出 step、目标与最小问题。由 Lead 审核并通过 Summon 发出，禁止自行调用其他工具。可选范围 '+JSON.stringify(q.children)]:[];
  return [header, ...(q.mode==='engineering' ? [work] : []),...note,q.prompt].join('\n');
}
function receipt(text) {
  const match = text.match(/^@work[ \t]*(\{[^\r\n]*\})[ \t]*(?:\r?\n|$)/);
  let meta;
  if (match) {
    try { meta = JSON.parse(match[1]); } catch {} // Keep malformed replies intact.
  }
  const field = x => typeof x==='string' && x.trim() ? x : 'UNKNOWN';
  return {reported:{model:field(meta?.model),effort:field(meta?.effort)},
    output:meta ? text.slice(match[0].length) : text};
}

// Pi normally handles input before the host model loop. Read just the
// packaged policy block on demand, never an arbitrary workspace skill.
function lead(mode,plugins=false){
  const label={chat:'Chat · 仅讨论',work:'Work · 已请求交付',mixed:'混合 · 前提验证通过才实施'}[mode];
  if(!['chat','work','mixed'].includes(mode))throw Error('unknown lead mode');
  const policy=leadPolicy();
  return leadFormat(mode,label,policy,plugins);
}
function leadPolicy(){
  const source=require('node:fs').readFileSync(require('node:path').join(__dirname,
    '../plugins/summon/skills/delegate/SKILL.md'),'utf8').replace(/\r\n/g,'\n');
  const policy=/<!-- summon-lead:start -->\n([\s\S]{1,2400}?)\n<!-- summon-lead:end -->/.exec(source)?.[1];
  if(!policy)throw Error('reinstall packaged lead policy');
  return policy;
}
function leadFormat(mode,label,policy,plugins){
  return ['Summon Lead 0.5 · '+label,policy,
    (plugins?'可按用户本单授权使用本机已启用的插件。只用订阅内或确认免费的能力，计费不明、超额或需额外授权立即停止说明，不自行派单。':'只读，不能派单、安装或写回。')+'先核对所附任务目标和已确认需求。空工作区不等于没有需求。缺编译器只阻塞编译，仍可交源码正文，未做的测试单列。只有整单无法推进才报 BLOCKED。回单个 JSON。s=OK|PARTIAL|BLOCKED|FAIL，非 OK 补 handover。'+
    'goal,result,basis,why,limit,next 各一句，sources 为带版本的短名数组。decision=supported|refuted|uncertain。'+
    (mode==='chat'?'choice=stop。':'choice=use|configure|adapt|build|stop。就给定样本判定，不能外推到真实部署。只读可回文本。已有接口能做就直接调用，适配或自研写 gap。获准且有据才交候选，必填 rollback 和 artifact 字符串。只放正文，无围栏，原生 JSON 须转义。用法与验证另列。OK 仅表示候选可测。'),
    '用户原话如下。'].join('\n');
}

// Treat model output as an untrusted proposal. Only the owner can authorize
// staging, and a verified run is required before recorded acceptance.
function finding(j){
  if(!j.lead)return;
  let data;
  try{data=require('./strict-json.cjs').parseStrictJson(receipt(j.output).output)}catch{return}
  const brief=x=>typeof x==='string'&&x.trim()&&x.length<=1200&&!/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(x);
  if(!data||!['OK','PARTIAL','BLOCKED','FAIL'].includes(data.s)||
    !['supported','refuted','uncertain'].includes(data.decision)||
    !['use','configure','adapt','build','stop'].includes(data.choice)||
    !['goal','result','basis','why','limit','next'].every(k=>brief(data[k]))||
    !Array.isArray(data.sources)||data.sources.length>12||
    !data.sources.every(x=>brief(x)&&x.length<=160)||
    data.decision!=='uncertain'&&!data.sources.length)return;
  const prohibited=j.lead.noBuild&&data.choice==='build'||j.lead.existingOnly&&data.choice==='adapt';
  const deliver=!prohibited&&['work','mixed'].includes(j.lead.mode)&&data.s==='OK'&&data.decision==='supported'&&
    data.choice!=='stop'&&brief(data.rollback)&&
    (!['adapt','build'].includes(data.choice)||brief(data.gap))&&
    typeof data.artifact==='string'&&data.artifact.trim().length>0&&data.artifact.isWellFormed()&&
    !data.artifact.includes('\0')&&Buffer.byteLength(data.artifact)<=64000;
  return {data,deliver,prohibited,gap:brief(data.gap)?data.gap:'',handover:brief(data.handover)?data.handover:''};
}
// A superseded product is never usable as proof for a current decision.
// Keep the original acceptance visible in both raw and guided history.
function acceptance(j){
  if(j.reviewHistory){
    const state=j.reviewHistory==='accepted'?'曾验收 · 未按当前口径验证':
      j.reviewHistory==='other'?'任务已由其他回执结单 · 本单未验收':'历史验收待核';
    return (j.state==='stale'?'旧版 · 当前失效 · ':'旧记录 · ')+state;
  }
  if(j.state==='stale')return j.accepted===true?'旧版 · 曾验收 · 当前失效':'旧版 · 未验收';
  if(j.accepted===true)return '已验收';
}
function render(j){
  if(!j.lead)return j.output;
  const proposal=finding(j);
  if(!proposal)return '回复待核 · 未验收 · 不能直接用作产物\n'+(j.output||'');
  const {data:p,deliver,gap,handover}=proposal;
  const decision={supported:'证据支持',refuted:'前提被反驳',uncertain:'证据不足'}[p.decision];
  // The decision is the executor's claim. Local acceptance covers only
  // the checked product, not every premise or assertion in a receipt.
  const accepted=acceptance(j);
  const state=accepted==='已验收'?'已验收产物（仅限必测项）':accepted||(j.lead.mode==='chat'?'仅讨论':j.lead.mode==='design'?'设计方案 · 未实施':p.decision!=='supported'?'停止实施':
    proposal.prohibited?'未验收 · 选路违反用户限制':deliver?'候选未验收':'未验收 · 缺有效产物或依据');
  return [(p.s==='OK'?'':p.s+' · ')+'执行者判断 · '+decision+' · '+state+' · '+p.choice,p.goal===p.result?'':'目标 '+p.goal,p.result,
    '依据 '+p.basis,'来源（执行者提供） '+(p.sources.join('、')||'未核实'),p.why===p.basis?'':'选择 '+p.why,
    gap?'缺口 '+gap:'','边界 '+p.limit,handover?'交接 '+handover:'',
    p.next===handover?'':'下一步 '+p.next,deliver?'撤回 '+p.rollback:'',
    deliver?'候选原文（数据）\n'+p.artifact:''].filter(Boolean).join('\n');
}
module.exports={prompt,receipt,lead,leadPolicy,finding,acceptance,render};
