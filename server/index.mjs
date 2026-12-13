import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {z} from 'zod';
import relayModule from '../src/summon.cjs';

const server = new McpServer({name:'summon',version:'0.3.0-relay.1'});
const jobs = new Map();
const reply = value=>({content:[{type:'text',text:JSON.stringify(value)}]});
const id = z.string().min(1);
const wait_seconds = z.number().int().min(0).max(60).optional();
async function collect(job,seconds) {
  if (seconds && job.value.state==='running') {
    let timer;
    try {
      await Promise.race([job.done,new Promise(resolve=>{timer=setTimeout(resolve,seconds*1000);})]);
    } finally { clearTimeout(timer); }
  }
  return reply(job.value);
}
const task = {id,wait_seconds,target:z.enum(['claude','agy']),model:z.string(),effort:z.string(),
  mode:z.enum(['engineering','creative','raw']),prompt:z.string(),
  authorized:z.literal(true),credits_off_confirmed:z.boolean().optional()};

function start(q) {
  if (jobs.has(q.id)) return reply({state:'duplicate',error:'Read status using this id'});
  const job = {controller:new AbortController(),value:{state:'running'}};
  jobs.set(q.id,job);
  job.done = relayModule.relay(q,job.controller.signal)
    .catch(e=>({state:'unknown',error:e.message})).then(r=>{job.value=r;});
  return collect(job,q.wait_seconds ?? 45);
}
server.registerTool('spawn',{description:'Send one authorized text job to Claude or AGY. Choose model and effort yourself. Set retain for followup. Waits 45s for reply, 0 for async. If running, use status with the same id.',
  inputSchema:z.strictObject({...task,retain:z.boolean().optional()})},start);
server.registerTool('followup',{description:'Send only the delta to the retained provider session with a fresh job id. Waits 45s, 0 for async. If running, use status.',
  inputSchema:z.strictObject({...task,checkpoint:z.string()})},start);
server.registerTool('status',{description:'Read this server’s job. Returned means delivered, not accepted.',
  inputSchema:z.strictObject({id,wait_seconds})},async q=>{
    const job=jobs.get(q.id);
    if (!job) return reply({state:'unknown'});
    return collect(job,q.wait_seconds);
  });
server.registerTool('stop',{description:'Stop the local CLI. Remote outcome may be unknown.',
  inputSchema:z.strictObject({id})},async q=>{
    const job=jobs.get(q.id);
    if (!job) return reply({state:'unknown'});
    if (job.value.state==='running') {
      job.value.state='stopping';
      job.controller.abort();
    }
    return reply(job.value);
  });
function shutdown(){for (const job of jobs.values()) if(job.value.state==='running') job.controller.abort();}
server.server.onclose=shutdown;
process.on('SIGTERM',()=>{shutdown();process.stdin.destroy();});
process.on('SIGINT',()=>{shutdown();process.stdin.destroy();});
await server.connect(new StdioServerTransport());
