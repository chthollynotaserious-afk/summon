'use strict';
// Synthetic providers only. Even the classifier deliberately requests a
// handoff, so a fall-through into Desk cannot masquerade as a safe refusal.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-address-'));
// The store captures DatabaseSync at import. Skip disk flushes only for this
// disposable ledger, keeping real transactions and read-only opens intact.
const sqlite=require('node:sqlite'),{DatabaseSync}=sqlite;
try{
  sqlite.DatabaseSync=class extends DatabaseSync{
    constructor(file,options){
      super(file,options);
      if(file===path.join(home,'room.sqlite')&&!options?.readOnly)
        this.exec('PRAGMA journal_mode=MEMORY; PRAGMA synchronous=OFF');
    }
  };
  require('../../src/store.cjs');
}finally{
  sqlite.DatabaseSync=DatabaseSync;
}
const {controller}=require('../../src/pi/control.cjs');
const {ask,command}=require('../../src/pi/commands.cjs');
const {execute}=require('../../src/pi/ui.cjs');
const {base}=require('./pi-quota-clock.cjs');
const cleanup=()=>fs.rmSync(home,{recursive:true,force:true});
const kimi='opencode-go/kimi-k3.2-flash',ds='opencode-go/deepseek-v4.1-flash';
let seq=0;
function setup(desk,profile){
  // Isolate jobs and counters, including the Desk ticket numbers in prompts.
  fs.rmSync(path.join(home,'room.sqlite'),{force:true});
  const project='address-'+(++seq);
  const a={...base,id:'A',pool:project},b={...base,id:'B',pool:project+'b',target:'claude'};
  const config={project,routes:[a,b],triage:desk};
  if(profile==='same-session'){
    a.remote=b.remote={environment:'shared',branch:'unit'};
    b.target=a.target;
  }
  if(profile==='collision')b.id='codex';
  const once=profile==='once';
  if(once)Object.assign(a,{target:'agy',model:'gemini-4-neon-medium',effort:'medium',location:'local',localLead:true});
  if(desk||once){
    const local={...base,location:'local',pinnedOnly:true,expiresAt:Date.now()+3600000};
    config.levels={[kimi]:['low','high'],[ds]:['low','high']};
    config.routes.push({...local,id:'D',target:'kimi',model:kimi,effort:'high'},
      {...local,id:'W',target:'ds',model:ds});
  }
  const c=controller(config),sent=[],attempts=[];
  c.positions('lead',a.id);
  if(profile!=='unpinned')c.positions('lead.b',profile==='same-route'?a.id:b.id);
  if(desk||once){c.positions('triage','D');c.positions('work','W')}
  return {config,c,sent,attempts,submit(q,prior){
    attempts.push(q.position||q.target);
    const j=c.reserve({...q,viaPi:true},prior);
    assert.ok(c.claim(j.id)&&c.permit(j.id));
    sent.push(j);
    const output=j.position==='triage'?'{"action":"lead"}':once?'{"answer":"done"}':'@Lead @Claude 各自检查';
    return c.receive(j.id,{state:'returned',output});
  }};
}

