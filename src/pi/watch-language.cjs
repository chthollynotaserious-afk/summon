'use strict';
// Only an explicit heading can create a draft. Never ask a provider to interpret permissions.
const {createHash}=require('node:crypto');
const help=[
 '自主值守 · 先预览，确认后才派发。请在普通会话中发送，例如',
 '自主值守到明早8点，最多调用6次，按顺序执行：',
 '1. 写一份发布检查清单',
 '2. 列出发布失败后的应对措施',
 '也可以直接写「值守：整理本周计划」。默认从现在起 2 小时，使用 work 席，每项 1 次，仅交付文字。',
 '首行可写「持续30分钟」「逐项盲审」（review 席，每项预留 4 次）或「按顺序执行」。时间按本机时区。顺序只控制验收先后，不传递前一项正文。',
 '每行一项。正文不设置权限、预算或席位。查看进度发「值守进度」，停止发「停止本次值守」。'
].join('\n');
const heading=/^(?:今晚)?(?:请)?(?:帮我)?(?:开启|开始|启动)?(?:自主)?值守(?:任务清单|清单)?(?=$|[\s：:，,。；;到至]|截止|持续|最多|按顺序|逐项)/u;
function match(s){
 if(/^(?:值守帮助|自主值守帮助|怎么使用自主值守)[？?。]?$/.test(s))return 'help';
 if(/^(?:查看)?(?:自主)?值守(?:进度|状态)[？?。]?$/.test(s))return 'status';
 if(/^(?:请)?停止本次值守[。！!]?$/.test(s))return 'stop';
 if(heading.test(s))return 'draft';
}
function need(ok,why){if(!ok)throw Error(why+'。未派发，发送「值守帮助」查看示例。')}
function numberWords(word){
 return word.replace(/[一二两三四五六七八九十]+/g,s=>{
  const digit=x=>'零一二三四五六七八九'.indexOf(x==='两'?'二':x);
  if(s.length===1&&s!=='十')return String(digit(s));
  const m=/^([二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(s);
  return m?String(10*(m[1]?digit(m[1]):1)+(m[2]?digit(m[2]):0)):s;
 });
}
function clockTime(m,now){
 const [,day,h,min]=m;
 let hour=Number(h),minute=Number(min||0);
 need(hour<=23&&minute<=59,'请核对时间');
 if(day==='明早')need(hour<12,'明早请使用上午时间');
 if(day==='今晚'&&hour<12){need(hour>0,'午夜请写明天0点');hour+=12}
 const d=new Date(now);
 if(day.startsWith('明'))d.setDate(d.getDate()+1);
 d.setHours(hour,minute,0,0);
 need(+d>now&&d.getHours()===hour&&d.getMinutes()===minute,'截止时间已过或本机时区没有该时间');
 return +d;
}
function parse(s,now=Date.now()){
 need(match(s)==='draft','请用自主值守开头');
 const rest=s.replace(heading,'').replace(/^[ \t]+/,'').trimEnd();
 if(!rest||rest==='：'||rest===':')return null;
 const lines=rest.split('\n'),first=lines.shift();
 // A clock colon is part of the heading. A task colon starts the literal body.
 const split=first.search(/(?<!\d)[:：]|[:：](?!\d)/u);
 const header=split<0?first:first.slice(0,split);
 if(split>=0)lines.unshift(first.slice(split+1));
 let deadline,budget,ordered=false,review=false;
 for(const part of header.split(/[，,。；;\s]+/u).filter(Boolean)){
  const word=numberWords(part);
  let m;
  if((m=/^(?:到|至|截止到?|截至)?(明早|明天|今天|今晚)(\d{1,2})(?:点|[:：](\d{2}))前?$/.exec(word))){
   need(!deadline,'请只指定一个截止时间');deadline=clockTime(m,now);
  }else if((m=/^持续([1-9]\d{0,3})(小时|分钟)$/.exec(word))){
   const minutes=+m[1]*(m[2]==='小时'?60:1);
   need(!deadline&&minutes<=1440,'持续时间请只写一次，最长 24 小时');deadline=now+minutes*60000;
  }else if((m=/^(?:最多(?:调用)?|预算)([1-9]\d{0,2})次$/.exec(word))){
   need(!budget,'请只指定一次调用上限');budget=+m[1];
  }else if(/^(按顺序执行|按顺序|依次执行|顺序执行)$/.test(word))ordered=true;
  else if(/^(逐项盲审|逐项复核|每项盲审)$/.test(word))review=true;
  else if(!/^(不新增付费|仅文本|仅文字)$/.test(word))need(false,'无法识别首行设置，任务请写在冒号后或下一行');
 }
 const goals=lines.map(x=>x.trim()).filter(Boolean).map(x=>x.replace(/^(?:\d{1,3}[.．、)）](?!\d)|[-*•](?=\s))\s*(?:\[\s\]\s*)?/u,'').trim());
 need(goals.length&&goals.length<=64,'请列出 1 到 64 项任务');
 need(new Set(goals).size===goals.length,'请合并相同任务');
 const items=goals.map((goal,i)=>{
  need(goal&&goal.length<=3000&&!/^(?:\/|STOP\b|\[[xX]\]|【已完成】|暂停值守|停止本次值守|(?:最多(?:调用)?|预算)\d+次|(?:到|截至|截止)(?:明早|明天|今晚|今天)|按顺序执行|逐项盲审|不新增付费)/u.test(goal),'请核对第 '+(i+1)+' 项，设置只写在首行，不接受命令或已完成项');
  return {id:String(i+1),sourceId:createHash('sha256').update(goal.normalize('NFC')).digest('hex'),
   goal,allowed:true,author:'work',...(review?{reviewer:'review'}:{}),after:ordered&&i?[String(i)]:[]};
 });
 const minimum=items.length*(review?4:1);
 need(!budget||budget>=minimum,'这些任务至少需要 '+minimum+' 次调用，请减少任务或调整上限');
 return {source:'中文值守清单',revision:'1',items,budget:budget||minimum,until:new Date(deadline||now+7200000).toISOString()};
}
module.exports={help,match,parse};
