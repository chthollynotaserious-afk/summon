'use strict';
const $=s=>document.querySelector(s);
const locale=window.SummonLanguage,display=window.SummonDisplay;
const {text:t,english}=locale;
const language=()=>document.documentElement.lang;
const formatError=error=>error.disconnected?t('disconnected'):display.error(error.message,english());
const groupName=g=>g?.id==='default'&&g.name==='默认群 · 终端与旧单'?t('defaultGroup'):g?.name||'';
const el=(tag,label='',cls='')=>{
  const node=document.createElement(tag);
  node.textContent=label;node.className=cls;return node;
};
const button=(label,fn,disabled=false)=>{
  const b=el('button',label);b.type='button';b.onclick=fn;b.disabled=disabled;return b;
};
const logs=new Map();
const title=el('div','','room-title');
$('#chat').before(title);
const detail=el('details'),body=el('pre');
detail.append(el('summary',t('fullRequest')),body);
$('#confirm pre').after(detail);
const role=name=>({triage:'Kimi',lead:'Lead',work:'Work',review:'Review'})[name]||name;
const phases=new Set(['exhausted','idle','busy','running','unavailable','reserved','offline','waiting','manual','stale',
  'returned','failed','blocked','unknown','cancelled','revoked','active','bound','approved','disabled',
  'client_busy','client_catalog_changed','client_not_verified','read_only_unknown','subscription_unknown']);
