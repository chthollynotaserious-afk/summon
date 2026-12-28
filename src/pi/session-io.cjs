'use strict';
// A narrowly scoped pipe to a previously approved native executable. Commands
// and parameter templates are fixed here. Never pass chat or replies as argv.
const {spawn}=require('node:child_process');
const {parseStrictJson}=require('../strict-json.cjs');
const {check}=require('../store.cjs');
const {environment}=require('./cli-adapter.cjs');

const lost='会话通道已断开或响应无效。请核对原生客户端，不会重发。';
const gone='操作超时。请检查原会话，不会重试。';
const denied='原生客户端拒绝请求，请核对版本、授权和当前回合。';
const untrusted='未向原生客户端授予工具或文件操作权限';
const max=2*1024*1024;
function decode(body){
  const data=parseStrictJson(new TextDecoder('utf8',{fatal:true}).decode(body));
  require('../summon.cjs').checkProxyEcho(JSON.stringify(data));
  return data;
}
function start({route:r,program:p,root},params){
  const env=environment(p.home,r.cli.profile);
  if(r.cli.protocol.startsWith('codex-')){env.CODEX_HOME=p.sessionRoot;env.CODEX_DISABLE_UPDATE_CHECK='1'}
  if(r.cli.protocol==='agy-acp')env.AGY_CLI_DISABLE_AUTO_UPDATE='true';
  if(r.cli.protocol==='claude-resume'){
    env.CLAUDE_CONFIG_DIR=p.sessionRoot;env.DISABLE_AUTOUPDATER='1';
    env.CLAUDE_CODE_DISABLE_AUTO_MEMORY='1';
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1';
  }
  return spawn(p.executable,[...p.args,...params],{cwd:root,env,shell:false,windowsHide:true,
    stdio:['pipe','pipe','ignore']});
}
function run(client,params,input='',ms=15000,signal){
  check(!signal?.aborted,lost);
  const child=start(client,params);
  return new Promise((resolve,reject)=>{
    let count=0,parts=[];
    const timer=setTimeout(()=>stop(gone),ms);
    const abort=()=>stop();
    signal?.addEventListener('abort',abort,{once:true});
    function stop(reason=lost){
      clearTimeout(timer);
      child.stdin.destroy();child.stdout.destroy();
      if(child.exitCode===null&&!child.killed)child.kill();
      reject(Error(reason));
    }
    for(const handle of [child,child.stdin,child.stdout])handle.once('error',()=>stop());
    child.stdout.on('data',data=>{
      count+=data.length;
      if(count>max)return stop();
      parts.push(data);
    });
    child.once('close',status=>{
      signal?.removeEventListener('abort',abort);
      clearTimeout(timer);
      try{check(status===0);resolve(decode(Buffer.concat(parts)))}
      catch{reject(Error(denied))}
    });
    child.stdin.end(input);
  });
}
function rpc(client,params,acp=false){
  const child=start(client,params);
  let seq=0,serial=0,ended=false,fragment=Buffer.alloc(0);
  const pending=new Map(),events=new Set(),onClose=new Set();
  const write=obj=>{
    check(!ended&&child.stdin.writable,lost);
    child.stdin.write(JSON.stringify(acp?{jsonrpc:'2.0',...obj}:obj)+'\n');
  };
  function close(reason=lost){
    if(ended)return;
    ended=true;
    for(const call of pending.values()){
      clearTimeout(call.timer);call.reject(Error(reason));
    }
    pending.clear();
    for(const fn of onClose)fn(reason);
    onClose.clear();events.clear();
    // Only this adapter pipe is ours. Never signal the native instance
    // reached through a proxy, or send a remote close/delete request.
    child.stdin.end();
    const reap=setTimeout(()=>{if(child.exitCode===null&&!child.killed)child.kill()},3000);
    reap.unref();
    child.once('exit',()=>clearTimeout(reap));
  }
  for(const handle of [child,child.stdout,child.stdin])handle.once('error',()=>close());
  child.once('close',()=>close());
  function message(row){
    check(row&&typeof row==='object'&&!Array.isArray(row));
    const index=++seq;
    if(row.method){
      if(row.id!==undefined){
        // No permission round trips or tool calls through Summon.
        check(typeof row.id==='string'||Number.isSafeInteger(row.id));
        write({id:row.id,error:{code:-32601,message:untrusted}});
      }else for(const fn of events)fn(row.method,row.params,index);
      return;
    }
    const call=pending.get(row.id);
    check(call);
    clearTimeout(call.timer);pending.delete(row.id);
    if(row.error||!Object.hasOwn(row,'result')){
      call.reject(Error(acp&&row.error?.code===-32000?'AGY 需要在原生 CLI 完成认证，本次未读取会话。':denied));
    }else call.resolve({value:row.result,index});
  }
  child.stdout.on('data',bytes=>{
    if(ended)return;
    try{
      const data=fragment.length?Buffer.concat([fragment,bytes]):bytes;
      let first=0;
      for(let last;(last=data.indexOf(10,first))!==-1;first=last+1){
        check(last-first<=max);
        if(last!==first)message(decode(data.subarray(first,last)));
      }
      fragment=data.subarray(first);
      check(fragment.length<=max);
    }catch{close()}
  });
  function request(method,params={}){
    check(!ended&&pending.size<8,lost);
    const id=++serial;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>close(gone),Math.min(20000,client.program.timeoutMs));
      pending.set(id,{timer,resolve,reject});
      try{write({id,method,params})}catch{close()}
    });
  }
  return {close,request,get alive(){return !ended},
    async call(...args){return (await request(...args)).value},
    notify(method,params={}){write({method,params})},
    subscribe(event,closed){
      events.add(event);onClose.add(closed);
      return ()=>{events.delete(event);onClose.delete(closed)};
    }};
}
module.exports={run,rpc,lost,gone};