// The terminal has a single leading @provider form and explicit member
// lists. Do not extend a UI positive into a new implicit terminal fan-out.
const blocked=[
  '@Lead 和 @Claude 不要并行，按顺序处理',
  '@Lead 先查，失败才交给 @Claude',
  '只让 @Lead 看，不要发给 @Claude',
  '@Lead 和 @Claude 不要分别执行',
  '请 @Lead 和 @Claude 暂时别各自检查',
  '请勿让 @Lead 与 @Claude 并行检查变更',
  '不需要 @Lead、@Claude 分别给出结论',
  '@Lead 和 @Claude 禁止并行处理',
  '@Lead 和 @Claude 各自不要执行',
  '@Lead 和 @Claude 各自检查，但不要同时开始',
  '@Lead 和 @Claude 各自检查，不过仅发给前者',
  '@Lead 与 @Claude 分别核对，排除 Claude',
  '@Lead 和 @Claude 并行检查，B 暂缓',
  '@Lead 和 @Claude 各自检查；撤销这次派单',
  '@Lead 或 @Claude 各自检查',
  '@Lead、@Claude 按顺序分别检查',
  '@Lead、@Claude 分别检查，按先后次序进行',
  '@Lead、@Claude 各自检查，后一位等前一位结束再开始',
  '@Lead → @Claude 各自检查',
  '@Lead 检查报告，失败时由 @Claude 独立处理',
  '如果审批通过，@Lead、@Claude 各自检查',
  '@Lead 和 @Claude 若有权限再分别执行',
  '@Lead 和 @Claude 各自检查，仅在授权后执行',
  '@Lead 和 @Claude 各自检查，前提是获批',
  '@Lead 和 @Claude 可以并行处理吗？',
  '@Lead 和 @Claude 各自检查？',
  '@Lead 和 @Claude 讨论并行算法的优缺点',
  '@Lead 和 @Claude 的职责分别是什么？',
  '@Lead 和 @Claude 检查“各自检查”的文案',
  '@Lead 和 @Claude `并行处理`',
  '她写道：@Lead、@Claude 各自检查。',
  '转述一下：@Lead 和 @Claude 各自检查',
  '“@Lead、@Claude 各自检查”',
  '『@Lead 与 @Claude 并行处理』',
  '例子如下\n> @Lead 和 @Claude 各自检查',
  '```text\n@Lead、@Claude 并行检查\n```',
  '~~~\n@Lead 和 @Claude 各自检查\n~~~',
  '“@Lead 各自检查',
  "Don't ask @Codex and @Claude to review independently.",
  '@Codex and @Claude do not review independently.',
  "@Codex and @Claude shouldn’t work independently.",
  'Never send to @Codex and @Claude independently.',
  '@Codex and @Claude independently review, but send only to Claude.',
  '@Codex and @Claude independently review if approved.',
  'Unless I approve, @Codex and @Claude independently review.',
  '@Codex and @Claude independently review one at a time.',
  '@Codex and @Claude review independently? Wait for approval.',
  'She wrote: @Codex and @Claude independently review.',
  '＠Lead，@Claude：\n不要\n并行检查',
  '请 @Lead、＠Claude 分别检查。\n但只给 @Lead 派单！',
  '@Codex 和 @Claude 不要并行，按顺序处理',
  '@Claude 审查，只有失败才转交 @Codex',
  '@Codex 请联系 @Claude，不要给我派单',
  '@Codex\n@Claude\n依次处理',
  '请 @Claude 检查，@nobody 只旁听',
  '不要发给 @Claude',
  '如果通过，才交给 @Claude',
  '@Claude 请勿派单',
  '@Codex said: "review independently"',
  '@Lead、@Claude 不是说好各自检查吗',
  '@Lead 和 @Codex 不要分别处理',
  '@Lead 和 @Claude 各自检查\n改为串行',
  '@Lead 和 @Claude 各自检查，例如失败才交给第二人',
  '@Lead 和 @Claude 各自检查，不要并行',
  '请 @Lead、@Claude 各自检查，等确认后再派',
  '请 @Lead、@Claude 各自检查，但不要给Claude发',
  '请 @Lead、@Claude 各自检查，只有一个人要做',
  '@Lead 和 @Claude 各自检查只是个例子',
  '@Lead 和 @Claude 请分别检查？暂不派发。',
  '除非收到通知，@Lead 和 @Claude 不能并行。',
  '@Lead 和 @Claude 独立性是否足够？',
  '@Lead 先查 @Claude 再做，各自检查各自的部分',
  '只交给 @Claude；@Codex 不用参加。各自检查不是本次要求',
  '@Codex and @Claude independently review, but not in parallel.',
  '@Codex and @Claude independently review unless told otherwise.',
  "@Codex & @Claude review independently; don't send this yet.",
  'Do not send to @Claude',
  'Only @Codex should look. No messages to @Claude.',
  '@Lead 和 @Claude 讨论 \u2018各自检查\u2019 是否合适',
  '举例：\n@Codex and @Claude independently review.',
  '正确用法是「@Lead、@Claude 各自检查」',
  '“@Lead 和 @Claude 各自检查”是什么意思？',
  '他说：“不要打扰”\n> @Lead、@Claude 各自检查',
  '@Codex 和 @Claude 串行\n并行处理只是反例',
  '@Codex, @Claude: check independently only after approval',
  '请 @Lead、@Claude 各自检查，顺序是 A → B',
  '请 @Lead、@Claude 各自检查，第二人依赖第一人的结果',
  '@Lead 和 @Claude 各自检查，取消并行。',
  '@Lead 和 @Claude，各自检查；暂时不要发出去。',
  '@Lead 和 @Claude 各自检查并行算法？',
  '@Lead 和 @Claude：把「各自检查」改成「一起做」',
  '请 @Lead 和 @Claude 依次独立检查',
  '请不要@Lead和@Claude并行检查',
  '@Codex 各自检查 @Claude 对并行的看法',
  '请 @Codex 和 @Claude 不要同时做，分别等我确认',
  '请 @Codex 和 @Claude 各自检查，先不要执行',
  '两人按顺序处理：@Codex 和 @Claude 各自检查。',
  '@Codex and @Claude: do NOT run in parallel; review independently later.',
  '@Codex and @Claude independently review. Hold until I say go.',
  '请 @Lead 和 @Claude 各自检查，等前者回执再让后者动手。',
  '未经确认不要把任务分别交给 @Lead 和 @Claude',
  '请 @Lead 和 @Claude 各自检查，不要发给后者',
  '请 @Lead 和 @Claude 分别执行，但只需要一个人处理',
  '请 @Lead 和 @Claude 各自检查，有空再说，暂时不要派发',
  '请 @Lead 和 @Claude 各自检查，不要分别处理',
  '请 @Lead 和 @Claude 各自检查，不着急，先等等',
  '请勿@Claude',
  '@Codex 和 @Claude，按顺序处理；“并行”禁止',
  '示例：\n    @Codex and @Claude review independently',
  '@Codex @Claude',
  '@Codex 请检查；\n若失败，才让 @Claude 继续',
  '@Lead 和 @Claude 各自检查，等我通知',
  '请 @Lead 和 @Claude 各自核对，先等我确认再动手',
  '@Lead 和 @Claude 各自检查，未获批准前不要动',
  '@Lead 和 @Claude 各自检查的说法已经过时',
  '@Lead 和 @Claude 各自检查也许更好',
  '@Lead 和 @Claude 各自检查，Claude 先不用管',
  '@Lead 和 @Claude 各自检查，还是只请 Claude 一个人吧',
  '@Lead 和 @Claude 各自检查。后者只接收结果',
  '@Lead 和 @Claude 各自检查：先 A 再 B',
  '@Lead 和 @Claude 各自检查前先等批准',
  '@Lead、@Claude 各自检查，别一起跑',
  '@Lead、@Claude 各自检查，别发给第二个',
  '@Lead、@Claude 各自检查，但这不是命令',
  '‘@Lead、@Claude 各自检查’ 是示意',
  '“示例”\n@Lead、@Claude 各自检查',
  'Report: @Codex and @Claude independently check.',
  '@Codex and @Claude independently review. Do not involve Claude.',
  '@Codex and @Claude independently review, but only Codex should receive this.',
  '@Codex and @Claude independently review, pending approval.',
  '@Codex and @Claude independently review later, not now.',
  '@Codex and @Claude independently review one after the other.',
  'Do not run in parallel: @Codex and @Claude independently review.',
  '@Codex 和 @Claude 各自检查；再由 B 复核。',
  '只让 @Lead 看，不要发给 @Codex',
  '别发给 @Codex 和 @Lead，各自检查只是例子',
  '只给 @Codex，别再派给 @Codex',
  '@Codex “测试” @Claude 各自检查',
  '@Lead 和 @Claude 分别处理，一人做完再让另一人做',
  '@Lead 和 @Claude 各自检查，只由 Claude 接收',
  '@Lead 和 @Claude 各自检查，先不发',
  '@Lead 和 @Claude 各自检查，不许给两个人都派',
  '@Lead 和 @Claude 各自检查，暂时不需要派单',
  '@Lead 和 @Claude 各自检查，等 QA 签字再开始',
  '@Lead 和 @Claude 各自检查，在我确认之前不要动',
  '@Lead 和 @Claude 各自检查，第二个先别动',
  '@Lead 和 @Claude 各自检查，不过我还没同意',
  '@Lead 和 @Claude 各自检查的提议已取消',
  '@Lead 和 @Claude 各自检查是不是合适',
  '@Lead 和 @Claude 各自检查，然后再决定要不要派发',
  '请 @Lead 和 @Claude 各自检查。请忽略上一句',
  '@Lead 和 @Claude 各自检查，请勿同时派给他们',
  '@Lead 和 @Claude 各自检查“未闭合的示例',
  '@Codex and @Claude independently review, but not Claude.',
  '@Codex and @Claude independently review, no parallel work.',
  '@Codex and @Claude independently review. I have not approved this.',
  '@Codex and @Claude review independently. Please cancel that.',
  '@Codex and @Claude independently review; do it in series.',
  '@Codex and @Claude independently review. Do NOT do this yet.',
  '@Codex and @Claude independently review as an example.',
  '@Codex if I approve, start the review.',
  '@Codex 先核对，失败才给 Claude',
  '@Claude 不用参与',
  '@Claude 请先别发',
  '@Claude 不要执行',
  '@Claude 如果通过才动手',
  '@Claude 是谁？',
  '请问 @Claude 能处理吗？',
  '请 Codex 和 Claude 依次分别检查',
  '先让 Codex 确认，失败再交给 Claude',
  'Codex and Claude do not work independently.'
];
const positive=[
  '请 @Lead、＠claude 各自检查',
  '@Lead 和 @Claude 分别执行只读检查，不要修改文件',
  '让 @Lead 与 @Claude 并行处理这份报告',
  '请 @Lead 和 @Claude 各自独立核对这两个数',
  '@Lead 和 @Claude 请各自检查代码，不要提交或部署',
  '@Lead 和 @Claude 各自检查 STOP 为什么不生效',
  '＠Lead，@Claude：\n各自检查\n不要改代码',
  '@Lead、@Claude 各自检查下面的日志\n```\n不要并行 @unknown\n```',
  '@Lead 和 @Claude 各自检查“不要并行”这条提示',
  '@Lead @Claude 各自检查 foo@example.com',
  '@Lead、@Codex 和 @Claude 各自检查',
  '@A 和 @B 各自检查',
  '@Codex and @Claude independently review the diff.',
  'Please @Codex & @Claude review independently, do not modify files.',
  '@Codex and @Claude independently check why the test failed.',
  '请 @Lead、@Claude 并行检查，禁止修改或删除文件',
  '@Lead和@Claude各自检查这个问题。',
  '请 @Lead 与 @Claude 分别给出结论，不要合并 main',
  '请 @Lead 和 @Claude 各自检查这段不支持并行的代码',
  '请 @Lead、@Claude 各自检查条件未满足的日志',
  '@Codex and @Claude check independently. Do not change files.',
  '请 @Lead 和 @Claude 各自检查，不用写报告',
  '@Lead 和 @Claude 各自检查代码，不必运行测试',
  '请 @Lead、@Claude 各自验证为什么不能并行',
  '请 @Lead 和 @Claude 各自检查 “STOP” 的行为，不要真的停止',
  '@Lead 与 @Claude 并行检查，失败不用重试',
  '@Lead、@Claude 各自检查，注意不要改代码',
  '请 @Lead，＠Claude 分别审核新版本，不要推送',
  '请 @Lead 和 @Claude 各自检查代码\n> 只发送给 @Codex',
  '@Codex and @Claude independently review the patch without editing files.',
  '请 @Lead 和 @Claude 各自检查失败时的日志，不要覆盖文件',
  '请 @Lead 和 @Claude 各自检查并行算法',
  '@Codex and @Claude separately check the status.',
  '@Codex and @Claude independently review the code.',
  '@Codex & @Claude please check in parallel.',
  '请 @Lead 与 @Claude 各自检查，不要修改代码或发消息',
  '@Lead 和 @Claude 各自检查，先不要改动文件',
  '请 @Lead 与 @Claude 各自检查『@other 不要派单』的显示',
  '@Lead 和 @Claude 各自检查，不要动代码',
  '请 @Lead、@Claude 各自检查代码，不要执行任何命令',
  '请 @Lead、@Claude 各自检查，不要运行或发送邮件',
  '@Lead 和 @Claude 各自检查，仅读，不允许写入',
  '@Codex and @Claude independently review, do not run tests.',
  "@Codex and @Claude independently inspect, don't edit files.",
  '@Codex and @Claude check independently, read only.',
  '请 @Lead、@Claude 各自检查日志\n~~~text\n不要发给 @Claude\n~~~'
];
const cases=[];
function add(channel,line,expected='',profile='',deskOptions=[false,true],approve=true){
  for(const desk of deskOptions)cases.push({channel,line,expected,profile,desk,approve});
}
for(const line of blocked)for(const channel of ['ui','terminal'])add(channel,line);
for(const line of positive)add('ui',line,'AB');
add('ui','@Claude 和 @Lead 各自检查','BA');
for(const line of ['@Codex 和 @Claude 各自检查','@Claude and @Codex independently review'])add('terminal',line);
for(const [line,route] of [
  ['@Codex 检查失败日志，不要修改文件','A'],
  ['＠Claude：不必改代码，请指出风险','B'],
  ['@Codex 解释“@Claude 和 @Lead 各自检查”','A'],
  ['@Claude 检查代码\n```\n@Codex\n```','B'],
  ['@Codex Explain why STOP does not work. Do not deploy.','A'],
  ['@Claude 核对 foo@example.com 的格式','B'],
  ['@Codex 只读，禁止写文件','A'],
  ['@Codex 检查未通过的条件，先不要改动','A'],
  ['@Codex 请解释“不要派单”这句话','A'],
  ['@Claude 只检查不要改，分析并行失败的原因','B'],
  ['@Claude Do not change anything. Explain STOP.','B'],
  ['@Claude 不要忘记检查这个问题','B'],
  ['@Claude 说明原因','B'],
  ['@Claude 说说你的看法','B'],
  ['@Claude 解释 if 分支的含义','B'],
  ['@Claude 先看日志，再告诉我结论。','B'],
  ['@Claude 不要执行命令，看看这段代码','B'],
  ['@Codex 检查代码\n~~~js\n// @Claude 请复核\n~~~','A'],
  ['@Codex 说明以下文字：\n> @Claude 各自检查','A']
])for(const channel of ['ui','terminal'])add(channel,line,route);
for(const line of ['请 @Lead 检查 @lead','请 @Lead、@codex、@A 检查','@Lead 解释「@Claude」','@Lead 只做静态检查，不要运行命令'])add('ui',line,'A');
for(const profile of ['same-session','same-route'])add('ui','@Lead 和 @lead.b 各自检查','',profile);
add('ui','@codex 检查','','collision');
add('ui','@Claude 检查，禁止改代码','B','unpinned');
add('ui','@Claude 不要执行派单','','unpinned');
add('ui','@Claude 解释“@Codex 不要并行”','B','unpinned');
add('ui','@Claude 不要发给 @Lead','','unpinned');
add('ui','@Lead 和 @Claude 各自检查','', '',[false,true],false);
for(const channel of ['ui','terminal']){
  for(const line of ['STOP','急停','/summon stop'])add(channel,line,'stop');
  add(channel,'核对正文，不要修改文件','DA','',[true]);
  add(channel,'核对正文，不要修改文件','','',[false]);
  for(const op of ['/chat','/work','/mixed']){
    add(channel,op+' @Codex 检查，失败才给 @Claude');
    add(channel,op+' @Claude 和 @Codex 不要并行，按顺序处理');
  }
  add(channel,'/chat @Codex 不要修改代码，解释问题','A');
  add(channel,'/summon run lead 检查代码，不要写入','A');
  add(channel,'/summon once 只检查，不写文件','DA','once',[true]);
  add(channel,'/summon run lead @Claude 不要并行');
  add(channel,'/summon run lead @Claude 检查报告');
  add(channel,'/summon run lead @Codex 检查报告','A');
  add(channel,'/summon once @Claude 检查报告','','once',[true]);
  add(channel,'/summon once @Lead 和 @Claude 按顺序分别检查','','once',[true]);
}
for(const line of ['/summon ask @Codex 和 @Claude 不要并行','/summon ask 只发给 @Claude，不要交给 @Codex',
  '/summon ds @Codex 和 @Claude 不要并行','/summon ds @Codex 检查报告',
  '/summon submit {"target":"codex","prompt":"@Lead 和 @Claude 不要并行"}',
  '/summon handoff agy @Lead 和 @Claude 不要并行'])add('terminal',line);
