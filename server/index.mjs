import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import relayModule from '../src/summon.cjs';
import work from '../src/work.cjs';
import rooms from '../src/room.cjs';
import {reply,asset,registerLead} from './channel.mjs';

const server = new McpServer({name:'summon',version:'0.9.0-rc.1'});
const jobs = new Map();
const id = z.string().trim().min(1).max(256);
const epoch = z.number().int().nonnegative();
const workRef = z.strictObject({id,epoch}).optional().describe('Optional shared control scope. Default: task id at epoch 0. Keep the same work id when resuming an intent.');
registerLead(server,workRef);
const wait_seconds = z.number().int().min(0).max(60).optional();
async function collect(job,seconds) {
  if (seconds && job.value.state==='running') {
    let timer;
    try {
      await Promise.race([job.done,new Promise(resolve=>{timer=setTimeout(resolve,seconds*1000);})]);
    } finally { clearTimeout(timer); }
  }
  try{
    const current=job.scope?rooms.roomStatus(job.scope):rooms.textStatus(job.id);
    if(current?.state==='stale')return reply({state:'stale'});
  }catch{return reply({state:'unknown',error:'status_unavailable'});}
  const value=job.value;
  if(job.disposable&&value.state==='returned')job.value={state:'returned',delivered:true};
  return reply(value);
}
import {schema as routeSchema,dispatch,options as routeOptions} from './route.mjs';
import policy from '../src/policy.cjs';
import monitor from '../src/monitor.cjs';
server.registerTool('monitor_observe',{description:'Save a full metadata snapshot for a verified job from the provider UI or structured receipt. Use epoch milliseconds at observation. Omit unknowns. Never infer from title, prompt or requested settings. Does not update job state.',inputSchema:monitor.observation},async q=>reply(monitor.observe(q)));
server.registerTool('monitor',{description:'Read-only Summon job snapshot. No provider calls. Stale or unknown jobs must be checked at their source. Counts apply to this ledger only.',inputSchema:z.strictObject({})},async()=>reply(monitor.snapshot()));
async function routed(q){
  try{return reply(await dispatch(q))}
  catch(e){return reply({state:'blocked',error:policy.isCapacity(e)?e.message:'verify_job_before_retry',fallback:false})}
}
server.registerTool('dispatch',{description:'Cloud first. plan or send a single authorized job. Specify verified remote destination and verified no extra cost. Claude existing session, AGY project, Codex environment+branch, or already running spend-blocked Codespace for pinned tests. Local requires concrete local_reason. Never auto-fallback. status reads ledger; resolve requires verified outcome.',inputSchema:routeSchema},routed);
const task = {...routeOptions,id,wait_seconds,work:workRef,target:z.enum(['claude','agy']),model:z.string(),effort:z.string(),
  mode:z.enum(['engineering','creative','raw']),prompt:z.string(),
  authorized:z.literal(true),credits_off_confirmed:z.boolean().optional(),
  lookup_only:z.boolean().optional().describe('Exact replay lookup only. A miss never launches a CLI.'),
  cache_result:z.boolean().optional().describe('Opt in to local storage of a successful reply. Replay identical request with same id to retrieve existing. Incompatible with disposable.')};

function start(q,run=relayModule.relay) {
  if(!q.room&&!q.lookup_only){
    if(!q.local_reason&&!q.checkpoint)return routed(q);
    const denied=policy.local(q);if(denied)return reply(denied);
  }
  if(q.disposable&&(q.cache_result||q.retain))return reply({state:'invalid',error:'disposable cannot persist'});
  if(q.target==='claude'&&!q.credits_off_confirmed)return reply({state:'invalid',error:'confirm credits first'});
  const scope=q.room?{room:q.room,revision:q.revision,id:q.id,ticket:q.ticket}:null;
  let prior;
  try{prior=scope?rooms.roomStatus(scope):rooms.reserveText(q);}
  catch(e){
    if(e.message==='work taken over or superseded')return reply({state:'stale'});
    if(e.message==='previous execution not settled')return reply({state:'busy',error:'previous_execution_unsettled'});
    return reply({state:'unknown',error:'grant_or_storage_unavailable'});
  }
  if(prior)return reply(prior);
  if(jobs.has(q.id))return reply({state:'duplicate'});
  const job = {id:q.id,scope,disposable:q.disposable,controller:new AbortController(),value:{state:'running'}};
  jobs.set(q.id,job);
  const pending=scope?run(q,job.controller.signal):
    work.watch(job.controller.signal,()=>rooms.textActive(q.id),signal=>run(q,signal));
  job.done = pending
    .catch(()=>({state:'unknown',error:'could_not_confirm_execution'})).then(r=>{
      try{job.value=scope?r:rooms.finishText(q.id,r,q.cache_result&&!q.disposable);}
      catch{job.value={state:'unknown',error:'receipt_not_saved'};}
    });
  return collect(job,q.wait_seconds ?? 45);
}
server.registerTool('spawn',{description:'Cloud first. Prefer dispatch; local requires local_reason and no_extra_cost_confirmed. Choose model and effort yourself. Set disposable for temporary local session cleanup or retain for followup. Waits 45s for reply, 0 for async. If running, use status with the same id.',
  inputSchema:z.strictObject({...task,retain:z.boolean().optional(),disposable:z.boolean().optional()})},q=>start(q));
