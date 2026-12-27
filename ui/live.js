'use strict';
const $=s=>document.querySelector(s);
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
detail.append(el('summary','查看发送全文与材料'),body);
$('#confirm pre').after(detail);
const role=name=>({triage:'Kimi',lead:'Lead',work:'Work'})[name]||name;
const phase=value=>({exhausted:'额度停派',idle:'空闲',busy:'占用中',running:'执行中',unavailable:'不可用',reserved:'已预留',
  offline:'离线',waiting:'待回执',manual:'人工接管',stale:'旧版本',returned:'已返回',
  failed:'失败',blocked:'已阻止',unknown:'结果不明',cancelled:'已取消',expired:'已到期',revoked:'已撤销'})[value]||value;
const avatar=target=>{
  const av=el('span','','av'),icon=({codex:'codex',claude:'claude',ds:'deepseek',kimi:'kimi',agy:'gemini'})[target];
  if(icon){
    const img=el('img','','logo');img.alt='';img.src='/logos/'+icon+'.svg';av.append(img);
  }else{av.classList.add('generic');av.textContent=target?.slice(0,2).toUpperCase()||'·'}
  return av;
};
let token=sessionStorage.getItem('session'),state,question,signature,sequence=0;
async function api(data){
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:token||''},body:JSON.stringify(data)});
  if(!res.ok)throw Error('连接失效，请在 Pi 重新输入 /summon ui');
  const value=await res.json();
  if(value.error)throw Error(value.error);
  return value;
}
function log(body,mine=false,group=state?.group){
  if(!logs.has(group))logs.set(group,el('div'));
  const item=el('div','',mine?'m me':'m');
  const bubble=el('div','','bub');
  if(!mine&&(body.length>280||body.split('\n').length>6)){
    const more=el('details');
    more.append(el('summary','查看完整记录'),el('div',body));bubble.append(more);
  }else bubble.textContent=body;
  item.append(bubble);logs.get(group).append(item);
  if(state?.group===group){
    if(!logs.get(group).isConnected)$('#chat').append(logs.get(group));$('#chat').scrollTop=1e9;
  }
}
function clear(){
  question=null;$('#confirm').style.display='none';
}
async function request(data){
  const group=state.group;
  try{
    const result=await api({...data,group});
    if(result.id&&state.group===group){
      sequence++;
      question=result;
      $('#confirm p').textContent='确认本次操作 · '+new Date(result.expires).toLocaleTimeString('zh-CN')+' 前有效';
      $('#confirm pre').textContent=result.message;
      detail.hidden=!result.details;detail.open=false;body.textContent=result.details||'';
      $('#confirm').style.display='block';
    }else if(result.result)log(result.result,false,group);
  }catch(e){log(e.message,false,group)}
  await refresh();
}
function send(line){
  if(!line.trim()||!state)return;
  if(/^(STOP|急停|\/summon\s+stop)$/i.test(line.trim()))clear();
  log(line,true);
  return request({action:'send',line});
}
const cmd=s=>send('/summon '+s);
function answer(yes){
  if(!question)return;
  const {id}=question;clear();return request({action:'answer',yes,id});
}
async function switchTo(data){
  try{
    if(question)log('切群，先前确认已作废');
    clear();await api(data);await refresh();
  }catch(e){log(e.message)}
}
const label=j=>'#'+j.number+' · '+role(j.position||j.target)+' / '+j.route+' · v'+j.version;
const outcome=j=>j.state==='stale'?'旧版本':j.accepted?'已通过':j.closed?
  (j.position==='triage'||j.phase==='discuss'?'已结束':'结束未通过'):
  j.verification==='passed'?'已验证 · 待通过':j.verification==='failed'?'验证失败':
  j.stopRequested&&j.state==='running'?'已请求中断':phase(j.state);
