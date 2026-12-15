'use strict';
// Pull only. A peer is one opted-in stdio process, not a provider credential.
// A public endpoint identifies the recipient; the receive capability never leaves the process.
const {randomUUID}=require('node:crypto');
const {tx,hash,check}=require('./store.cjs');
const work=require('./work.cjs');
const rooms=require('./room.cjs');
const key='contacts:v1';
const lead='lead';
const live=p=>p&&p.until>Date.now();
const allowedID=v=>typeof v==='string'&&/^[\w-]{1,100}$/.test(v);
const info=({id,label,provider,until,room})=>({id,label,provider,until,bound:!!room});
function sweep(all,get,put){
  let changed=false;
  for(const [id,c] of Object.entries(all))if(!live(c)){
    if(c.room)detach(c.room,id,get,put);
    delete all[id];
    changed=true;
  }
  if(changed)put(key,all);
  return all;
}
function endpoint(provider){
  check(['claude','agy','codex'].includes(provider),'unknown host');
  return {id:randomUUID(),proof:randomUUID(),provider};
}
function connect(p,{authorized,label,minutes=30}){
  check(authorized===true&&typeof label==='string'&&/^[^\x00-\x1f]{1,64}$/.test(label));
  check(Number.isInteger(minutes)&&minutes>=1&&minutes<=480);
  return tx((get,put)=>{
    const all=sweep(get(key)||{},get,put);
    const old=all[p.id];
    if(old){
      check(old.proof===hash(p.proof));
      return info(old);
    }
    p.id=randomUUID();
    all[p.id]={id:p.id,label:label.trim(),provider:p.provider,proof:hash(p.proof),until:Date.now()+minutes*60000};
    put(key,all);
    return info(all[p.id]);
  });
}
function detach(room,peer,get,put,leave){
  const k='mail:'+room, chat=get(k);
  if(!chat)return;
  const ref=chat.members[peer]?.work;
  delete chat.members[peer];
  for(const m of chat.messages)if(m.from===peer||m.to===peer){
    // A stdio host can exit immediately after sending a reply. The recipient
    // can still collect that reply, but may not send a new request to it.
    if(leave&&m.from===peer&&!m.ack&&live(leave)){
      m.departed={work:ref,until:leave.until};
      continue;
    }
    if(!chat.keep)delete m.text;
    m.closed=true;
  }
  put(k,chat);
}
function disconnect(p){
  return tx((get,put)=>{
    const all=get(key)||{},self=all[p.id];
    if(!self)return {state:'offline'};
    check(self.proof===hash(p.proof));
    if(self.room)detach(self.room,p.id,get,put,self);
    delete all[p.id];
    put(key,all);
    return {state:'offline'};
  });
}
function closeRoom(room,get,put,del){
  const all=get(key)||{};
  for(const p of Object.values(all))if(p.room===room)delete all[p.id];
  put(key,all);
  if(del)del('mail:'+room);
  else{
    const chat=get('mail:'+room);
    if(chat&&!chat.keep)for(const m of chat.messages)delete m.text;
    if(chat)put('mail:'+room,chat);
  }
}
function route(q,p){
  const actor=p?.id??lead;
  const readOnly=['status','history'].includes(q.action);
  return tx((get,put)=>{
    const all=get(key)||{};
    let room=q.room;
    if(p){
      const self=all[p.id];
      check(live(self)&&self.proof===hash(p.proof),'endpoint offline');
      if(!self.room&&['inbox','status'].includes(q.action))return {state:'waiting',self:p.id,messages:[]};
      room=self.room;
    }
    const r=get('room:'+room);
    check(r&&!r.closed&&(p||r.revision===q.revision),'room unavailable');
    const k='mail:'+room;
    const chat=get(k)||{members:{},messages:[],keep:q.keep===true};
    const member=id=>id===lead||!!(Object.hasOwn(chat.members,id)&&live(all[id])&&all[id].room===room&&work.current(get,chat.members[id].work));
    check(member(actor),'connection expired or superseded');
    const direct=(a,b)=>a===lead||b===lead||(chat.members[a].direct&&chat.members[b].direct);
    const visible=m=>!m.closed&&(m.to===actor||m.from===actor)&&member(m.to)&&
      (member(m.from)||(live(m.departed)&&work.current(get,m.departed.work)));
    const payload=({fingerprint,departed,...m})=>({...m,...(departed?{sender_offline:true}:{})});
    const scope={room,revision:r.revision};
    if(q.action==='invite'&&!p){
      const peer=all[q.peer];
      check(q.authorized===true&&live(peer)&&peer.id===q.peer&&!peer.room,'unavailable or busy endpoint');
      check(q.keep===undefined||q.keep===chat.keep,'retention differs from this room');
      const include=q.include??[];
      check(Array.isArray(include)&&new Set(include).size===include.length&&
        include.every(n=>r.manifest.some(f=>f.name===n)),'invalid file selection');
      const ref=work.bind(get,{id:room,work:q.work});
      peer.room=room;
      chat.members[q.peer]={include,direct:q.direct===true,work:ref};
      put(key,all);put(k,chat);
      return {...scope,state:'bound',peer:q.peer,include,keep:chat.keep,direct:q.direct===true};
    }
    if(q.action==='dismiss'&&!p){
      check(q.authorized===true&&Object.hasOwn(chat.members,q.peer)&&all[q.peer]?.room===room);
      detach(room,q.peer,get,put);
      delete all[q.peer];
      put(key,all);
      return {state:'offline'};
    }
    if(q.action==='read'&&p){
      check(chat.members[actor].include.includes(q.name),'file not shared');
      const f=get('files:'+room).find(x=>x.name===q.name);
      check(f&&hash(Buffer.from(f.data,'base64'))===f.sha256);
      r.events.push({type:'peer_fetch',at:new Date().toISOString(),peer:actor,name:f.name,sha256:f.sha256});
      put('room:'+room,r);
      return {...f,room};
    }
    const peers=Object.keys(chat.members).filter(x=>x!==actor&&member(x)&&direct(actor,x)).map(x=>info(all[x]));
    const messages=chat.messages;
    const status=()=>({...scope,keep:chat.keep,peers,
      ...(p?{self:actor,manifest:r.manifest.filter(f=>chat.members[actor].include.includes(f.name))}:{}),
      messages:messages.filter(visible).map(({id,from,to,sent,fetched,ack,reply_to})=>({id,from,to,sent,fetched,ack,reply_to}))});
    if(q.action==='status')return status();
    if(q.action==='inbox'){
      const pending=messages.filter(m=>m.to===actor&&visible(m)&&!m.ack).slice(0,8);
      if(pending.some(m=>!m.fetched)){
        for(const m of pending)m.fetched??=Date.now();
        put(k,chat);
      }
      return {...scope,keep:chat.keep,state:'bound',
        messages:pending.map(payload)};
    }
    if(q.action==='history'){
      check(chat.keep,'history not retained');
      return {...scope,messages:messages.filter(m=>visible(m)||(!p&&(m.to===lead||m.from===lead)))
        .slice(-12).map(m=>({...payload(m),archived:!visible(m)}))};
    }
    function acknowledge(id){
      const m=messages.find(x=>x.id===id&&x.to===actor&&visible(x));
      check(m&&m.fetched,'fetch the message first');
      m.ack??=Date.now();
      if(!chat.keep)delete m.text;
      return m;
    }
    if(q.action==='ack'){
      const m=acknowledge(q.id);
      put(k,chat);
      return {id:m.id,state:'acknowledged'};
    }
    check(q.action==='send'&&q.authorized===true&&allowedID(q.id),'explicit send and unique id required');
    check(typeof q.text==='string'&&q.text.trim()&&q.text.length<=12000,'empty or oversized message');
    check(q.to!==actor&&member(q.to)&&direct(actor,q.to),'recipient unavailable');
    const fingerprint=hash(JSON.stringify([actor,q.to,q.text,q.reply_to??null]));
    const old=messages.find(m=>m.id===q.id);
    if(old){
      check(old.fingerprint===fingerprint,'message id conflict');
      return {id:q.id,state:'duplicate',previous:old.ack?'acknowledged':'queued'};
    }
    if(q.reply_to)check(acknowledge(q.reply_to).from===q.to,'wrong reply recipient');
    messages.push({id:q.id,from:actor,to:q.to,text:q.text,reply_to:q.reply_to,sent:Date.now(),fingerprint});
    put(k,chat);
    return {id:q.id,state:'queued'};
  },readOnly);
}
async function exchange(q,p,signal){
  if(q.action==='open'&&!p)return rooms.publish({authorized:q.authorized,files:[]});
  if(q.action==='online'&&!p)return tx((get,put)=>({peers:Object.values(sweep(get(key)||{},get,put)).map(info)}));
  if(q.action==='connect'&&p){
    const info=connect(p,q);
    p.connected=true;
    return info;
  }
  if(q.action==='disconnect'&&p){
    const state=disconnect(p);
    p.connected=false;
    return state;
  }
  const end=Date.now()+Math.min(45,Math.max(0,q.wait_seconds||0))*1000;
  for(;;){
    signal?.throwIfAborted();
    const r=route(q,p);
    if(q.action!=='inbox'||r.messages.length||Date.now()>=end)return r;
    await new Promise(resolve=>setTimeout(resolve,400));
  }
}
module.exports={endpoint,exchange,closeRoom,disconnect};
if(require.main===module){
  const q=JSON.parse(require('node:fs').readFileSync(0,'utf8').replace(/^\uFEFF/,''));
  exchange(q).then(result=>console.log(JSON.stringify(result))).catch(e=>{console.error(e.message);process.exitCode=1;});
}
