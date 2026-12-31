'use strict';
// A local, read-only index. Never switch the project, rebind a client or
// pass a meeting to the chat composer. The renderer receives opaque keys.
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {hash,check}=require('../store.cjs'),P=require('./workspace.cjs');
const clean=x=>String(x||'').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,'');
const label=m=>({running:'进行中',paused:'已暂停',ended:'已结束'})[m.state]||'历史记录';
const when=t=>Number.isFinite(t)?new Date(t).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'';
function view(config,engine){
 const project=JSON.stringify([config.project,!!config.demo]),index='pi:meets01:'+hash(project);
 const home=process.env.SUMMON_WORKSPACE_HOME;
 const recent=()=>!home||config.demo||config.project!=='summon-desktop-opt-in'||!config.projectRoot?[]:
  P.list(home,'desktop').recent.filter(x=>!x.stale&&x.real!==config.projectRoot&&/^[a-f0-9]{24}$/.test(x.id));
 function other(p,target){
  check(P.ident(p.real).id===p.id);
  const file=path.join(P.stateDir(home,p.id),'room.sqlite');
  check(fs.realpathSync.native(file)===path.resolve(file)&&fs.lstatSync(file).isFile()&&fs.lstatSync(file).nlink===1);
  const db=new DatabaseSync(file,{readOnly:true});
  try{
   db.exec('BEGIN');
   const stmt=db.prepare('SELECT v FROM records WHERE k=?');
   const get=k=>JSON.parse(stmt.get(k)?.v||'null');
   const scope=hash(JSON.stringify([p.real,config.workspace||[]]));
   return (get(index)||[]).filter(id=>/^[a-f0-9]{8}$/.test(id)&&(!target||target===id))
     .map(id=>get('pi:meet01:'+id)).filter(m=>m&&m.project===project&&m.scope===scope);
  }finally{db.close()}
 }
 let expiry=0,rows=[],slots=new Map();
 function list(){
  if(Date.now()<expiry)return rows;
  const next=new Map(),all=[];
  function add(m,p){
   if(!m||!m.id||m.project!==project||!Array.isArray(m.messages))return;
   const key='history-'+hash(JSON.stringify([p?.id||'here',project,m.id])).slice(0,24);
   if(next.has(key))return;
   const title=clean(m.topic?.text).replace(/\s+/g,' ').trim().slice(0,190).toWellFormed()||'自由讨论';
   const source=p?path.basename(path.dirname(p.real))+' / '+path.basename(p.real):'当前项目';
   const stamp=when(m.created);
   next.set(key,{project:p?.id,id:m.id,title,source});
   all.push({at:m.created||0,row:{key,title,subtitle:[stamp,label(m),source].filter(Boolean).join(' · '),tag:'0',route:'discussion'}});
  }
  for(const m of engine.list())add(m);
  try{for(const p of recent())try{for(const m of other(p))add(m,p)}catch{/* Unavailable local ledgers are never created or repaired here. */}}catch{}
  slots=next;rows=all.sort((a,b)=>b.at-a.at).map(x=>x.row);expiry=Date.now()+6000;
  return rows;
 }
 function open(op){
  const s=slots.get(op);check(s,'这场讨论已不可用，请重新打开侧栏');
  const p=s.project&&recent().find(x=>x.id===s.project);
  check(!s.project||p,'原项目已移除');
  const m=(p?other(p,s.id):engine.list()).find(x=>x?.id===s.id&&x.project===project);
  check(m&&Array.isArray(m.messages),'未找到这场讨论');
  const fields=[{key:'section',title:s.title,origin:s.title,body:[s.source,when(m.created),label(m),'只读 · '+m.messages.length+' 条记录'].join(' · '),
    subtitle:[s.source,when(m.created),'Read only · '+m.messages.length+' entries'].join(' · ')}];
  const seen=new Set(),overview=[],calls=new Map((m.calls||[]).map(x=>[x.id,x]));
  let turn=0,openingTopic;
  const summary=body=>{
   const plain=body.replace(/^ {0,3}(?:#{1,6}|[-*+>])\s+/gm,'').replace(/\*\*|\x60/g,'').replace(/\s+/g,' ').trim();
   const chars=Array.from(plain);
   return chars.length>128?chars.slice(0,127).join('')+'…':plain;
  };
  function step(stamp,title,body,mood=''){
   overview.push({key:'round',stamp,title,body:summary(body),mood});
  }
  for(const x of m.messages){
   const who=x.from==='user'?'你':m.members?.find(a=>a.seat===x.from)?.title||x.from||'Summon';
   const title=[clean(who),when(x.at),x.stale?'迟到或已过时':'',x.kind==='pass'?'跳过':''].filter(Boolean).join(' · ');
   const body=clean(x.text||x.en||(x.kind==='pass'?'本轮未发言。':''))+(x.basis?'\n\n依据  '+clean(x.basis):'');
   if(!body)continue;
   const purpose=calls.get(x.call)?.purpose;
   if(x.from!=='system'&&x.kind!=='system'){
    let stamp;
    if(x.from==='user')stamp=overview.length?'补充':'议题';
    else if(x.summary||purpose==='summary')stamp='纪要';
    else if(x.digest||x.research||purpose==='research')stamp='准备';
    else {
     // Parallel independent openings share one turn. Every later response is a turn.
     const topic=x.topic??0;
     if(purpose!=='opening'||openingTopic!==topic)turn++;
     openingTopic=purpose==='opening'?topic:undefined;
     stamp='第'+turn+'轮';
    }
    const name=[clean(who),x.stale?'已过时':'',x.kind==='pass'?'跳过':'',x.kind==='fail'?'未完成':''].filter(Boolean).join(' · ');
    step(stamp,name,x.text||x.en||body,x.stale||x.kind==='fail'?'bad':x.summary?'ok':'');
   }
   fields.push({key:'markdown',title,origin:title,body,subtitle:body});seen.add(body);
  }
  const minutes=typeof m.summary==='string'?m.summary:m.summary?.text;
  if(minutes&&!seen.has(minutes))fields.push({key:'markdown',title:'纪要',origin:'Minutes',body:clean(minutes),subtitle:clean(minutes)});
  if(minutes&&!overview.some(x=>x.stamp==='纪要'))step('纪要','讨论纪要',clean(minutes),'ok');
  if(!overview.length)step('议题',s.title,'暂无成员发言');
  return {kind:'note',title:'自由讨论 · 历史记录',body:'',fields:overview,technical:fields,panel:true};
 }
 return {list,open,reset(){expiry=0}};
}
module.exports={view};
