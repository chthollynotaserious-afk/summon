'use strict';
const fs=require('fs'),p=require('path'),{spawn}=require('child_process'),{randomUUID}=require('crypto');
const {broker}=require('./workspace.cjs'),T=require('./workspace-task.cjs');
const live=new Map();
function quote(s){return '"'+s.replace(/(\\*)"/g,'$1$1\\"').replace(/(\\+)$/,'$1$1')+'"'}
// Stopped by a person is not a failure, and never goes back to the author.
function cancel(id){const c=live.get(id);if(c){c.stopped=true;c.kill()}}
// Project files become relative; any other location and any line that may
// hold a credential is dropped. Covers file: URLs and \\?\ prefixes.
function redact(log,root){
 const esc=root.split(/[\\/]+/).map(s=>s.replace(/[.*+?^$(){}|[\]\\]/g,c=>'\\'+c)).join('[\\\\/]+');
 return log.replace(/file:\/{2,3}/gi,'').replace(/\\{2,4}[?.]\\{1,2}/g,'')
  .replace(new RegExp(esc+'[\\\\/]*','gi'),'')
  .replace(/(?<![a-z])[a-z]:[\\/][^\s"'):]*|\\\\[^\s"'):]+/gi,'<path>')
  .split(/\r?\n/).filter(l=>l.trim()&&!/(token|secret|password|cookie|bearer|credential|api.?key|https?:)/i.test(l)).join('\n').slice(-2400);
}
function run(id,root,sub,t,home,can){
 if(!can()||live.has(id)||!T.verify(root,sub,t.id,t.signature))throw Error('命令已变或未授权');
 const instance=randomUUID(),tmp=p.join(home,'runs',instance);fs.mkdirSync(tmp,{recursive:true});
 const {SystemRoot,SUMMON_RUST_BIN,SUMMON_LINK_BIN,SUMMON_NODE_HOME}=process.env;
 const env={SystemRoot,windir:SystemRoot,COMSPEC:p.join(SystemRoot,'System32','cmd.exe'),TEMP:tmp,TMP:tmp,
  PATH:[p.dirname(process.execPath),SUMMON_NODE_HOME,SUMMON_RUST_BIN,SUMMON_LINK_BIN,p.join(SystemRoot,'System32'),SystemRoot].filter(Boolean).join(';'),
  CARGO_NET_OFFLINE:'true',CARGO_HOME:p.join(home,'cargo'),npm_config_cache:p.join(home,'npm'),npm_config_offline:'true',npm_config_ignore_scripts:'true',HOME:tmp,USERPROFILE:tmp};
 const info={instance,at:Date.now(),cwd:t.cwd,id:t.id,source:t.source,signature:t.signature,exe:t.exe,args:t.args.map(a=>a.replaceAll(root,'.'))};
 return new Promise(resolve=>{
  const c=spawn(broker,[t.cwd,'run',t.exe,t.args.map(quote).join(' ')],{env,windowsHide:true,cwd:t.cwd,stdio:'pipe'});
  live.set(id,c);let log='',why='';
  const timer=setInterval(()=>{try{if(!can()||Date.now()-info.at>600000){why='stopped';c.kill()}}catch{c.kill()}},300);
  c.stdin.on('error',()=>{});c.on('error',()=>why='launch failed');
  for(const s of [c.stdout,c.stderr]){s.setEncoding('utf8');s.on('data',a=>log=(log+a).slice(-24000))}
  c.on('close',code=>{
   clearInterval(timer);live.delete(id);if(c.stopped)why='stopped';
   const summary=log.split(/\r?\n/).filter(l=>/^\s*(test result:|[ℹ#] (tests|pass|fail|skipped) |Finished |error\[E\d+\])/.test(l)&&!/(token|secret|password|cookie|bearer|https?:)/i.test(l)).map(l=>l.replace(/[a-z]:\\.*/ig,'…').slice(0,170)).slice(-16);
   const detail=code===0&&!/(?:[ℹ#] fail [1-9]|\b[1-9]\d* failed\b)/.test(summary.join('\n'))?'':redact(log,root);
   resolve({...info,code,why,ms:Date.now()-info.at,summary,...(detail?{detail}:{})});
  });
 });
}
const cancelAll=()=>{for(const id of live.keys())cancel(id)};
module.exports={redact,live,run,cancel,cancelAll};