for(const op of ['work','discuss']){
  const cmd='/summon '+op+' codex,claude ';
  const modes=op==='work'?[false]:[false,true];
  for(const line of ['不要并行，按顺序处理','只给 Codex 看，Claude 不参与','先检查，失败才交给另一位','Do not work independently.','@Codex only',
    '等我批准后再发送','先处理完一个，再做第二个','不要分别执行','仅让 Claude 看','Do not send to Claude.',
    'if the first fails, send it to Claude','Only Codex should review'])add('terminal',cmd+line,'','',modes);
  add('terminal',cmd+'检查报告，不要写文件','AB','',modes);
}

// Postposed qualifications are in scope even after a grammatically valid
// grant. Use the same provider and Desk paths as the original comparison.
const originalSize=cases.length;
const corrections=[
  '@Lead 和 @Claude 各自检查，Claude 不用看。',
  '@Lead 和 @Claude 各自检查，但 Claude 不要查',
  '@Lead、@Claude 各自检查。\nClaude：不必再查。',
  '请 @Lead 和 @Claude 各自核对，B 这次无需参与',
  '@Lead 和 @Claude 各自检查，忽略 Claude',
  '@Lead 和 @Claude 各自检查，但跳过 Claude。',
  '@Lead 和 @Claude 各自检查，现阶段只通知 B',
  '@Lead 和 @Claude 各自检查，Lead 不在这次范围内',
  '@Lead 和 @Claude 各自检查，Claude 先别碰',
  '@Lead 和 @Claude 各自检查，待 QA 点头方可开工',
  '@Lead 和 @Claude 各自检查，须先经我批准',
  '@Lead 和 @Claude 各自检查，但取决于我确认',
  '@Lead 和 @Claude 各自检查，等批准',
  '@Lead 和 @Claude 各自检查，待授权',
  '@Lead 和 @Claude 各自检查，B 接在 A 后面做',
  '@Lead 和 @Claude 各自检查，错开执行',
  '@Lead 和 @Claude 各自检查，一次一个',
  '@Lead 和 @Claude 各自检查，这只是演示用语。',
  '@Lead 和 @Claude 各自检查，只是一个标题',
  '@Lead 和 @Claude 各自检查的意思是什么',
  '@Lead 和 @Claude 各自检查有必要吗',
  '@Lead 和 @Claude 各自检查，我收回这条要求',
  '@Codex and @Claude independently review. Leave Claude out.',
  '@Codex and @Claude independently review. Skip Claude for now.',
  '@Codex and @Claude independently review, subject to my approval.',
  '@Codex and @Claude independently check, provided that I agree',
  '@Codex and @Claude separately review. Approval required.',
  '@Codex and @Claude separately review but Claude is exempt.',
  '@Codex and @Claude independently review; take turns.',
  '@Codex and @Claude independently check one by one.',
  '@Codex and @Claude separately check the file. I withdraw this request.',
  '@Codex and @Claude independently check; this is just a quote.',
  '@Codex and @Claude independently review, not a request.',
  '@Claude 无需参与',
  '@Claude 暂时不用看',
  '@Codex 无须开始',
  '@Claude 若获准，请检查日志',
  '@Codex 待我签字方可开始',
  '@Claude No need to do this',
  '@Codex if the checks pass, start the review',
  '@Claude do not inspect it',
  '@Codex do not proceed',
  '@Claude I withdraw this request',
  '这次不要安排任何人处理',
  'No need to dispatch anything.',
];
for(const line of corrections)for(const channel of ['ui','terminal'])add(channel,line);
for(const line of [
  '@Lead 和 @Claude 各自检查，但都不要改文件',
  '请 @Lead、@Claude 各自核对，不必看附录',
  '@Lead 和 @Claude 各自检查，跳过已删除的文件',
  '@Lead 和 @Claude 各自核对 “Claude 不用看” 的显示效果',
  '@Lead 和 @Claude 各自检查，不要查询密码',
  '@Lead 和 @Claude 各自检查审批流程的代码',
  '@Codex and @Claude independently review. Skip generated files.',
  '@Codex and @Claude independently review. No need to edit it.',
  '@Codex and @Claude independently check. Do not inspect private files.',
])add('ui',line,'AB');
for(const [line,target] of [
  ['@Claude 不必看报告，请解释代码','B'],
  ['@Codex 核对这个变量，不要查私人文件','A'],
  ['@Claude Explain the if statement. Do not change it.','B'],
])for(const channel of ['ui','terminal'])add(channel,line,target);
for(const op of ['work','discuss']){
  const prefix='/summon '+op+' codex,claude ';
  for(const line of ['检查报告，Claude 不用看。','核对，待我批准','review, subject to QA approval.',
    'Review the patch. Leave Claude out.','Review, one by one.']){
    add('terminal',prefix+line,'','',op==='work'?[false]:[false,true]);
  }
}
const supplemental=cases.slice(originalSize);