function ticket(j){
  const box=el('div','','card');
  box.classList.add('task');
  const line=el('div','','line');
  line.append(el('b',label(j)),el('span',outcome(j),j.accepted?'ok':'muted'));
  box.append(line,el('small','请求 '+(j.requested||'读不到')+' · 实测 '+(j.measured||'读不到')));
  if(j.reason)box.append(el('small',j.reason));
  const action=(title,op)=>box.append(button(title,()=>cmd(op+' '+j.number)));
  action('详情','show');action('查回执','check');
  if(!j.closed&&!j.accepted){
    if(j.state==='returned'){
      action('跑测试','verify');
      if(j.verification==='passed')action('人工通过','review');
      box.append(button('重做',()=>{const v=prompt('请填写原派发全文，含点名。非岗位任务可追加「 -- 证据」');if(v)cmd('revise #'+j.number+' '+v)}));
    }
    if(j.position&&!['running','reserved','unknown','waiting'].includes(j.state))action('结束任务','close');
    if(['running','waiting','unknown'].includes(j.state))box.append(el('small','无法实时插话。请查原单或暂停，结清后再发。'));
  }
  return box;
}
const pct=n=>(n*100).toFixed(1)+'%';
const time=n=>new Date(n).toLocaleString();
function render(){
  const s=state;
  $('header small').textContent=(s.demo?'Pi 离线演示':'Pi 本机账本')+' · '+s.project+(s.paused?' · 已暂停新派发':'')+(s.blockedTargets?.length?' · 额度停派 '+s.blockedTargets.join('、'):'');
  $('#deskSw').textContent=s.desk?'Kimi 已开':'Kimi 未开';$('#deskSw').disabled=true;
  $('#pauseBtn').textContent=s.paused?'恢复':'暂停';
  const group=s.groups.find(g=>g.id===s.group);
  title.replaceChildren(el('strong',group.name),el('small','项目共享 '+s.team.length+' 个岗位'));
  $('#groups').replaceChildren(el('h3','群聊'),...s.groups.map(g=>{
    const b=button(g.name,()=>switchTo({action:'switch',group:g.id}));
    if(g.id===s.group)b.className='on';return b;
  }),button('＋ 新建群',()=>$('#grp').showModal()));
  const here=s.jobs.filter(j=>j.group===s.group);
  const pending=s.jobs.filter(j=>!j.accepted&&!j.closed&&['returned','unknown','waiting','blocked','failed'].includes(j.state));
  $('#needN').textContent=pending.length;
  $('#need').replaceChildren(...pending.map(j=>button((s.groups.find(g=>g.id===j.group)?.name||'')+' · #'+j.number,async()=>{
    if(j.group!==state.group)await switchTo({action:'switch',group:j.group});
    if(state.group===j.group)cmd('show '+j.number);
  })));
  $('#tickets').replaceChildren(...(here.length?here.map(ticket):[el('small','本群暂无任务','muted')]));
  $('#seats').replaceChildren(...s.team.map(p=>{
    const box=el('div','','card seat'),info=el('div');
    const mention=button((p.name==='triage'?'':'@')+role(p.name),()=>{
      $('#in').value='@'+p.name+' ';$('#in').focus();
    },p.name==='triage');
    info.append(mention,el('b',' · '+p.route),el('small',(p.model||'读不到')+' · 请求 '+(p.effort||'读不到')));
    const client=s.clients?.items.find(x=>x.route===p.route);
    if(client)info.append(el('small',client.label+' · '+client.profile+' · 额度未知'));
    info.append(button('换绑',()=>settings(p.name),!!p.number||!!p.grant));
    box.append(avatar(p.target),info,el('small',phase(p.state)+(p.number?' #'+p.number:''),p.state==='idle'?'ok':''));
    if(p.grant)info.append(el('small',[p.grant.scope,p.grant.state,p.grant.task,p.grant.until&&time(p.grant.until)].filter(Boolean).join(' · ')));
    return box;
  }));
  const quota=$('#quota');
  quota.replaceChildren(button('Token Summary',()=>cmd('usage project')),button('周剩余停工线 '+s.floor+'%',()=>{
    const v=prompt('周剩余低于此百分比时停止新派发',s.floor);if(v)cmd('floor '+v);
  }));
  for(const [target,q] of Object.entries(s.quota)){
    const box=el('div','','card');
    const line=el('div','','line');
    line.append(avatar(target),el('b',({agy:'AGY',codex:'Codex',claude:'Claude',go:'Go'})[target]),el('small',q?time(q.at)+(q.fresh?'':' · 已过期或受限'):'读不到'),
      button('刷新',()=>cmd('quota '+target),s.demo));
    box.append(line);
    if(q?.retainedWeeklyStop)box.append(el('div','周余量未知 · 上次低于停派线 · 停派 · 重置未知'));
    for(const w of q?.windows||[])box.append(el('div',w.id+' · 剩 '+pct(w.remaining)+' · 已用 '+pct(1-w.remaining)+(w.resetAt?' · 重置 '+time(w.resetAt):'')));
    quota.append(box);
  }
  const pools=el('div','','pools');
  for(const r of s.routes){
    if(s.quota[r.pool])continue;
    const q=r.quota;
    pools.append(el('div',r.id+' · 池 '+r.pool+' · '+phase(r.state)+' · '+(q?.fresh?'可用 '+q.available+' / '+q.limit+' · '+time(q.observedAt):'余量读不到'),'card'));
  }
  quota.append(pools);
  if(!logs.has(s.group))logs.set(s.group,el('div'));
  $('#in').placeholder='输入消息，或 @ 点名';
  $('#chat').replaceChildren(logs.get(s.group));
  const history=el('div','','history');
  history.append(el('small',here.length?'本群记录 · 点击查看详情':'只发当前输入 · 点名后确认派发','muted'));
  for(const j of here.slice().reverse())history.append(button(label(j)+' · '+outcome(j),()=>cmd('show '+j.number)));
  $('#chat').prepend(history);
}
function settings(focus){
  const dialog=$('#set');dialog.replaceChildren(el('h3','团队 · 全项目共享，换岗不会派发任务'));
  const names=new Set(['lead','work','triage','review.a','review.b',...state.team.map(p=>p.name)]);
  for(const name of names){
    const pin=state.team.find(p=>p.name===name),row=el('div','','row');
    const routes=state.choices[name.split('.')[0]];
    row.append(el('b',name));
    if(pin?.grant)row.append(button('撤权',()=>apply('slot revoke '+name)));
    else{
      const select=el('select');select.dataset.slot=name;
      if(!pin||!routes.includes(pin.route))select.add(new Option(pin?'原路线 '+pin.route+' · 暂不可选':'请选择路线','',true,true));
      for(const id of routes){
        const client=state.clients?.items.find(x=>x.route===id);
        const label=client?[client.label,client.profile,client.model,client.effort,id].join(' · '):id;
        select.add(new Option(label,id,false,pin?.route===id));
      }
      select.disabled=!!pin?.number;
      const bind=button('绑定',()=>apply('slot set '+name+' '+select.value),select.disabled||!select.value);
      select.onchange=()=>{bind.disabled=!select.value};
      row.append(select,bind);
    }
    if(pin)row.append(button('移除',()=>apply('slot drop '+name),!!pin.number));
    dialog.append(row);
  }
  function apply(value){dialog.close();cmd(value)}
  dialog.append(el('h3','临时 Work · 一档'));
  for(const id of state.choices['work.guest'])dialog.append(button('授权 '+id,()=>{
    const scope=prompt('next、#任务号、+分钟、ISO 截止时间或 manual','next');
    if(scope)apply('slot grant '+id+' '+scope);
  }));
  if(state.clients?.enabled){
    const list=state.clients;
    dialog.append(el('h3','本地 CLI · 只读与订阅由用户声明'),button('刷新 CLI',async()=>{
      dialog.close();await cmd('clients refresh');settings();
    }));
    if(list.error)dialog.append(el('small',list.error==='client_busy'?'在途或待验收，换绑未生效':'清单未核实，暂不可派发'));
    for(const x of list.items){
      const item=el('div','','card client');
      const info=el('div');
      info.append(el('b',x.label+' · '+x.profile+' · '+x.route),el('small',[x.model,x.effort,x.roles.join('/'),
        x.state==='approved'?'已批准':x.state,'登录未核实','额度未知'].join(' · ')));
      item.append(info,button('检查',()=>apply('clients check '+x.id)));
      dialog.append(item);
    }
  }
  dialog.append(el('h3','人工接管'));
  for(const [target,l] of Object.entries(state.leases)){
    if(state.routes.some(r=>r.target===target))dialog.append(button((l.manual?'释放 ':'接管 ')+target,
      ()=>apply(l.manual?'release '+target+' '+l.epoch:'take '+target),l.manual&&!l.mine));
  }
  dialog.append(el('hr'),button('返回',()=>dialog.close()));dialog.showModal();
  if(focus)dialog.querySelector('[data-slot="'+focus+'"]')?.focus();
}
async function refresh(){
  const seq=++sequence;
  try{
    const next=await api({action:'state'});
    if(seq!==sequence)return;
    if(question&&(next.pending!==question.id||Date.now()>=question.expires||next.generation!==state.generation||state.group!==next.group)){
      clear();log('确认已到期或环境已变，请重新提交。');api({action:'cancel'}).catch(()=>{});
    }
    const key=JSON.stringify(next);
    if(key!==signature){state=next;signature=key;render()}
  }catch(e){clear();$('header small').textContent=e.message;signature=null}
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
  if(token)fetch('/api',{method:'POST',keepalive:true,headers:{Authorization:token,'Content-Type':'application/json'},body:'{"action":"cancel"}'}).catch(()=>{});
});
async function init(){
  const key=location.hash.slice(1);history.replaceState(null,'','/');
  if(key){token=(await api({action:'login',token:key})).token;sessionStorage.setItem('session',token)}
  await refresh();setInterval(refresh,2000);
}
init().catch(e=>{$('header small').textContent=e.message});

