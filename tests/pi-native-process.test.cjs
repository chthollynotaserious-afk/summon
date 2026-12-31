'use strict';
// 09 exercises only disposable CLI fixtures. They verify the real cwd,
// argv and generated workspace policy before opening the synthetic file.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const f=require('./fixtures/pi-clients.cjs').fixture();
const exe=client=>path.join(f.root,client+(process.platform==='win32'?'.exe':''));
const cfg=path.join(f.root,'local.json'),script=path.join(f.root,'fixture.cjs');
f.write(cfg,JSON.stringify({claude:{executable:exe('claude')},agy:{executable:exe('agy')}}));
Object.assign(process.env,f.env,{TMP:f.root,TEMP:f.root,TMPDIR:f.root,CODEX_CLI:exe('codex'),
  SUMMON_LOCAL_CONFIG:cfg,SUMMON_PI_OPENCODE:exe('opencode')});
function fake(){
  const [target,...args]=process.argv.slice(2),fs=require('node:fs'),path=require('node:path');
  const assert=require('node:assert/strict'),out=x=>console.log(JSON.stringify(x));
  const get=k=>args[args.indexOf(k)+1];
  if(args[0]==='login')return console.log('Logged in using ChatGPT');
  if(args[0]==='--version')return console.log({codex:'codex-cli 0.172.0',claude:'2.1.358 (Claude Code)',opencode:'opencode v2.6.7'}[target]);
  if(args[0]==='models')return console.log('opencode-go/deepseek-v4.1-flash\nopencode-go/kimi-k3.2-flash');
  const input=fs.readFileSync(0,'utf8'),write=input.endsWith('execute'),model=get('--model');
  assert.ok(!args.some(x=>x.startsWith('--dangerously')||x==='--auto'));
  assert.equal(fs.readFileSync('unit.txt','utf8'),'private fixture');
  const hidden='hidden raw output';
  if(target==='codex'){
    assert.equal(get('--cd'),process.cwd());
    assert.ok(!args.includes('--ignore-rules')&&!args.includes('shell_tool')&&!args.includes('--sandbox'));
    assert.ok(args.includes('permissions.summon.network.enabled=false'));
    if(process.platform==='win32')assert.ok(args.includes('windows.sandbox="mxc"'));
    assert.ok(args.includes('permissions.summon.filesystem={":minimal"="read",":workspace_roots"="'+(write?'write':'read')+'"}'));
    out({type:'item.completed',item:{type:'command_execution',status:'completed',exit_code:0,aggregated_output:hidden}});
    if(write)out({type:'item.completed',item:{type:'file_change',status:'completed',changes:[{path:'result.txt'}]}});
    out({type:'item.completed',item:{type:'agent_message',text:'done'}});
    out({type:'turn.completed',model,effort:'high'});
  }else if(target==='claude'){
    assert.equal(get('--tools'),write?'Read,Glob,Grep,Edit,Write':'Read,Glob,Grep');
    assert.equal(get('--permission-prompts'),'none');
    assert.equal(get('--permission-mode'),'dontAsk');
    assert.deepEqual(JSON.parse(get('--settings')).permissions,
      {blockReadsOutsideWorkingDirectories:true,blockWritesOutsideWorkingDirectories:true});
    for(const name of write?['Read','Edit']:['Read']){
      out({type:'assistant',message:{content:[{type:'tool_use',name,id:name}]}});
      out({type:'user',message:{content:[{type:'tool_result',tool_use_id:name,is_error:false,content:hidden}]}});
    }
    out({type:'result',subtype:'success',result:'done',model,effort:get('--effort')});
  }else{
    assert.equal(target,'opencode');
    const c=JSON.parse(fs.readFileSync(path.join(process.env.XDG_CONFIG_HOME,'opencode','opencode.json')));
    assert.notEqual(process.env.XDG_CONFIG_HOME,process.cwd());
    const a=c.agents['summon-text'];
    assert.equal(a.steps,undefined);
    assert.deepEqual(a.permissions,c.permissions);
    assert.deepEqual(a.permissions.filter(x=>x.effect==='allow').map(x=>x.action),write?['read','grep','glob','edit']:['read','grep','glob']);
    assert.ok(c.policies.some(x=>x.effect==='deny'&&x.resource==='external_directory:*'));
    const [selected,variant]=model.split('#');
    const event=(type,part)=>out({type,sessionID:'ses_native',part});
    for(const tool of write?['read','edit']:['read']){
      event('step_start',{model:selected,variant});
      event('tool_use',{tool,state:{status:'completed',output:hidden}});
      event('step_finish',{reason:'tool-calls',tokens:{input:2}});
    }
    event('step_start',{model:selected,variant});
    event('text',{text:'done'});
    event('step_finish',{reason:'stop',tokens:{input:3}});
  }
  if(write)fs.writeFileSync('result.txt','draft');
}
f.write(script,'('+fake.toString()+')()');
const {execFile,spawn}=cp;
const redirect=(exePath,args)=>{
  const target=path.basename(exePath,'.exe');
  assert.equal(exePath,exe(target));
  return [process.execPath,[script,target,...args]];
};
cp.execFile=(exe,args,opts,cb)=>execFile(...redirect(exe,args),opts,cb);
cp.spawn=(name,args,opts)=>['opencode','codex','claude'].some(t=>name===exe(t))?spawn(...redirect(name,args),opts):spawn(name,args,opts);
test.after(()=>{Object.assign(cp,{execFile,spawn});f.cleanup()});
const {relay,decode}=require('../src/summon.cjs'),go=require('../src/pi/go.cjs');
const route=target=>({target,model:'opencode-go/'+(target==='ds'?'deepseek-v4.1-flash':'kimi-k3.2-flash'),effort:'low',
  pool:'go',location:'local',billing:'subscription',noExtraCost:true,authorized:true,balanceOff:true,pinnedOnly:true,expiresAt:Date.now()+30000});
