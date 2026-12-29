'use strict';
// Line comments on a proposed or applied change. A comment is tied to the
// exact two texts it was written against, never just to a line number.
const {check,hash}=require('../store.cjs'),G=require('./group.cjs');
const {structuredPatch}=require('../vendor/jsdiff/patch/create.js');
const {randomUUID}=require('node:crypto');
const X=()=>require('./workspace-group.cjs');
const anchor=s=>hash(JSON.stringify([s.path,s.before,s.after]));
const shown=l=>l.replace(/\r$/,'');
// Numbered rows of one file: ctx, del and add, plus a header per hunk.
function lines(side,context=3){
 const rows=[],p=structuredPatch(side.path,side.path,side.before??'',side.after??'','','',{context});
 for(const h of p.hunks){
  let a=h.oldStart,b=h.newStart;
  rows.push({kind:'hunk',text:'@@ '+a+' → '+b});
  for(const l of h.lines){
   if(l[0]==='\\')continue; // "No newline at end of file"
   const kind=({'+':'add','-':'del'})[l[0]]||'ctx';
   rows.push({kind,text:shown(l.slice(1)),...(kind!=='add'?{old:a++}:{}),...(kind!=='del'?{new:b++}:{})});
  }
 }
 return rows;
}
// The current text of an anchored line, or undefined when it does not exist.
function at(side,which,line){
 const text=which==='old'?side.before:side.after;
 const list=text==null?[]:text.split('\n');if(list.at(-1)==='')list.pop();
 return Number.isSafeInteger(line)&&line>0&&line<=list.length?shown(list[line-1]):undefined;
}
function sides(g){try{return X().sides(g)}catch{return null}}
// Fresh means: same file, same two texts, and nobody edited the disk since.
function fresh(n,list){
 const s=list?.find(s=>s.path===n.file);
 return !!s&&!s.moved&&n.anchor===anchor(s)&&at(s,n.side,n.line)===n.text;
}
const all=g=>g.notes||[];
const drafts=g=>all(g).filter(n=>n.state==='draft');
// Comments an author must still respect. Later rounds keep seeing them.
const open=(g,item)=>all(g).filter(n=>n.state==='sent'&&(!item||n.item===item)).map(n=>({file:n.file,side:n.side==='old'?'修改前':'修改后',line:n.line,code:n.text,comment:n.body}));
function put(g,data){
 const list=sides(g),s=list?.find(s=>s.path===data.file);
 check(s&&!s.moved,'文件已变化，请先核对最新内容');
 const text=at(s,data.side,data.line);
 check(['old','new'].includes(data.side)&&text!==undefined,'这一行已不存在，请重新选择');
 return {file:data.file,side:data.side,line:data.line,text,anchor:anchor(s)};
}
const body=s=>{const v=String(s||'').trim();check(v&&v.length<=500&&G.safe(v),'批注为空、超过 500 字，或含有路径与凭据');return v};
const find=(g,id)=>{const n=drafts(g).find(n=>n.id===id);check(n,'这条批注已提交或已删除');return n};
function add(g,data,words){
 check(all(g).length<60,'批注已达上限');
 const n={id:randomUUID().slice(0,12),...put(g,data),body:body(words),state:'draft',at:Date.now()};
 (g.notes??=[]).push(n);return n.id;
}
function change(g,id,words){find(g,id).body=body(words)}
function drop(g,id){find(g,id);g.notes=g.notes.filter(n=>n.id!==id)}
// An expired comment only moves where the person points.
function move(g,id,data){Object.assign(find(g,id),put(g,data))}
// Whose change a comment is about. The exact edit wins over the whole file.
function owner(g,n){
 const mine=g.items.filter(i=>{try{return JSON.parse(i.text).some(e=>e.path===n.file)}catch{return false}});
 const exact=mine.filter(i=>JSON.parse(i.text).some(e=>e.path===n.file&&String((n.side==='old'?e.old:e.new)??'').split('\n').some(l=>n.text.trim()&&(l.includes(n.text.trim())||l.trim()&&n.text.includes(l.trim())))));
 const pick=exact.length?exact:mine;
 check(pick.length===1,'“'+n.file+'”第 '+n.line+' 行有多位作者，请在讨论串里用 @ 指明由谁修改');
 return pick[0].id;
}
// One submission, one return per author, whatever the number of comments.
function send(g){
 const list=drafts(g),now=sides(g);
 check(list.length,'还没有批注');
 check(g.items.length&&g.items.every(i=>i.status==='done')&&!g.stage,'成员还在处理，请等这一版交回');
 const old=list.filter(n=>!fresh(n,now));
 check(!old.length,old.length+' 条批注对应的内容已变化，请重新定位或删除');
 const by=new Map();
 for(const n of list){const id=owner(g,n);by.set(id,[...by.get(id)||[],n])}
 const affected=new Set([...by.keys()].flatMap(id=>[...G.affectedBy(g,id)]));
 check(G.capacity(g,affected.size+1),'剩余调用次数不足，批注已保留');
 for(const [id,notes] of by)for(const n of notes)Object.assign(n,{state:'sent',item:id,sent:Date.now()});
 g.paused=false;delete g.held;delete g.refused;
 G.revise(g,new Map([...by].map(([id,notes])=>[id,'用户逐行退回 '+notes.length+' 条，见 comments。逐条处理，未提到的内容保持原样。'])),undefined,'user');
 for(const n of list)n.round=g.version;
 return [...by].map(([id,notes])=>[id,notes.length]);
}
// Derived from the round itself, so it can never disagree with the work.
function status(g,n,list){
 if(n.state==='draft')return fresh(n,list===undefined?sides(g):list)?'draft':'expired';
 const x=g.items.find(i=>i.id===n.item);
 if(!x||x.status==='blocked')return 'stuck';
 if(x.status==='running')return 'working';
 if(x.status!=='done')return 'queued';
 if(g.result)return 'checked';
 return ['review','accept','paused'].includes(g.phase)?'checking':'changed';
}
module.exports={lines,at,anchor,fresh,sides,drafts,open,add,change,drop,move,send,status,owner};