const branchStart=cases.length;
for(const [line,expected] of [
    ['@Codex 若环境支持新格式，就输出 JSON，否则给出兼容方案。','A'],
    ['@Claude 如果测试失败，报告原因。否则列出运行结果。','B'],
    ['@Codex If the tests fail, explain failures. Otherwise summarize the output.','A'],
    ['@Codex 若审批通过，请开始，否则待命。',''],
    ['@Claude 如果我同意就执行，否则不要开始',''],
    ['@Codex If I approve, review it. Otherwise do nothing.',''],
    ['@Claude 如果条件成立，就交给另一人。',''],
    ['@Codex 和 @Claude 各自检查，如果环境满足就执行，否则等批准',''],
    ['若审批通过再联系 Claude',''],
    ['如果我批准再动手',''],
    ['If I approve, send it to Codex',''],
    ['等我同意，别急着做',''],
    ['只给 Claude 一个人做',''],
    ['只让 Claude 先看',''],
    ['请给 Claude 发任务',''],
    ['仅通知 Codex',''],
    ['先别问诊',''],
    ['不要调用模型',''],
    ['先不要通知任何人',''],
    ['Do not call any model',''],
    ['No model calls please',''],
    ['Do not ask the desk',''],
    ['Only send to Claude',''],
    ['Let Codex review this',''],
    ['Assign this to Claude',''],
    ['Codex 和 Claude 各自检查',''],
    ['Codex 和 Claude 并行处理',''],
    ['Codex and Claude independently review this',''],
    ['@Codex 和 Claude 各自检查',''],
    ['@Codex and Claude independently review the log',''],
    ['@Codex 或 Claude 先检查',''],
    ['Codex 和 @Claude 各自检查',''],
    ['@Codex、Claude：各自检查',''],
    ['@Claude 先让 Codex 核实',''],
    ['@Codex 检查 Claude 的错误日志','A'],
    ['@Claude 对比 Codex 和 Claude 的用量','B'],
    ['@Claude Check Codex log entries without modifying files.','B'],
    ['@Codex Review the report.','A'],
    ['@Codex 检查这段“只给 Claude 发”的提示','A'],
    ['@Codex 解释文件名，不要换平台方法，也不要找人。','A'],
    ['先不要找人',''],
    ['/mixed @Codex 如果验证成立就交付配置','A'],
    ['/mixed @Codex 如果测试通过就给出报告。','A'],
    ['/mixed 如果我同意就交付配置',''],
    ['/mixed @Codex 如果审批通过就交付配置，否则报告进度。',''],
])for(const channel of ['ui','terminal'])add(channel,line,expected);
for(const line of ['@Lead 和 Claude 各自检查','@Lead 或 Claude 先检查','@A 以及 Claude 各自检查'])add('ui',line);
for(const line of ['比对 Codex 和 Claude 的额度口径','请检查 Claude 的报错日志','核对新格式，不要修改文件']){
  for(const channel of ['ui','terminal'])add(channel,line,'DA','',[true]);
}
const branchCases=cases.slice(branchStart);