const phase=value=>value==='expired'?t('grantExpired'):phases.has(value)?t(value):value;
const avatar=(target,chat=false)=>{
  const av=el('span','','av'),icon=({codex:'codex',claude:'claude',ds:'deepseek',kimi:'kimi',agy:'gemini'})[target];
  if(chat&&typeof icon==='string'){
    // Fixed, bundled assets only. The chat itself remains text-only.
    av.style.backgroundImage='url("/logos/'+icon+'.svg")';
    av.style.backgroundRepeat='no-repeat';av.style.backgroundPosition='center';av.style.backgroundSize='64%';
  }else if(typeof icon==='string'){
    const img=el('img','','logo');img.alt='';img.src='/logos/'+icon+'.svg';av.append(img);
  }else{av.classList.add('generic');av.textContent=target?.slice(0,2).toUpperCase()||'·'}
  return av;
};
let token=sessionStorage.getItem('session'),state,question,signature,sequence=0;
async function api(data,path='/api'){
  const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:token||''},
    body:JSON.stringify(data)}).catch(()=>null);
  if(!res?.ok)throw Object.assign(Error(),{disconnected:true});
  const value=await res.json();
  if(value.error)throw Error(value.error);
  return value;
}
// Keep only the original text or a local formatting closure, never a
// translation as the source for another translation or for dispatch.
const logText=new WeakMap();
// Styling only. Keep the fences, whitespace and every other character,
// including HTML-looking code, as literal text even after locale changes.
function messageText(parent,value){
  parent.replaceChildren();
  let start=0,fence=-1;
  for(const line of value.matchAll(/^\x60{3}[^\n]*/gm)){
    if(fence<0)fence=line.index;
    else if(/^\x60{3}\s*$/.test(line[0])){
      const end=line.index+line[0].length;
      parent.append(value.slice(start,fence),el('code',value.slice(fence,end)));
      start=end;fence=-1;
    }
  }
  parent.append(value.slice(start));
}
function paintLog(bubble){
  const source=logText.get(bubble);
  if(!source)return;
  const value=source(),open=bubble.firstElementChild?.open;
  if(value.length>280||value.split('\n').length>6){
    const more=el('details');more.open=!!open;
    const body=el('div');messageText(body,value);
    more.append(el('summary',t('fullLog')),body);bubble.replaceChildren(more);
  }else messageText(bubble,value);
}
function log(value,mine=false,group=state?.group){
  if(!logs.has(group))logs.set(group,el('div'));
  const item=el('div','',mine?'m me':'m');
  const bubble=el('div','','bub');
  if(mine)messageText(bubble,value);
  else{logText.set(bubble,value);paintLog(bubble)}
  item.append(bubble);logs.get(group).append(item);
  if(state?.group===group){
    if(!logs.get(group).isConnected)$('#chat').append(logs.get(group));$('#chat').scrollTop=1e9;
  }
}
// Waiting belongs to the request or to live ledger rows. It is not a
// transcript entry and never survives a failed connection or room switch.
const waiting=el('div','','thinking');
waiting.setAttribute('role','status');waiting.hidden=true;
const pendingRequests=new Set();
let connected=false;
function paintWaiting(){
  const active=connected&&!question&&state?.feed?.filter(x=>x.thinking);
  const local=connected&&!question&&[...pendingRequests].some(p=>p.group===state?.group);
  waiting.hidden=!local&&!active?.length;
  if(waiting.hidden){waiting.replaceChildren();return}
  const names=[...new Set((active||[]).map(row=>{
    const job=state.jobs.find(j=>j.number===row.number);
    return job&&role(job.position||job.target);
  }).filter(Boolean))];
  const dots=el('span','','dots');dots.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++)dots.append(el('i'));
  waiting.replaceChildren(el('span',names.length?t('thinkingFor',names.join(' · ')):t('thinking')),dots);
}
function clearWaiting(){
  pendingRequests.clear();waiting.replaceChildren();waiting.hidden=true;
}
function paintFeed(s){
  const room=logs.get(s.group);
  const keep=new Set();
  for(const entry of s.feed||[]){
    const job=s.jobs.find(j=>j.group===s.group&&j.number===entry.number);
    if(!job||entry.thinking||entry.hiddenChat||!entry.body)continue;
    keep.add(String(job.number));
    let item=room.querySelector('[data-receipt="'+job.number+'"]');
    if(!item){
      item=el('div','','m receipt');item.dataset.receipt=job.number;
      const content=el('div','','response');
      content.append(el('small',role(job.position||job.target),'who'),el('div','','bub'));
      item.append(avatar(job.target,true),content);room.append(item);
    }
    const bubble=item.querySelector('.bub');
    logText.set(bubble,()=>entry.generated?display.local(entry.body,english()):entry.body);
    paintLog(bubble);
  }
  for(const item of room.querySelectorAll('[data-receipt]'))if(!keep.has(item.dataset.receipt))item.remove();
}
function clear(){
  question=null;$('#confirm').style.display='none';
  $('#confirm pre').textContent='';body.textContent='';
}
function renderQuestion(){
  if(!question)return;
  $('#confirm p').textContent=t('confirm',new Date(question.expires).toLocaleTimeString(language()));
  $('#confirm pre').textContent=display.question(question.message,question.groupName,english(),question.isDefault);
  detail.querySelector('summary').textContent=t('fullRequest');
  detail.hidden=!question.details;
  body.textContent=question.details?display.details(question.details,english()):'';
  $('#confirm').style.display='block';
}
// Only the original group's ordinary Lead ticket has a known Lead envelope.
// Missing tickets, session bridges and arbitrary replies remain opaque.
function resultKind(line,op){
  if(op!=='show'&&op!=='check')return op?'controller':'raw';
  const id=/^\/summon\s+(?:show|check)\s+#?([1-9]\d*)$/.exec(line.trim())?.[1];
  if(!id)return 'raw';
  const ticket=state.jobs.find(j=>j.group===state.group&&j.number===Number(id));
  if(!ticket||ticket.position==='triage'||ticket.target==='kimi')return 'raw';
  if(ticket.phase!=='execute'||!/^lead(?:\.|$)/.test(ticket.position))return 'record';
  if(state.demo)return 'lead';
  if(!state.routes.some(r=>r.id===ticket.route&&r.target===ticket.target))return 'record';
  const client=state.clients?.items.find(x=>x.route===ticket.route);
  return !client||!state.clients.error&&['text','json-v1'].includes(client.protocol)?'lead':'record';
}
async function request(data,op='',kind=op?'controller':'raw'){
  const group=state.group,originalName=state.groups.find(g=>g.id===group).name;
  const pending={group};
  const stop=/^(STOP|急停|\/summon\s+stop)$/i.test((data.line||'').trim());
  if(stop)clearWaiting();
  if(!stop&&(!op||op==='once')&&data.yes!==false){
    pendingRequests.add(pending);paintWaiting();
  }
  try{
    const result=await api({...data,group});
    if(result.id&&state.group===group){
      sequence++;
      question={...result,groupName:originalName,isDefault:group==='default',op,kind};
      detail.open=false;renderQuestion();
    }else if(result.display==='local')log(()=>display.local(result.result,english()),false,group);
    else if(result.result&&result.display!=='timeline')log(()=>kind==='raw'?result.result:
      display.result(result.result,english(),op,kind==='lead'),false,group);
  }catch(e){
    if(e.disconnected){connected=false;clearWaiting()}
    log(()=>formatError(e),false,group);
  }finally{
    pendingRequests.delete(pending);
    if(question||stop)clearWaiting();
  }
  await refresh();paintWaiting();
}
function send(line){
  if(!line.trim()||!state)return;
  if(/^(STOP|急停|\/summon\s+stop)$/i.test(line.trim()))clear();
  log(line,true);
  const op=line.trimStart().match(/^\/summon\s+([a-z]+)(?=\s|$)/)?.[1]||'';
  return request({action:'send',line},op,resultKind(line,op));
}
const cmd=s=>send('/summon '+s);
function answer(yes){
  if(!question)return;
  const {id,op,kind}=question;clear();return request({action:'answer',yes,id},op,kind);
}
async function switchTo(data){
  try{
    if(question)log(()=>t('groupChanged'));
    clear();clearWaiting();await api(data);await refresh();
  }catch(e){log(()=>formatError(e))}
}
const label=j=>'#'+j.number+' · '+role(j.position||j.target)+' / '+j.route+' · v'+j.version;
const outcome=j=>j.state==='stale'?t('stale'):j.accepted?t('accepted'):j.closed?
  t(j.position==='triage'||j.phase==='discuss'?'closed':'notAccepted'):
  j.verification==='passed'?t('verified'):j.verification==='failed'?t('verifyFailed'):
  j.stopRequested&&j.state==='running'?t('stopping'):phase(j.state);
