'use strict';
const os=require('node:os'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {hash,check}=require('../store.cjs');
const {sessionRoute,snapshot}=require('./clients.cjs');
const {directory}=require('./native-memory.cjs');
const {open}=require('./session-clients.cjs');
const {changed}=require('./session-codex.cjs');
const {send,stopOwned}=require('./native-session.cjs');

function lock(vendor,id){
  const cache=path.join(os.homedir(),'.summon','session-locks');
  try{
    require('./update-install.cjs').privateDir(cache);
    const db=new (require('node:sqlite').DatabaseSync)(path.join(cache,hash(vendor+':'+id)+'.lock'));
    try{db.exec('BEGIN EXCLUSIVE')}catch(e){db.close();throw e}
    return ()=>db.close();
  }catch{throw Error('已有窗口控制该会话或无法独占，请先核对原窗口。')}
}
const label=(pos,route)=>'@'+pos+' · '+route.cli.label+' / '+route.cli.profile+' · '+route.model+' / '+route.effort;
const blocked='需要 --live、SUMMON_PROJECT_ROOT 和已核验的会话 CLI 岗位。演示及只读项目禁用。';
const modes={steer:'运行中 · 可核验插话',resume:'空闲续聊',busy:'外部运行中',view:'只读列表'};
const warning='授权独立于记忆读取。原生客户端可使用既有上下文。解绑只收回控制权。';
function panel(runtime,emit,group){
  const {config,c}=runtime;
  const pins=new Map();
  let choice,rows=new Map(),epoch=0;
  const frame=(stage,info='',items=[])=>emit({kind:'sessions',stage,info,items});
  const routeAt=position=>{
    const pin=c.positions().find(p=>p.name===position);
    return pin&&config.routes.find(r=>r.id===pin.route&&sessionRoute(r));
  };
  function dismiss(){
    epoch++;choice?.api.close();choice=undefined;rows.clear();
  }
  function reset(){
    dismiss();for(const e of pins.values())e.revoke();
    frame('clear');
  }
  function list(info=''){
    dismiss();
    const items=[];
    if(!config.demo&&config.projectRoot&&!config.libraryOnly)for(const p of c.positions()){
      const r=routeAt(p.name),entry=pins.get(p.name);
      if(!r)continue;
      const busy=p.state!=='idle'||!!config.clientError;
      const key=randomUUID();
      rows.set(key,{position:p.name,route:r,entry});
      items.push({key,title:label(p.name,r),subtitle:entry?entry.origin+' · '+entry.id:r.cli.protocol,
        tag:entry?entry.valid()?'已绑定':'已断开':busy?'暂不可用':'未绑定',enabled:!!entry,busy,
        route:entry?.api.interrupt&&entry.valid()?'interrupt':'',
        body:entry?entry.valid()?'@ 该岗位并核对回合。每次派发单独确认。':'请先在原客户端确认结果，解绑后重新发现。':busy?'请核对 CLI 或先处理原单。':'需先授权发现。只读取匹配项目和 profile 的会话。'});
    }
    frame('seats',info||(items.length?warning:blocked),items);
  }
  function checkRoute(position,r,stamp){
    const now=routeAt(position),state=c.board();
    check(now&&now.id===r.id&&now.cli.seal===r.cli.seal&&state.generation===stamp&&
      !config.clientError&&!state.halted&&!c.preferences().paused,changed);
    const catalog=snapshot(config.project),program=catalog.programs?.get(r.id);
    check(program&&catalog.revision===config.clientRevision&&
      catalog.routes.find(x=>x.id===r.id)?.cli.seal===r.cli.seal,'CLI、账号目录或授权已变化，请重新检查。');
    return program;
  }
  function selected(){
    check(choice&&choice.group===group()&&choice.api.alive,changed);
    return choice;
  }
  function show(){
    const current=selected();
    rows.clear();
    const items=current.sessions.map(t=>{
      const key=randomUUID();
      rows.set(key,t);
      return {key,title:t.origin+' · '+modes[t.mode],subtitle:t.id,tag:t.reason?'不可绑定':'待授权',
        body:t.reason||'仅控制此会话。需核对项目、运行实例及接收回合。',busy:!!t.reason,
        stamp:Number.isFinite(t.at)&&t.at>0&&t.at<=8640000000000000?new Date(t.at).toISOString():''};
    });
    frame('select',items.length?current.label+' · '+current.root:'没有匹配且可读的会话。请核对项目路径、profile 和原生客户端。',items);
  }
  async function discover(row,confirm){
    check(!choice&&!pins.has(row.position),changed);
    const {position,route}=row,stamp=c.board().generation,root=config.projectRoot,here=group(),gen=epoch;
    check(root&&!config.libraryOnly&&!config.demo&&c.positions().find(p=>p.name===position)?.state==='idle',blocked);
    const program=checkRoute(position,route,stamp),token=directory(root);
    const name=label(position,route),mode=route.cli.protocol;
    const note=mode==='claude-resume'?'仅读取运行列表及本目录中已保存会话的归属信息。':
      mode==='codex-proxy'?'连接已运行的原生服务。不会启动新会话。':
      mode==='codex-stdio'?'启动独立只读客户端。只能恢复已关闭外部写入的存档。':
      '启动 AGY ACP 查询列表。该版本不允许派发。';
    check(await confirm('允许按项目发现原生会话？\n'+name+'\n项目 '+root+'\n配置 '+program.sessionRoot+
      '\n'+note+'\n不导入正文，不授权记忆或模型派发。'), '未授权发现');
    const valid=()=>gen===epoch&&here===group()&&JSON.stringify(directory(root))===JSON.stringify(token);
    check(valid(),changed);
    checkRoute(position,route,stamp);
    const api=await open({root,route,program});
    try{
      const sessions=await api.list();
      check(valid()&&api.alive&&new Set(sessions.map(t=>t.id)).size===sessions.length,changed);
      choice={api,sessions,position,route,stamp,root,group:here,label:name,token};
      show();
    }catch(e){api.close();throw e}
  }
  async function bind(row,confirm){
    const current=selected(),{position,api,route,stamp,root}=current;
    check(current.sessions.includes(row)&&!row.reason&&api.join,changed);
    const exclusive=row.mode==='resume'?'确认原客户端已停写。请勿同时在其他客户端继续同一会话。':
      '使用运行中的原轮。不会重启、打断重发或自动排队。';
    check(await confirm('允许当前群的岗位控制此会话？\n'+current.label+'\n'+root+'\n'+row.origin+' · '+row.id+
      '\n'+modes[row.mode]+' · '+exclusive+'\n每次发送仍需确认。控制不授予记忆权限。'),'未授权绑定');
    check(selected()===current&&!pins.has(position),changed);
    checkRoute(position,route,stamp);
    const release=lock(route.cli.protocol.split('-')[0],row.id);
    let released=false;
    try{
      const state=await api.join(row);
      check(selected()===current&&state.mode===row.mode,changed);
      checkRoute(position,route,stamp);
      const entry={api,position,anchor:state,id:row.id,route:route.id,seal:route.cli.seal,origin:row.origin,label:current.label,
        group:current.group,stamp,control:hash(randomUUID()+' '+row.id),job:null,
        valid:()=>pins.get(position)===entry&&group()===current.group&&api.alive,
        check(){
          check(entry.valid()&&JSON.stringify(directory(root))===JSON.stringify(current.token),changed);
          checkRoute(position,route,stamp);
        },
        dispose(){
          if(!released&&!entry.job&&pins.get(position)!==entry){
            released=true;api.close();release();
          }
        },
        revoke(){if(pins.get(position)===entry)pins.delete(position);entry.dispose()}
      };
      choice=undefined;pins.set(position,entry);
      list('已绑定 · '+modes[state.mode]+'。关闭面板后 @'+position+' 发送，先核对原文和回合。');
    }catch(e){api.close();release();throw e}
  }
  async function interrupt(row,confirm){
    const e=row.entry;
    check(e?.api.interrupt&&e.valid(),changed);
    e.check();
    const first=await e.api.plan();
    check(first.mode==='steer','原会话当前没有进行中的回合。');
    check(first.turn===(e.job?.ack?.turn||e.anchor.turn),changed);
    check(await confirm('中断原生回合？此操作会影响外部客户端。\n'+e.label+'\n'+e.id+'\n'+first.turn),'已取消中断');
    const state=await e.api.plan();
    e.check();check(first.turn===state.turn&&state.mode==='steer',changed);
    await e.api.interrupt(state);
    if(e.valid())list('已核对原轮中断事件。不会重发。');
  }
  function act({op,id}){
    if(op==='open'){list();return}
    if(op==='dismiss'){dismiss();frame('clear');return}
    const row=rows.get(id);
    check(row,changed);
    if(op==='revoke'){
      check(row.entry&&pins.get(row.position)===row.entry,changed);
      row.entry.revoke();list('已解绑。未中断原生会话，在途单仍归原单。');return;
    }
    check(['discover','bind','interrupt'].includes(op),changed);
    const gen=epoch;
    return async confirm=>{
      try{
        check(gen===epoch,changed);
        await ({discover,bind,interrupt})[op](row,confirm);
      }catch(e){
        if(gen!==epoch)return;
        const safe=/^[\u4e00-\u9fff]|^AGY |^Codex /.test(e.message);
        list(safe?e.message:'原生客户端不可用，请核对配置、版本和登录。');
      }
      return '会话检查完毕';
    };
  }
  function sync(generation,jobs){
    stopOwned(c,jobs);
    for(const e of pins.values())if(e.stamp!==generation||e.group!==group())e.revoke();
    if(choice&&choice.stamp!==generation){dismiss();frame('clear')}
  }
  return {act,reset,sync,handles:position=>!!routeAt(position),
    controlled:position=>!!pins.get(position)?.valid(),
    send:(runtime,position,...args)=>send(runtime,pins.get(position),...args),
    detail(position){const e=pins.get(position);return e?e.valid()?'原会话 · '+e.id.slice(-8):'原会话已断开':''}};
}
module.exports={panel};
