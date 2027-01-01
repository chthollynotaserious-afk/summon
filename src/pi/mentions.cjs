'use strict';
const {check}=require('../store.cjs');
const {builtins}=require('./clients.cjs');

const clarify='未派发，请澄清收件人和执行顺序，或分步派发。';
const quoted={'“':'”','‘':'’','「':'」','『':'』','《':'》','"':'"',"'":"'"};
const data='\uFFFC';
const apostrophe=(s,i)=>/['’]/.test(s[i])&&/[a-z]/i.test(s[i-1]||'')&&/[a-z]/i.test(s[i+1]||'');

// Only scan the user's request. A literal is an opaque token, not whitespace:
// removing it could join words or turn an example into a list of recipients.
function visible(line){
  let result='',end='',from=0;
  const literals=[];
  for(let i=0;i<line.length;){
    const ch=line[i];
    if(end){
      if(line.startsWith(end,i)&&!apostrophe(line,i)){i+=end.length;end='';literals.push(line.slice(from,i))}
      else i++;
      continue;
    }
    if((!i||line[i-1]==='\n')&&/^[ \t]*[>＞]/.test(line.slice(i))){
      const nl=line.indexOf('\n',i);
      result+=data;literals.push(line.slice(i,nl<0?undefined:nl));
      if(nl<0)break;
      i=nl;
      continue;
    }
    from=i;
    if(ch==='\x60'||line.startsWith('~~~',i)){
      let j=i+1;
      while(line[j]===ch)j++;
      end=line.slice(i,j);
      i=j;
    }else if(quoted[ch]&&!apostrophe(line,i)){
      end=quoted[ch];i++;
    }else{
      result+=ch;i++;continue;
    }
    result+=data;
  }
  // Put the hidden literals back into a slice of the visible text.
  const restore=(s,at)=>{
    if(result.split(data).length-1!==literals.length)return s;
    let n=result.slice(0,at).split(data).length-1;
    return s.split(data).reduce((a,b)=>a+literals[n++]+b);
  };
  return {text:result,unclosed:!!end,restore};
}

function scan(line){
  // Exclude mailboxes, never a second address stuck to the first one.
  const source=line.replace(/(?<![\w.%+@＠-])[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/gi,data);
  const {text,unclosed}=visible(source),refs=[];
  for(const m of text.matchAll(/[@＠]([a-z0-9_-]+(?:\.[a-z0-9_-]+)*)?/gi)){
    refs.push({name:m[1]?.toLowerCase(),start:m.index,end:m.index+m[0].length});
  }
  const prefix=refs.length?text.slice(0,refs[0].start):'';
  const task=refs.length?text.slice(refs.at(-1).end).trimStart().replace(/^[,，、:：]\s*/,''):text;
  const reported=/(?:转述|引用|原话|写道|说[过道]?|提到|解释|举例|例子|例如|示例|样例|假设|转发如下|\b(?:quotes?|quoted|said|says|wrote|example|report)\b)/i;
  // A quoted or reported address is not an unaddressed prompt for Desk.
  const indirect=refs.length?unclosed||reported.test(prefix)||
    /^(?:说(?!明|说)[道过]?|写道|提到|是谁|(?:said|says|wrote)\b)/i.test(task):/[@＠]/.test(source);
  return {text,refs,prefix,task,indirect};
}

function resolve(ref,pins){
  const candidates=pins.filter(p=>ref.name==='gemini'&&p.target==='agy'?
    !p.model||/^gemini-/i.test(p.model):
    p.name===ref.name||p.target===ref.name||p.route.toLowerCase()===ref.name);
  if(ref.name&&candidates.length===1&&candidates[0].name!=='triage')return candidates[0].name;
}

// A grant must govern the whole list. An occurrence of "parallel" anywhere
// in the task, a noun such as 并行算法, or separate clauses cannot authorize it.
function independent({text,refs,prefix,task}){
  if(!/^(?:请(?:让|安排|帮忙)?|麻烦|让|please)?$/i.test(prefix.trim()))return false;
  for(let i=1;i<refs.length;i++){
    const gap=text.slice(refs[i-1].end,refs[i].start);
    if(!gap||!/^(?:[、,，&＆+＋]|和|与|及|以及|跟|and)?$/i.test(gap.trim()))return false;
  }
  const zh=/^(?:请\s*)?(?:各自(?:独立)?|分别(?:独立)?|并行|独立)\s*(?:检查|查|核对|复核|审查|审核|审阅|评审|验收|验证|测试|分析|排查|处理|执行|完成|实现|编写|写|给出|提交|回答|总结|评估|看看|看|跑|做|交付|调查|阅读|review\b)/i;
  const action='(?:review|check|verify|audit|test|inspect|analyse|analyze|work|run|implement|compare|assess)';
  const how='(?:independently|separately|in parallel)';
  const en=new RegExp('^(?:please\\s+)?(?:'+how+'\\s+'+action+'|'+action+'\\s+'+how+')\\b','i');
  return (zh.test(task)||en.test(task))&&!/[?？]/.test(task);
}

// Vetoes can only *narrow* a grant. Test the object of negation so task
// restrictions ("不要改文件", "don't deploy") remain part of the prompt.
const negative=/(?:不(?:要|能|用|必|得|许|该|可|需(?:要)?)?|(?:无|毋)[需须]|(?<!分)别|甭|勿|禁止|拒绝|取消|撤销|暂停|停止)(?:再|先|立即|直接|同时|现在|这次|真的|急着|把任务)?/g;
const negativeEn=/\b(?:not|never|no(?: need to)?|cannot|\w+n't|cancel|stop) (?:(?:ever|yet|actually|immediately) )?/gi;
function withheld(zh,en,single){
  for(const m of zh.matchAll(negative)){
    const object=zh.slice(m.index+m[0].length);
    // A named recipient can be told to complete the job without help.
    // With no addressee this also withholds permission to consult Desk.
    if(!single&&/^找人/.test(object))return true;
    if(/^(?:问诊|desk|通知|打扰|转派|调用(?:任何|真实|外部)?(?:大?模型|AI|CLI))/i.test(object))return true;
    // "不启动真实服务" leaves a concrete system alone. It does not withhold the
    // assignment, as "不启动" or "不启动任务" does.
    if(/^(?:启动|重启|开启|运行)(?:任何|其他|其它|真实|真正|线上|生产|本地|本机|后台|后端|外部|现有|实际|的)*(?:服务(?:器|端|进程)?|后端|网关|数据库|容器|虚拟机|浏览器|守护进程|进程|应用|程序|客户端|模拟器|实例)(?=$|[，,。；;！!、）)]|和|或|与|及)/.test(object))continue;
    if(/^(?:派|发(?:给|送(?!邮件)|出|[，。！；]|$)|转交|分派|下发|交给|给|让|安排|启动|开始|开工|参与|参加|接收|接单)/.test(object))return true;
    // "其他文件不动" next to a real change says what to leave alone. "这个功能不做"
    // or a sentence with nothing else to do still withholds the work.
    const parts=zh.split(/[，,。！!；;：:？?]/),before=zh.slice(0,m.index).split(/[，,。！!；;：:？?]/);
    if(/^不/.test(m[0])&&/^[动碰](?:[，,。；;！!]|$)/.test(object)&&/(?:文件|代码|内容|部分|逻辑|接口|地方|样式|功能|注释|配置|测试|文字|布局|其他|其它|其余|别的|别处)(?:都|也|均|一律|全部|全都|先)?$/.test(before.at(-1))&&
      parts.some((s,i)=>i!==before.length-1&&/改|修|加|换|删|写|调|补|实现|优化|增/.test(s)&&!/不|别|勿|禁止/.test(s)))continue;
    // A negated action without an object withholds the assignment. With
    // a concrete object it may narrow the task ("不必看附录", "不要查密码").
    if(/^(?:执行|做|动|跑|处理|查|检查|看|碰|复核|核对|接手|审查|审核|评审|跟进)(?:任务|派单|工作|手|这|了|[，。！；,.;!]|$)/.test(object))return true;
    if(/^(?:各自|分别|独立|同时|一起|并行|并发|分开)/.test(object)&&
      !/(?:为什么|为何)$/.test(zh.slice(Math.max(0,m.index-3),m.index)))return true;
  }
  for(const m of en.matchAll(negativeEn)){
    const object=en.slice(m.index+m[0].length);
    if(/^(?:triage|(?:ask|call|use|consult) (?:(?:the|any|a|another) )?(?:desk|model|llm)|(?:model|llm) calls?)\b/i.test(object))return true;
    if(/^(?:start|restart|launch|run) (?:(?:the|any|a|an|real|live|production|local|actual|backend|background|external) )*(?:servers?|services?|backend|gateway|database|containers?|browser|daemon|process(?:es)?|app|application|instance)\b/i.test(object))continue;
    if(/^(?:send|dispatch|assign|forward|notify|involve|start|proceed|go ahead|participate|messages? to|do this|approved?|now|both|in parallel|parallel|independently|separately|together|simultaneously|at once)\b/i.test(object))return true;
    if(/^work\b/i.test(object)&&/\bdoes $/i.test(en.slice(0,m.index)))continue;
    if(/^(?:run|work|execute|review|check|inspect|audit|verify)(?:[.,;!]|$| (?:this|it|in parallel|independently|separately|yet|together)\b)/i.test(object))return true;
  }
  return false;
}

// A valid initial imperative does not authorize a later exception, waiting
// condition or withdrawal. Resolve bare names in later clauses for vetoes
// only. They can never add a recipient (including through Desk).
function qualified({refs,task,prefix,text},pins){
  const names=new Set([...builtins,'gemini','lead','review','work',...refs.map(r=>r.name),
    ...pins.flatMap(p=>[p.name,p.target,p.route?.toLowerCase()])]);
  // Arbitrary profile and route aliases can be ordinary words (e.g. A,
  // work, review). Only use the marked copy for recipient-specific tests.
  const en=task.replace(/’/g,"'").replace(/\s+/g,' ');
  const zh=task.replace(/\s+/g,'');
  const mark=s=>s.replace(/\b[\w-]+(?:\.[\w-]+)*\b/g,word=>names.has(word.toLowerCase())?'@':word);
  const marked=mark(en);
  const compact=marked.replace(/\s+/g,'');
  if(/@(?:留到|等候|先做|后做|待命|候补|备用|延后|暂缓|优先(?!级)|等@)|@(?:is|stays?)?(?:onstandby|exempt|deferred)/i.test(compact))return true;
  // A partial list is not a single-target request. Preserve ordinary
  // references in the object of a task ("检查 Claude 的错误日志").
  if(/(?:只|仅)?(?:让|交给|发给|委托|派给|指派|交由|通知|安排|联系|转给)@|(?:只|仅|请)给@/.test(compact))return true;
  if(/\b(?:let|ask|involve|notify) @|\b(?:assign|send|dispatch|forward) (?:this |it |that )?to @/i.test(marked))return true;
  if(!refs.length&&/^(?:请|麻烦|让|please)?@(?:和|与|及|以及|或|and|or|[、,，&＆+＋])@/i.test(compact))return true;
  if(!refs.length&&/^(?:请|麻烦|让|please)?@(?:请|先|现在)?(?:查看|检查|复核|处理|核对|执行|审阅|评审|看看|review|check|inspect|verify)/i.test(compact))return true;
  if(refs.length){
    const lead=mark(prefix).replace(/\s+/g,'');
    const rest=mark(text.slice(refs.at(-1).end)).replace(/\s+/g,'');
    if(/@(?:和|与|跟|及|以及|或|and|or|[、,，&＆+＋])$/i.test(lead)||
       /^(?:和|与|跟|及|以及|或|and|or|[、,，&＆+＋])@/i.test(rest))return true;
  }
  if(/(?:待|须|需先|取决于|经|获得)(?:[^，。；,.;!！]{0,30})(?:批准|授权|同意|许可|点头|确认|通知|签字|放行)|方可(?:执行|开始|开工|处理|检查|派发)/.test(zh))return true;
  if(/(?:收回|撤回|作废)(?:这|上|本|刚|请求|指令|命令|派单)|(?:只是|仅为|仅作|纯属|仅供)(?:个|一个)?(?:引用|演示|示范|标题|转述|举例|说明用)|的意思是(?:什么|啥)/.test(zh))return true;
  if(/(?:忽略|跳过|去掉|略过|无需通知|不通知|别通知|排除|不含)@|(?:只|仅)(?:通知|安排|联系|邀请|抄送)|@(?:这次|本次|先|暂时)?(?:除外|不在|例外|跳过|不参加|不算|免了|除名|待命|仅作备选|只是备选)/.test(compact))return true;
  if(/\b(?:subject to|provided that|conditional on|contingent on|upon approval|approval (?:is )?required|take turns|one by one|one at a time)\b/i.test(en))return true;
  if(/\b(?:withdraw|revoke|retract|rescind) (?:my |this |the |that )?(?:request|permission|consent|order|instruction|approval)\b|\b(?:not|just|merely) (?:a |an )?(?:request|quote|command|order|illustration|suggestion)\b/i.test(en))return true;
  if(/\b(?:leave|skip|omit|except|excluding|without|exclude) @(?=$|[.,;!?，。；]| (?:out|for|this|from|now|today)\b)|@ (?:is |should be |must be )?(?:exempt|excluded|omitted|left out|not involved|should not)\b/i.test(marked))return true;
  return false;
}

// An explicit single addressee may be asked to evaluate a condition and
// supply a result in either case. This exception can never grant fan-out,
// pending consent, or a hand-off. A bare conditional remains ambiguous.
function taskBranches(task,mixed){
  if(/授权|批准|审批|许可|获准|签字|同意|通知|发给|交给|委托|转交|派发|派单|待命|开始|开工|动手|等我|我(?:说|确认)|\b(?:i|we|approve\w*|approval|authori[sz]\w*|permission|dispatch|assign|send|wait|consent|start|proceed)\b/i.test(task))return false;
  // /mixed explicitly assigns verification of the premise to the Lead.
  // A negative finding is already a defined outcome of that protocol.
  if(mixed&&/^(?:请)?(?:若|如果)(?:前提|验证|假设|测试|核验|检查)(?:成立|为真|通过|成功)[，,]?(?:就|则)?(?:交付|输出|报告|给出|说明)/.test(task.replace(/\s+/g,'')))return true;
  const branches=task.split(/否则|\b(?:otherwise|else)\b/i);
  if(branches.length!==2||branches.some(s=>!s.trim()))return false;
  return branches.every(s=>/交付|输出|保留|说明|报告|列出|给出|回答|返回|解释|总结|\b(?:deliver|output|explain|report|summari[sz]e|list|show|return|describe)\b/i.test(s));
}

// A list grants one shared task. An unrelated follow-up sentence does not
// inherit that grant. Admit task details and concrete constraints, keeping
// quoted examples and code opaque. This rule also covers explicit terminal
// member lists, whose recipients are outside the task string.
function sharedTask(task){
  const parts=task.replace(/’/g,"'").split(/(?:[，,。！!；;\n]|[—–]+|\.(?=\s|$)|但(?:是)?|不过|然而|\b(?:but|however|instead)\b)+/i);
  const more=/^(?:请|并请|并|再请)?(?:给出|列出|说明|解释|指出|写出|标注|输出|报告|概括|归纳|总结|对比|比较|附上|提供|包含|核对|复核|检查|验证|分析|补充|回答|重点检查|关注|聚焦|覆盖|保留|参考|使用|忽略|跳过)/;
  const negativeTask=/^(?:请|注意|先|都|均|也|请先|失败时?)?(?:不(?:要|用|必|得|允许|可|需要)?|别|勿|严禁|禁止|无需|避免)(?:同时|真的|直接|擅自|额外|实际|随意)?/;
  const operation=/^(?:改|更改|修改|修复|重构|变更|覆盖|运行|执行|部署|发(?:布|邮件)|上传|下载|记录|提交|合并|推送|写|动|删|碰|创建|安装|查|访问|收集|泄露|打印|复制|重试|读|看|扫|保存|操作|停止|调试|调用|测试|打开|联网|外发)/;
  const outputEn=/^(?:please )?(?:read[ -]only|report|list|include|explain|describe|show|give|summari[sz]e|compare|check|highlight|verify|focus on|skip|ignore)\b/i;
  const constraintEn=/^(?:please )?(?:do not |don't |no need to |never |avoid )(?:edit|change|modify|touch|read|inspect|delete|write|run|execute|push|merge|deploy|install|publish|share|access|collect|print|log|save|update|remove|upload|copy|use|open|commit)\b/i;
  return parts.slice(1).every(part=>{
    const clause=part.trim().replace(/\s+/g,' ');
    const zh=clause.replace(/\s+/g,'');
    return !clause||zh===data||/^(?:只读|仅读)$/.test(zh)||more.test(zh)||
      /^(?:只|仅)(?:回复|回答|输出)(?:数字|结果|结论|答案|\uFFFC(?:或\uFFFC)?)$/.test(zh)||
      negativeTask.test(zh)&&operation.test(zh.replace(negativeTask,''))||outputEn.test(clause)||constraintEn.test(clause);
  });
}

function veto(input,group){
  const {text,refs}=input;
  const zh=text.replace(/\s+/g,'');
  const en=text.replace(/’/g,"'").replace(/\s+/g,' ');
  // Asking to talk before any work starts is a message for Desk. Nothing is
  // assigned by it, so "别开工" here is not a reason to refuse the words.
  const talk=!refs.length&&!group&&/讨论|商量|商议|聊聊|聊一下|聊一聊|聊下|想一想|研究一下|做个?计划|出个?(?:计划|方案)/.test(zh);
  const heard=talk?zh.replace(/(?:先|暂时|请)*(?:别|不要|先不|不用|不)(?:急着|先)?(?:开工|动手|开始|执行|改文件|改代码)/g,''):zh;
  const discuss=!refs.length&&!group&&/\b(?:discuss|talk (?:it|this) (?:over|through)|talk first|brainstorm)\b/i.test(en);
  const heardEn=discuss?en.replace(/\b(?:do not|don't) (?:start|begin|proceed|work)(?: (?:yet|now|on it|on this))?/gi,''):en;
  return withheld(heard,heardEn,!group&&refs.length===1);
}
function conflict(input,group,pins=[],mixed=false){
  const {text,prefix,refs,task}=input;
  const zh=text.replace(/\s+/g,'');
  const en=text.replace(/’/g,"'").replace(/\s+/g,' ');
  if(veto(input,group)||qualified(input,pins))return true;
  if(group&&!sharedTask(task))return true;
  if(/^(?:(?:请|先|暂时)?(?:等我|等确认|等批准|除非|仅在|只有当)|(?:until|wait for|only after|unless|provided that)\b)/i.test(task))return true;
  if(/^(?:请|先|暂时)?(?:若|如果|if\b)/i.test(task)&&
     (group||refs.length>1||(!mixed&&!refs.length)||!taskBranches(task,mixed)))return true;
  // Qualifiers on the addressee apply even if aliases collapse to one pin.
  if(refs.length){
    if(/不|别|勿|禁止|除外|排除|若|如果|除非|才|再给|等到|请问|\b(?:not|never|unless|if|except|exclude|after|before)\b|n['’]t\b/i.test(prefix))return true;
    if(!task&&!text.slice(refs[0].end,refs.at(-1).start).replace(/[@＠][\w.-]+|和|与|[\s、,，]/g,''))return true;
  }
  // A bare name in a dependent hand-off must not turn into a simple
  // leading @provider request or into an unaddressed Desk turn.
  if(/(?:失败|通过|完成|成功)(?:时|后)?(?:才|再)(?:给|让|发|交|转|由)/.test(zh))return true;
  const participants=text.match(/\b(?:codex|claude|agy|gemini|ds|kimi|lead)\b/gi)||[];
  if(!group&&refs.length<2&&participants.length<2)return false;

  const sequence=/顺序|先后|串行|依次|逐[个一]|轮流|挨个|一次一[个人位]|错开|排队|接在.{1,24}后|再由|然后|随后|接着|之后|之前|完成后|结束后|才交|才发|再[给让派发]|先[^。；!！]{0,48}再|[→⇒]|->/;
  const conditional=/如果|假如|除非|若|前提|仅在|仅当|未经|未获|尚未|获批后|还没|才|先等|等(?:待|我|他|她|确认|批准|通知|前)|等[^。；!！]{0,40}再|(?:同意|确认|批准|授权|通过|成功|失败)[了时后才](?!的)/;
  const subset=/(?:前|后)(?:者|一位)|第[一二12](?:个|人|位)|(?:只|仅)(?:需要?|有|由|让|给|发|交|派|请|准|允许|限|用一个)|排除|除外|旁听|暂缓|撤销|取消|等等|(?:先|暂时?)不用/;
  const uncertain=/(?:别|不要|勿|禁止)$|示例|例子|反例|不是命令|说法|提议|也许|是否|是不是|吗[。！!…]*$|忽略上|撤回|暂不/;
  if(sequence.test(zh)||conditional.test(zh)||subset.test(zh)||uncertain.test(zh))return true;
  if(/\b(?:if|unless|once|pending|until|before|after|first|then|later|sequentially|sequential|serially|in sequence|in series|one at a time|wait|hold)\b/i.test(en))return true;
  return /\b(?:except|exclude|(?<!read[ -])only|instead|but not|cancel|example|hypothetical|ignore that)\b/i.test(en);
}

function mentions(line,pins,dispatch=false,mixed=false){
  const input=scan(line);
  if(input.indirect){check(!dispatch,clarify);return []}
  const names=new Set(input.refs.map(ref=>resolve(ref,pins)));
  check(!names.has(undefined)&&names.size<=2,clarify);
  check(!conflict(input,names.size>1,pins,mixed),clarify);
  if(names.size>1)check(independent(input),clarify);
  return [...names];
}

// Commands have a destination of their own. Never silently discard an
// incompatible mention, send just the first one, or fall back to the focus.
function compatible(line,{target,position,pins,group=false,mixed=false}={}){
  const input=scan(line);
  if(input.indirect||conflict(input,group,pins,mixed))return false;
  if(!input.refs.length)return true;
  if(group)return false;
  if(position)return input.refs.every(ref=>resolve(ref,pins)===position);
  if(input.refs.some(ref=>ref.name==='gemini')&&pins?.some(p=>p.target==='agy'&&p.model&&!/^gemini-/i.test(p.model)))return false;
  return !!target&&input.refs.every(ref=>(ref.name==='gemini'?'agy':ref.name)===target);
}
// Natural address lists apply only to the desktop composer. Commands and
// handoffs keep their separate, explicit recipient rules.
function desktopPair(line,pins){
  const input=scan(line),{refs,prefix,indirect,text,task}=input;
  if(indirect||refs.length!==2||/[\r\n]/.test(text.slice(0,refs[1].end))||!task||/[\uFFFC]/.test(task))return;
  const names=refs.map(r=>resolve(r,pins));
  if(!names.every(Boolean)||names[0]===names[1])return;
  const gap=text.slice(refs[0].end,refs[1].start).trim();
  const ordered=/^(?:请)?先$/.test(prefix.trim())&&/^[，,]?(?:再|然后|后)$/.test(gap);
  if(!ordered&&!independent({...input,task:'各自检查'}))return;
  const serial=/^(?:请)?(?:按顺序|依次|串行|逐个|先后|按点名顺序|in order\b|sequentially\b)[，,:：\s]*/i.exec(task);
  const body=task.slice(serial?.[0].length||0).trim();
  if(!body||/^(?:谁|哪|如何|怎么|为什么|who\b|which\b|how\b|why\b)/i.test(body)||/^(?:先|等|暂|请问|能否|可以并行|可否|是否|不要|别|勿|禁止|如果|假设|只让|只给|的)/.test(body)||
    /(?:串行|依次|并行|顺序|各自|分别|同时|独立|先后).*[?？]/.test(body)||
    /(?:[?？].+|并行算法|并行处理吗|并发执行吗|按次序|改为|不要并发)/.test(body))return;
  if((serial||ordered)&&/各自|并行|分别|同时|独立|in parallel/i.test(body))return;
  const normalized=scan('@'+refs[0].name+' @'+refs[1].name+' '+body.replace(/[?？]$/,''));
  if(conflict(normalized,true,pins))return;
  return {names,serial:!!(ordered||serial),body};
}
module.exports={visible,withholds:line=>veto(scan(line),false),desktopPair,resolve,mentions,compatible,clarify};