function ticket(j){
  const box=el('div','','card');
  box.classList.add('task');
  const line=el('div','','line');
  line.append(el('b',label(j)),el('span',outcome(j),j.accepted?'ok':'muted'));
  box.append(line,el('small',t('requested',j.requested||t('unknownValue'))+' · '+t('actual',j.measured||t('unknownValue'))));
  if(j.reason)box.append(el('small',display.error(j.reason,english())));
  const action=(title,op)=>box.append(button(title,()=>cmd(op+' '+j.number)));
  action(t('details'),'show');action(t('check'),'check');
  if(!j.closed&&!j.accepted){
    if(j.state==='returned'){
      action(t('verify'),'verify');
      if(j.verification==='passed')action(t('review'),'review');
      box.append(button(t('redo'),()=>{const v=prompt(t('redoHint'));if(v)cmd('revise #'+j.number+' '+v)}));
    }
    if(j.position&&!['running','reserved','unknown','waiting'].includes(j.state))action(t('end'),'close');
    if(['running','waiting','unknown'].includes(j.state))box.append(el('small',t('noSteer')));
  }
  return box;
}
const pct=n=>(n*100).toFixed(1)+'%';
const time=n=>new Date(n).toLocaleString(language());
function render(){
  const s=state;
  $('header small').textContent=[t(s.demo?'demo':'ledger'),s.project,s.paused&&t('paused'),
    s.blockedTargets?.length&&t('quotaStop',s.blockedTargets.join(english()?', ':'、'))].filter(Boolean).join(' · ');
  $('#deskSw').textContent=t(s.desk?'deskOn':'deskOff');$('#deskSw').disabled=true;
  $('#pauseBtn').textContent=t(s.paused?'resume':'pause');
  const group=s.groups.find(g=>g.id===s.group);
  title.replaceChildren(el('strong',groupName(group)),el('small',t('seats',s.team.length)));
  $('#groups').replaceChildren(el('h3',t('groupList')),...s.groups.map(g=>{
    const b=button(groupName(g),()=>switchTo({action:'switch',group:g.id}));
    if(g.id===s.group)b.className='on';return b;
  }),button(t('newGroup'),()=>$('#grp').showModal()));
  const here=s.jobs.filter(j=>j.group===s.group);
  const pending=s.jobs.filter(j=>!j.accepted&&!j.closed&&['returned','unknown','waiting','blocked','failed'].includes(j.state));
  $('#needN').textContent=pending.length;
  $('#need').replaceChildren(...pending.map(j=>button(groupName(s.groups.find(g=>g.id===j.group))+' · #'+j.number,async()=>{
    if(j.group!==state.group)await switchTo({action:'switch',group:j.group});
    if(state.group===j.group)cmd('show '+j.number);
  })));
  $('#tickets').replaceChildren(...(here.length?here.map(ticket):[el('small',t('noTasks'),'muted')]));
  $('#seats').replaceChildren(...s.team.map(p=>{
    const box=el('div','','card seat'),info=el('div');
    const mention=button((p.name==='triage'?'':'@')+role(p.name),()=>{
      $('#in').value='@'+p.name+' ';$('#in').focus();
    },p.name==='triage');
    info.append(mention,el('b',' · '+p.route),el('small',(p.model||t('unknownValue'))+' · '+t('requested',p.effort||t('unknownValue'))));
    const client=s.clients?.items.find(x=>x.route===p.route);
    const win=s.routes.find(x=>x.id===p.route&&x.forPosition===p.name);
    if(win)info.append(el('small',[win.target,win.profile,win.model,win.effort,t('quotaUnknown')].join(' · ')));
    if(client)info.append(el('small',client.label+' · '+client.profile+' · '+t('quotaUnknown')));
    info.append(button(t('rebind'),()=>settings(p.name),!!p.number||!!p.grant));
    box.append(avatar(p.target),info,el('small',phase(p.state)+(p.number?' #'+p.number:''),p.state==='idle'?'ok':''));
    if(p.grant)info.append(el('small',[p.grant.scope,phase(p.grant.state),p.grant.task,p.grant.until&&time(p.grant.until)].filter(Boolean).join(' · ')));
    return box;
  }));
  const quota=$('#quota');
  quota.replaceChildren(button(t('usage'),()=>cmd('usage project')),button(t('floor',s.floor),()=>{
    const v=prompt(t('floorHint'),s.floor);if(v)cmd('floor '+v);
  }));
  for(const [target,q] of Object.entries(s.quota)){
    const box=el('div','','card');
    const line=el('div','','line');
    line.append(avatar(target),el('b',({agy:'AGY',codex:'Codex',claude:'Claude',go:'Go'})[target]),el('small',q?time(q.at)+(q.fresh?'':' · '+t('staleQuota')):t('unknownValue')),
      button(t('refresh'),()=>cmd('quota '+target),s.demo));
    box.append(line);
    if(q?.retainedWeeklyStop)box.append(el('div',t('retainedStop')));
    for(const w of q?.windows||[])box.append(el('div',[w.id,t('remaining',pct(w.remaining)),t('used',pct(1-w.remaining)),w.resetAt&&t('reset',time(w.resetAt))].filter(Boolean).join(' · ')));
    quota.append(box);
  }
  const pools=el('div','','pools');
  for(const r of s.routes){
    if(s.quota[r.pool])continue;
    const q=r.quota;
    pools.append(el('div',[r.id,t('pool',r.pool),phase(r.state),q?.fresh?t('available',q.available,q.limit)+' · '+time(q.observedAt):t('balanceUnknown')].join(' · '),'card'));
  }
  quota.append(pools);
  if(!logs.has(s.group))logs.set(s.group,el('div'));
  const chat=$('#chat'),nearEnd=chat.scrollHeight-chat.scrollTop-chat.clientHeight<75;
  const count=logs.get(s.group).childElementCount;
  paintFeed(s);
  chat.replaceChildren(logs.get(s.group),waiting);paintWaiting();
  const history=el('div','','history');
  history.append(el('small',t(here.length?'history':'tip'),'muted'));
  for(const j of here.slice().reverse())if(j.position!=='triage')
    history.append(button(label(j)+' · '+outcome(j),()=>cmd('show '+j.number)));
  chat.prepend(history);
  if(nearEnd||logs.get(s.group).childElementCount>count)chat.scrollTop=chat.scrollHeight;
}
let settingsGeneration;
function settings(focus){
  const dialog=$('#set'),prefs=dialog.querySelector('.language');
  const unchanged=dialog.open&&settingsGeneration===state.generation;
  settingsGeneration=state.generation;
  const draft=new Map([...dialog.querySelectorAll('[data-slot]')].map(select=>[select.dataset.slot,select.value]));
  const wasFocused=document.activeElement===prefs.querySelector('select');
  const top=dialog.scrollTop;
  dialog.replaceChildren(prefs,el('h3',t('shared')));
  const names=new Set(['lead','work','triage','review','review.a','review.b',...state.team.map(p=>p.name)]);
  for(const name of names){
    const pin=state.team.find(p=>p.name===name),row=el('div','','row');
    const routes=state.choices[name.split('.')[0]].filter(id=>{
      const fixed=state.routes.find(x=>x.id===id)?.forPosition;
      return !fixed||fixed===name;
    });
    row.append(el('b',name));
    if(pin?.grant)row.append(button(t('revoke'),()=>apply('slot revoke '+name)));
    else{
      const select=el('select');select.dataset.slot=name;
      if(!pin||!routes.includes(pin.route))select.add(new Option(pin?t('unavailableRoute',pin.route):t('pickRoute'),'',true,true));
      for(const id of routes){
        const client=state.clients?.items.find(x=>x.route===id);
        const win=state.routes.find(x=>x.id===id&&x.forPosition===name);
        const label=client?[client.label,client.profile,client.model,client.effort,id].join(' · '):
          win?[win.target,win.profile,win.model,win.effort,id].join(' · '):id;
        select.add(new Option(label,id,false,pin?.route===id));
      }
      select.disabled=!!pin?.number;
      select.setAttribute('aria-label',name);
      if(unchanged&&draft.has(name)&&[...select.options].some(x=>x.value===draft.get(name)))select.value=draft.get(name);
      const bind=button(t('bind'),()=>apply('slot set '+name+' '+select.value),select.disabled||!select.value);
      select.onchange=()=>{bind.disabled=!select.value};
      row.append(select,bind);
    }
    if(pin)row.append(button(t('remove'),()=>apply('slot drop '+name),!!pin.number));
    dialog.append(row);
  }
  function apply(value){dialog.close();cmd(value)}
  dialog.append(el('h3',t('guest')));
  for(const id of state.choices['work.guest'])dialog.append(button(t('grant',id),()=>{
    const scope=prompt(t('scope'),'next');
    if(scope)apply('slot grant '+id+' '+scope);
  }));
  if(state.clients?.enabled){
    const list=state.clients;
    dialog.append(el('h3',t('cli')),button(t('refreshCli'),async()=>{
      dialog.close();await cmd('clients refresh');settings();
    }));
    if(list.error)dialog.append(el('small',t(list.error==='client_busy'?'cliBusy':'cliBlocked')));
    for(const x of list.items){
      const item=el('div','','card client');
      const info=el('div');
      info.append(el('b',x.label+' · '+x.profile+' · '+x.route),el('small',[x.model,x.effort,x.roles.join('/'),
        phase(x.state),t('loginUnknown'),t('quotaUnknown')].join(' · ')));
      item.append(info,button(t('inspect'),()=>apply('clients check '+x.id)));
      dialog.append(item);
    }
  }
  dialog.append(el('h3',t('manual')));
  for(const [target,l] of Object.entries(state.leases)){
    if(state.routes.some(r=>r.target===target))dialog.append(button(t(l.manual?'release':'take',target),
      ()=>apply(l.manual?'release '+target+' '+l.epoch:'take '+target),l.manual&&!l.mine));
  }
  dialog.append(el('hr'),button(t('back'),()=>dialog.close()));
  if(!dialog.open)dialog.showModal();
  else{dialog.scrollTop=top;if(wasFocused)$('#language').focus({preventScroll:true})}
  if(focus)dialog.querySelector('[data-slot="'+focus+'"]')?.focus();
}
async function refresh(){
  const seq=++sequence;
  try{
    const next=await api({action:'state'});
    if(seq!==sequence)return;
    if(question&&(next.pending!==question.id||Date.now()>=question.expires||next.generation!==state.generation||state.group!==next.group)){
      clear();log(()=>t('expired'));api({action:'cancel'}).catch(()=>{});
    }
    connected=true;
    const key=JSON.stringify(next);
    if(key!==signature){state=next;signature=key;render()}
  }catch(e){
    if(seq!==sequence)return;
    connected=false;clearWaiting();clear();$('header small').textContent=formatError(e);signature=null;
  }
}
$('#open').onclick=()=>state&&settings();
$('#pauseBtn').onclick=()=>cmd(state.paused?'resume':'pause');
$('#stop').onclick=()=>send('STOP');
$('#yes').onclick=()=>answer(true);
$('#no').onclick=()=>answer(false);
$('#once').onclick=()=>{if($('#in').value.trim())cmd('once '+$('#in').value)};
$('#in').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){
    e.preventDefault();if(!e.repeat)$('#f').requestSubmit();
  }
};
$('#f').onsubmit=e=>{e.preventDefault();send($('#in').value);$('#in').value=''};
$('#gf').onsubmit=e=>{
  e.preventDefault();$('#grp').close();switchTo({action:'create',name:$('#gname').value});$('#gf').reset();
};
$('#gcancel').onclick=()=>$('#grp').close();
window.addEventListener('pagehide',()=>{
  connected=false;clearWaiting();
  if(token)fetch('/api',{method:'POST',keepalive:true,headers:{Authorization:token,'Content-Type':'application/json'},body:'{"action":"cancel"}'}).catch(()=>{});
});
async function init(){
  locale.paint();
  const key=location.hash.slice(1);history.replaceState(null,'','/');
  if(key){token=(await api({action:'login',token:key})).token;sessionStorage.setItem('session',token)}
  const saved=await api({},'/language').catch(()=>({mode:'system'}));
  locale.setup(saved.mode,mode=>api({mode},'/language'));
  await refresh();setInterval(refresh,2000);
}
init().catch(e=>{$('header small').textContent=formatError(e)});

