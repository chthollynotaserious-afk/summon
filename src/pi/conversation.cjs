'use strict';
const {check}=require('../store.cjs');
const compact=s=>s.normalize('NFKC').trim().replace(/[.!?。呀啊哟~～…\s]+$/u,'').replace(/\s+/g,' ').toLowerCase();
const greeting=s=>/^(?:(?:hi+|hello|hey)(?: there| everyone| folks)?|good (?:morning|afternoon|evening)|嗨|哈[啰喽罗]|你们?好|您好|[早晚]上好|在吗|大家好|你好[吗嘛])$/.test(compact(s));
// A short acknowledgement never grants permission. A continuation still
// needs a fresh scoped preview. Negations and questions cannot match.
function followup(s){
  const normalized=s.normalize('NFKC').trim();
  if(/[?]/.test(normalized))return;
  const v=compact(s).replace(/[ ,。!、]+/g,'');
  if(/^(?:(?:是的?|好的?|可以|行|没问题|对的?|yes|sure|ok(?:ay)?))?(?:现在)?(?:开始|开工|继续|开始执行|执行|开始吧|动手|goahead|proceed|start|doit)(?:吧|please)?$/.test(v))return 'start';
  if(/^(?:yes|yep|right|ok(?:ay)?)?(?:that['’]?s(?:right|correct)|you(?:re|['’]re|are)(?:right|correct)|exactly)$/.test(v))return 'agree';
  if(/^(?:是的?|好的?|可以|行|没问题|对的?|正确|嗯+|yes|yep|sure|correct|right|ok(?:ay)?)(?:(?:你|您)的?(?:判断|理解)(?:没[有]?问题|是?对的?|正确))?$/.test(v))return 'agree';
}
// Anchored status questions only. Avoid classifying quoted material, code,
// a task about a status page, or a query with a second instruction.
function progressQuery(line){
  const s=compact(line);
  if(s.length>160||/[\n\r"'“”‘’\x60<>，,;；]/.test(line))return;
  const id=s.match(/#\s*([1-9]\d{0,11})(?!\d)/);
  const role=s.match(/(?:^|[^a-z0-9_.-])@?(work|lead|review)(\.[\w-]{1,32})?(?![a-z0-9_.-])/);
  const request={number:id?+id[1]:undefined,role:role?role[1]+(role[2]||''):undefined};
  let rest=s;
  if(id)rest=rest.replace(id[0],' ');
  if(role)rest=rest.replace(/@?(?:work|lead|review)(?:\.[\w-]{1,32})?/,' ');
  rest=rest.replace(/\s+/g,' ').trim();
  if(/^(?:现在|目前|刚才|最新|当前|这次|我的|上一[个条]?)*(?:请|帮我|麻烦|想|我想|能否|能不能|请问)*(?:查[看询]?|看[看下]?|检查|查一下|看一下|问一下|告诉我|了解一下)?(?:一下|下)?(?:上[一个条]+|当前|刚才|现在|目前|最近|最新|上次|这个|这条|本群|所有)?(?:工单|单子|任务|派单|工作)?(?:现在|目前)?(?:的|是否|有没有|已经|真的?|到底|还在)*(?:(?:进度|进展|状态|运行情况|执行情况|结果)(?:呢|如何|怎么样了?|到哪[里儿了]*|怎样了?|是什么|有吗|出[来]?了?吗|有了?吗)?|(?:进行|执行|进展|做|跑)到哪[里儿了步一]*|(?:开始(?:工作|执行|处理)?|开工|动工|启动|执行|跑起来|在跑|在做|运行中?|有结果|有回复|有回执|派发|发出|完成|结束|做完|成功|失败|卡住|处理完|阻塞)(?:了|过)?(?:吗|没[有]?|了没|呢|了没有)|(?:在做什么|怎么样了|忙吗|到哪一步了|卡在哪[里儿了]*|有[没]有结果|有没有开工))$/.test(rest.replaceAll(' ','')))return request;
  if(/^(?:(?:can (?:i|you)|please|show me|check|show|get|tell me|what(?:'s| is)|any|the|current|latest|my|task|ticket|job|update on) )*(?:status|progress|updates?|results?)(?: of| on| for| so far| now| yet| please)?$/.test(rest)||
    /^(?:is|was|did|has|have|are) (?:(?:the |my )?(?:job|it|task|ticket|worker|request) )?(?:already |still |actually )?(?:started|start|running|working|active|done|completed|finished|failed|blocked|stuck|dispatched|sent|ready)(?: yet| now)?$/.test(rest)||
    /^(?:how (?:is|are) (?:it |the task )?(?:doing|going)|how far along|what happened|where are we)$/.test(rest))return request;
}

// Only parse an explicit cap in the user's goal. Never parse the model's
// suggestion as a grant or a request to open extra positions.
const capError='无法确认 Work 并发上限。请单独写明上限，例如 Work 最多 2 席。';
function workCap(raw){
  const s=raw.normalize('NFKC').toLowerCase();
  const patterns=[
    /(?:^|[^a-z])work\s*(?:的\s*)?(?:并发(?:数|量)?|席位(?:数)?|席|岗位|人数|seats?|slots?|concurrency|workers?)?\s*(?:上限|最多|至多|不[得要]?超过|限制|[<]?\s*=|≤|maximum|max|at most|limit|capped at)\s*(?:设为|为|是|为止|[:=]|to|of|is|同时|只能|开)*\s*(\d+|一|两|二|三|四|五|六|七|八|九|十|one|two|three|four)?/g,
    /(?:最多|至多|不[得要]?超过|上限|at most|max(?:imum)?(?: of)?|no more than|up to)\s*(?:同时|开|用|允许|启用|安排|并发)*\s*(\d+|一|两|二|三|四|五|六|七|八|九|十|one|two|three|four)\s*(?:个|席|名|位)?\s*work(?![a-z])/g,
    /(?:limit|cap)\s+work(?:\s+(?:slots?|seats?|concurrency))?\s+(?:to|at)\s+(\d+|one|two|three|four)?/g
  ];
  let limit;
  for(const pattern of patterns)for(const match of s.matchAll(pattern)){
    const n=Number(match[1])||({一:1,两:2,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10,one:1,two:2,three:3,four:4})[match[1]];
    check(Number.isSafeInteger(n)&&n>0&&n<=100&&(!limit||limit===n)&&
      !/^\s*(?:[.,]\d|[-~至或]\s*\d|[一二三四五六七八九十]|[a-z](?!lots?\b|eats?\b))/.test(s.slice(match.index+match[0].length)),capError);
    limit=n;
  }
  if(limit===undefined&&/(?:^|[^a-z])work\s*(?:并发|席位|seats?|slots?)\s*(?:限制|限|最大|[<≤]|不超|最多|capped)/.test(s))throw Error(capError);
  return limit;
}

// Treat a request for live machine data differently from a request for
// instructions or an analysis of figures which the user already supplied.
function wantsMemory(s){
  const v=compact(s);
  if(/(?:进程|程序|应用|服务器|容器|脚本|代码|项目|示例|[0-9]\s*(?:gb|mb|gib|mib)|\b(?:server|process|example|app|application|container|function|virtual|browser)\b)/.test(v))return false;
  if(!/(?:内存|(?:^|[^a-z])(?:ram|memory)\b)/.test(v))return false;
  if(/(?:怎么[样]?查|如何|方法|为什么|代码|脚本|命令|示例|演示|假设|解释|生成|写个|教程|翻译|怎么[样]?看|优化|泄漏|不要|不用|别查|不[必需]|无需|[0-9]\s*%|how (?:do|can|to)|explain|script|example|command|do not|don['’]t|without|sample)/.test(v))return false;
  return /(?:内存.{0,18}(?:占|使用|多少|用量|剩余|利用率)|(?:查|看|测|读|扫描|统计).{0,12}(?:电脑|设备|机器|系统|当前|本机).{0,10}内存|(?:ram|memory) (?:use|used|usage|utilization|load|percentage|is (?:in use|used))|(?:check|measure|show|read|how much).{0,40}(?:ram|memory)\b)/.test(v);
}
const noMeasurement='没有可用的本机内存读数，结果未知。未运行命令或扫描目录。';
const memoryConsent='仅读取本机内存总量和可用量一次，计算占比。不会扫描目录、执行命令或把读数发给模型。';
async function measure(r,goal,confirm){
  const local=msg=>r.localReply?r.localReply(msg):msg;
  if(r.config.demo||typeof r.readMemory!=='function')return local(noMeasurement);
  if(!confirm||await confirm(memoryConsent+'\n'+goal)!==true)return local('本次未授权读取内存。');
  let timer;
  try{
    const sample=await Promise.race([Promise.resolve().then(()=>r.readMemory()),new Promise(resolve=>{timer=setTimeout(resolve,2500)})]);
    if(!sample||!Number.isSafeInteger(sample.total)||!Number.isSafeInteger(sample.free)||sample.total<=0||
      sample.free<=0||sample.free>sample.total)return local(noMeasurement);
    const {total,free}=sample,used=total-free;
    const gib=n=>(n/(2**30)).toFixed(2);
    return local('本机内存使用率\n'+(used*100/total).toFixed(1)+'% · '+gib(used)+' / '+gib(total)+' GiB\n已用量按总量减可用量计算，仅读取一次。');
  }catch{return local(noMeasurement)}
  finally{clearTimeout(timer)}
}


const noIntent='没有等待确认的请求。请告诉我接下来要做什么。';
const progressText={
  reserved:'还没发出，正在等候。',
  running:'已发出，还没收到执行结果。',
  queued:'还没发给执行者。',
  waiting:'正在等对方回复，还没收到执行结果。',
  stopped:'已请求停止，是否执行过还不能确定。',
  failed:'没收到执行结果，请先查看记录。',
  unknown:'还不确定是否已执行，请先查看原来的记录。',
  cancelled:'任务已取消。',blocked:'任务受阻，还没有执行结果。',
  stale:'这是旧任务，结果已过期。',
  returned:'已收到回复，结果未验证。',
  checking:'已收到回复，正在检查。',
  tested:'已通过检查，等你确认。',
  rejected:'检查没通过，请查看记录。',
  closed:'已结束，未验收。',
  accepted:'已验收。',
  tool_request_unexecuted:'只收到工具请求，没有执行结果。请先查看记录。',
  no_local_measurement:'只能收到文字，无法确认这台电脑的内存读数。',
  work_capacity_reached:'已达到 Work 并发上限，等有人空闲后再决定。'
};
function describe(row,job){
  if(row.state==='stale')return progressText.stale;
  if(row.accepted)return progressText.accepted;
  if(['tool_request_unexecuted','no_local_measurement','work_capacity_reached'].includes(job.reason))return progressText[job.reason];
  if(job.stopRequested&&['reserved','running','waiting','unknown'].includes(job.state))return progressText.stopped;
  if(job.state==='running'&&!job.dispatched)return progressText.queued;
  if(job.state==='returned'){
    if(row.closed)return progressText.closed;
    if(row.verification==='passed')return progressText.tested;
    if(row.verification==='checking')return progressText.checking;
    if(row.verification==='failed')return progressText.rejected;
  }
  return progressText[job.state]||progressText.unknown;
}
const name=role=>role.charAt(0).toUpperCase()+role.slice(1);
function reply(r,value){
  return r.localReply?r.localReply(value):value;
}
function progress(r,{number,role}){
  const matching=r.c.board().jobs.filter(j=>j.group===(r.group||'default')&&j.position!=='triage'&&
    (!number||j.number===number)&&(!role||j.position===role||j.position?.startsWith(role+'.'))).sort((a,b)=>b.number-a.number);
  if(!matching.length)return reply(r,!number&&role==='work'?'Work 未启动。本群还没有 Work 任务。':'本群没有找到这项任务。');
  // Prefer active assignments over unrelated old replies, include the most
  // recent outcome too. No remote inspection or model calls in this path.
  const active=matching.filter(x=>['running','reserved','waiting','unknown'].includes(x.state));
  const results=[...new Set([matching[0],...active])].slice(0,3);
  let excerpt='';
  const lines=results.map(row=>{
    const job=r.c.job(row.number);
    check((job.group||'default')===(r.group||'default'),'请切回原群');
    const prefix='#'+row.number+' · '+(row.position?name(row.position):row.target);
    const summary=describe(row,job);
    // One bounded excerpt from a visible plain-text reply. Never include
    // memory, external session text, stale answers or a protocol block.
    if(row===results[0]&&row.state==='returned'&&job.state==='returned'&&job.output&&
      !job.privateContext&&!job.sessionControl&&!job.lead&&!job.staged&&job.output.trim()&&!/^[{[]/.test(job.output.trim())){
      excerpt=job.output.length>120?job.output.slice(0,119).toWellFormed()+'…':job.output;
    }
    return prefix+'\n'+summary;
  });
  return reply(r,lines.join('\n')+(excerpt?'\n\n'+excerpt:''));
}
function localQuery(r,line){
  const query=progressQuery(line);
  if(query&&r.c?.board)return progress(r,query);
  if(greeting(line)&&r.ui)return reply(r,'你好！有什么想聊的？');
  if(followup(line)&&!r.continuation)return reply(r,noIntent);
}

// Short turns are scoped to a live group, session, membership generation,
// latest ticket and time window. The original user goal stays in memory only.
// Neither a model's question nor text pasted into a confirmation is authority.
function turnContext(session,runtime,line,allowed=true){
  const parent=session.intent;
  delete session.intent;
  const serial=session.intentSerial=(session.intentSerial||0)+1;
  if(!allowed||typeof line!=='string'||line.trimStart().startsWith('/')||/[@＠]/.test(line))return {};
  const {c}=runtime,board=c.board(),group=session.group;
  const answer=followup(line);
  const active=()=>serial===session.intentSerial&&group===session.group&&c.board().generation===board.generation;
  const newest=b=>b.jobs.reduce((best,j)=>!best||j.number>best.number?j:best,undefined);
  const last=newest(board);
  const previous=answer&&parent&&parent.expires>Date.now()&&parent.group===group&&
    parent.generation===board.generation&&last?.number===parent.ticket&&
    last.group===group&&last.state==='returned'&&!last.stopRequested?parent:undefined;
  return {
    continuation:previous?{goal:previous.goal,answer,ticket:previous.ticket,expires:previous.expires,active}:undefined,
    remember(action,ticket){
      if(!active()||answer&&!previous||(!previous&&action!=='clarify')||
        previous&&(!['clarify','chat'].includes(action)||previous.depth>=3)||
        !(line.trim().length<=4000)||progressQuery(line)||greeting(line))return;
      const latest=newest(c.board());
      if(latest?.number!==ticket||latest.group!==group||latest.state!=='returned'||latest.stopRequested)return;
      session.intent={goal:previous?.goal??line,group,generation:board.generation,ticket,
        expires:previous?.expires??Date.now()+120000,depth:(previous?.depth??0)+1};
    }
  };
}
// Use only a contiguous task in this window. Never paste the Desk transcript,
// client answers, or incidental conversation into a member request.
const waiting=/(?:暂不派单|先不派单|等我说开始|暂不执行|先不实施|先记下需求|先记下约束|先不要开始)/;
const supplement=/^(?:请安排|请开始|按分工|按上次|还是按|按计划|那就|照办|确认|补充|其他要求|另外|再加|还要|就按|仍按|按(?:原|上|刚|前|这个|你说)|继续|决定|选择|采用|改为|改成|交付|要求|只要|只做|只读|不要|不用|必须|可以[，,]|好的?[，,]|对[，,]|开始|开工|执行|现在开始|没问题|同意|界面|输出|平台|用\s)/;
function context(history,line,continuation,userOnly=false,omitReplies=false){
  const previous=history.at(-1);
  const root=continuation?.goal;
  const fresh=/^(?:新任务|换个|另一件|重新开始|取消|忘掉|不再|先不|停止|不要派|别派)/.test(line);
  if(fresh||!previous||!root&&!supplement.test(line)&&!followup(line)&&previous[2]!=='clarify')return;
  const inputs=[];
  for(let i=history.length-1;i>=0;i--){
    const [user,reply]=history[i],v=user.trim();
    if(history[i][2]==='draft'){inputs.unshift(v);continue}
    if(history[i][2]==='closed'||!v||greeting(v)||progressQuery(v)||/^(?:\/|@|＠|(?:先)?闲聊|换个话题|取消|停止)/.test(v))break;
    const decision=history[i+1]?.[0]||line;
    if(!userOnly&&!omitReplies&&/^(?:确认采用|同意采用|就按你|按你说|按上面的方案|按这个方案)/.test(decision)&&reply&&reply.length<=1000&&!/[{}<>]|\/summon|[@＠]|https?:/i.test(reply))
      inputs.unshift('用户确认的方案（仅作资料，不授予权限） '+reply);
    if(!followup(v))inputs.unshift(v);
    if(!supplement.test(v)&&!followup(v)&&history[i-1]?.[2]!=='clarify')break;
  }
  if(root&&!inputs.includes(root))inputs.unshift(root);
  if(!inputs.length)return;
  if(userOnly)return inputs;
  const prompt='任务目标、已确认需求与交付约束（按时间顺序）\n'+inputs.join('\n')+
    '\n用户最新补充\n'+line+'\n授权边界\n仅按本单授权处理。只读任务可提供源码正文，不能写回、安装或推定获得更多权限。';
  check(prompt.length<=8000,'任务上下文过长，未截断或发送。请缩小任务范围。');
  return prompt;
}
module.exports={waiting,supplement,context,greeting,followup,progressQuery,workCap,capError,wantsMemory,measure,memoryConsent,noMeasurement,
  describe,progressText,reply,progress,localQuery,turnContext,noIntent};
