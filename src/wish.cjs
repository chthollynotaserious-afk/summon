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
module.exports = {prompt,receipt};