// Local files are queried only on explicit actions. No snippets are placed
// in chat history, localStorage, the task list or a future prompt by default.
const library=el('dialog','','library');
document.body.append(library);
const localButton=button(t('local'),openLibrary);
localButton.id='local';
$('#open').before(localButton);
// A system-language change can arrive while a local preview is open.
// Update UI labels in place without reading files again or retaining excerpts.
const paints=new WeakMap();
function localized(node,format,property='textContent'){
  const update=()=>{node[property]=format()};
  paints.set(node,update);update();return node;
}
const localText=(tag,key,...args)=>localized(el(tag),()=>t(key,...args));
const localAction=(key,click,disabled)=>localized(button('',click,disabled),()=>t(key));
const activity=new Map([['回合开始','started'],['回合结束','ended'],['已中断','interrupted'],
  ['收到输入','inputReceived'],['助手有更新','assistantUpdate']]);
addEventListener('summon-language',()=>{
  localButton.textContent=t('local');
  if(state){
    const chat=$('#chat'),top=chat.scrollTop;
    for(const log of logs.values())log.querySelectorAll('.bub').forEach(paintLog);
    render();renderQuestion();chat.scrollTop=top;
    if($('#set').open)settings();
    if(library.open)for(const node of library.querySelectorAll('*'))paints.get(node)?.();
  }
});
let lookupVersion=0;
library.onclose=()=>{lookupVersion++;library.replaceChildren()};
async function openLibrary(){
  const version=++lookupVersion;
  const close=localAction('close',()=>library.close());
  const heading=el('div','','line');
  heading.append(localText('b','sources',state.project),close);
  const info=localText('small','readOnly');
  const list=el('div'),view=el('div','','source-view');
  library.replaceChildren(heading,info,list,view);
  if(!library.open)library.showModal();
  try{
    const {sources}=await api({action:'sources'});
    if(version!==lookupVersion)return;
    if(!sources.length)view.append(localText('p','noSources'));
    for(const source of sources){
      const {provider,kind,label,enabled,unavailable}=source;
      const name=({codex:'Codex',claude:'Claude Code',agy:'Antigravity'})[provider];
      const row=el('div','','row');
      const main=el('div');
      main.append(localized(el('strong'),()=>name+' · '+t(kind==='work'?'tasks':'memory')),label?el('small',label):localText('small','unavailable'));
      row.append(main);
      if(enabled)row.append(localAction(kind==='work'?'progress':'find',()=>lookup(source,view)));
      row.append(localAction(enabled?'revoke':'enable',()=>{
        library.close();cmd('context '+(enabled?'revoke':'enable')+' '+provider+' '+kind);
      },unavailable));
      list.append(row);
    }
  }catch(e){if(version===lookupVersion)view.append(localized(el('p'),()=>formatError(e)))}
}
function lookup(source,view){
  const {provider,kind}=source;
  const search=el('input'),results=el('div');
  localized(search,()=>t('keyword'),'placeholder');search.maxLength=100;
  view.replaceChildren(el('h3',provider+' · '+source.label));
  if(kind==='memory'){
    const form=el('form','','row');form.append(search,localText('button','search'));
    form.onsubmit=e=>{e.preventDefault();read()};view.append(form);
  }
  view.append(results);
  async function read(){
    const version=++lookupVersion;
    results.replaceChildren();
    try{
      const data=await api({action:'lookup',provider,kind,query:search.value});
      if(version!==lookupVersion)return;
      results.append(localized(el('small'),()=>t('updated',time(data.updated))));
      if(kind==='work'){
        results.append(localized(el('p'),()=>data.activity?
          (activity.has(data.activity)?t(activity.get(data.activity)):data.activity)+' · '+t('events',data.events):
          t('completed',data.done,data.total,data.active)));
        return;
      }
      if(!data.items.length)results.append(localText('p','noMatches'));
      for(const item of data.items){
        const row=el('div','','card');
        row.append(localText('small','line',item.number),el('p',item.value),localAction('excerpt',()=>{
          const recipient=el('select'),task=el('input');
          recipient.add(localized(new Option('',''),()=>t('recipient')));
          for(const p of state.team)if(p.state==='idle'&&!state.blockedTargets?.includes(p.target)&&p.name!=='triage')
            recipient.add(new Option(p.name+' · '+p.route+' · '+p.target,p.name));
          localized(task,()=>t('task'),'placeholder');task.maxLength=6000;
          const next=localAction('preview',()=>{
            if(!recipient.value||!task.value.trim())return;
            library.close();cmd(['cite',provider,item.id,recipient.value,task.value.trim()].join(' '));
          });
          row.lastChild.replaceWith(recipient,task,next);
        }));
        results.append(row);
      }
    }catch(e){if(version===lookupVersion)results.append(localized(el('p'),()=>formatError(e)))}
  }
  read();
}