// Local files are queried only on explicit actions. No snippets are placed
// in chat history, localStorage, the task list or a future prompt by default.
const library=el('dialog','','library');
document.body.append(library);
$('#open').before(button('本地',openLibrary));
let lookupVersion=0;
library.onclose=()=>{lookupVersion++;library.replaceChildren()};
async function openLibrary(){
  const version=++lookupVersion;
  const close=button('关闭',()=>library.close());
  const heading=el('div','','line');
  heading.append(el('b','本地来源 · '+state.project),close);
  const info=el('small','按需只读 · 仅选定片段和收件人后可引用');
  const list=el('div'),view=el('div','','source-view');
  library.replaceChildren(heading,info,list,view);
  if(!library.open)library.showModal();
  try{
    const {sources}=await api({action:'sources'});
    if(version!==lookupVersion)return;
    if(!sources.length)view.textContent='未配置来源。请在本机设置 SUMMON_PI_CONTEXT 后重启 Pi。';
    for(const source of sources){
      const {provider,kind,label,enabled,unavailable}=source;
      const name=({codex:'Codex',claude:'Claude Code',agy:'Antigravity'})[provider];
      const row=el('div','','row');
      const main=el('div');
      main.append(el('strong',name+' · '+(kind==='work'?'任务':'记忆')),el('small',label||'不可用'));
      row.append(main);
      if(enabled)row.append(button(kind==='work'?'进度':'检索',()=>lookup(source,view)));
      row.append(button(enabled?'撤权':'启用',()=>{
        library.close();cmd('context '+(enabled?'revoke':'enable')+' '+provider+' '+kind);
      },unavailable));
      list.append(row);
    }
  }catch(e){view.textContent=e.message}
}
function lookup(source,view){
  const {provider,kind}=source;
  const search=el('input'),results=el('div');
  search.placeholder='关键词，留空预览前 20 行';search.maxLength=100;
  view.replaceChildren(el('h3',provider+' · '+source.label));
  if(kind==='memory'){
    const form=el('form','','row');form.append(search,el('button','搜索'));
    form.onsubmit=e=>{e.preventDefault();read()};view.append(form);
  }
  view.append(results);
  async function read(){
    const version=++lookupVersion;
    results.replaceChildren();
    try{
      const data=await api({action:'lookup',provider,kind,query:search.value});
      if(version!==lookupVersion)return;
      results.append(el('small','文件更新于 '+time(data.updated)));
      if(kind==='work'){
        results.append(el('p',data.activity?data.activity+' · '+data.events+' 条事件':
          '已完成 '+data.done+' / '+data.total+' · 进行中 '+data.active));
        return;
      }
      if(!data.items.length)results.append(el('p','没有可预览的匹配片段'));
      for(const item of data.items){
        const row=el('div','','card');
        row.append(el('small','第 '+item.number+' 行'),el('p',item.value),button('选择片段',()=>{
          const recipient=el('select'),task=el('input');
          recipient.add(new Option('选择一个空闲岗位',''));
          for(const p of state.team)if(p.state==='idle'&&!state.blockedTargets?.includes(p.target)&&p.name!=='triage')
            recipient.add(new Option(p.name+' · '+p.route+' · '+p.target,p.name));
          task.placeholder='本次任务';task.maxLength=6000;
          const next=button('预览派发',()=>{
            if(!recipient.value||!task.value.trim())return;
            library.close();cmd(['cite',provider,item.id,recipient.value,task.value.trim()].join(' '));
          });
          row.lastChild.replaceWith(recipient,task,next);
        }));
        results.append(row);
      }
    }catch(e){results.textContent=e.message}
  }
  read();
}
