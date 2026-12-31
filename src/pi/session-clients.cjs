'use strict';
const fs=require('node:fs'),path=require('node:path');
const {parseStrictJson}=require('../strict-json.cjs');
const {check,hash}=require('../store.cjs');
const {regular}=require('./read-text.cjs');
const {directory,slug}=require('./native-memory.cjs');
const {codex,id,same,changed}=require('./session-codex.cjs');
const {flags,matches}=require('../selection.cjs');
const {rpc,run,lost}=require('./session-io.cjs');

// Claude's slug is lossy. Require an exact cwd and session id in the
// transcript as well. Never import a message, title or transcript path.
function saved(folder,root,sid,limit){
  const file=path.join(folder,sid+'.jsonl');
  const {raw,updated}=regular(file,limit);
  let records=0,seen=false;
  for(const line of raw.split('\n')){
    if(!line.trim())continue;
    const row=parseStrictJson(line);
    check(++records<=12000&&row&&typeof row==='object');
    if(row.sessionId!=null)check(row.sessionId===sid);
    if(row.cwd!=null)check(same(row.cwd,root));
    if(row.type==='user'&&row.sessionId===sid&&same(row.cwd,root))seen=true;
  }
  check(seen);
  return {seal:hash(raw),at:Date.parse(updated),size:Buffer.byteLength(raw)};
}
function claude(client){
  const {program,route,root}=client;
  const origin='Claude Code · 本机存档';
  const folder=path.join(program.sessionRoot,'projects',slug(root));
  let closed=false,session;
  const busy='原客户端仍在运行。请先在那里完成工作并退出，再刷新。此版本没有可核验的外部同轮插话。';
  async function active(){
    const list=await run(client,['agents','--json','--cwd',root]);
    check(!closed&&Array.isArray(list)&&list.every(x=>id(x.sessionId)&&typeof x.cwd==='string'),lost);
    return list;
  }
  async function list(){
    const live=await active(),rows=[];
    const ids=new Set(live.map(x=>x.sessionId));
    for(const t of live)if(same(t.cwd,root)&&rows.length<60)
      rows.push({id:t.sessionId,origin:'Claude Code · 外部实例',reason:busy,mode:'busy',at:t.startedAt});
    if(!fs.existsSync(folder))return rows;
    directory(folder);
    const files=fs.opendirSync(folder);
    let visited=0,remaining=16*1024*1024;
    try{
      for(let f;(f=files.readSync())&&++visited<=400&&rows.length<60&&remaining>0;){
        if(!f.isFile()||!f.name.endsWith('.jsonl'))continue;
        const sid=f.name.slice(0,-6);
        if(!id(sid)||ids.has(sid))continue;
        try{
          const file=path.join(folder,f.name);
          const limit=Math.min(remaining,4*1024*1024);
          const n=fs.lstatSync(file).size;
          if(n>limit)continue;
          remaining-=n;
          const {at,seal}=saved(folder,root,sid,limit);
          rows.push({id:sid,origin,at,seal,mode:'resume',reason:''});
        }catch{} // A partial, malformed or mixed-project record is unusable.
      }
    }finally{files.closeSync()}
    return rows;
  }
  async function plan(){
    check(session&&!closed,lost);
    const live=await active();
    check(!live.some(x=>x.sessionId===session.id),busy);
    const {seal}=saved(folder,root,session.id,4*1024*1024);
    return {mode:'resume',turn:'',marker:seal};
  }
  async function join(row){
    check(!row.reason&&row.mode==='resume'&&id(row.id)&&row.seal&&!session,changed);
    session=row;
    const state=await plan();
    check(state.marker===row.seal,changed);
    return state;
  }
  function validate(state){
    check(session&&!closed&&state.mode==='resume'&&
      saved(folder,root,session.id,4*1024*1024).seal===state.marker,changed);
  }
  async function send(state,text,accepted,signal){
    validate(state);
    const args=['--resume',session.id,'-p','--output-format','json','--tools','',
      '--strict-mcp-config','--permission-mode','dontAsk','--permission-prompts','none','--setting-sources','user',
      '--settings',JSON.stringify({disableAllHooks:true,disableSkillShellExecution:true}),
      '--disable-slash-commands','--model',route.model,...flags({...route,target:'claude'})];
    const result=await run(client,args,text,program.timeoutMs,signal);
    const models=Object.keys(result.modelUsage||{});
    check(result.type==='result'&&result.subtype==='success'&&result.is_error===false&&
      result.session_id===session.id&&models.length===1&&(!result.model||result.model===models[0])&&
      matches({...route,target:'claude'},{model:models[0],effort:result.effort}),changed);
    // A terminal result is never a same-turn steer acknowledgement.
    accepted({method:'--resume',index:1,turn:''});
    return {index:1,turn:'',status:'completed',marker:saved(folder,root,session.id,4*1024*1024).seal};
  }
  return {origin,list,plan,join,validate,send,get alive(){return !closed},close(){closed=true}};
}

async function agy(client){
  const origin='Antigravity · ACP';
  const pipe=rpc(client,['acp','--gemini-dir',client.program.sessionRoot,'--disable-telemetry'],true);
  try{
    const hello=await pipe.call('initialize',{protocolVersion:1,clientInfo:{name:'summon',version:'1.1'},clientCapabilities:{}});
    check(hello.protocolVersion===1&&hello.agentCapabilities?.sessionCapabilities?.list,'当前 AGY 未提供 ACP 会话列表');
    return {origin,get alive(){return pipe.alive},close(){pipe.close()},async list(){
      const {sessions}=await pipe.call('session/list',{cwd:client.root});
      check(Array.isArray(sessions),lost);
      // session/resume and session/prompt do not attest a single writer,
      // active turn id or a read-only sandbox. Leave existing sessions alone.
      return sessions.filter(t=>id(t.sessionId)&&same(t.cwd,client.root)).slice(0,60).map(t=>({
        id:t.sessionId,origin,mode:'view',at:Date.parse(t.updatedAt),
        reason:'仅可发现。ACP 未证实原实例、只读和回合归属。请回 AGY 用 /resume 选择会话。'}));
    }};
  }catch(e){pipe.close();throw e}
}
async function open(client){
  const name=client.route.cli.protocol;
  if(['codex-stdio','codex-proxy'].includes(name))return codex(client);
  if(name==='claude-resume')return claude(client);
  if(name==='agy-acp')return agy(client);
  throw Error('此 CLI 未配置原生会话能力');
}
module.exports={open};
