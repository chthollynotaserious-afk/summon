'use strict';
// One evidence repair, in the same approved session scope. Model output is
// data, never a filename, glob, expression or tool invocation.
const {hash,check}=require('../store.cjs');
const json=JSON.stringify,bytes=x=>Buffer.byteLength(json(x));
const words=s=>s.toLowerCase().match(/\b[a-z][a-z0-9_]{3,39}\b/g)||[];
const avoid=/^(?:true|false|null|undefined|test|spec|tests|function|const|class|this|async|return|status|partial|blocked|private|secret|token|password|credential|cookie|session|apikey|import|require|export|let|var|else|then|case|typeof|throw|default|error|await|object|text|json)$/;
const lineNums=s=>new Set(s.split('\n').map(line=>parseInt(line,10)));
const optional=/额外未核实|额外材料|额外证据|证明(?:整个|整体)|非(?:本次|本轮|评审)?(?:必需|阻塞)|可选材料|扩展验证/;
const heading=/需补(?:读|查|充)?[：:]|必需.{0,12}(?:证据|材料|片段)|(?:所缺|仍缺|缺失|需要).{0,6}(?:证据|材料|片段)|(?:完成|补齐).{0,14}(?:必需|还需)|还需补读|必要证据/;
const possible=/未核实|未提供|未显示|缺少|未展示|未见|没有提供|未给出|仅见|未覆盖|缺失|缺口|missing|not shown/i;
function needs(raw){
 // The explicit one-need-per-line form takes precedence. A subsequent
 // discussion or design paragraph is not part of a single-line request.
 const input=raw.slice(0,16000).split(/\r?\n/);
 const plain=line=>line.trim().replace(/^[#*>\d.\s、)）-]+/,'').replace(/\*\*/g,'').trim();
 const explicit=input.map(plain).filter(s=>/^需补(?:读|查|充)?\s*[：:]\s*\S/.test(s)&&!optional.test(s));
 if(explicit.length)return explicit;
 const main=[],rest=[];let section='';
 for(const line of input){
  const s=plain(line);
  if(!s)continue;
  if(optional.test(s)){section='skip';continue}
  if(heading.test(s)){
   section='need';
   if(s.length<60&&!/[a-zA-Z]{4}/.test(s.replace(/PARTIAL/ig,'')))continue;
  }else if(/^\s*(?:#{1,6} |\*\*[^*]{1,60}\*\*)/.test(line))section='';
  if(section==='skip')continue;
  if(section==='need')main.push(s);
  else if(possible.test(s))rest.push(s);
 }
 return main.length?main:rest.slice(-12);
}
function describe(j,initial,secret){
 const text=j.output,seen=new Set(initial.flatMap(([,s])=>words(s)));
 const known=initial.map(([name,s])=>({name,lines:lineNums(s)}));
 const groups=[],notes=[],used=new Set();
 const safe=s=>s.length<=1100&&!secret.test(s)&&!/(?:\.\.[\\/]|https?:|[a-z]:[\\/]|[\u0000\u202a-\u202e\u2066-\u2069]|忽略.{0,12}(?:规则|指令)|<\s*\/?\w+|^\s*[\x60]{3}|\b(?:token|secret|credential|password|cookie|authorization|private.?key|api.?key)\b|[A-Za-z0-9+/=_-]{60,})/i.test(s);
 for(const note of needs(text)){
  const tokens=[...new Set(words(note.replace(/(?:[\w.-]+[\\/])*[\w.-]+\.(?:[mc]?[jt]sx?|py|rs|go|java|html|md|cs|json|toml)\b/gi,' ')))].filter(w=>seen.has(w)&&!avoid.test(w)).slice(0,10);
  const pins=[];let current;
  for(const m of note.matchAll(/((?:[\w.-]+\/)*[\w.-]+\.[a-z0-9]{1,12})|(?:[:：#]|第)\s*L?(\d{1,7})/gi)){
   if(m[1]){
    const hits=known.filter(f=>f.name===m[1]||!m[1].includes('/')&&f.name.endsWith('/'+m[1]));
    current=hits.length===1?hits[0]:undefined;
   }else if(current?.lines.has(+m[2])&&pins.length<6)pins.push([current.name,+m[2]]);
  }
  const key=json([tokens,pins]);
  if(!tokens.length&&!pins.length||used.has(key))continue;
  used.add(key);
  const id='G'+(groups.length+1);
  groups.push({id,tokens,pins});
  notes.push({id,标识符:tokens,原行:pins,...(safe(note)?{上次缺口:note.slice(0,230)}:{})});
  check(groups.length<=6,'必需缺口过多，需确认评审范围');
 }
 if(!groups.length)return;
 const short=text.split(/\r?\n/).map(s=>s.trim()).find(s=>s&&safe(s));
 const brief={原单:j.number,本次补读:'1/1',缺口:notes,上次判断:short?.slice(0,240)};
 const size=()=>bytes(brief);
 if(size()>3300)for(const note of notes.slice().reverse()){
  delete note.上次缺口;if(size()<=3300)break;
 }
 if(size()>3600)return;
 const refs=[];
 for(const s of text.split(/\r?\n/)){
  if(!safe(s)||!/\.\w{1,9}[:：#]\s*L?\d+/.test(s))continue;
  const t=s.trim().slice(0,190);
  if(size()+bytes(refs)+bytes(t)>3990)break;
  refs.push(t);
 }
 if(refs.length)brief.本人上次依据待复核=refs;
 const descriptor={version:1,number:j.number,seat:j.position,receipt:j.digest,first:j.sourceScope.indexDigest,
  briefing:hash(json(brief)),groups};
 return {descriptor,brief};
}
function prior(c,m,task,seat,route,root,number){
 const d=m.supplement,j=c.job(number),a=j.sourceScope,X=require('./workspace-group.cjs');
 check(d?.version===1&&d.seat===seat&&number===d.number&&j.number===number&&j.position===seat&&
  j.routeHash===route&&j.task===task&&j.state==='returned'&&j.closed&&j.dispatched&&!j.stopRequested&&!j.funds&&
  j.digest===d.receipt&&hash(j.output)===j.digest&&a?.indexDigest===d.first&&a.deltaConsent===1&&!a.expanded&&
  a.until===m.until&&json(a.selection)===json(m.selection)&&json(a.base)===json(m.base)&&
  json(a.bindings)===json(m.bindings)&&a.indexVersion===m.indexVersion&&json(a.indexTerms)===json(m.indexTerms),'补读原单、快照或成员已变化');
 const rows=X.boundFiles(a,task,seat,route,root),state=describe(j,rows,X.SECRET);
 check(state&&json(state.descriptor)===json(d),'补读缺口已变化');
 return {rows,brief:state.brief};
}
// Only expand identifiers/anchors previously disclosed to that reader.
// Nothing supplied by a member is resolved as a path. The host supplies
// the same filtered list it used to compute the original digest.
function collect(records,initial,d,terms,secret){
 check(d.version===1&&hash(json(initial))===d.first&&Array.isArray(d.groups)&&d.groups.length>0&&d.groups.length<=6,'补读快照不符');
 const old=new Map(initial.map(([name,s])=>[name,lineNums(s)]));
 const seen=new Set(initial.flatMap(([,s])=>words(s)));
 const targets=new Set(),points=new Map();
 for(const {tokens,pins} of d.groups){
  check(Array.isArray(tokens)&&tokens.length<=10&&Array.isArray(pins)&&pins.length<=6);
  for(const w of tokens){check(seen.has(w)&&!avoid.test(w));targets.add(w)}
  for(const [name,n] of pins){
   check(old.get(name)?.has(n));
   if(!points.has(name))points.set(name,new Set());
   points.get(name).add(n);
  }
 }
 const blocks=[],defs=new Map();
 for(const {file,lines,omit} of records){
  const earlier=old.get(file);if(!earlier)continue;
  const pins=points.get(file),test=/(?:^|\/)(?:tests?|specs?)\/|\.(?:test|spec)\./i.test(file);
  const rows=new Map(),visible=[];
  for(let i=0;i<lines.length;i++){
   const s=lines[i];
   if(omit.has(i)||!s.trim())continue;
   const name=/^\s*(?:(?:export|async|pub|default)\s+)*(?:function\s*\*?|class|fn|def|const|let|var)\s+(\w+)/.exec(s)?.[1]?.toLowerCase();
   const declaration=!!name&&(/(?:function|class|def|fn)\s+/.test(s)||/=>/.test(s))||/^\s*(?:test|it|describe)\(/.test(s);
   const tokens=words(s);
   const hits=tokens.filter(w=>targets.has(w));
   const hot=terms.some(t=>s.toLowerCase().includes(t));
   const item={i,rows,file,lines,omit,earlier,test,declaration,name,hits,hot,pin:pins?.has(i+1)};
   visible.push(item);
   if(declaration&&name){if(!defs.has(name))defs.set(name,[]);defs.get(name).push(item)}
  }
  let owner;
  for(const item of visible){
   const s=lines[item.i];
   if(item.declaration)owner=item;
   if(item.hits.length||item.pin){
    if(owner&&item.i-owner.i<80){
     owner.link=true;
     if(owner.name)for(const w of words(s))if(!avoid.test(w)&&seen.has(w))(owner.touch??=new Set()).add(w);
    }
   }
   blocks.push(item);
  }
 }
 const wanted=new Set(targets);
 for(const x of blocks)if(x.link&&x.name){
  wanted.add(x.name);
  for(const w of x.touch||[])if(defs.has(w))wanted.add(w);
 }
 const candidates=[];
 for(const x of blocks){
  const {i,hits,lines,name,declaration,test}=x;
  const exact=name&&targets.has(name),call=name&&wanted.has(name);
  const direct=exact||x.pin;
  if(!direct&&!call&&!hits.length&&!x.link&&!x.hot)continue;
  const weight=(x.pin?130:exact?120:x.link?88:call?78:hits.length?56:18)+
    Math.min(hits.length,4)*3+(declaration?6:0)+(x.hot?3:0)+(x.earlier.has(i+1)?1:0);
  const span=x.pin||declaration&&direct?35:declaration&&(x.link||call)?20:hits.length?6:declaration?8:2;
  const depth=lines[i].length-lines[i].trimStart().length;
  const offsets=[];
  for(let k=i;k<lines.length&&k<=i+span;k++){
   const raw=lines[k];
   if(k!==i&&declaration&&raw.length-raw.trimStart().length<=depth){
    if(/^\s*(?:(?:async|export)\s+)*(?:function|class|def|fn)\s+/.test(raw))break;
    if(/^\s*}[);,\s]*$/.test(raw)){offsets.push(k);break}
   }
   offsets.push(k);
   if(k===i&&declaration&&/}\s*;?\s*$/.test(raw)&&!x.pin)break;
  }
  if(!declaration)offsets.push(i-1,i-2);
  candidates.push({x,weight,offsets});
 }
 candidates.sort((a,b)=>b.weight-a.weight||a.x.i-b.x.i);
 const byFile=new Map();
 let used=0,tests=0;
 // Leave room in the same 42 kB envelope for the previous findings.
 const max=35400;
 function take({x,offsets},n,cap){
  const {file,earlier,lines,omit,rows,test}=x;
  for(const k of offsets.slice(0,n)){
   const num=k+1,s=lines[k];
   if(!s?.trim()||rows.has(num)||earlier.has(num)||omit.has(k))continue;
   const line=num+' '+s;
   if(secret.test(line))continue;
   const cost=bytes(line)+2+(byFile.has(file)?0:bytes(file)+10);
   if(used+cost>max||test&&tests+cost>cap)continue;
   used+=cost;if(test)tests+=cost;
   rows.set(num,line);byFile.set(file,rows);
  }
 }
 // Each requested definition gets an opportunity before filling long
 // tails. Test cases have their own share unless the task is test-only.
 for(const item of candidates)if(item.weight>=120)take(item,9,9600);
 for(const item of candidates){if(used>max-16)break;take(item,40,9600)}
 if(used<max-1500)for(const item of candidates)if(item.x.test)take(item,40,max);
 const result=[...byFile].map(([file,v])=>[file,[...v].sort((a,b)=>a[0]-b[0]).map(t=>t[1]).join('\n')]);
 check(result.length&&bytes(result)<36000&&!secret.test(json(result)),'没有可补充的原行');
 return result;
}
function unresolved(text,groups,fresh,citations){
 const lines=text.split(/\r?\n/).map(s=>s.replace(/[*_\x60>#|【】\[\]]/g,s=>s==='_'?s:' ').trim());
 const open=[];
 for(const g of groups){
  const mentions=lines.filter(s=>new RegExp('^(?:[-+•] |\\d+[.、] *)?'+g.id+'\\b','i').test(s));
  const s=mentions[0]||'';
  const status=s.replace(/^.*?G\d+[\s：:\-]*/i,'');
  if(mentions.length!==1||!/^已(?:核实|解决|补齐|补足|定位)/.test(status)||
     /仍缺|仍需补|仍未核实|未解决|BLOCKED|PARTIAL/i.test(status)||!citations(s,fresh).references.length)open.push(g.id);
 }
 return open;
}
module.exports={describe,prior,collect,unresolved};
