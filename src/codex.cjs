'use strict';
// Only the installed, non-interactive Codex CLI. No Desktop thread, API key or
// interactive fallback. The same login check must hold for the actual execution.
const {execFile}=require('node:child_process');
const {locate}=require('./paths.cjs');
const {prompt,receipt}=require('./wish.cjs');
const {check}=require('./store.cjs');
function command(q,env,plugins=false){
  check(q.disposable&&!q.checkpoint&&!q.retain&&!q.share?.ops?.length,'Codex must be ephemeral');
  check(/^[\w.-]+$/.test(q.effort),'invalid effort');
  if(process.env.CODEX_HOME)env.CODEX_HOME=process.env.CODEX_HOME;
  const exe=locate('codex_cli')||(process.platform==='win32'?undefined:'codex');
  check(exe,'missing Codex CLI');
  return {exe,env,args:plugins?['exec','--json','--ephemeral','--skip-git-repo-check',
    '-c','model_provider="openai"','-c','forced_login_method="chatgpt"','--enable','plugins',
    '--model',q.model,'-c','model_reasoning_effort='+JSON.stringify(q.effort),'-']:readOnlyArgs(q),input:prompt(q)};
}
function readOnlyArgs(q){
  const off=['shell_tool','unified_exec','shell_snapshot','hooks','multi_agent','multi_agent_v2',
    'apps','plugins','remote_plugin','browser_use','computer_use','image_generation','memories',
    'goals','view_image','code_mode'];
  const args=['exec','--json','--ephemeral','--ignore-user-config','--ignore-rules',
    '--skip-git-repo-check','--sandbox','read-only','-c','approval_policy="never"',
    '-c','model_provider="openai"','-c','forced_login_method="chatgpt"',
    '-c',q.nativeSearch===true?'web_search="live"':'web_search="disabled"','-c','project_doc_max_bytes=0',
    ...off.flatMap(k=>['--disable',k]),'--model',q.model,
    '-c','model_reasoning_effort='+JSON.stringify(q.effort),'-'];
  return args;
}
function subscription(cmd,cwd){
  return new Promise(resolve=>{
    execFile(cmd.exe,['login','status'],{cwd,env:cmd.env,windowsHide:true,timeout:10000,maxBuffer:65536},
      (error,out,err)=>resolve(!error&&[out,err].some(s=>s?.split(/\r?\n/).some(l=>l.trim()==='Logged in using ChatGPT'))));
  });
}
function decode(q,events,plugins=false){
  const done=events.filter(e=>e.type==='turn.completed');
  const items=events.filter(e=>e.type==='item.completed').map(e=>e.item);
  if(done.length!==1||events.some(e=>e.type==='turn.failed'||e.type==='error')||
    items.some(i=>!(q.nativeSearch===true&&i?.type==='web_search')&&!(plugins&&['mcp_tool_call','command_execution','web_search','file_change'].includes(i?.type))&&!['agent_message','reasoning','todo_list'].includes(i?.type)))
    return {state:'failed',error:'no_valid_provider_reply'};
  const text=items.findLast(i=>i.type==='agent_message'&&i.phase!=='commentary')?.text;
  if(typeof text!=='string'||!receipt(text).output.trim())return {state:'failed',error:'empty_body'};
  const searchEvents=items.filter(x=>x.type==='web_search');
  return {state:'returned',...receipt(text),...(q.nativeSearch?{searchEvidence:searchEvents.some(x=>!x.error&&(x.status==='completed'||x.status==null&&
      x.action?.type==='search'&&(typeof x.action.query==='string'&&x.action.query.trim()||x.action.queries?.some?.(s=>typeof s==='string'&&s.trim()))))?'completed':searchEvents.length?'event':'absent'}:{}),provider:{model:done[0].model??null,effort:null},
    tokens:Object.fromEntries(Object.entries(done[0].usage||{}).filter(([k,v])=>/token/i.test(k)&&Number.isSafeInteger(v))),
    ...(q.share?{evidence:require('./media.cjs').evidence(q,events)}:{})};
}
module.exports={command,readOnlyArgs,subscription,decode};
