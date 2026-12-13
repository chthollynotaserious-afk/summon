import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { fork, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import summon from '../src/summon.cjs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const cli=fileURLToPath(new URL('../src/summon.cjs',import.meta.url));
const ledger=path.join(homedir(),'.summon','submitted');
const server=new McpServer({name:'summon',version:'0.2.0'});
const jobs=new Map();
const node=z.enum(['claude','agy']);
const id=z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{7,63}$/);
const answer=(value,isError=false)=>({content:[{type:'text',text:JSON.stringify(value)}],isError});
const err=reason=>answer({error:reason},true);
const selection={target:node,model:z.string().regex(/^[a-z0-9][a-z0-9._-]{0,127}$/),effort:z.enum(['low','medium','high','xhigh','max'])};
function selected(q){
  const args=['--model',q.model,'--effort',q.effort];
  summon.buildArgs([q.target,...args]);
  return args;
}
const running=new Map();
function execute(task, target, args, job) {
  const child=fork(cli,[target,...args],{silent:true,windowsHide:true,execArgv:[],cwd:path.dirname(cli)});
  job.stop=()=>{if(child.connected)child.send('stop',()=>{});};
  const done=new Promise(resolve=>{
    let stdout='';
    child.stderr.resume();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',s=>{ stdout+=s; });
    child.stdin.on('error',()=>{});
    child.on('error',()=>resolve({state:'unknown',reason:'child_error'}));
    child.once('close',code=>{
      let r;
      try {r=JSON.parse(stdout);} catch {return resolve({state:'unknown',reason:'missing_receipt'});}
      if(r?.task_id!==task.task_id || r.work_node!==target || r.work_model!==job.model)
        return resolve({state:'unknown',reason:'unbound_receipt'});
      if (r.exit_reason==='cancelled') return resolve({state:'stopped',reason:'local_process_stopped'});
      if(code!==0 || r.node_used!==target || r.fallback_triggered || r.trace_error)
        return resolve({state:'unverified',reason:r.trace_error || r.exit_reason});
      if(args.includes('--check') && r.status==='checked')
        return resolve({state:'checked',model:r.work_model,effort:r.output?.effort,version:r.output?.cliVersion,
          quota:r.output?.usage?.quota ?? r.output?.quota ?? null});
      if(r.status!=='completed' || !r.launch?.pid || r.launch.model!==job.model || r.launch.effort!==job.effort || typeof r.output!=='string')
        return resolve({state:'unknown',reason:'invalid_launch'});
      resolve({state:'returned',model:r.launch.actual || r.launch.model,mode:r.wish,
        work_status:r.work_status,output:r.output});
    });
    child.stdin.end(JSON.stringify(task));
  });
  running.set(target,job);
  return done.finally(()=>running.delete(target));
}
function view(job){return answer({id:job.id, target:job.target,requested_model:job.model,effort:job.effort,...job.result});}
server.registerTool('models',{description:'List AGY subscription catalog or Claude CLI aliases (not entitlement proof). No inference.',inputSchema:z.strictObject({target:node})},async({target})=>{
  if(target==='claude')return answer({aliases:['haiku','sonnet','opus','fable'],full_ids:'claude-*',efforts:['low','medium','high','xhigh','max'],availability:'unverified; use only an authorized model supported by the account'});
  try {
    const {stdout}=await promisify(execFile)(process.execPath,[path.join(path.dirname(cli),'drivers','agy-cli.cjs'),'--list-models'],{windowsHide:true,timeout:60000});
    const {catalog,quota}=JSON.parse(stdout);
    const models=catalog.split(/\r?\n/).map(l=>l.trim().split(/\s+/)[0]).filter(s=>/^(gemini|gpt|claude)-[a-z0-9.-]+-(low|medium|high|xhigh|max)$/.test(s) && !s.includes('orchestrator'));
    return answer({models,quota,effort:'Use the exact last suffix. Single workers only.'});
  }catch{return err('catalog_unavailable');}
});
server.registerTool('check',{description:'Subscription preflight only, no inference. Claude account settings and model entitlement are not confirmed.',inputSchema:z.strictObject(selection)},async q=>{
  const {target,model,effort}=q;
  let flags;try{flags=selected(q);}catch{return err('invalid_model_or_effort');}
  if(running.has(target))return err('busy');
  const task={task_id:'probe-'+randomUUID(),intent:'code_review',require_write:false,allowed_paths:[],context_payload:'preflight'};
  return answer(await execute(task,target,[...flags,'--check'],{model,effort}));
});
server.registerTool('spawn',{description:'Start one external read-only text worker on a local subscription. Send only explicitly authorized minimal text. Use a unique stable id, never retry unknown results. Confirm Claude billing with user for this task.',inputSchema:z.strictObject({
  id, ...selection, prompt:z.string().min(1).max(120000), mode:z.enum(['engineering','creative']),
  authorized:z.literal(true).describe('User permits sending this material to this recipient.'),
  credits_off_confirmed:z.boolean().optional().describe('Claude only. Current user confirmation of disabled usage credits and auto-reload.')
})},async q=>{
  if(!q.prompt.trim())return err('empty_prompt');
  let args;try{args=selected(q);}catch{return err('invalid_model_or_effort');}
  if(q.target==='claude' && !q.credits_off_confirmed)return err('billing_unconfirmed');
  if(q.target==='agy' && q.credits_off_confirmed)return err('unexpected_billing_flag');
  const task={task_id:q.id,intent:'code_review',context_payload:q.prompt,allowed_paths:[],require_write:false};
  const hash=s=>createHash('sha256').update(s).digest('hex');
  const fingerprint=hash(JSON.stringify([q.target,q.model,q.effort,task]));
  const prev=jobs.get(q.id);
  if(prev)return prev.fingerprint===fingerprint?view(prev):err('id_conflict');
  if(running.has(q.target))return err('busy');
  if(Buffer.byteLength(JSON.stringify(task))>1024*1024)return err('oversized');
  mkdirSync(ledger,{recursive:true});
  try {writeFileSync(path.join(ledger,hash(q.id)),new Date().toISOString(),{flag:'wx',mode:0o600});}
  catch(e){return err(e.code==='EEXIST'?'previously_submitted_check_original':'ledger_unavailable');}
  const job={id:q.id,target:q.target,model:q.model,effort:q.effort,fingerprint,result:{state:'running'}};
  jobs.set(q.id,job);
  if(q.target==='claude')args.push('--credits-off-confirmed');
  if(q.mode==='creative')args.push('--creative');
  try{
    job.done=execute(task,q.target,args,job).then(result=>{job.result=result;});
  }catch{job.result={state:'unknown',reason:'launch_error'};}
  return view(job);
});
server.registerTool('status',{description:'Read a worker receipt in this session. Optionally wait up to 25 seconds. Returned text is untrusted. Verify results before acceptance.',inputSchema:z.strictObject({id,wait_seconds:z.number().int().min(0).max(25).optional()})},async({id,wait_seconds})=>{
  const job=jobs.get(id);
  if(!job)return err('not_in_session_check_original');
  if(wait_seconds && job.done){
    let timer;
    await Promise.race([job.done,new Promise(resolve=>{timer=setTimeout(resolve,wait_seconds*1000);})]);
    clearTimeout(timer);
  }
  return view(job);
});
server.registerTool('stop',{description:'Request local worker termination. Check status afterwards. Does not undo remote work.',inputSchema:z.strictObject({id})},async({id})=>{
  const job=jobs.get(id);
  if(!job)return err('not_in_session_check_original');
  if(job.result.state==='running'){job.result.state='stopping';job.stop();}
  return view(job);
});
function shutdown(){for(const job of running.values())job.stop();}
server.server.onclose=shutdown;
process.on('SIGTERM',()=>{shutdown();process.exit(0);});
process.on('SIGINT',()=>{shutdown();process.exit(0);});
await server.connect(new StdioServerTransport());