function request(target,mode){
  const root=f.home('workspace '+target+' '+mode);
  f.write(path.join(root,'unit.txt'),'private fixture');
  return {target,mode:'raw',prompt:mode,effort:'high',model:'unit',authorized:true,disposable:true,credits_off_confirmed:true,
    native:{root,mode,valid:()=>true},permit:()=>true,positioned:true,signal:new AbortController().signal};
}
test('native child reads a selected fixture, retains final text and writes only with execution scope',async t=>{
  for(const mode of ['read','execute'])for(const target of ['codex','claude','ds','kimi']){
    const q=request(target,mode);
    const reply=['ds','kimi'].includes(target)?await go.send(route(target),q):await relay(q);
    assert.equal(reply.state,'returned',JSON.stringify(reply));
    assert.equal(reply.output,'done');
    assert.equal(reply.nativeEvidence.verified,true);
    assert.equal(reply.nativeEvidence.tools.length,mode==='read'?1:2);
    assert.equal(fs.existsSync(path.join(q.native.root,'result.txt')),mode==='execute');
    assert.doesNotMatch(JSON.stringify(reply),/raw output|unit.txt|result.txt|private fixture/);
    if(target==='ds'||target==='kimi')assert.equal(reply.tokens.input,mode==='read'?5:7);
    t.diagnostic(JSON.stringify({target,provider:reply.provider,proof:reply.nativeEvidence,output:reply.output}));
  }
});
test('untrusted JSON, revoked grant, unknown permission dialect or unexpected tool fails closed',async()=>{
  const q=request('codex','read');
  await assert.rejects(relay(JSON.parse(JSON.stringify(q))),/native_scope_changed/);
  await assert.rejects(relay(q,undefined,true),/invalid native scope/);
  await assert.rejects(relay({...q,native:{...q.native,valid:()=>false}}),/native_scope_changed/);
  assert.equal((await relay({...q,target:'agy'})).state,'blocked');
  assert.equal((await go.send(route('ds'),{...q,native:{...q.native,valid:()=>false}})).state,'blocked');
  const unexpected={type:'item.completed',item:{type:'file_change',status:'completed'}};
  assert.equal(decode(q,[unexpected,{type:'turn.completed'}].map(JSON.stringify).join('\n')).state,'failed');
  const denied=[{type:'assistant',message:{content:[{type:'tool_use',id:'a',name:'Read'}]}},
    {type:'user',message:{content:[{type:'tool_result',tool_use_id:'a',is_error:true}]}},
    {type:'result',subtype:'success',result:'reported only'}];
  const result=decode({...q,target:'claude'},denied.map(JSON.stringify).join('\n'));
  assert.equal(result.output,'reported only');
  assert.equal(result.nativeEvidence.verified,false);
  assert.equal(result.nativeEvidence.tools[0].failed,1);
});
test('a stale provider on a tool event and an earlier message cannot certify the final answer',()=>{
  const events=[{type:'step_start'},{type:'tool_use',part:{tool:'read',state:{status:'completed'},providerID:'wrong',modelID:'same'}},
    {type:'step_finish',part:{reason:'tool-calls'}},{type:'step_start'},{type:'text',part:{text:'done'}},{type:'step_finish',part:{reason:'stop'}}];
  const stream=events.map(e=>JSON.stringify({...e,sessionID:'ses_tool'})).join('\n');
  assert.throws(()=>go.searched(stream,'actual/same','default',{mode:'read'}),/client_mismatch/);
  const native={mode:'read'};
  const old=[{type:'item.completed',item:{type:'agent_message',text:'early'}},
    {type:'item.completed',item:{type:'command_execution',status:'completed',exit_code:0}},{type:'turn.completed'}];
  assert.equal(decode({target:'codex',native},old.map(JSON.stringify).join('\n')).state,'failed');
});
test('custom OpenCode has an independent read-only grant, no execution or generic fallback',async()=>{
  const cli=require('../src/pi/cli-adapter.cjs'),clients=require('../src/pi/clients.cjs');
  const model='demo/model',effort='quick',executable=exe('opencode');
  f.write(executable,'never run');fs.chmodSync(executable,0o700);
  const client={...f.a,executable,script:undefined,args:undefined,
    variants:[{model,effort,id:'fixed',tier:1,args:clients.preset('opencode',model,effort)}]};
  f.approve([client,f.b]);
  const {routes,revision}=clients.snapshot(f.project);
  const send=(r,q)=>cli.send(f.project,r,q,revision);
  const reply=await send(routes[0],request('opencode','read'));
  assert.equal(reply.state,'returned',JSON.stringify(reply));
  assert.equal(reply.nativeEvidence.tools[0].name,'read');
  assert.equal((await send(routes[0],request('opencode','execute'))).state,'blocked');
  assert.equal((await send(routes[1],request('custom','read'))).state,'blocked');
});

