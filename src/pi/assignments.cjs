'use strict';
const {check}=require('../store.cjs');
const norm=s=>s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
function aliases(p,r,notes){
  const model=p.model||r?.model||'',base=model.split('/').pop();
  const names=[p.name,p.target,p.route,r?.target,model,base,r?.cli?.label,r?.cli?.id,p.nickname,r?.nickname,notes?.alias?.(p),
    ...(base.match(/[a-z]{3,}/ig)||[]).filter(x=>!/^(?:low|medium|high|default|mini|flash|plus|pro|latest|preview|text)$/i.test(x))];
  return [...new Set(names.filter(x=>typeof x==='string'&&x.trim()&&x.length<=120).map(norm))];
}
const blind=/盲审|独立(?:地)?(?:评审|审核|复核|审查|评估)|blind\s+review/i;
const verb='(?:负责|来做|做|修改|修复|修正|改写|改动|优化|调整|重构|补充|补|改(?![派用成为])|承担|担任|设计|开发|实现|编写|写|分析|处理|调研|核对|检查|复核|审查|评审|审核|独立|盲审|出测试|给出|提供|整理|读取|验证|测试|[：:])';
const escape=s=>s.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&').replace(/ /g,'\\s+');
function parse(input,list){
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
  const hits=[...line.matchAll(matcher)].filter(m=>!/(?:采用|用|使用)\s*$/u.test(line.slice(0,m.index+1))||names.has(norm(m[2]))).map(m=>({name:norm(m[2]),at:m.index+m[0].length-m[1].length,end:m.index+m[0].length}));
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
    check(x.free,h.name+'（'+x.name+'）'+(x.why||'当前不可用')+'，未替换。');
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
    check(seat&&seat.route===x.route&&seat.free,x.alias+'（'+x.seat+'）'+(seat?.why||'成员绑定已变化')+'，未替换。');
    const suggested=parts.find(y=>y.seat===x.seat);
    return {seat:x.seat,ask:x.ask,...(x.blind?{blind:true}:{}),...(x.after?{after:x.after}:{}),
      ...(suggested?.see?{see:suggested.see}:{})};
  });
  const others=plan.extra?parts.filter(y=>!locked.some(x=>x.seat===y.seat)):[];
  return [...locked,...others];
}
module.exports={aliases,parse,hint,enforce};

