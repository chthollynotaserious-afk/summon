import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const here=path.dirname(fileURLToPath(import.meta.url));
const original=path.resolve(here,'../src');
test('isolated MCP, real CLI adapters with fake provider processes',async t=>{
 const tmp=fs.mkdtempSync(path.join(here,'.test-'));
 const clients=[];
 t.after(async()=>{await Promise.all(clients.map(c=>c.close()));fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});});
 const src=path.join(tmp,'src');
 const server=path.join(tmp,'server/index.mjs');
 fs.mkdirSync(path.dirname(server),{recursive:true});
 fs.mkdirSync(path.join(src,'drivers'),{recursive:true});
 fs.copyFileSync(path.join(here,'index.mjs'),server);
 for(const f of ['summon.cjs','dispatch.cjs','wish.cjs','patch.cjs','wire.cjs'])fs.copyFileSync(path.join(original,f),path.join(src,f));
 fs.mkdirSync(path.join(tmp,'config'));
 const routing=JSON.parse(fs.readFileSync(path.join(original,'../config/routing.example.json')));
 fs.writeFileSync(path.join(tmp,'config/routing.json'),JSON.stringify(routing));
 for(const target of ['agy','claude'])fs.writeFileSync(path.join(src,'drivers',target+'-cli.cjs'),[
 "const fs=require('fs');const args=process.argv;const text=fs.readFileSync(0,'utf8');",
 "const launch={model:args[args.indexOf('--model')+1],effort:args[args.indexOf('--effort')+1],pid:process.pid};",
 "fs.appendFileSync('../calls.txt',launch.model+'\\n');",
 "if(text.includes('SLOW'))setTimeout(()=>{},15000);else{",
 "const result=text.includes('handover')?JSON.stringify({s:'OK',result:'2',basis:'test'}):'  poem\\n';",
 "console.log(JSON.stringify({exitCode:0,status:'SUCCESS',launch,response:result,stdoutJson:{type:'result',subtype:'success',is_error:false,result,modelUsage:{[launch.model]:{}}}}));}"
 ].join('\n'));
 const open=async()=>{
  const client=new Client({name:'fixture',version:'1'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[server],cwd:tmp,env:{USERPROFILE:tmp,HOME:tmp}}));
  clients.push(client);
  return async(name,args)=>{
   const r=await client.callTool({name,arguments:args});
   try{return JSON.parse(r.content[0].text);}catch{return {schemaError:r.isError};}
  };
 };
 const call=await open();
 const a={id:'alpha001',target:'agy',model:'gemini-4-neon-xhigh',effort:'xhigh',prompt:'T',mode:'creative',authorized:true};
 const b={...a,id:'bravo001',target:'claude',model:'opus',effort:'medium',mode:'engineering'};
 assert.ok((await call('spawn',{...a,model:undefined})).schemaError);
 assert.ok((await call('spawn',{...a,authorized:false})).schemaError);
 assert.equal((await call('spawn',b)).error,'billing_unconfirmed');
 assert.equal((await call('spawn',a)).state,'running');
 assert.equal((await call('spawn',{...a,prompt:'changed'})).error,'id_conflict');
 assert.equal((await call('spawn',{...b,credits_off_confirmed:true})).state,'running');
 const wait=id=>call('status',{id,wait_seconds:7});
 assert.equal((await wait(a.id)).output,'  poem\n');
 assert.equal((await wait(b.id)).work_status,'OK');
 assert.equal((await call('spawn',a)).state,'returned');
 const second=await open();
 assert.equal((await second('spawn',a)).error,'previously_submitted_check_original');
 const c={...a,id:'slow0001',prompt:'SLOW'};
 await call('spawn',c);
 const count=()=>fs.readFileSync(path.join(tmp,'calls.txt'),'utf8').trim().split('\n').length;
 for(let i=0;i<70 && count()<3;i++)await new Promise(r=>setTimeout(r,50));
 assert.equal(count(),3);
 assert.equal((await call('stop',{id:c.id})).state,'stopping');
 assert.equal((await wait(c.id)).state,'stopped');
});
