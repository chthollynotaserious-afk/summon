import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import relayModule from '../src/summon.cjs';
import {createRequire} from 'node:module';
import work from '../src/work.cjs';
import rooms from '../src/room.cjs';
import {reply,asset,registerLead} from './channel.mjs';

const require=createRequire(import.meta.url);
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
const task = {id,wait_seconds,work:workRef,target:z.enum(['claude','agy']),model:z.string(),effort:z.string(),
  mode:z.enum(['engineering','creative','raw']),prompt:z.string(),
  authorized:z.literal(true),credits_off_confirmed:z.boolean().optional(),
  lookup_only:z.boolean().optional().describe('Exact replay lookup only. A miss never launches a CLI.'),
  cache_result:z.boolean().optional().describe('Opt in to local storage of a successful reply. Replay identical request with same id to retrieve existing. Incompatible with disposable.')};

function start(q,run=relayModule.relay) {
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
if(process.env.SUMMON_PI_CONFIG)server.registerTool('connected_models',{description:'List approved project text variants for one-off spawn. Copy target, model, effort and route together. No account or model is changed.',inputSchema:z.strictObject({})},()=>{
  try{return reply(require('../src/pi/plugin.cjs').list())}
  catch{return reply({models:[],reason:'catalog_unavailable'})}
});
server.registerTool('spawn',{description:'Send one authorized text job. Claude/AGY accept exact native IDs. Codex requires disposable=true. For a project variant supply the full connected_models row (project ledger retains replies). Never substitute an alias. Use status with the same id.',
  inputSchema:z.strictObject({...task,target:id,route:z.string().regex(/^[a-f0-9]{64}$/).optional(),retain:z.boolean().optional(),disposable:z.boolean().optional()})},q=>{
    if(q.route){
      if(q.disposable||q.retain)return reply({state:'invalid',error:'project_turn_only'});
      try{return start(q,require('../src/pi/plugin.cjs').select(q))}
      catch{return reply({state:'blocked',error:'refresh_connected_models'})}
    }
    if(!['claude','agy','codex'].includes(q.target))return reply({state:'blocked',error:'project_route_required'});
    if(q.target==='codex'&&!q.disposable)return reply({state:'invalid',error:'codex_requires_disposable'});
    return start(q);
  });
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
await server.connect(new StdioServerTransport());
