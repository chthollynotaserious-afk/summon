'use strict';
const {spawn}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {check}=require('../store.cjs');
const {parseStrictJson}=require('../strict-json.cjs');
const {cliEnv}=require('../summon.cjs');
const {snapshot}=require('./clients.cjs');

// A child gets OS settings and an optional private login home. No API keys,
// inherited loader flags, registry path, Pi config, prompt argv or shell.
function environment(home,profile){
  const env=cliEnv();
  if(home){
    for(const k of Object.keys(env))if(/^(home|userprofile|homedrive|homepath|appdata|localappdata|xdg_.*)$/i.test(k))delete env[k];
    Object.assign(env,{HOME:home,USERPROFILE:home,XDG_CONFIG_HOME:path.join(home,'.config'),
      APPDATA:path.join(home,'AppData','Roaming'),LOCALAPPDATA:path.join(home,'AppData','Local')});
  }
  if(process.platform!=='win32')env.PATH='/usr/bin:/bin';
  env.SUMMON_CLI_PROFILE=profile;
  return env;
}
function reply(bytes,r,id){
  const raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  let output=raw,provider;
  if(r.cli.protocol==='json-v1'){
    const obj=parseStrictJson(raw);
    check(obj?.version===1&&obj.id===id&&obj.profile===r.cli.profile&&obj.model===r.model&&obj.effort===r.effort&&
      Object.keys(obj).every(k=>['version','id','profile','model','effort','output'].includes(k)),'bad receipt');
    output=obj.output;provider={model:obj.model,effort:obj.effort};
  }
  return {state:'returned',output:safeOutput(output),provider};
}
function safeOutput(output){
  check(typeof output==='string'&&output.trim()&&output.isWellFormed()&&
    !/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]|PRIVATE KEY|Bearer\s+\S|sk-[\w-]{12}|(?:password|api[_-]?key|token|密钥|口令)["']?\s*[:=]/i.test(output),'invalid client output');
  return output;
}
async function send(project,r,{prompt,id,signal,permit},revision){
  if(!['text','json-v1'].includes(r.cli.protocol))return {state:'blocked',reason:'requires_bound_session'};
  const current=snapshot(project);
  const program=current.programs?.get(r.id),selected=current.routes.find(x=>x.id===r.id);
  if(!program||current.revision!==revision||selected.cli.seal!==r.cli.seal)
    return {state:'blocked',reason:'cli_binding_changed'};
  const {executable,args,home,timeoutMs}=program,profile=r.cli.profile;
  const input=r.cli.protocol==='text'?prompt:JSON.stringify({version:1,id,profile,model:r.model,effort:r.effort,prompt})+'\n';
  return run({executable,args,timeoutMs},environment(home,profile),input,signal,permit,bytes=>reply(bytes,r,id));
}
// Shared bounded stdio transport. The caller must supply an already verified
// program and an isolated environment. The command never sees the Pi config.
async function run({executable,args,timeoutMs},env,input,signal,permit,decode){
  const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'summon-turn-'));
  try{
    if(signal.aborted||!permit())return {state:'blocked',reason:'not_permitted'};
    return await new Promise(resolve=>{
      const child=spawn(executable,args,{cwd,env,shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']});
      let reason,length=0;
      const chunks=[];
      function stop(why){
        reason??=why;
        if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
        child.stdin.destroy();child.stdout.destroy();
      }
      const cancel=()=>stop('cli_interrupted');
      signal.addEventListener('abort',cancel,{once:true});
      const timer=setTimeout(()=>stop('cli_timeout'),timeoutMs);
      child.on('error',()=>{reason??='cli_launch_failed'});
      child.stdin.on('error',()=>{reason??='cli_input_failed'});
      child.stdout.on('error',()=>{reason??='cli_output_failed'});
      child.stdout.on('data',chunk=>{
        length+=chunk.length;
        if(length>256*1024)stop('cli_output_too_large');
        else chunks.push(chunk);
      });
      child.once('close',code=>{
        clearTimeout(timer);signal.removeEventListener('abort',cancel);
        if(reason||code!==0)return resolve({state:reason==='cli_timeout'||reason==='cli_interrupted'?'unknown':'failed',
          reason:reason||'cli_exit_failed'});
        try{
          const bytes=Buffer.concat(chunks);
          require('../summon.cjs').checkProxyEcho(bytes,env);
          const result=decode(bytes);
          require('../summon.cjs').checkProxyEcho(JSON.stringify(result),env);
          resolve(result);
        }
        catch{resolve({state:'failed',reason:'cli_invalid_receipt'})}
      });
      child.stdin.end(input);
    });
  }finally{
    try{fs.rmSync(cwd,{recursive:true,force:true})}catch{}
  }
}
module.exports={send,environment,run,safeOutput};