test('an archived native session verifies every model and aggregates tool steps, without inventing a variant',()=>{
  const expected='opencode-go/deepseek-v4.1-flash';
  const model={providerID:'opencode-go',id:'deepseek-v4.1-flash'};
  const part={type:'assistant',model,finish:'tool-calls',tokens:{input:3}};
  const end={...part,finish:'stop',tokens:{input:2}};
  const reply={remoteId:'ses_native',state:'returned',output:'done',tokens:{input:5},nativeEvidence:{verified:true}};
  const verify=(a,b)=>go.metadata(reply,expected,'opencode v2.6.7',
    JSON.stringify({info:{id:reply.remoteId,model},messages:[a,b]}),'high',2);
  const r=verify(part,end);
  assert.equal(r.output,'done');assert(r.nativeEvidence.verified);
  assert.equal(r.provider.model,expected);assert.equal(r.provider.effort,undefined);
  for(const other of [{...part,variant:'low'},{...part,model:{...model,providerID:'paid'}},
    {...part,tokens:{input:8}},{...part,finish:'stop'}]){
    const invalid=verify(other,end);
    assert.equal(invalid.state,'unknown');assert.equal(invalid.output,undefined);
  }
});

test('a sealed custom client can read in its own profile, never write or use a different preset',async t=>{
  const cli=require('../src/pi/cli-adapter.cjs');
  const {snapshot,preset}=require('../src/pi/clients.cjs');
  const N=require('../src/pi/workspace-native.cjs');
  for(const target of ['codex','claude','opencode']){
    const executable=exe(target),model=target==='opencode'?'unit/test':'unit';
    f.write(executable,'offline only');fs.chmodSync(executable,0o700);
    const v={id:'fixed',model,effort:'high',tier:1,args:preset(target,model,'high')};
    f.approve([{...f.a,script:undefined,args:undefined,executable,variants:[v]}]);
    const {revision,routes:[r]}=snapshot(f.project);
    const root=f.home('private-'+target);
    f.write(path.join(root,'unit.txt'),'private fixture');
    const q={prompt:'read',permit:()=>true,signal:new AbortController().signal,native:{root,mode:'read',valid:()=>true}};
    assert.equal(N.capability(r,'read'),'');
    assert(N.capability(r,'execute'));
    const result=await cli.send(f.project,r,q,revision);
    assert.equal(result.state,'returned',JSON.stringify([target,result]));
    assert.equal(result.nativeEvidence?.verified,true);
    assert.equal((await cli.send(f.project,r,{...q,native:{...q.native,mode:'execute'}},revision)).state,'blocked');
    assert.equal((await cli.send(f.project,{...r,model:'changed'},q,revision)).state,'blocked');
    assert(!fs.existsSync(path.join(root,'result.txt')));
  }
});
