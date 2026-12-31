'use strict';
// Production adapters, independent offline children. No installed model CLI.
const test=require('node:test'),assert=require('node:assert/strict');
const cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const {fixture}=require('./fixtures/pi-clients.cjs');
const f=fixture(),log=path.join(f.root,'argv.jsonl');
const command=name=>path.join(f.root,name+(process.platform==='win32'?'.exe':''));
const ds='opencode-go/deepseek-v4.1-flash',kimi='opencode-go/kimi-k3.2-flash';
const config=path.join(f.root,'local.json');
f.write(config,JSON.stringify({agy:{executable:command('agy')},claude:{executable:command('claude')}}));
Object.assign(process.env,f.env,{TEMP:f.root,TMP:f.root,TMPDIR:f.root,SUMMON_LOCAL_CONFIG:config,CODEX_CLI:command('codex'),SUMMON_PI_OPENCODE:command('opencode')});
test.after(f.cleanup);
function fake(){
  const [name,log,...args]=process.argv.slice(2);
  const fs=require('node:fs'),path=require('node:path'),out=x=>console.log(JSON.stringify(x));
  const get=k=>args.includes(k)?args[args.indexOf(k)+1]:undefined;
  if(args[0]==='login')return console.log('Logged in using ChatGPT');
  if(args[0]==='--version')return console.log('mock');
  if(args[0]==='models')return console.log('opencode-go/kimi-k3.2-flash\nopencode-go/deepseek-v4.1-flash');
  const prompt=fs.readFileSync(0,'utf8');
  if(!prompt)process.exit(22);
  const model=get('--model');
  const effort=get('--effort')??JSON.parse(args.find(x=>x.startsWith('model_reasoning_effort='))?.split('=')[1]||'null');
  fs.appendFileSync(log,JSON.stringify({name,args:args.filter((x,i)=>x!=='--settings'&&args[i-1]!=='--settings')})+'\n');
  if(name==='codex'){
    out({type:'item.completed',item:{type:'agent_message',text:'answer'}});
    return out({type:'turn.completed',model,effort});
  }
  if(name==='claude')return out({subtype:'success',model:model==='opus'?'claude-opus-5-5':model,effort,result:'answer'});
  if(name==='agy')return out({event:'result',result:{response:'answer',status:'SUCCESS',model,effort}});
  if(name!=='opencode')process.exit(23);
  const [selected,variant]=model.split('#'),[providerID,id]=selected.split('/');
  const c=JSON.parse(fs.readFileSync(path.join(process.env.XDG_CONFIG_HOME,'opencode','opencode.json')));
  const allowed=c.policies.filter(x=>x.effect==='allow').map(x=>x.resource);
  if(allowed.length!==1||allowed[0]!==providerID||c.model!==selected||c.agents['summon-text'].permissions[0].effect!=='deny')process.exit(24);
  const event=(type,part)=>out({sessionID:'ses_unit',type,part});
  event('step_start',{model:{providerID:prompt==='wrong-provider'?'other':providerID,id,variant:prompt==='wrong'?'other':variant}});
  event('text',{text:'answer'});
  event('step_finish',{reason:'stop'});
}
const script=path.join(f.root,'fake.cjs');
f.write(script,'('+fake.toString()+')()');
f.write(command('opencode'),'never executed');
fs.chmodSync(command('opencode'),0o700);
const {execFile,spawn}=cp;
function child(exe,args){
  const name=path.basename(exe,'.exe');
  assert.equal(exe,command(name));
  return [process.execPath,[script,name,log,...args]];
}
cp.execFile=(exe,args,opts,cb)=>execFile(...child(exe,args),opts,cb);
cp.spawn=(exe,args,opts)=>exe===command('opencode')?spawn(...child(exe,args),opts):spawn(exe,args,opts);
const {relay}=require('../src/summon.cjs'),go=require('../src/pi/go.cjs'),cli=require('../src/pi/cli-adapter.cjs');
require('../src/codex.cjs');
Object.assign(cp,{execFile,spawn});
const {matches}=require('../src/selection.cjs');
const {preset,snapshot,inspect}=require('../src/pi/clients.cjs');
const records=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse):[];
const selected=args=>args[args.indexOf('--model')+1];
test('per-turn choices survive the actual argv, both read-only and native Lead',async t=>{
  const cases=[
    ['codex','unit-1','ultra'],['codex','unit-2','default'],
    ['claude','opus','low'],['claude','claude-opus-5-5','high'],
    ['claude','claude-opus-5-6','default'],['claude','sonnet','medium'],
    ['agy','gemini-4-neon-high','high'],['agy','claude-opus-5-5-low','low','encoded'],
    ['agy','unit-two','high','flag'],['agy','no-effort','default','flag']
  ];
  for(const native of [false,true])for(const [target,model,effort,effortMode] of cases){
    const q={target,model,effort,effortMode,authorized:true,disposable:true,credits_off_confirmed:true,mode:'raw',prompt:'fixture'};
    const reply=await relay(q,undefined,native);
    assert.equal(reply.state,'returned',JSON.stringify(reply));
    assert.ok(matches(q,reply.provider));
    const {name,args}=records().at(-1);
    t.diagnostic(JSON.stringify({target,nativeLead:native,argv:args.filter((x,i)=>['--model','--effort'].includes(x)||
      ['--model','--effort'].includes(args[i-1])||x.startsWith('model_reasoning_effort=')),provider:reply.provider}));
    assert.equal(name,target);
    assert.equal(selected(args),model);
    assert.equal(args.filter(x=>x==='--model').length,1);
    if(target==='codex')assert.deepEqual(args.filter(x=>x.startsWith('model_reasoning_effort=')),
      effort==='default'?[]:['model_reasoning_effort="ultra"']);
    else if(effort==='default'||target==='agy'&&effortMode!=='flag')assert.ok(!args.includes('--effort'));
    else assert.equal(args[args.indexOf('--effort')+1],effort);
    assert.ok(!args.includes('default'));
  }
  assert.equal(records().length,2*cases.length);
  assert.ok(matches({target:'claude',model:'fable',effort:'default'},{model:'claude-fable-5',effort:'high'}));
  assert.ok(!matches({target:'claude',model:'claude-opus-5-5'},{model:'claude-opus-5-6'}));
  assert.ok(!matches({target:'agy',model:'unit',effort:'high'},{model:'unit',effort:'low'}));
});
const request={id:'unit',permit:()=>true,prompt:'fixture',positioned:true,signal:new AbortController().signal};
test('Go independent variants and resets, no fallback after a mismatch or a paid substitution',async t=>{
  const before=records().length;
  for(const [model,effort] of [[ds,'low'],[kimi,'high'],[ds,'default'],[kimi,'default']]){
    const route={location:'local',pool:'go',billing:'subscription',authorized:true,noExtraCost:true,balanceOff:true,
      pinnedOnly:true,expiresAt:Date.now()+60000,model,effort,target:model===ds?'ds':'kimi'};
    const result=await go.send(route,request);
    assert.equal(result.state,'returned',JSON.stringify(result));
    t.diagnostic(JSON.stringify({target:route.target,argv:records().at(-1).args,provider:result.provider}));
    assert.equal(result.provider.model,model);
    assert.equal(result.provider.effort,effort==='default'?undefined:effort);
    assert.equal(selected(records().at(-1).args),model+(effort==='default'?'':'#'+effort));
    if(effort==='default')continue;
    const mismatch=await go.send(route,{...request,prompt:'wrong'});
    assert.equal(mismatch.state,'unknown');
    assert.equal(mismatch.provider.effort,'other');
    assert.equal(mismatch.reason,'client_mismatch');
    assert.equal((await go.send(route,{...request,prompt:'wrong-provider'})).state,'unknown');
    assert.equal((await go.send({...route,model:model.replace('opencode-go/','paid/')},request)).state,'blocked');
  }
  assert.equal(records().length-before,8);
});
test('OpenCode string and structured session variants must agree',()=>{
  const rows=[{type:'step_start',model:ds+'#quick'},{type:'text',part:{text:'ok'}},{type:'step_finish',part:{reason:'stop'}}];
  const raw=rows.map(x=>JSON.stringify({...x,sessionID:'ses_test'})).join('\n');
  const receipt=go.decode(raw,ds,false,'quick');
  assert.equal(receipt.provider.effort,'quick');
  assert.throws(()=>go.decode(raw,ds,false,'other'),/client_mismatch/);
  const model={providerID:'opencode-go',id:ds.split('/')[1],variant:'other'};
  const doc={info:{id:'ses_test',model},messages:[{type:'assistant',finish:'stop',model,tokens:{}}]};
  const mismatch=go.metadata(receipt,ds,'opencode v2.6.7',JSON.stringify(doc),'quick');
  assert.equal(mismatch.state,'unknown');
  assert.equal(mismatch.provider.effort,'other');
  assert.equal(mismatch.output,undefined);
});
test('OpenCode exact provider and immutable presets, custom JSON protocol omits default',async t=>{
  const variant=(model,effort)=>({id:'first',model,effort,tier:1,args:preset('opencode',model,effort)});
  const client={...f.a,executable:command('opencode'),script:undefined,args:undefined};
  const custom={...f.b,variants:[{id:'first',model:'no-catalog',effort:'default',tier:1}]};
  for(const [model,effort] of [['one/same','quick'],['two/same','default']]){
    f.approve([{...client,variants:[variant(model,effort)]},custom]);
    const {revision,routes:[route,json]}=snapshot(f.project);
    const send=(route,prompt='fixture')=>cli.send(f.project,route,{...request,prompt},revision);
    const receipt=await send(route);
    assert.equal(receipt.state,'returned',JSON.stringify(receipt));
    t.diagnostic(JSON.stringify({target:'opencode',argv:records().at(-1).args,provider:receipt.provider}));
    assert.equal(receipt.provider.model,model);
    assert.equal(selected(records().at(-1).args),model+(effort==='default'?'':'#quick'));
    assert.equal((await send(route,'wrong-provider')).state,'failed');
    assert.equal((await send({...route,model:'third/same'})).state,'blocked');
    assert.equal((await send({...route,effort:'other'})).state,'blocked');
    const result=await send(json);
    assert.equal(result.state,'returned');
    assert.equal(result.provider.effort,undefined);
  }
  f.manifest([{...client,variants:[{...variant('one/same','quick'),args:preset('opencode','two/same','quick')}]}]);
  assert.throws(()=>inspect(f.file));
  assert.throws(()=>preset('opencode',ds));
  assert.equal(fs.readFileSync(config,'utf8'),JSON.stringify({agy:{executable:command('agy')},claude:{executable:command('claude')}}));
});
