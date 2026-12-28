'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const go=require('../src/pi/go.cjs');
const base={location:'local',billing:'subscription',authorized:true,noExtraCost:true,pool:'go',
  balanceOff:true,pinnedOnly:true,expiresAt:Date.now()+100000,effort:'default'};
const kimi={...base,target:'kimi',model:'opencode-go/kimi-k3.2-flash'};
const ds={...base,target:'ds',model:'opencode-go/deepseek-v4.1-flash'};
const run={phase:'review',acceptance:true,permit:()=>true,prompt:'only read'};
test('OpenCode only DS for work, K3.2 Flash final acceptance only, no fallback',async()=>{
  const calls=[];
  const exec=async(args,opts,input)=>{
    assert.equal(input,'only read');
    assert.ok(args.includes('--standalone')&&!args.includes('--auto')&&!args.includes(input));
    calls.push(args[args.indexOf('--model')+1]);
    const stream=[{type:'step_start'},{type:'text',part:{text:'first\n'}},{type:'text',part:{text:'second'}},
      {type:'step_finish',part:{reason:'stop',tokens:{input:5,output:4,cache:{read:1,write:0},secret:'never'}}}];
    return stream.map(e=>JSON.stringify({...e,sessionID:'ses_abc'})).join('\n');
  };
  for(const route of [{...kimi,model:'opencode-go/kimi-k3'}, {...kimi,model:kimi.model+'#high'},
    {...ds,model:kimi.model},{...ds,balanceOff:false},{...ds,expiresAt:0},{...ds,pinnedOnly:false}])
    assert.equal((await go.send(route,run,exec)).state,'blocked');
  assert.equal((await go.send(kimi,{...run,phase:'execute'},exec)).state,'blocked');
  assert.equal((await go.send(kimi,{...run,acceptance:false},exec)).state,'blocked');
  assert.equal((await go.send(ds,{...run,permit:()=>false},exec)).state,'blocked');
  for(const route of [ds,kimi]){
    const r=await go.send(route,run,exec);
    assert.equal(r.output,'first\nsecond');assert.equal(r.tokens.cacheRead,1);
    assert.ok(!JSON.stringify(r).includes('secret'));
    assert.ok(!r.provider?.model);
  }
  assert.deepEqual(calls,[ds.model,kimi.model]);
});
test('Go no retry on disconnect, mixed sessions and incomplete streams rejected',async()=>{
  for(const out of ['bad','{"type":"text","sessionID":"x"}','{"type":"error"}',
    '{"type":"text","sessionID":"a","part":{"text":"x"}}\n{"type":"step_finish","sessionID":"b"}']){
    let n=0;
    assert.equal((await go.send(ds,run,async()=>{n++;return out})).state,'unknown');
    assert.equal(n,1);
  }
});

test('asynchronous permission, mixed message, other model and backwards stream fail closed',async()=>{
  let calls=0;
  const exec=async()=>{calls++;return ''};
  assert.equal((await go.send(ds,{...run,permit:async()=>false},exec)).state,'blocked');
  assert.equal(calls,0);
  const start={type:'step_start',part:{messageID:'one'}},end={type:'step_finish',part:{messageID:'one',reason:'stop'}};
  const body={type:'text',part:{text:'bad',messageID:'one'}};
  for(const rows of [[end,body],[start,end,body],[start,{...body,part:{text:'bad',messageID:'two'}},end],
    [start,{...body,part:{text:'bad',modelID:'kimi-k3'}},end]]){
    const raw=rows.map(e=>JSON.stringify({...e,sessionID:'ses_abc'})).join('\n');
    assert.throws(()=>go.decode(raw,ds.model));
  }
});

test('isolated Go profiles omit steps for Kimi and retain the DS single step',async()=>{
  let pinned=false;
  const exec=async(args,{cwd,env})=>{
    const fs=require('node:fs'),path=require('node:path');
    const isolated=env.XDG_CONFIG_HOME===cwd&&env.OPENCODE_DISABLE_PROJECT_CONFIG==='1'&&
      env.OPENCODE_DISABLE_CLAUDE_CODE==='1';
    const profile=JSON.parse(fs.readFileSync(path.join(cwd,'opencode','opencode.json'),'utf8'));
    const name=args[args.indexOf('--agent')+1],agent=profile.agents[name];
    const selected=args[args.indexOf('--model')+1];
    const valid=agent?.model===kimi.model?!Object.hasOwn(agent,'steps'):agent?.model===ds.model&&(pinned?!Object.hasOwn(agent,'steps')&&agent.prompt.includes('正文'):agent.steps===1);
    if(isolated&&valid&&selected.split('#')[0]===agent.model&&!profile.warming&&!profile.compaction.auto&&
      ['summary','title','compaction'].every(n=>profile.agents[n].disabled===true)&&
      ['tool.use','plugin.use','skill.use','mcp.use','websearch.use','integration.connect'].every(action=>
        profile.policies.some(p=>p.action===action&&p.effect==='deny'&&p.resource==='*'))&&
      args.includes('--archived')&&!args.includes('--thinking')&&args.includes('--title')&&!env.OPENCODE_API_KEY)
      return [{type:'step_start'},{type:'text',part:{text:'pass'}},{type:'step_finish',part:{reason:'stop'}}]
        .map(e=>JSON.stringify({...e,sessionID:'ses_sample'})).join('\n');
    throw Error('incorrect isolated profile');
  };
  assert.equal((await go.send(kimi,run,exec)).state,'returned');
  assert.equal((await go.send({...kimi,effort:'high'},{...run,phase:'plan',triage:true,acceptance:false},exec)).state,'returned');
  assert.equal((await go.send({...ds,effort:'low'},{...run,phase:'execute',acceptance:false},exec)).state,'returned');
  const old=process.env.SUMMON_DS_DEFAULT_STEPS;
  try{
    pinned=true;process.env.SUMMON_DS_DEFAULT_STEPS='1';
    assert.equal((await go.send({...ds,effort:'low'},{...run,phase:'execute',acceptance:false},exec)).state,'returned');
  }finally{if(old===undefined)delete process.env.SUMMON_DS_DEFAULT_STEPS;else process.env.SUMMON_DS_DEFAULT_STEPS=old}
});