server.registerTool('followup',{description:'Send only the delta to the retained provider session with a fresh job id. Waits 45s, 0 for async. If running, use status.',
  inputSchema:z.strictObject({...task,checkpoint:z.string()})},q=>start(q));
server.registerTool('status',{description:'Read local job or previous text state. Returned means delivered, not accepted.',
  inputSchema:z.strictObject({id,wait_seconds})},async q=>{
    const job=jobs.get(q.id);
    if (!job) return reply(rooms.textStatus(q.id));
    return collect(job,q.wait_seconds);
  });
server.registerTool('stop',{description:'Request local CLI stop. invalidate=true also retires this ID and its reusable answer. Remote outcome may be unknown.',
  inputSchema:z.strictObject({id,invalidate:z.boolean().optional()})},async q=>{
    const job=jobs.get(q.id);
    if(q.invalidate){
      if(job?.scope)rooms.cancel(job.scope);
      else if(rooms.textStatus(q.id,true).state==='unknown')return reply({state:'unknown'});
    }
    if (!job) return reply(q.invalidate?{state:'stale'}:rooms.textStatus(q.id,false,true));
    if (job.value.state==='running') {
      job.value.state='stopping';
      job.controller.abort();
    }
    return reply(q.invalidate?{state:'stale'}:job.value);
  });
server.registerTool('work_control',{description:'Check scope by id. With explicit authority and expected epoch: user takeover, handback or revise. Stops earlier local turns cooperatively; no new dispatch. Do not assume remote cancellation.',
  inputSchema:z.strictObject({id,action:z.enum(['status','takeover','handback','revise']),
    expected:epoch.optional(),authorized:z.literal(true).optional()})},async q=>reply(work.control(q)));
const scope={room:z.string().uuid(),revision:z.string().regex(/^[a-f0-9]{64}$/)};
server.registerTool('room_run',{description:'Redeem one local grant. No prompt or permission overrides.',inputSchema:z.strictObject({...scope,id,ticket:z.string().uuid(),wait_seconds})},q=>start(q,relayModule.shared));
server.registerTool('room_status',{description:'Manifest and shared receipts for this exact revision.',inputSchema:z.strictObject(scope)},async q=>reply(rooms.inspect(q)));
server.registerTool('room_read',{description:'Fetch one authorized original by alias. Binary delivery does not prove playback.',inputSchema:z.strictObject({...scope,name:z.string()})},async q=>{
  return asset(rooms.read(q),q.room);
});
server.registerTool('room_revoke',{description:'Close revision for future reads and calls. Cannot recall delivered data.',inputSchema:z.strictObject(scope)},async q=>reply(rooms.revoke(q)));
function shutdown(){for (const job of jobs.values()) if(job.value.state==='running') job.controller.abort();}
server.server.onclose=shutdown;
process.on('SIGTERM',()=>{shutdown();process.stdin.destroy();});
process.on('SIGINT',()=>{shutdown();process.stdin.destroy();});
import {run as cloudRun,schema as cloudSchema} from './cloud.mjs';
server.registerTool('claude_cloud',{description:'Existing verified Cloud session only. list shows up to 100 tracked local jobs. track registers external work without sending. append sends once with explicit permission and credits off. status checks local ledger and recovers a pinned inbox file if present. observe records a verified Desktop/web observation. collect verifies a staged inbox file against a supplied SHA256. queued is never completion. No retries or remote cancellation.',inputSchema:cloudSchema},async q=>{
  try{return reply(await cloudRun(q))}catch(e){return {...reply({error:e.code||e.message}),isError:true}}
});

await server.connect(new StdioServerTransport());
