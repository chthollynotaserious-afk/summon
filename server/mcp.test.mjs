import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
for(const target of ['claude','agy']) test(target+' single CLI invocation per turn across restarts',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'relay-mcp-'));
  const trace=path.join(root,'trace');
  let checkpoint;
  for(const id of ['first','second']){
    const client=new Client({name:'test',version:'1'});
    try{
      await client.connect(new StdioClientTransport({command:process.execPath,cwd:import.meta.dirname,
        args:['--require','../tests/mock.cjs','index.mjs'],env:{...process.env,SUMMON_ROOM_HOME:root,SUMMON_SESSIONS:root,TRACE_TEST:trace,SUMMON_LOCAL_CONFIG:path.join(root,'none')}}));
      assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),['claude_cloud','dialogue','dispatch','followup','monitor','monitor_observe','room_read','room_revoke','room_run','room_status','spawn','status','stop','work_control']);
      const call=async(name,args)=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text);
      const plan=await call('dispatch',{action:'plan',id:'preview',target});
      assert.equal(plan.blocked_by,'verify_cloud_destination');
      assert.ok(Array.isArray((await call('monitor',{})).rows));
      const q={local_reason:'offline_only',no_extra_cost_confirmed:true,id,target,model:'future/Model',effort:'tiny',authorized:true,credits_off_confirmed:true,
        mode:'engineering',prompt:id,...(checkpoint?{checkpoint}:{retain:true})};
      const op=checkpoint?'followup':'spawn';
      const direct=await call(op,q);
      assert.equal(direct.state,'returned',JSON.stringify(direct));
      assert.equal((await call(op,q)).state,'duplicate');
      const r=await call('status',{id,wait_seconds:2});
      assert.deepEqual(r,direct);
      assert.ok(r.checkpoint);
      checkpoint=r.checkpoint;
    }finally{await client.close();}
  }
  const calls=fs.readFileSync(trace,'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(calls.map(x=>x.prior),[false,true]);
  assert.equal(calls[0].cwd,calls[1].cwd);
  fs.unlinkSync(trace);fs.unlinkSync(path.join(root,checkpoint));fs.unlinkSync(path.join(root,'room.sqlite'));fs.rmdirSync(root);
});
test('async, bounded wait, stop and CLI failure do not resubmit',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'relay-stop-'));
  const client=new Client({name:'test',version:'1'});
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,cwd:import.meta.dirname,
      args:['--require','../tests/mock.cjs','index.mjs'],env:{...process.env,SUMMON_ROOM_HOME:root,SUMMON_LOCAL_CONFIG:path.join(import.meta.dirname,'none')}}));
    const call=async(name,args)=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text);
    const q={local_reason:'offline_only',no_extra_cost_confirmed:true,target:'agy',model:'future/Model',effort:'tiny',mode:'creative',authorized:true};
    for (const wait_seconds of [0,1]) {
      const id='async'+wait_seconds;
      assert.equal((await call('spawn',{...q,id,prompt:'hang',wait_seconds})).state,'running');
      assert.equal((await call('status',{id})).state,'running');
      await call('stop',{id});
      assert.equal((await call('status',{id,wait_seconds:2})).state,'stopped');
    }
    assert.equal((await call('spawn',{...q,id:'err',prompt:'fail'})).error,'unsupported');
  } finally { await client.close(); fs.unlinkSync(path.join(root,'room.sqlite'));fs.rmdirSync(root); }
});