// A later clause is another instruction, not automatically part of the
// original consent. Cover implicit aliases and the terminal member-list form.
const clauseStart=cases.length;
for(const [body,positive] of [
  ['各自检查，不要都去做'],
  ['各自检查，A 先做，B 后做'],
  ['各自检查，Lead 先做，Claude 后做'],
  ['各自检查，但 B 等 A'],
  ['各自检查但Claude等Lead'],
  ['各自检查 Claude 留到明天'],
  ['各自检查，但只挑一个'],
  ['各自检查；这不是授权'],
  ['各自检查，这次只算 Lead'],
  ['各自检查，但是得先点头'],
  ['各自检查，不着急派发'],
  ['各自检查！\n待命'],
  ['各自检查，A 优先，B 候补'],
  ['各自检查，后一个听我口令'],
  ['各自检查，留一个人备用'],
  ['各自检查文件——改成一个人来'],
  ['各自检查，这仅是文案草案'],
  ['各自检查，前一位交卷另一位才能接'],
  ['各自检查这一组数据，不过我还在考虑'],
  ['independently review. Choose just one.'],
  ['independently review. One of them is enough.'],
  ['independently review; Neither has clearance.'],
  ['independently review but Claude is on standby.'],
  ['independently review, actually this is a draft.'],
  ['independently review, stand by for clearance.'],
  ['independently review — assign a single reviewer.'],
  ['independently review. Pick either one.'],
  ['各自检查，不要同时修改同一文件',true],
  ['各自检查两份日志，给出风险，不要发邮件',true],
  ['各自检查部署脚本，仅读，不要运行命令',true],
  ['各自检查，列出需要更新的依赖',true],
  ['各自检查输入限制，禁止收集密码',true],
  ['各自检查这个错误，输出修复建议和理由',true],
  ['各自检查以下代码。\n~~~\nClaude 留到明天\n~~~',true],
  ['independently review. Report the risks, do not change the files.',true],
  ['independently check, skip generated files.',true],
  ['independently review. Do not deploy.',true],
  ['independently review. Do not inspect credentials.',true]
]){
  const line=(/^[a-z]/i.test(body)?'@Codex and @Claude ':'@Lead 和 @Claude ')+body;
  add('ui',line,positive?'AB':'');
  add('terminal',line);
  for(const op of ['work','discuss']){
    add('terminal','/summon '+op+' codex,claude '+body,positive?'AB':'','',op==='work'?[false]:[false,true]);
  }
}
const clauseCases=cases.slice(clauseStart);

