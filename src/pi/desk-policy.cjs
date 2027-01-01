'use strict';
// Task shape can change the planning prompt only. It never grants a seat,
// makes a billable route eligible, or permits a document to select a recipient.
const noTeam=/独自|单人|独立完成|自行完成|只(?:让|由)?\s*(?:你|desk|自己)|只讨论|仅讨论|只需(?:概括|提取|翻译)|(?:不|勿|(?<!分)别|(?<=部分)别|无需|禁止|仅限|不要).{0,8}(?:派单|转交|召集|找人|叫人|邀请|协作|分工|分派|外发|转发|其他人|其他成员)|不需要.{0,4}帮忙|do not delegate|no delegation|work alone/i;
const deliver=/交付|工单|审计|核验|核对|对账|复核|报告|评审|验收|复盘|评估|分析|审查|复算|audit|report|review|reconcile/i;
const localOnly=/仅本地|只在本机|仅限本机|只在本地|保密|私密|勿传|(?:不|勿|(?<!分)别|(?<=部分)别|禁止|无需|不用|取消|跳过|仅限|拒绝).{0,12}(?:存档|归档|外传|上传|分享|网盘|云端|同步|外发|上云|发送到|drive)|local only|do not (?:share|upload|archive)|no (?:upload|archive)/i;
function complex(goal,docs=[]){
  if(!deliver.test(goal)||noTeam.test(goal)||/仅(?:做|需)?(?:翻译|摘录|摘要|润色)|逐字复制|只要摘要|仅供讨论/.test(goal))return false;
  const body=[goal,...docs.map(d=>d.body)].join('\n');
  const categories=[/追因|故障|根因|因果|溯源|定位|误判|归因|diagnos/i,
    /统计|计数|分母|重算|复算|算式|比例|合计|平均|配对|成本|金[额钱]|比率|metrics|reconcile/i,
    /断言|回归|测试用例|边界|反例|验收条件|regression|test case/i,
    /冲突|风险|撤销|对照|交叉|证据链|分歧|独立核查|trade.off|contrast/i,
    /修补|改进|纠正|整改|方案|建议|决策|recommend/i].filter(re=>re.test(body)).length;
  const manyRows=(body.match(/(?:^|\n)(?:行\d+\s+)?(?:\||[A-Z]{1,5}\d{2}\s|\d{1,2}[.、])/g)||[]).length>=8;
  return categories>=3&&(body.length>=900||manyRows||docs.length>=2)||
    categories>=2&&manyRows&&body.length>=1600||
    categories>=3&&/多维|复杂|独立复核|交叉核验|综合审计|多角度|分别.{0,20}对照/.test(goal);
}
function workProduct(goal){
  return !localOnly.test(goal)&&deliver.test(goal)&&!/(?:先别|暂停|暂不|不必|不要).{0,6}(?:执行|开始|交付)|只讨论|仅讨论/.test(goal);
}
const guidance='先判断能否自行完成。确有独立分工需求时，第一步使用 gather 邀请能补足缺口的空闲成员。自己根据能力和材料选择人选和范围，不预设岗位。让成员核算或寻找反例，明确各自要交的证据，避免重复整份工作。你负责独立核对与最终交付。';
function readScope(goal){
 if(scope(goal)!=='read')return '';
 const complete=/全库|全仓|全量|不得遗漏|(?:所有|完整|全部|逐个|每个).{0,5}(?:目录|文件|用例|断言|开关|配置项)|(?:目录|文件|用例|断言|配置项).{0,4}(?:清单|全覆盖)/.test(goal);
 const bounded=!complete&&/(?:未覆盖|未核实|无法核实|范围外|局限)/.test(goal)&&/(?:方案|审查|评审|盘点)/.test(goal);
 return '自动项目检索只在确认后给出至多八个获准文件的带行号节选，跳过敏感内容，不提供目录枚举或实际配置值。分工前没有读过文件。'+
   (bounded?'用户要求的是按可见证据交付的评审，并要求列明未覆盖项。把每人负责的具体判断和依据写清。检查配置时区分源码中可见的选项、限制与未读的配置来源。检查测试时区分已见断言与未核实覆盖。不要把全库排查、证明某功能不存在或列全目录新增为验收条件。':'')+
   '用户明示必查的范围和必需证据不得缩减。缺少作出关键判断所必需的材料时，明确指出缺口。';
}
function plan(list,budget){
  return guidance+'复杂度本身不是召集理由。能可靠完成就直接用 chat。确需协作才用 gather，最多 '+Math.min(3,list.length,budget-2)+' 位，一人够用就只选一位。每项给 seat、ask、why、see，see 是文件编号数字数组。材料须足以支持各项判断。';
}

