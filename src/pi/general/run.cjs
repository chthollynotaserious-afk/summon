'use strict';
// Run a member's program with the sandbox that the pinned Codex client already
// ships. No model turn, no network, no read or write outside the workspace.
const fs=require('node:fs'),path=require('node:path');
const {execFile}=require('node:child_process');
const {check}=require('../../store.cjs');
const {systemEnv}=require('../../summon.cjs');
const {locate}=require('../../paths.cjs');
function newest(dir){
  try{return fs.readdirSync(dir).filter(x=>/^pythoncore-3\.\d+-64$/.test(x)).sort((a,b)=>b.split('.')[1].split('-')[0]-a.split('.')[1].split('-')[0])
    .map(x=>path.join(dir,x,'python.exe')).find(fs.existsSync)}catch{}
}
// Fixed host programs. A request can only name one of these keys.
function interpreters(){
  const python=[process.env.SUMMON_PYTHON,process.env.LOCALAPPDATA&&newest(path.join(process.env.LOCALAPPDATA,'Python'))]
    .find(x=>x&&path.isAbsolute(x)&&fs.existsSync(x));
  const node=[process.env.SUMMON_NODE_HOME&&path.join(process.env.SUMMON_NODE_HOME,'node.exe'),process.execPath].find(x=>x&&fs.existsSync(x));
  return {...python?{python}:{},...node?{node}:{}};
}
function available(){
  const client=locate('codex_cli');
  return process.platform==='win32'&&client&&fs.existsSync(client)?interpreters():{};
}
const clean=s=>s.replace(/\x1b\[[0-9;]*[A-Za-z]/g,'').replace(/[\x00-\x08\x0b-\x1f\x7f]/g,c=>c==='\r'?'':' ');
function command(ws,tool,args){
  const exe=available()[tool];
  check(exe,'本机没有可用的 '+tool+' 运行环境');
  check(Array.isArray(args)&&args.length>0&&args.length<=24&&args.every(x=>typeof x==='string'&&x.length<=4000&&x.isWellFormed()&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(x)),'运行参数无效');
  const policy={':minimal':'read',':workspace_roots':'write',[path.dirname(exe)]:'read'};
  return {exe:locate('codex_cli'),args:['sandbox','-C',ws,'-P','summon','-c','default_permissions="summon"',
    '-c','permissions.summon.filesystem={'+Object.entries(policy).map(([k,v])=>JSON.stringify(k)+'='+JSON.stringify(v)).join(',')+'}',
    '-c','permissions.summon.network.enabled=false','-c','windows.sandbox="mxc"',exe,...args]};
}
async function run(ws,tool,args,{timeout=120000,signal}={}){
  const cmd=command(ws,tool,args),temp=path.join(ws,'.tmp');
  fs.mkdirSync(temp,{recursive:true});
  const env={...systemEnv(),TEMP:temp,TMP:temp,PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8',NO_COLOR:'1'};
  if(process.env.CODEX_HOME)env.CODEX_HOME=process.env.CODEX_HOME;
  const started=Date.now();
  try{
    return await new Promise(resolve=>{
      let ended=false;
      const child=execFile(cmd.exe,cmd.args,{cwd:ws,env,windowsHide:true,maxBuffer:4*1024*1024,encoding:'utf8'},(err,out,errout)=>{
        clearTimeout(timer);signal?.removeEventListener('abort',stop);
        const code=err?Number.isInteger(err.code)?err.code:null:0;
        const why=!err?'':ended?'超时或已停止':err.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER'?'输出过大':
          code===null?'沙箱未能启动':'';
        resolve({tool,args,code,ok:code===0,why,ms:Date.now()-started,out:clean(out||''),err:clean(errout||'')});
      });
      // Ending only the sandbox client would leave the member's program
      // running. End this child's own tree while its parent still exists.
      const stop=()=>{
        if(ended||child.exitCode!==null)return;
        ended=true;
        execFile(path.join(env.SystemRoot||process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>child.kill());
      };
      const timer=setTimeout(stop,timeout);
      if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});
      child.stdin.on('error',()=>{});child.stdin.end();
    });
  }finally{fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
}
module.exports={available,run,command};
