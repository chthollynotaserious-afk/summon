'use strict';
// Model IDs from catalogs stay opaque. Only the historic Neon mapping had
// a documented embedded effort before routes carried an explicit mode.
function flags(q){
  if(q.effort==='default')return [];
  if(q.target==='agy'&&(q.effortMode==='encoded'||(!q.effortMode&&
    ['low','medium','high','xhigh'].includes(q.effort)&&q.model==='gemini-4-neon-'+q.effort)))return [];
  return q.target==='codex'?['-c','model_reasoning_effort='+JSON.stringify(q.effort)]:['--effort',q.effort];
}
const valid=x=>typeof x==='string'&&/^[\w][\w./:+-]{0,159}$/.test(x);
function modelMatches(q,actual){
  if(actual==null||actual===q.model)return true;
  if(!valid(actual))return false;
  // A family alias is not an exact version. Keep the actual ID on receipts.
  return q.target==='claude'&&['opus','sonnet','haiku','fable'].includes(q.model)&&
    actual.startsWith('claude-'+q.model+'-')&&/^\d/.test(actual.slice(q.model.length+8));
}
function matches(q,p){
  return modelMatches(q,p?.model)&&(p?.effort==null||
    (valid(p.effort)&&(q.effort==='default'||p.effort===q.effort)));
}
// Never copy a raw provider object or error text into a failed job.
function observed(p){
  const safe=x=>valid(x)&&!/(?:sk-|gh[pousr]_|bearer|api[-_]?key|password|secret|token|[\w-]{40})/i.test(x)?x:null;
  return {model:safe(p?.model),effort:safe(p?.effort)};
}
class Mismatch extends Error{
  constructor(provider){
    super('client_mismatch');
    this.provider=observed(provider);
  }
}
// A desktop worker supplies a live, non-serializable grant check. Public
// relay JSON and model text cannot opt into a workspace by adding a field.
function nativeRoot(native){
  const fs=require('node:fs'),path=require('node:path');
  const {mode,root,valid}=native||{};
  if(!['read','execute'].includes(mode)||typeof valid!=='function'||valid()!==true||
    typeof root!=='string'||!path.isAbsolute(root)||root===path.parse(root).root||
    fs.realpathSync.native(root)!==root||!fs.lstatSync(root).isDirectory())
    throw Error('native_scope_changed');
  return root;
}
// Aggregate only known native tool types. No arguments, paths, stdin,
// commands or tool output are copied from the event stream to the ledger.
function evidence(native,names){
  const rows=new Map();
  function record(name,success){
    if(!names.includes(name))throw Error('unexpected_native_tool');
    const row=rows.get(name)||{name,ok:0,failed:0};
    if(success===true)row.ok++;
    if(success===false)row.failed++;
    rows.set(name,row);
  }
  function report(){
    const tools=[...rows.values()];
    return {nativeEvidence:{mode:native.mode,tools,verified:tools.some(t=>t.ok>0)}};
  }
  return {record,report};
}
// Pinned clients have different permission dialects. Do not send workspace
// prompts to an unknown implementation or silently degrade to text mode.
async function nativeVersion(target,executable,env,cwd){
  const expected={codex:'codex-cli 0.172.0',claude:['2.1.336 (Claude Code)','2.1.358 (Claude Code)'],opencode:'opencode v2.6.7'}[target];
  if(!expected)return false;
  return new Promise(resolve=>{
    const child=require('node:child_process').execFile(executable,['--version'],
      {env,cwd,windowsHide:true,maxBuffer:8192,timeout:5000},(err,out)=>resolve(!err&&[expected].flat().includes(out.trim())));
    child.stdin?.on('error',()=>{});child.stdin?.end();
  });
}
module.exports={flags,matches,modelMatches,observed,Mismatch,nativeRoot,evidence,nativeVersion};