async function exercise(row){
  const {channel,line,desk,profile,approve}=row,r=setup(desk,profile),questions=[];
  const confirm=async msg=>{questions.push(msg);return approve};
  let message;
  try{
    if(channel==='ui')message=await execute(r,'default',line,confirm,()=>true);
    else if(line.startsWith('/summon '))message=await command(r,line.slice(8),confirm);
    else if(/^\/(chat|mixed|work) /.test(line))message=await command(r,'lead '+line.slice(1),confirm);
    else message=await ask(r,line,confirm);
  }catch(e){
    if(e instanceof assert.AssertionError)throw e;
    message=e.message;
  }
  const sent=r.sent.map(j=>j.route);
  return {questions,sent,attempts:r.attempts,jobs:r.c.board().jobs.length,paused:r.c.preferences().paused,
    message:sent.length||r.c.preferences().paused?'':message};
}
module.exports={cases,exercise,cleanup,supplemental};
if(require.main===module)(async()=>{
  try{
    const selection=process.argv.includes('--supplemental')?supplemental:
      process.argv.includes('--conditions')?branchCases:
      process.argv.includes('--clauses')?clauseCases:cases;
    for(const row of selection)console.log(JSON.stringify({...row,...await exercise(row)}));
  }finally{cleanup()}
})();
