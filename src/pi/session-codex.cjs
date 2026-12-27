'use strict';
const {check}=require('../store.cjs');
const {rpc,lost,gone}=require('./session-io.cjs');
const id=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const same=(a,b)=>typeof a==='string'&&(process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b);
const changed='会话、回合、项目或档位已变化。请刷新并重新选择。';
const rules='仅允许单一项目、只读沙箱、无网络及无自动提权的会话。';
const input=text=>[{type:'text',text,text_elements:[]}];
const settled=new Set(['completed','interrupted','failed']);

// A proxy must join the server that already has this thread loaded. A new
// stdio server is intentionally limited to a separate, explicit idle resume.
async function codex(client){
  const {route,program,root}=client;
  const external=route.cli.protocol==='codex-proxy';
  const pipe=rpc(client,['app-server',external?'proxy':'--stdio']);
  const origin=external?'外部 Codex 服务':'Summon 启动的 Codex';
  let threadId,closed=false,lastStart,lastEnd;
  const finished=new Map(),waiters=new Map();
  function end(turn,row){
    if(finished.has(turn))return;
    finished.set(turn,row);
    if(finished.size>20)finished.delete(finished.keys().next().value);
    for(const fn of waiters.get(turn)||[])fn(row);
  }
  pipe.subscribe((method,p,index)=>{
    if(!threadId||p?.threadId!==threadId)return;
    if(method==='thread/closed'){pipe.close();return}
    const turn=p.turn?.id;
    if(!id(turn))return;
    if(method==='turn/started')lastStart={turn,index};
    if(method==='turn/completed'&&settled.has(p.turn.status)){
      lastEnd={turn,index};
      end(turn,{index,status:p.turn.status});
    }
  },reason=>{
    for(const set of waiters.values())for(const resolve of set)resolve({error:reason});
  });
  async function loaded(){
    const result=await pipe.call('thread/loaded/list',{limit:100});
    check(Array.isArray(result.data)&&result.data.every(id),lost);
    return new Set(result.data);
  }
  function compatible(t){
    return id(t?.id)&&same(t.cwd,root)&&t.canAcceptDirectInput!==false&&
      !t.parentThreadId&&!t.attachedToThreadId&&!t.ephemeral&&
      t.model===route.model&&(t.reasoningEffort??'default')===route.effort;
  }
  async function list(){
    const running=await loaded();
    const {data}=await pipe.call('thread/list',{cwd:root,modelProviders:[],currentAccountOnly:true,archived:false,limit:60});
    check(Array.isArray(data)&&data.length<=60,lost);
    return data.filter(t=>id(t.id)&&same(t.cwd,root)).map(t=>{
      const live=running.has(t.id),status=t.status?.type;
      let reason='';
      if(!compatible(t))reason='模型、档位或会话类型不匹配';
      else if(external&&!live)reason='当前服务未加载，请先在原客户端打开';
      else if(external&&!['active','idle'].includes(status))reason='原服务状态不可核实';
      else if(!external&&(live||status!=='notLoaded'))reason='独立进程只能恢复已交接的空闲会话';
      return {id:t.id,mode:status==='active'?'steer':'resume',reason,
        at:Number.isSafeInteger(t.updatedAt)?t.updatedAt*1000:0,origin};
    });
  }
  function verify(res){
    check(compatible(res.thread)&&res.thread.id===threadId&&same(res.cwd,root)&&
      res.model===route.model&&(res.reasoningEffort??'default')===route.effort&&
      res.sandbox?.type==='readOnly'&&res.sandbox.networkAccess===false&&
      res.approvalPolicy==='never'&&!res.serviceTier&&
      res.runtimeWorkspaceRoots?.length===1&&same(res.runtimeWorkspaceRoots[0],root),rules);
  }
  async function inspect(){
    check(!closed&&threadId&&pipe.alive,lost);
    check((await loaded()).has(threadId),changed);
    const {thread}=await pipe.call('thread/read',{threadId,includeTurns:false});
    check(thread.id===threadId&&compatible(thread),changed);
    const {data}=await pipe.call('thread/turns/list',{threadId,limit:1,sortDirection:'desc',itemsView:'notLoaded'});
    check(Array.isArray(data)&&data.length<=1&&pipe.alive,lost);
    const turn=data[0];
    const live=thread.status.type==='active';
    check((live||thread.status.type==='idle')&&(!turn||id(turn.id))&&
      (live?turn?.status==='inProgress'&&!finished.has(turn.id):!turn||settled.has(turn.status)),changed);
    return {mode:live?'steer':'resume',turn:turn?.id||'',marker:lastStart?.index||0};
  }
  async function join(row){
    check(!threadId&&!row.reason&&id(row.id),changed);
    const selected=(await list()).find(x=>x.id===row.id);
    check(selected&&!selected.reason&&selected.mode===row.mode&&selected.at===row.at,changed);
    threadId=row.id;
    const info=await pipe.call('thread/resume',{threadId,excludeTurns:true,
      ...(external?{}:{cwd:root,approvalPolicy:'never',sandbox:'read-only'})});
    verify(info);
    const state=await inspect();
    check(state.mode===row.mode,changed);
    return state;
  }
  async function plan(){
    const before=await inspect();
    // Recheck the resolved sandbox. Never supply replacement history, a
    // rollout file, model overrides or new permissions to a live instance.
    verify(await pipe.call('thread/resume',{threadId,excludeTurns:true}));
    const after=await inspect();
    check(before.mode===after.mode&&before.turn===after.turn&&before.marker===after.marker,changed);
    return after;
  }
  function validate(state){
    check(!closed&&pipe.alive&&state.marker===(lastStart?.index||0),changed);
    if(state.mode==='steer')check(id(state.turn)&&!finished.has(state.turn),changed);
  }
  function completion(turn){
    if(finished.has(turn))return Promise.resolve(finished.get(turn));
    check(pipe.alive,lost);
    return new Promise(resolve=>{
      const timer=setTimeout(()=>done({error:gone}),program.timeoutMs);
      const set=waiters.get(turn)||new Set();
      function done(result){clearTimeout(timer);set.delete(done);if(!set.size)waiters.delete(turn);resolve(result)}
      set.add(done);waiters.set(turn,set);
    });
  }
  async function send(state,text,accepted){
    validate(state);
    const steer=state.mode==='steer';
    const method=steer?'turn/steer':'turn/start';
    const {value,index}=await pipe.request(method,{threadId,input:input(text),
      ...(steer?{expectedTurnId:state.turn}:{})});
    const turn=steer?value.turnId:value.turn?.id;
    check(id(turn)&&(steer?turn===state.turn&&(!lastEnd||lastEnd.turn!==turn||lastEnd.index>index):
      turn!==state.turn&&(!lastStart||lastStart.index<=state.marker||lastStart.turn===turn)),changed);
    if(steer)check(!finished.has(turn)||finished.get(turn).index>index,changed);
    accepted({method,index,turn});
    if(state.supplement)return;
    const result=await completion(turn);
    check(!result.error&&(!steer||result.index>index),result.error||changed);
    return {turn,index:result.index,status:result.status};
  }
  async function interrupt(state){
    validate(state);check(state.mode==='steer',changed);
    await pipe.call('turn/interrupt',{threadId,turnId:state.turn});
    const res=await completion(state.turn);
    check(res.status==='interrupted','请在原始任务核对中断结果。');
  }
  try{
    const hello=await pipe.call('initialize',{clientInfo:{name:'summon_desktop',version:'1.1'},
      capabilities:{experimentalApi:true}});
    check(same(hello.codexHome,program.sessionRoot),'Codex 服务与所选 profile 不符');
    pipe.notify('initialized');
    return {origin,list,join,plan,validate,send,interrupt,external,
      get alive(){return pipe.alive&&!closed},close(){closed=true;pipe.close()}};
  }catch(e){pipe.close();throw e}
}
module.exports={codex,id,same,changed};
