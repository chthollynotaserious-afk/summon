import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import clients from '../src/pi/clients.cjs';

for(const role of ['review','work','lead','desk'])test('MCP selects a project variant without rebinding '+role,async t=>{
  const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'summon-connected-')));
  const file=path.join(dir,'clients.json'),config=path.join(dir,'pi.json');
  const script=path.join(dir,'fixture.cjs');
  const write=(p,s)=>fs.writeFileSync(p,s,{mode:0o600});
  write(script,`const fs=require('node:fs');
const {version,id,profile,model,effort}=JSON.parse(fs.readFileSync(0,'utf8'));
fs.appendFileSync(__filename+'.runs',model+'\\n');
console.log(JSON.stringify({version,id,profile,model,effort,output:'selected '+model+' '+effort}));`);
  const project='plugin-test';
  write(config,JSON.stringify({project,routes:[]}));
  // The hosted tool cache can be group-writable. Trust only a private fixture copy.
  let executable=fs.realpathSync.native(process.execPath);
  if(process.platform!=='win32'&&(fs.statSync(executable).mode&0o022)){
    const copy=path.join(dir,'node');
    fs.copyFileSync(executable,copy,fs.constants.COPYFILE_EXCL|fs.constants.COPYFILE_FICLONE);
    fs.chmodSync(copy,0o700);
    executable=copy;
  }
  const base={id:'bridge',protocol:'json-v1',profile:'default',executable,
    script,roles:[role],readOnly:true,enabled:true,subscription:'no-overage'};
  const variants=['opus','claude-opus-5-6','vendor/other'].map((model,i)=>({model,id:'v'+i,effort:'medium',tier:1}));
  write(file,JSON.stringify({version:1,project,clients:[{...base,variants}]}));
  clients.trust(file,clients.inspect(file).proof);
  const client=new Client({name:'fixture',version:'1'});
  t.after(async()=>{await client.close();fs.rmSync(dir,{recursive:true,force:true})});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('./index.mjs',import.meta.url))],
    env:{...Object.fromEntries(['XDG_CONFIG_HOME','APPDATA','HOME'].filter(k=>process.env[k]).map(k=>[k,process.env[k]])),SUMMON_PI_CONFIG:config,SUMMON_PI_CLIENTS:file,SUMMON_ROOM_HOME:path.join(dir,'db'),SUMMON_PI_SUBSCRIPTION:'no-overage'}}));
  const call=async(name,args={})=>{
    const reply=await client.callTool({name,arguments:args});
    assert.ok(!reply.isError,reply.content[0].text);
    return JSON.parse(reply.content[0].text);
  };
  const list=async()=>(await call('connected_models')).models;
  const rows=await list();
  assert.deepEqual(rows.map(r=>r.model),variants.map(v=>v.model));
  const req={...rows[1],id:'precise',prompt:'test',authorized:true,mode:'raw',wait_seconds:8};
  const direct={...req,route:undefined};
  assert.equal((await call('spawn',direct)).state,'blocked');
  assert.equal((await call('spawn',{...direct,target:'codex'})).state,'invalid');
  assert.equal((await call('spawn',{...direct,target:'claude'})).state,'invalid');
  assert.equal((await call('spawn',{...req,lookup_only:true})).state,'miss');
  assert.equal((await call('spawn',{...req,model:'opus'})).state,'blocked');
  assert.equal((await call('spawn',{...req,effort:'high'})).state,'blocked');
  assert.ok(!fs.existsSync(script+'.runs'));
  const result=await call('spawn',req);
  assert.equal(result.output,'selected claude-opus-5-6 medium',JSON.stringify(result));
  assert.equal((await call('spawn',req)).state,'duplicate');
  assert.equal((await call('spawn',{...req,...rows[0]})).state,'conflict');
  assert.equal((await call('spawn',{...req,...rows[2],id:'second'})).output,'selected vendor/other medium');
  assert.deepEqual(await list(),rows);
  fs.appendFileSync(script,'\n// changed');
  assert.equal((await call('spawn',{...req,id:'changed'})).state,'blocked');
  assert.equal(fs.readFileSync(script+'.runs','utf8'),'claude-opus-5-6\nvendor/other\n');
});

test('native Claude keeps aliases and exact versions distinct',async()=>{
  const {command}=await import('../src/summon.cjs').then(m=>m.default);
  for(const model of ['opus','claude-opus-5-6']){
    const {args}=command({target:'claude',model,effort:'medium',mode:'raw',prompt:'fixture'},os.tmpdir());
    assert.equal(args[args.indexOf('--model')+1],model);
    assert.equal(args[args.indexOf('--effort')+1],'medium');
    assert.equal(args.filter(k=>k==='--model').length,1);
    assert.ok(args.includes('--restricted'));
  }
});
