'use strict';
// Which checks of the finished work did not pass. The host finds them in the
// receipts, so a delivery can never leave them out. Costs no model call.
const CHECKS=['python','node','browser'];
// "不通过项：无" and "没有任何不通过" are not refusals, "通过截图可见" is not a pass.
const PART='有条件通过|部分通过|部分不通过|(?:修改|修复|整改|调整)后(?:再|方可|才能|才可|可以|可)?通过';
const NO='(?<!(?:未发现|没有发现|未见|无|没有|不存在|如果|是否|若|如|\\bno)\\s*(?:任何|明显|其他|其它|any)?\\s*(?:一项|一处|一个)?)';
const BAD=NO+'\\s*(?:'+PART+'|不通过|未通过|没有通过|没通过|不合格|不达标|不符合(?:要求|标准)|(?:未能|无法|不能|不建议|不应|不可|不予|难以|暂不)\\s*(?:予以)?通过(?=$|验收|复核|复验|检查|[^\\u4e00-\\u9fff])|\\bnot\\s+pass(?:ed)?\\b|\\bFAIL(?:ED)?\\b)(?!\\s*(?:项|的|率|[/／]|或))';
const GOOD='(?<!不|未|没有|没|未能|无法|不能|不建议|不应|不可|难以|是否|不予|暂不|\\bnot )(?:\\bPASS(?:ED)?\\b|通过|合格)(?!\\s*(?:项|的|率|标准|[/／]|或)|[\\u4e00-\\u9fff])';
const bad=new RegExp(BAD,'i'),good=new RegExp(GOOD,'i'),part=new RegExp(PART);
const WHO='(?:总体|整体|本次|最终|综合|视觉|独立)*(?:验收|复核|复验|检查)?';
const TOP=new RegExp('^'+WHO+'\\s*(?:'+BAD+'|'+GOOD+')(?=$|[\\s:：,，。.;；!！（(—-])','i');
// An opening pass stands, whatever history follows it, unless it is limited.
const LEAD=new RegExp('^'+WHO+'\\s*'+GOOD,'i'),LIMIT=new RegExp('(?:但|不过|然而|\\bbut\\b|[，,；;][^，,；;]{1,12}(?=不通过|未通过|不合格)).{0,60}?'+BAD,'i');
const LABEL=/^(.{0,16}?)(?:(?:结论|判定|总评|\bverdict|\bresult|\boverall|\bconclusion)\s*(?:[（(][^）)]{0,20}[）)])?\s*(?:[:：是为]\s*|\s+|$)|(?:结果|判断|意见)\s*(?:[（(][^）)]{0,20}[）)])?\s*[:：]\s*)(.*)$/i;
const plain=s=>s.replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/[*`_#>]+/g,'').replace(/\s+/g,' ').trim();
const bare=s=>plain(s).replace(/[【】\[\]|]|[\p{Extended_Pictographic}\uFE0F]/gu,' ').replace(/\s+/g,' ').trim();
const clip=(s,n)=>s.length>n?s.slice(0,n-1).toWellFormed()+'…':s;
const rows=reply=>String(reply||'').slice(0,40000).split(/\r?\n/);
// Each stated conclusion, with its line. An overall one outranks the others.
function opinions(reply){
  const lines=rows(reply),out=[],add=(text,at,overall)=>{
    const t=text.slice(0,120),no=bad.test(t)&&!(LEAD.test(t)&&!LIMIT.test(t));
    if(no||good.test(t))out.push({at,overall,verdict:no?'FAIL':'PASS',part:no&&part.test(t)&&!/(?<!部分)不通过|FAIL/i.test(t)});
  };
  let filled=0;
  for(const [i,l] of lines.entries()){
    const t=bare(l).slice(0,300);
    if(!t)continue;
    if(filled++<3&&TOP.test(t)){add(t,i,filled===1);continue}
    const m=LABEL.exec(t);
    if(!m)continue;
    const overall=/总体|整体|最终|综合|overall/i.test(t.slice(0,24));
    // Rows of a table judge single items.
    if(/^\s*\|/.test(l)&&!overall)continue;
    if(m[2].trim()){add(m[2],i,overall);continue}
    const n=lines.findIndex((x,k)=>k>i&&bare(x));
    if(n>0&&!/^\s*\|/.test(lines[n])&&TOP.test(bare(lines[n])))add(bare(lines[n]),n,overall);
  }
  return out;
}
function said(reply){
  const all=opinions(reply),top=all.filter(x=>x.overall),use=top.length?top:all;
  return use.find(x=>x.verdict==='FAIL')||use.at(-1);
}
const verdict=reply=>said(reply)?.verdict;
// The member's own first points after a refusal, in plain words.
const ASIDE=/建议|(?<!不|未)通过的|未核实|未验证|依据|范围|实际|读取|查看|(?<!不)(?:符合|正确|满足)|已核对|优点|亮点/;
const TROUBLE=/问题|缺陷|不足|不通过|未通过|不符合|必须修改|需要?修|错误|\bissues?\b|\bproblems?\b/i;
function points(reply){
  const lines=rows(reply),at=said(reply)?.at??0;
  const collect=(from,to,mark,only)=>{
    const out=[];let aside=!!only;
    for(let i=from;i<to&&out.length<3;i++){
      const l=lines[i],m=mark.exec(l);
      if(!m){
        if(/^\s*(?:#+\s|\*\*[^*]+\*\*[:：]?\s*$)|^[^\s|*-].{0,12}[:：]\s*$/.test(l)){const h=plain(l),no=/建议/.test(h);aside=no||(only?!TROUBLE.test(h):!TROUBLE.test(h)&&ASIDE.test(h))}
        continue;
      }
      let t=plain(m[1]);
      if(aside||!t||good.test(t)&&!bad.test(t))continue;
      // A point that only names a place is completed by its first detail.
      const more=/[:：）)]$/.test(t)&&/^\s*[-*•]\s+(.+)$/.exec(lines.slice(i+1).find(x=>x.trim())||'')?.[1];
      t=(more?t.replace(/([）)])$/,'$1，')+plain(more):t).replace(/[:：。]$/,'');
      out.push(clip(t,90));
    }
    return out;
  };
  const number=/^\s{0,1}(?:#{2,4}\s*)?(?:\*\*)?\d{1,2}[.、）)]\s*(.+)$/,dot=/^\s{0,1}[-*•]\s+(.+)$/;
  const lists=(from,to,only)=>{for(const mark of [number,dot]){const x=collect(from,to,mark,only);if(x.length)return x}return []};
  const named=lists(at+1,lines.length,true);
  if(named.length)return named;
  // A sentence right behind the verdict explains it better than a loose list.
  const next=lines.slice(at+1).find(l=>l.trim()),text=next&&plain(next);
  if(text&&!/^\s*[#|>]|[:：]\s*$/.test(next)&&!number.test(next)&&!dot.test(next)&&!ASIDE.test(text.slice(0,30)))return [clip(text,90)];
  const loose=lists(at+1,lines.length);if(loose.length)return loose;
  const rest=bare(lines[at]||'').replace(/^.*?(?:不通过|未通过|没有通过|没通过|不合格|不达标|FAIL(?:ED)?)\s*[:：,，。.;；—-]*\s*/i,'');
  if(rest.length>4&&rest!==bare(lines[at]||''))return [clip(rest,90)];
  return lists(0,at);
}
const steps=r=>r.rounds.flatMap(x=>x.steps||[]);
const norm=p=>p.replaceAll('\\','/');
// A member inspects the work when he looks at something this order produced.
// The user's pictures and those of a fetched page are only sources.
function inspects(r,s){
  if(s.tool!=='member'||s.writes?.length)return false;
  if(s.review)return true;
  const fetched=new Set(steps(r).filter(x=>x.tool==='fetch').map(x=>x.save.replace(/\.txt$/i,'')+'.png'));
  return !!s.images?.some(p=>!(p in (r.imported||{}))&&!fetched.has(p));
}
// What a member's words say about the work. Text inside a picture that no
// page check took may be quoted, so there only his first line counts.
function opinion(r,s,reply=s.receipt?.reply){
  if(s.review&&s.receipt?.ok)return 'PASS';
  if(!reply||/^\W*BLOCKED\b/i.test(reply))return;
  const view=views(steps(r)),sent=(r.products||[]).map(p=>p.path);
  if(s.review||s.images.some(p=>view.has(p)||sent.includes(p)))return verdict(reply);
  return /^\W*(PASS|FAIL)\b/i.exec(reply)?.[1].toUpperCase();
}
// Page, width and whether somebody had clicked before the picture was taken,
// so that a new picture of the same view is recognised.
function views(all){
  const out=new Map();
  for(const s of all)if(s.tool==='browser'){
    let width=s.size?.[0]||1280,used='';
    for(const a of s.do||[]){
      if(a.size)width=a.size[0];
      if(a.click||a.type||a.press)used='+';
      if(a.shot)out.set(norm(a.shot),s.page+'@'+width+used);
    }
    if(s.shot)out.set(norm(s.shot),s.page+'@'+width+used);
  }
  return out;
}
// The same program or page, whatever its other arguments are.
function subject(s){
  if(s.tool==='browser')return s.page;
  const a=s.args||[],i=a.findIndex(x=>!/^-/.test(x));
  return a[0]==='-m'?a.slice(0,2).join(' '):/^(?:-c|-e|-p|--eval|--print)$/.test(a[0])?'inline':i<0?a.join(' '):a[i];
}
function unmet(r){
  const all=steps(r).filter(s=>s.receipt),out=[],view=views(all),sent=new Set((r.products||[]).map(p=>p.path));
  const says=new Map(),mindOf=s=>{if(!says.has(s))says.set(s,opinion(r,s));return says.get(s)};
  const looks=all.filter(s=>inspects(r,s)&&(s.review||mindOf(s)));
  const later=s=>looks.filter(x=>x!==s&&mindOf(x)&&x.receipt.at>s.receipt.at&&!!x.review===!!s.review);
  const bytes=(s,p)=>s.receipt.files?.[p];
  // Only a picture taken after the refusal can show that it was put right.
  const since=(s,q)=>all.some(x=>x.receipt.at>s.receipt.at&&(x.receipt.changed||[]).some(c=>c.slice(2)===q));
  const redone=(s,p,x)=>(x.images||[]).some(q=>q===p?bytes(x,q)!==bytes(s,p):since(s,q)&&
    (view.has(p)?view.get(p)===view.get(q):!view.has(q)&&!sent.has(p)&&mindOf(x)==='PASS'));
  function settled(s){
    const next=later(s),pictures=s.images||[];
    if(!s.review)return pictures.every(p=>next.some(x=>redone(s,p,x)));
    const files=Object.keys(s.receipt.files||{}).filter(p=>!pictures.includes(p));
    return next.some(x=>files.every(p=>p in (x.receipt.files||{}))&&pictures.every(p=>x.images?.includes(p)||redone(s,p,x))&&
      // A second opinion on unchanged work does not undo a refusal.
      (mindOf(s)!=='FAIL'||!files.length&&!pictures.length||files.some(p=>bytes(x,p)!==bytes(s,p))||pictures.some(p=>redone(s,p,x))));
  }
  for(const s of looks){
    const mind=mindOf(s);
    if(mind==='PASS'||settled(s))continue;
    const reply=s.receipt.reply;
    out.push({id:s.id,seat:s.seat,kind:s.review?'review':'look',files:(s.images||[]).slice(0,4),
      result:mind==='FAIL'?said(reply)?.part?'没有完全通过':'不通过':reply?/^\W*BLOCKED\b/i.test(reply)?'没有完成':'没有给出明确结论':s.receipt.skipped||/^未发出/.test(s.receipt.note||'')?'没有进行':'没有收到可用的回件',
      points:mind==='FAIL'?points(reply):[],
      later:mind==='FAIL'&&all.some(x=>x.receipt.at>s.receipt.at&&x.receipt.ok&&x.tool!=='browser'&&!looks.includes(x)&&(x.receipt.changed||[]).length>0)||undefined});
  }
  // A failed program or page counts once the work existed, until the same one
  // passes or a declared correction does.
  const wrote=s=>s.receipt.ok&&s.tool!=='fetch'&&!looks.includes(s)&&(s.receipt.changed||[]).length>0;
  // A program the host never started measured nothing. Any later one will do.
  const unsent=s=>s.receipt.code===undefined&&s.receipt.note==='运行参数无效';
  const passed=s=>s.receipt.ok||all.some(x=>x!==s&&x.tool===s.tool&&x.receipt.at>s.receipt.at&&(x.replaces===s.id||subject(x)===subject(s)||unsent(s))&&passed(x));
  const named=new Set();
  for(const s of all.filter(s=>CHECKS.includes(s.tool)).reverse()){
    const key=s.tool+' '+subject(s);
    if(named.has(key)||passed(s)||!all.some(x=>x!==s&&wrote(x)&&x.receipt.at<=s.receipt.at))continue;
    named.add(key);
    const what=subject(s);
    out.push({id:s.id,kind:s.tool,files:what==='inline'?[]:[what],result:s.receipt.skipped?'没有运行':'不通过',points:s.receipt.note&&!s.receipt.skipped?[clip(plain(s.receipt.note),120)]:[],
      later:all.some(x=>wrote(x)&&x.receipt.at>s.receipt.at)||undefined});
  }
  return out;
}
// The verdict is for the host. It never stays in a file the user receives.
const body=text=>text.replace(/^\s*(?:\*\*)?(?:PASS|FAIL)(?:\*\*)?[。.:：]?[ \t]*(?:\r?\n|$)\s*/i,'');
// Desk's own note. Wording that only says "nothing" is dropped.
function note(x){
  if(typeof x!=='string')return;
  const s=x.replace(/\r\n?/g,'\n').replace(/[\x00-\x08\x0b-\x1f]/g,'').toWellFormed().trim();
  if(!s||s.length<=24&&/^(?:无|没有|none|n\/?a|不适用|暂无|(?:全部|所有)[^，。]*通过)(?:$|[。.]$|(?:未通过|没通过|未解决|遗留|其他|不通过)[^，]*$)|^(?:全部|所有)[^，]*通过[。.]?$/i.test(s))return;
  return clip(s,1000);
}
module.exports={verdict,opinion,points,inspects,unmet,body,note};