const denied=/(?:不要|不必|不用|无需|禁止|不得|别|不允许|不)(?:再)?(?:读取|读|访问|查阅|查看|盘点|检查|审查|调用工具)|仅凭描述|只用文字|仅文本|不要工具|do not (?:read|access)/i;
function scope(goal){
 if(denied.test(goal))return 'text';
 if(!/只读|只讨论|仅讨论|方案|不.{0,4}(?:改|写)|禁止修改|不要动/.test(goal)&&/(?:修改|修复|编辑|改动|重构)(?:项目|本地|现有|这个|当前|仓库|的){0,3}(?:源码|代码|文件)|(?:修改|编辑)\s*[\w./-]+\.(?:c?js|ts|py|rs)\b/i.test(goal))return 'execute';
 if(/现状盘点|盘点现状|(?:检查|核查|查阅|分析|审查|盘点|核对|查看|复核|审计|读取|调查|检索|评审|review|inspect)[^。；\n]{0,45}(?:源码|代码库|项目代码|项目里|项目中|仓库|本地文件|当前实现|现有实现|项目现状|源文件|项目配置|现有能力)|(?:源码|项目代码|代码库|仓库|源文件)(?:审查|检查|盘点|审计|分析|复核)|代码、配置和测试/i.test(goal))return 'read';
 if(!/不联网|禁止联网|不要搜索|仅本地|离线/.test(goal)&&/联网查|网上查|搜索公开|查公开|检索公开|查官网|网页搜索|上网搜/.test(goal))return 'web';
 return 'text';
}
// These are evidence requirements, never a route, participant or grant.
// A code example or a design discussion does not require a tool receipt.
function operation(goal){
 if(typeof goal!=='string')return;
 const text=goal.replace(/\x60(pytest|python|cargo|npm|node|[^ \x60]+\.(?:js|ts|py|cjs))\x60/gi,'$1').replace(/\x60[^\x60\n]*\x60|“[^”]*”|「[^」]*」/g,'');
 if(/只(?:需|要|写|生成|给出)?(?:示例|代码片段|解释|方案|计划|讨论|建议|文字|文本)|仅(?:解释|讨论|设计|示例|文本)|如何|怎样|怎么(?:做|改|运行|操作)|(?:不要|无需|不必|禁止|请勿|不需要)(?:实际)?(?:运行|执行|修改|打开|启动|实测)|do not (?:run|execute|edit)|how (?:can|to|do)/i.test(text))return;
 const request=text.replace(/(?:用来|用于|可|支持|能)(?:在浏览器中?|离线|自动)?(?:运行|执行|复跑|打开)(?:的|测试)?/g,'');
 if(/(?:打开|启动|操作|使用|通过|在|用)(?:实际|真实|本机|本地|我的|这个|一个|的){0,3}浏览器|浏览器(?:里|中|上)?(?:打开|点击|访问|实测|操作)|(?:open|launch|use) (?:a |the )?browser\b/i.test(request))return 'browser';
 if(/(?:运行|执行|实跑|跑通|启动|(?<!复)跑)\s*(?:一遍|一下|全部|完整|单元|集成|自动化|本地|回归|实际|项目的?|相关|这些|所有|\s){0,5}(?:pytest|npm\b|cargo\b|python\b|node\b|命令|脚本|程序|测试|用例|构建)|\b(?:run|execute) (?:the )?(?:tests?|pytest|npm|build|script|command)\b/i.test(request))return 'run';
 if(scope(request)==='execute'||/(?:修改|编辑|修复|改动|写入|更新)[^，。；\n]{0,14}(?:本地文件|项目文件|前端源码|仓库代码|工作区文件)|\b(?:edit|modify|update) (?:the )?(?:local |project |source )+files?\b/i.test(request))return 'edit';
}
function evidenceHold(need,mayRequest,raw){
 const title={browser:'操作浏览器',run:'运行程序或测试',edit:'修改项目文件'}[need];
 if(!title)return;
 let d;
 try{d=require('./commands.cjs').triageDecision(raw)}catch{return}
 // Explicit project plans and one-use native proposals still follow their
 // normal approval flow. Plain text cannot satisfy an execution requirement.
 if(!mayRequest&&['dispatch','gather','lead'].includes(d.action))
  return '任务需要你决策 · 本次只允许文字回复，不能'+title+'。未派发成员任务。';
 if(!d.reply)return;
 const reported=d.reply.replace(/[*#_\x60]/g,'').split(/[。！？\n；]/)
  .filter(x=>!/(?:尚未|没有|未能|无法|不能|并未|无权|未实际|不可|请先|请勿|如果|假如|例如|示例|假设|用户表示|你说|have not|did not)/i.test(x));
 const claim=/(?:已(?:经)?|刚刚|刚)(?:成功|实际|在本机|在本地|在浏览器中|为你|完成|全部|\s){0,4}(?:修改|更新|编辑|更改|修复|写入|执行|运行|跑|打开|访问|启动|点击|通过|实测|验证|部署|安装|保存|交付|完成)|测试(?:全部)?通过|任务完成|成功(?:运行|写入|打开|修改)|\b(?:i |we )(?:have )?(?:successfully )?(?:ran|executed|updated|opened|edited|modified|clicked)\b/i;
 if(reported.some(x=>claim.test(x)))
  return '任务需要你决策 · Desk 只收到了文字，缺少'+title+'的可核对记录。未认定完成，原回复保留在详情。';
}
function receipt(s){
 const raw=String(s).trim();
 if(raw[0]==='{'){
  try{const j=JSON.parse(raw);if(typeof j.text==='string')return (j.s==='BLOCKED'?'BLOCKED ':'')+j.text}catch{}
 }
 return raw;
}
function blocked(s){
 return /^(?:(?:(?:整体|总体|当前|本轮|本次|最终|任务|评审|交付)?(?:判断|结论|状态|结果)|(?:overall\s+)?status)\s*[:：]\s*)?(?:BLOCKED\b|受阻|已阻塞|无法继续)|["'](?:s|status)["']\s*:\s*["']BLOCKED["']/i.test(receipt(s).replace(/^[#]{1,6} [^\n]{1,80}\n+/,m=>/BLOCKED/i.test(m)?m:'').replace(/[*#_「」\x60]/g,'').trimStart().slice(0,180));
}
// A status on the first line can be wrapped in a heading or brackets.
// A quotation about handling a failure is not itself a failure.
function partial(answer){
 const s=String(answer||'').trim();
 if(/^\{/.test(s))try{
  const j=require('../strict-json.cjs').parseStrictJson(s);
  if(/^(PARTIAL|INCOMPLETE)$/i.test(j.s||j.status||j.state))return true;
 }catch{}
 const title=receipt(s).trim().split(/\r?\n/,1)[0].replace(/[#*_~\x60>]/g,'').trim();
 return /^(?:(?:(?:整体|总体|当前|本轮|本次|最终|任务|评审|交付)?(?:结论|状态|判断|结果)|(?:overall\s+)?status|本单|任务|当前)\s*)?[（(【\[：: ]*(?:PARTIAL\b|INCOMPLETE\b|部分完成|仅部分完成)/i.test(title)||
    /(?:[·｜|—]\s*|[（(【\[]\s*)(?:PARTIAL|INCOMPLETE|部分完成)\s*[）)】\]。:： ]*$/i.test(title);
}
function sourceGap(answer){
 return partial(answer)&&/摘录|片段|源码|代码|非连续|未显示|未提供|无法读取|仅见|证据不足|材料不足|需补(?:读|查|充)?[：:]/.test(answer);
}
function request(goal,answer){
 if(!blocked(answer)||denied.test(goal))return;
 if(/(?:缺少|无法|没有|未获|无权|未提供|不可用|不能|不足|未授权|权限|未能|未开放)/.test(answer)&&/工具|权限|授权|工作区|目录|源码|代码|文件|项目|本地/.test(answer)){
  const mode=scope(goal);
  if(mode==='execute')return mode;
  if(mode==='web'&&/联网|搜索|网页/.test(answer))return mode;
  if(/读取|访问|查阅|只读|源码|文件|目录|本地项目/.test(answer))return 'read';
 }
}
function success(raw){
 let s=String(raw??'').trim();
 if(!s||blocked(s)||partial(s)||require('./night-progress.cjs').problem(s))return false;
 if(/^[{[]/.test(s)){
  let a;try{a=JSON.parse(s)}catch{return false}
  if(!a||Array.isArray(a))return false;
  for(const tag of [a.s,a.status])if(tag!==undefined&&!/^(OK|SUCCESS|DONE|COMPLETED)$/i.test(String(tag)))return false;
  s=String(a.result||a.text||a.reply||'').trim();
 }
 return !!s&&!blocked(s)&&!/^(?:(?:判断|状态|结论)\s*[:：]\s*)?(?:FAIL(?:ED)?\b|ERROR\b|PARTIAL\b|失败|未完成|受阻|无法完成)/i.test(s.replace(/[*#_\x60]/g,'').trim());
}
function verdict(reply,gap=false){
 reply=String(reply).trim().replace(/^[#*\s]+/,'').replace(/\*\*/g,'');
 if(/^(?:结论[：:]\s*)?(?:该任务)?不建议继续/.test(reply.trim()))return '该任务不建议继续';
 if(gap||blocked(reply)||/^(?:任务完成[，,、 ]*已?交付\s*)?(?:但|然而)?(?:仍需你决策|无法交付|缺少关键材料)/.test(reply)||/^(?:结论[：:]\s*)?(?:任务需要你决策|需要(?:你|用户)(?:决策|确认)|PARTIAL|未完成|待授权)|本次.{0,10}(?:PARTIAL|未完成)/i.test(reply.trim()))return '任务需要你决策';
 return /^任务完成[，,、 ]*已?交付/.test(reply.trim())&&reply.trim().length>10?'任务完成，已交付':'任务需要你决策';
}
module.exports={operation,evidenceHold,readScope,partial,sourceGap,success,scope,denied,blocked,request,verdict,complex,workProduct,localOnly,noTeam,guidance,plan,deliver};
