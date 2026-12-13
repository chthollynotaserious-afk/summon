#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {execFile} = require('node:child_process');
const {prompt,receipt} = require('./wish.cjs');

const home = os.homedir();
const sessions = process.env.SUMMON_SESSIONS || path.join(home,'.summon','relay');
const config = process.env.SIGNALBOX_LOCAL_CONFIG || path.resolve(__dirname,'../config/local.json');
const read = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const expand = s => s.replace(/^~(?=[\\/])/,home);
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

function command(q,cwd,prior) {
  const c = q.target==='claude';
  const cfg = fs.existsSync(config) ? read(config)[q.target] : {};
  const exe = expand(cfg?.executable || (process.platform==='win32'
    ? path.join(home,'.local','bin',q.target+'.exe') : q.target));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    /^(SYSTEMROOT|WINDIR|SYSTEMDRIVE|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|COMSPEC|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|PROGRAMDATA|ALLUSERSPROFILE|PUBLIC|USERNAME|USER|HOME|SHELL|LANG|LC_ALL|LC_CTYPE|TERM|XDG_CONFIG_HOME|OS|PATHEXT)$/i.test(k)));
  if (process.platform==='win32') env.Path = [path.join(process.env.SystemRoot,'System32'),process.env.SystemRoot].join(';');
  else env.PATH = process.env.PATH;
  const selection = ['--model',q.model,'--effort',q.effort];
  if (c) {
    Object.assign(env,{CLAUDE_CONFIG_DIR:expand(cfg?.config_dir || path.join(home,'.claude')),
      CLAUDE_CODE_SAFE_MODE:'1',CLAUDE_CODE_MAX_RETRIES:'0',DISABLE_EXTRA_USAGE_COMMAND:'1'});
    const session = prior ? ['--resume',prior] : q.retain ? ['--session-id',randomUUID()] : ['--no-session-persistence'];
    return {exe,env,args:['--print',...selection,'--output-format','json','--restricted',
      '--strict-mcp-config','--tools','','--disable-slash-commands',...session],input:prompt(q)};
  }
  const settings = cwd+'.json';
  fs.writeFileSync(settings,JSON.stringify({modelProvider:'',useG1Credits:false,toolPermission:'strict',
    allowNonWorkspaceAccess:false,permissions:{allow:[],deny:[],ask:[]}}),{flag:'wx',mode:0o600});
  return {exe,env,settings,args:['--settings',settings,...selection,...(prior?['--conversation',prior]:[]),
    '--mode','plan','--input-format','stream-json','--output-format','stream-json','--disable-slash-commands','--print-timeout','240s'],
    input:JSON.stringify({event:'user',message:{content:prompt(q)}})+'\n'};
}

function decode(q,stdout,key,prior) {
  const c = q.target==='claude';
  const events = c ? [JSON.parse(stdout)] : stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s));
  const end = c ? events[0] : events.findLast(e=>e.event==='result')?.result;
  const text = c ? end?.result : end?.response;
  if (typeof text!=='string' || (c ? end.is_error || end.subtype!=='success' : end.status!=='SUCCESS'))
    return {state:'failed',error:stdout};
  const models = Object.keys(end.modelUsage||{});
  const result = {state:'returned',...receipt(text),
    provider:{model:end.model ?? (models.length===1 ? models[0] : null),effort:end.effort ?? null},
    tokens:Object.fromEntries(Object.entries(end.usage||{}).filter(([k,v])=>/token/i.test(k)&&Number.isSafeInteger(v)))};
  if (q.retain || prior) {
    const ids = new Set(events.flatMap(e=>[e,e.init,e.result].flatMap(v=>
      [v?.session_id,v?.conversation_id,v?.conversationId])).filter(Boolean));
    const [session] = ids;
    if (ids.size===1 && (!prior || prior===session) && typeof session==='string' && !session.startsWith('-')) {
      if (!prior) {
        fs.mkdirSync(sessions,{recursive:true,mode:0o700});
        fs.writeFileSync(path.join(sessions,key),JSON.stringify({target:q.target,session}),{flag:'wx',mode:0o600});
      }
      result.checkpoint = key;
    }
  }
  return result;
}

async function relay(q,signal) {
  if (!['agy','claude'].includes(q.target) || !['raw','creative','engineering'].includes(q.mode)
      || ![q.model,q.effort,q.prompt].every(v=>typeof v==='string' && v.trim())
      || [q.model,q.effort].some(v=>v.startsWith('-'))) throw Error('Supply target, model, effort, mode and prompt');
  if (q.authorized!==true || (q.target==='claude' && q.credits_off_confirmed!==true)) throw Error('Authorization required');
  const key = q.checkpoint ?? randomUUID();
  if (typeof key!=='string' || !uuid.test(key)) throw Error('Invalid checkpoint');
  const prior = q.checkpoint && read(path.join(sessions,key));
  if (prior && prior.target!==q.target) throw Error('Wrong session provider');
  const cwd = path.join(os.tmpdir(),'summon-'+key);
  fs.mkdirSync(cwd,{mode:0o700});
  let cmd;
  const requested = {model:q.model,effort:q.effort};
  try {
    cmd = command(q,cwd,prior?.session);
    return await new Promise(resolve=>{
      const child = execFile(cmd.exe,cmd.args,{cwd,env:cmd.env,windowsHide:true,maxBuffer:16*1024*1024},
        (error,stdout,stderr)=>{
          if (signal?.aborted) return resolve({state:'stopped',requested});
          if (error) return resolve({state:'unknown',requested,error:stderr||stdout||error.message,code:error.code});
          try { resolve({requested,...decode(q,stdout,key,prior?.session)}); }
          catch (e) { resolve({state:'unknown',requested,error:e.message,output:stdout}); }
        });
      signal?.addEventListener('abort',()=>child.kill(),{once:true});
      child.stdin.on('error',()=>{}); // A CLI rejecting flags can close stdin before the write.
      child.stdin.end(cmd.input);
    });
  } finally {
    if (cmd?.settings) fs.rmSync(cmd.settings,{force:true});
    try { fs.rmdirSync(cwd); } catch {} // Never remove files left by a provider.
  }
}
module.exports = {relay};
if (require.main===module) {
  const controller = new AbortController();
  process.on('SIGINT',()=>controller.abort());
  (async()=>relay(read(0),controller.signal))().then(r=>{
    console.log(JSON.stringify(r));
    if (r.state!=='returned') process.exitCode=1;
  }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
