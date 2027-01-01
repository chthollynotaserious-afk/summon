'use strict';
const {check}=require('../store.cjs');
const address=require('./mentions.cjs');
const norm=s=>s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
function aliases(p,r,notes){
  const model=p.model||r?.model||'',base=model.split('/').pop();
  const names=[p.name,p.target,p.route,r?.target,model,base,r?.cli?.label,r?.cli?.id,p.nickname,r?.nickname,notes?.alias?.(p),
    ...(base.match(/[a-z]{3,}/ig)||[]).filter(x=>!/^(?:low|medium|high|default|mini|flash|plus|pro|latest|preview|text)$/i.test(x))];
  return [...new Set(names.filter(x=>typeof x==='string'&&x.trim()&&x.length<=120).map(norm))];
}
const blind=/盲审|独立(?:地)?(?:评审|审核|复核|审查|评估|验收)|blind\s+review/i;
const verb='(?:负责|盘点|来做|做|修改|修复|修正|改写|改动|优化|调整|重构|补充|补|改(?![派用成为])|承担|担任|设计|开发|实现|编写|写|分析|处理|调研|核对|检查|复核|审查|评审|审核|独立|盲审|出测试|给出|提供|整理|读取|验证|测试|[：:])';
const escape=s=>s.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&').replace(/ /g,'\\s+');
// A reported request or an approval condition never authorizes a dispatch.
// Quoted instructions are data. A direct request can still ask to analyze them.
function discussionOnly(input){
  const text=require('./mentions.cjs').visible(input).text.normalize('NFKC');
  if(!/(?:让|派单|派活|转交|授权|批准|许可|审批|下发任务|调用|负责|分工|委派|\uFFFC)/.test(text))return false;
  if(/(?:不要|别|不用|不必|无需|并非|不是)(?:真的|马上|急着)?(?:派单|派活|下发任务|调用(?:成员|代理|工具))/.test(text))return true;
  if(/(?:不要|别|不用|不必|勿|不能|不应|暂不|不)(?:再|去|真的)?(?:让|叫|请|由)\s*(?:[他她它]|其|此人|对方|这人|[a-z])/i.test(text))return true;
  if(/(?:只是|仅是|不过是|仅仅是|仅作|只作)(?:一个|个)?(?:示例|例子|举例|样例|反例)/.test(text))return true;
  if(/(?:假设|假如|假定|设想|试想|比如|例如|举例|譬如|打个比方|想象|模拟)(?:一下|来说|说)?[，,：:\s]*(?:[你我他]们?)?\s*(?:让|请|由|叫)/.test(text))return true;
  if(/(?:讨论|商量|聊聊|举例|解释|分析|为什么|如何|说说|能否|如果|是否|关于)(?!后|再|完)[^。！!？?\n]{0,36}(?:让|获得用户授权)/.test(text))return true;
  if(/(?:文档|文件|材料|记录|消息|规范|注释|原话|原文|邮件|聊天|对话)(?:里|中|上)?(?:写着|写道|写了|说|提到|要求|载明|记载|称)[^。！？\n]{0,24}(?:让|请|由|\uFFFC)/.test(text))return true;
  if(/(?:据说|听说|转述|引述|转达|有人说|[他她]说|对方说)[^。！？\n]{0,24}(?:让|请|由|\uFFFC)/.test(text))return true;
  if(conditional(text))return true;
  return /(?:这句话|这两句话|这种说法|该句|这种措辞|\uFFFC)[^。！？\n]{0,20}(?:什么意思|怎么理解|如何理解|指什么|是什么意思)/.test(text);
}
function conditional(text){
  if(/(?:获得|取得|得到|等待|待|等|未经|未获|未取得|只有|需要|须先|经)[^。！？\n]{0,18}(?:授权|批准|同意|许可|审批)(?:后|之后|以后|再|才|方可|才能|[,；;\s]|不得|不能|不要|别)/.test(text))return true;
  if(/(?:让|请|由)[^。！？\n]{0,48}[,;]\s*(?:但|不过)?\s*(?:需|须|需要|待|等|要|获得|取得|经)[^。！？\n]{0,15}(?:授权|批准|同意|许可|审批)/.test(text))return true;
  return false;
}
// A seat is a constraint, not an action. Check both sides of a role
// assignment before splitting the sentence at names or conjunctions.
function roles(text){
  const role='(?:desk|triage|lead|work|review|秘书|主控|执行位|复核位)(?:[.][\\w-]+)?';
  return new RegExp('(?:只|仅|专门)?(?:做|负责|担任|当|改为|改成|是)\\s*'+role+'(?=$|[，,、。；;：:\\s])|(?:^|[，,、。；;：:\\s])'+role+'\\s*(?:全|全部|只|都)?(?:由|交给|改为|改成|给)','i').test(text);
}
function intent(input){
  const text=address.visible(input).text.normalize('NFKC');
  if(conditional(text)||address.withholds(input))return 'hold';
  if(discussionOnly(input))return /@/.test(text)?'hold':'talk';
  if(!/@/.test(text)){
    if(roles(text))return 'roles';
    // A tentative or interrogative request may mention an exact member
    // and a real verb. It still does not lock a recipient or authorize work.
    // In a direct request "建议" can name the requested deliverable. Keep
    // surrounding proposal markers, vetoes, questions and conditions intact.
    const stance=text.replace(/(?:给出|提出|提供|整理|写出|列出|撰写)\s*(?:一份|一些|可行的?|具体的?)?(?:修复|改进|整改|优化|调整|处理|修改|实施|设计|测试|操作|排查)?建议(?=$|[，,。；;！!、\s])/g,'');
    if(/(?:让|交给|派给|指派|分工|委托|安排|负责)/.test(text)&&
       /(?:是否|也许|或许|可能|不如|建议|考虑|打算|觉得|能否|可以吗|怎么样|如何|谁|[?？])/.test(stance))return 'propose';
  }
}
function parse(input,list){
  if(intent(input))return;
  const visible=require('./mentions.cjs').visible(input);
  const line=visible.text.replace(/^[@＠]desk[\s：:]+/i,'');
  if(!list.length||/^(?:如果|假设|举例|例如|示例|能否|是否|请问)|(?:不派单|不要派|别派|不要让|暂不|先别|不要执行|仅讨论|只讨论|不用派|无需派|未授权|取消派|禁止派|[？?]\s*$)/.test(line))return;
  const names=new Map();
  for(const x of list)for(const a of x.aliases||[x.name]){
    if(!names.has(a))names.set(a,[]);
    names.get(a).push(x);
  }
  const known=[...names.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|');
  if(!known)return;
  const matcher=new RegExp('(?:^|[，,。；;、\\n：:\\s]|以及|和|与|由|让|请|交给|安排|指定|再|先|最后|然后|之后|接着)([ \\t]*[@＠]?('+known+'|[a-z][\\w.-]*))(?=\\s*(?:最后|来|先|再|只|进行|帮忙|去|直接|分别|独立地?)*'+verb+')','ig');
  // A drive letter or a web address is data, never the name of a member.
  const hits=[...line.matchAll(matcher)].filter(m=>!/^:[\\/]/.test(line.slice(m.index+m[0].length))).filter(m=>!/(?:采用|用|使用)\s*$/u.test(line.slice(0,m.index+1))||names.has(norm(m[2]))).map(m=>({name:norm(m[2]),at:m.index+m[0].length-m[1].length,end:m.index+m[0].length}));
  if(!hits.length||!hits.some(h=>names.has(h.name))&&!/[@＠]|指定|派给|交给|让|由|^[a-z][\w.-]*\s*(?:负责|做|担任|盲审)/i.test(line)&&hits.length<2)return;
  if(hits.length===1&&/^[＠@]/.test(line)&&!/^[@＠]desk/i.test(input)&&!blind.test(line)&&
    names.get(hits[0].name)?.some(x=>[x.name,x.target,x.route].includes(hits[0].name)))return;
  check(!/(?:不要|别让|不让|取消派|禁止派|不用派|无需派|除非|如果|假如|或者|二选一|只问|仅举例|不需要|能不能|能否|可否)/.test(line.slice(0,hits[0].end))&&!visible.unclosed,'请明确收件人与职责，未派发。');
  const parts=[];
  for(const [i,h] of hits.entries()){
    const found=names.get(h.name)||[];
    check(found.length,h.name+' 未匹配当前绑定的成员，请核对模型、昵称或岗位。未替换。');
    check(found.length===1,h.name+' 对应多个岗位 '+found.map(x=>x.name).join('、')+'，请指定其中一个。未派发。');
    const x=found[0];
    check(x.free||x.waitable,h.name+'（'+x.name+'）'+(x.why||'当前不可用')+'，未替换。');
    const before=line.slice(0,h.at).trimEnd();
    check(!/(?:不要|别|不用|无需|禁止|排除|取消|不让|或者|或|如果|除非)\s*(?:让|由|给)?$/.test(before),'分工有否定或条件，请分开说明。未派发。');
    const end=hits[i+1]?.at??line.length;
    const raw=line.slice(h.end,end).replace(/(?:[，,；;、。\s]|然后|之后|再让|再由|最后|接着|交给|由|请|再|和|与|让)+$/g,'').trim();
    // Names are found with quotations hidden; the member still gets the exact words.
    const start=visible.text.length-line.length+h.end,ask=visible.restore(raw,start+line.slice(h.end,end).indexOf(raw));
    check(raw.length&&ask.length<=600,'请把单人职责写在 600 字内。');
    const part={seat:x.name,route:x.route,ask,alias:h.name};
    if(blind.test(raw))part.blind=true;
    if(i&&/(?:再|然后|随后|最后|接着|完成后|交回后|之后|接手|基于前|根据前)[，,、；;。\s]*(?:让|由|交给|请)?$/.test(before)){
      part.after=(/最后(?:由|让)?$/.test(before)?parts:[parts.at(-1)]).map(p=>p.seat);
    }
    check(!parts.some(y=>y.seat===part.seat),h.name+' 有多段分工，请合并此成员的职责。');
    parts.push(part);
  }
  check(parts.length<=6,'一次最多安排六位成员。');
  check((line.match(/[@＠]/g)||[]).length<=hits.filter(h=>/[@＠]/.test(line.slice(h.at,h.end))).length,'有点名未明确职责，请逐位说明，未派发。');
  const extra=/(?:其余|其他|剩余|未指定|余下).{0,16}(?:安排|决定|调度|分配|自选|选人)|(?:自行|自主|按需|自由).{0,8}(?:安排|补充|调度|选人|分配)/.test(line);
  return {parts,extra};
}
function hint(plan){
  if(!plan)return '';
  return '\n用户锁定以下收件人与职责，必须用 gather 一次列全，不改派、不交换职责。after 指前置依赖，blind 为独立盲审，不能引用他人意见。'+
    (plan.extra?'仅未指定部分可按需补人。':'不要增加成员。')+JSON.stringify(plan.parts.map(({seat,ask,after,blind})=>({seat,ask,after,blind})));
}
function enforce(plan,parts,list){
  if(!plan)return parts;
  const locked=plan.parts.map(x=>{
    const seat=list.find(a=>a.name===x.seat);
    check(seat&&seat.route===x.route&&(seat.free||seat.waitable),x.alias+'（'+x.seat+'）'+(seat?.why||'成员绑定已变化')+'，未替换。');
    const suggested=parts.find(y=>y.seat===x.seat);
    return {seat:x.seat,ask:x.ask,...(x.blind?{blind:true}:{}),...(x.after?{after:x.after}:{}),
      ...(suggested?.see?{see:suggested.see}:{})};
  });
  const others=plan.extra?parts.filter(y=>!locked.some(x=>x.seat===y.seat)):[];
  return [...locked,...others];
}
// A reply to a pending card edits its parts only. Resolve against the
// existing aliases and never interpret unparsed text as another request.
function amend(input,list,parts){
  const visible=address.visible(input);
  const line=input.trim().replace(/[。.!！]$/,'').trim();
  const hint='请说明要改的岗位和职责，例如「把 Work 的任务改成核对清单」。未派发。 / Specify the seat and assignment.';
  if(/^(?:取消组队|撤销组队|拒绝组队|拒绝|cancel team|reject)$/i.test(line))return {op:'reject'};
  const kind=intent(input);
  check(!visible.unclosed&&!/[@＠\n]/.test(line)&&!['talk','hold','propose'].includes(kind)&&!/[?？]$/.test(line),hint);
  const resolve=raw=>{
    const name=norm(raw),seat=list.find(x=>x.name===name);
    if(seat)return seat.name;
    const matches=list.filter(x=>x.aliases?.includes(name));
    check(matches.length===1,hint);
    return matches[0].name;
  };
  const edits=[];
  if(kind==='roles'){
    for(const clause of line.split(/[，,；;]/)){
      const s=clause.trim(),a=/^(\S+?)\s*(?:只|仅|专门)?(?:做|负责|担任|当)\s*(\S+)$/i.exec(s);
      const b=/^(\S+?)\s*(?:全|全部|只|都)?(?:由|交给|给)\s*(\S+)$/i.exec(s);
      check(a||b,hint);
      const name=norm(a?a[2]:b[1]),actor=norm(a?a[1]:b[2]);
      const bound=list.find(p=>p.name===name&&p.aliases.includes(actor));
      check(bound&&parts.some(p=>p.seat===name),'当前岗位与指定成员不匹配，请明确本次职责。未改绑。 / Check the current binding.');
      edits.push({seat:name,why:clause.trim()});
    }
    return {op:'edit',edits};
  }
  let m=/^(?:移除|删除|去掉|remove\s+)\s*(\S+)$/i.exec(line);
  if(m)return {op:'remove',seat:resolve(m[1])};
  m=/^(?:添加|加入|增加|add\s+)\s*(\S+)(?:\s+(.+))?$/i.exec(line);
  if(m)return {op:'add',seat:resolve(m[1]),ask:m[2]};
  m=/^(?:让|请)?\s*(\S+?)\s*(不再等待|不用等|不等|等待|等)\s*([^\s，,]+)(?:[，,]\s*(.+))?$/.exec(line);
  if(m){
    const seat=resolve(m[1]),part=parts.find(p=>p.seat===seat),key=resolve(m[3]);
    check(part,hint);
    const after=new Set(part.after);
    if(m[2].startsWith('不'))check(after.delete(key),hint);
    else{check(seat!==key&&parts.some(p=>p.seat===key),hint);after.add(key)}
    return {op:'edit',edits:[{seat,after:[...after],ask:m[4]}]};
  }
  m=/^(?:请)?(?:把|将)?\s*(\S+?)\s*(?:的?(?:任务|职责|分工))?\s*(?:改成|改为|调整为|换成|[：:])\s*(.+)$/.exec(line)||
    /^change\s+(\S+)\s+to\s+(.+)$/i.exec(line);
  if(m)return {op:'edit',edits:[{seat:resolve(m[1]),ask:m[2]}]};
  const planned=parse(input,list);
  check(planned?.parts.length&&!planned.extra,hint);
  return {op:'edit',edits:planned.parts};
}
module.exports={amend,aliases,intent,discussionOnly,parse,hint,enforce};