test('unsettled Go reply keeps one unambiguous session reference without retaining raw error or retrying',async()=>{
  const first={sessionID:'ses_bounded',type:'step_start'};
  const failure={sessionID:'ses_bounded',type:'error',error:'private'};
  const invoke=async events=>go.send(ds,run,async()=>events.map(e=>JSON.stringify(e)).join('\n'));
  const r=await invoke([first,failure]);
  assert.equal(r.state,'unknown');assert.equal(r.remoteId,'ses_bounded');
  assert.ok(!JSON.stringify(r).includes('private'));
  assert.equal((await invoke([first,{...failure,sessionID:'ses_other'}])).remoteId,undefined);
});

test('verified v2.6.7 session metadata confirms the assistant and counts without persisting the transcript',()=>{
  const tokens={input:210,output:174,reasoning:3663,cacheRead:0,cacheWrite:768};
  const receipt={state:'returned',remoteId:'ses_trial',output:'checked',tokens};
  const model={providerID:'opencode-go',id:'kimi-k3.2-flash'};
  const step={type:'assistant',model,finish:'stop',tokens:{input:210,output:174,reasoning:3663,cache:{read:0,write:768}},
    content:'never retain',credentialID:'omitted'};
  const doc={info:{id:'ses_trial',model},messages:[{type:'user'},step,{type:'idle'}]};
  const reconcile=(d,v='opencode v2.6.7')=>go.metadata(receipt,kimi.model,v,d&&JSON.stringify(d));
  const verified=reconcile(doc);
  assert.equal(verified.provider.model,kimi.model);
  assert.deepEqual(verified.semantics,{read:'separate',write:'separate',reasoning:'separate'});
  assert.deepEqual(verified.tokens,tokens);
  assert.doesNotMatch(JSON.stringify(verified),/never retain|omitted|credential/);
  assert.equal(reconcile(undefined).provider?.model,undefined);
  assert.equal(reconcile(doc,'other').semantics,undefined);
  for(const d of [{...doc,info:{...doc.info,id:'ses_other'}},{...doc,messages:[step,step]},
    {...doc,messages:[{...step,model:{...model,id:'kimi-k3'}}]},
    {...doc,messages:[{...step,tokens:{...step.tokens,output:180}}]}]){
    const r=reconcile(d);
    assert.equal(r.state,'unknown');assert.equal(r.remoteId,receipt.remoteId);
    assert.ok(!r.output);
  }
});

test('a search turn exposes websearch only, adds up every step and refuses any other tool',async()=>{
  let profile;
  const stream=tool=>[{type:'step_start',part:{messageID:'a'}},{type:'tool_use',part:{messageID:'a',tool,state:{output:'page text'}}},
    {type:'step_finish',part:{messageID:'a',reason:'tool-calls',tokens:{input:5,output:1}}},
    {type:'step_start',part:{messageID:'b'}},{type:'text',part:{messageID:'b',text:'answer'}},
    {type:'step_finish',part:{messageID:'b',reason:'stop',tokens:{input:7,output:2}}}]
    .map(e=>JSON.stringify({...e,sessionID:'ses_web'})).join('\n');
  const exec=tool=>async(args,{cwd})=>{
    profile=JSON.parse(require('node:fs').readFileSync(require('node:path').join(cwd,'opencode','opencode.json'),'utf8'));
    return stream(tool);
  };
  const q={...run,phase:'discuss',acceptance:false,web:true};
  const r=await go.send(ds,q,exec('websearch'));
  assert.deepEqual([r.state,r.output,r.tokens.input,r.tokens.output],['returned','answer',12,3]);
  assert.ok(!JSON.stringify(r).includes('page text'));
  // The last matching rule wins: everything is denied, then one tool is allowed.
  const agent=profile.agents['summon-text'];
  assert.deepEqual(agent.permissions.map(p=>[p.action,p.effect]),[['*','deny'],['websearch','allow']]);
  const allowed=profile.policies.filter(p=>p.effect==='allow').map(p=>p.action+' '+p.resource);
  assert.deepEqual(allowed,['provider.use opencode-go','tool.use websearch:*','websearch.use exa']);
  assert.equal((await go.send(ds,q,exec('shell'))).state,'unknown');
  assert.equal((await go.send(kimi,{...run,web:true},exec('websearch'))).state,'blocked');
  // Without the flag the profile and the single-step rule are unchanged.
  assert.equal((await go.send(ds,{...q,web:false},exec('websearch'))).state,'unknown');
  assert.equal(profile.websearch,undefined);
  assert.ok(!profile.policies.some(p=>p.action.startsWith('websearch')&&p.effect==='allow'));
});
