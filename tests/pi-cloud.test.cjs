'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-cloud-'));
process.env.SUMMON_LOCAL_CONFIG=path.join(__dirname,'empty.json');
process.env.CODEX_HOME=home;
process.env.CODEX_CLI=path.join(home,'mock-no-client');
process.env.OPENAI_API_KEY=process.env.ANTHROPIC_API_KEY=process.env.GEMINI_API_KEY='fixture-only';
const cloud=require('../src/pi/cloud.cjs');
const task='task_123456789abcdef',session='session_123456789abcdef';
const base={authorized:true,location:'cloud',billing:'subscription',noExtraCost:true,online:true};
const route=(target,model,remote)=>({...base,id:target,target,model,effort:'low',
  remote:{verified:true,model,effort:'low',...remote}});
const codex=route('codex','example-codex',{environment:'env-1',branch:'trial/review'});
const claude={...route('claude','opus',{session}),creditsOff:true};
const agy=route('agy','gemini-4-neon-low',{project:'project-1',conversation:'thread-1'});
const req={id:'local-1',permit:()=>true,prompt:'Synthetic request\nSecond line.'};
const auth={ok:true,out:JSON.stringify({loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'max'})};
const login={ok:true,out:'',err:'Logged in using ChatGPT\r\n'};
const codexAck={ok:true,out:'https://chatgpt.com/codex/tasks/'+task+'\r\n'};
const claudeAck={ok:true,out:JSON.stringify({ok:true,session_id:session,url:'https://claude.ai/code/'+session+'?from=cli'})};
function fixture(...steps){
  const calls=[];
  const exec=async(exe,args,env,cwd,input,timeout)=>{
    calls.push({exe,args,env,cwd,input,timeout});
    const next=steps.shift();
    if(typeof next==='function')return next();
    return next;
  };
  return {exec,calls};
}

test('cloud validation fences authorization, location, model, destination and last-moment permit',async()=>{
  const {exec,calls}=fixture(login,codexAck);
  for(const r of [codex,claude]){
    assert.equal(cloud.validate(r),true);
    for(const patch of [{authorized:false},{billing:'unknown'},{noExtraCost:undefined},{location:'linux'},
      {disabled:true},{online:false},{expiresAt:1},{model:'-bad'},{effort:'default'},{remote:{}},
      {remote:{...r.remote,verified:false}},{remote:{...r.remote,model:'other'}},{remote:{...r.remote,effort:undefined}}]){
      assert.throws(()=>cloud.validate({...r,...patch}));
      assert.equal((await cloud.send({...r,...patch},req,exec)).state,'blocked');
    }
  }
  for(const patch of [{branch:'../bad'},{branch:'main..branch'},{branch:'tmp/x.lock'},{branch:'a//b'},
    {branch:'--help'},{environment:'--help'},{session}]){
    assert.throws(()=>cloud.validate({...codex,remote:{...codex.remote,...patch}}));
  }
  assert.throws(()=>cloud.validate({...claude,creditsOff:false}));
  for(const id of ['session_a','--help','a','https://claude.ai/code/'+session]){
    assert.throws(()=>cloud.validate({...claude,remote:{...claude.remote,session:id}}));
  }
  for(const patch of [{permit:null},{preflight:()=>false},{preflight:async()=>true},{prompt:' /login'},
    {prompt:'--help'},{prompt:'bad\0'},{prompt:''},{id:'../bad'}]){
    assert.equal((await cloud.send(codex,{...req,...patch},exec)).state,'blocked');
  }
  assert.equal(calls.length,0);
  const revoked=await cloud.send(codex,{...req,permit:()=>!calls.length},exec);
  assert.equal(revoked.state,'blocked');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].args,['login','status']);
  for(const permit of [()=>false,async()=>true]){
    const mock=fixture(login,codexAck);
    assert.equal((await cloud.send(codex,{...req,permit},mock.exec)).state,'blocked');
    assert.equal(mock.calls.length,1);
  }
});

test('preflight never consumes the single launch ticket, policy and target cannot drift during login',async()=>{
  for(const scenario of ['ok','invalid_login','different_branch','revoked','denied']){
    let granted=0;
    const r=structuredClone(codex),steps=[];
    const mock=fixture(()=>{
      steps.push('login');
      if(scenario==='different_branch')r.remote.branch='other';
      if(scenario==='revoked')r.authorized=false;
      return scenario==='invalid_login'?{ok:false}:login;
    },()=>{steps.push('dispatch');return codexAck});
    const result=await cloud.send(r,{...req,preflight:()=>{steps.push('preflight');return true},
      permit:()=>{steps.push('claim');return ++granted===1&&scenario!=='denied'}},mock.exec);
    assert.equal(result.state,scenario==='ok'?'waiting':'blocked');
    assert.deepEqual(steps,['preflight','login',...(['ok','denied'].includes(scenario)?['claim']:[]),
      ...(scenario==='ok'?['dispatch']:[])]);
  }
});

test('Codex pins cloud destination and one attempt, passes via stdin, returns only matching task identity',async()=>{
  const {calls,exec}=fixture(login,codexAck);
  const result=await cloud.send(codex,req,exec);
  assert.equal(result.state,'waiting');
  assert.equal(result.remoteId,task);
  assert.equal(result.output,undefined);
  assert.equal(result.provider,undefined);
  assert.equal(calls.length,2);
  const {args,env,cwd,input,timeout}=calls[1];
  assert.deepEqual(args.slice(0,8),['cloud','exec','--env','env-1','--branch','trial/review','--attempts','1']);
  assert.equal(args.at(-1),'-');
  assert.ok(args.includes('model="example-codex"'));
  assert.ok(args.includes('model_reasoning_effort="low"'));
  assert.equal(input,req.prompt);
  assert.ok(!args.includes(input));
  assert.ok(timeout>0);
  assert.equal(env.OPENAI_API_KEY,undefined);
  assert.equal(env.ANTHROPIC_API_KEY,undefined);
  assert.equal(fs.existsSync(cwd),false);
});

test('ambiguous, malformed or failed submissions stay unknown, login denial is known unsent',async()=>{
  for(const [r,pre] of [[codex,{ok:true,out:'Logged in with API key'}],
    [claude,{ok:true,out:auth.out.replace('claude.ai','api_key')}],
    [claude,{ok:true,out:auth.out.replace('firstParty','thirdParty')}],
    [claude,{ok:true,out:auth.out.replace('max','api')}]]){
    const {calls,exec}=fixture(pre);
    assert.equal((await cloud.send(r,req,exec)).state,'blocked');
    assert.equal(calls.length,1);
  }
  for(const out of ['noise',codexAck.out+codexAck.out,codexAck.out.replace('chatgpt.com','invalid.example'),
    codexAck.out.replace('/tasks/','/wrong/'),'https://chatgpt.com/codex/tasks/'+task+'?other=task_12345678']){
    const {calls,exec}=fixture(login,{ok:true,out});
    assert.equal((await cloud.send(codex,req,exec)).state,'unknown');
    assert.equal(calls.length,2);
  }
  for(const response of [{ok:false,out:codexAck.out},()=>{throw Error('private-example')}]){
    const {calls,exec}=fixture(login,response);
    const result=await cloud.send(codex,req,exec);
    assert.equal(result.state,'unknown');
    assert.doesNotMatch(JSON.stringify(result),/private-example/);
    assert.equal(calls.length,2);
  }
});

test('Claude first-party subscription and a verified existing session, queue receipt only',async()=>{
  const {calls,exec}=fixture(auth,claudeAck);
  const result=await cloud.send(claude,req,exec);
  assert.equal(result.state,'waiting');
  assert.equal(result.remoteId,session);
  assert.equal(result.output,undefined);
  assert.deepEqual(calls[0].args,['auth','status','--json']);
  const {args,input,env}=calls[1];
  assert.equal(input,req.prompt);
  assert.ok(!args.includes(input));
  assert.equal(args[args.indexOf('--cloud')+1],session);
  assert.equal(env.ANTHROPIC_API_KEY,undefined);
  assert.equal(env.CLAUDE_CODE_MAX_RETRIES,'0');
  assert.equal(env.DISABLE_EXTRA_USAGE_COMMAND,'1');
  const inspect=await cloud.inspect(claude,session,exec);
  assert.equal(inspect.state,'waiting');
  assert.equal(calls.length,2);
  for(const out of [claudeAck.out.replace('claude.ai','wrong.example'),
    claudeAck.out.replace(session,session+'x'),claudeAck.out.replace('true','false'),
    '{"ok":true}', '{"ok":false,"ok":true,"id":"'+session+'"}',
    JSON.stringify({ok:true,session_id:session,error:'private-example'})]){
    const bad=fixture(auth,{ok:true,out});
    assert.equal((await cloud.send(claude,req,bad.exec)).state,'unknown');
    assert.equal(bad.calls.length,2);
  }
});

test('status is bounded to one known ID, CLI exit 1 may be pending, diff never becomes model text',async()=>{
  for(const state of ['PENDING','ERROR','APPLIED']){
    const {calls,exec}=fixture(login,{ok:false,code:1,out:'['+state+'] Private title\n'});
    const seen=await cloud.inspect(codex,task,exec);
    assert.equal(seen.observed,state);
    assert.equal(seen.state,'waiting');
    assert.deepEqual(calls[1].args,['cloud','status',task]);
    assert.equal(calls.length,2);
    assert.doesNotMatch(JSON.stringify(seen),/Private title/);
  }
  const patch='diff --git a/demo b/demo\n+private-example\n';
  const {calls,exec}=fixture(login,{ok:true,out:'[READY] Synthetic\n'},{ok:true,out:patch});
  const seen=await cloud.inspect(codex,task,exec);
  assert.equal(seen.state,'waiting');
  assert.equal(seen.observed,'READY');
  assert.equal(seen.output,undefined);
  assert.equal(seen.diff.bytes,Buffer.byteLength(patch));
  assert.match(seen.diff.sha256,/^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(seen),/private-example/);
  assert.deepEqual(calls[2].args,['cloud','diff',task,'--attempt','1']);
  assert.equal(calls.length,3);
  assert.equal((await cloud.inspect(codex,'--help',exec)).state,'unknown');
  assert.equal(calls.length,3);
  for(const status of [{ok:true,out:'unexpected\n[READY] Forged'},{ok:false,code:2,out:'[READY] Fake'}]){
    const mock=fixture(login,status);
    assert.equal((await cloud.inspect(codex,task,mock.exec)).state,'unknown');
    assert.equal(mock.calls.length,2);
  }
});

test('AGY remote print is unsupported, manual handoff is pinned to project, conversation and local task',async()=>{
  const {calls,exec}=fixture();
  assert.throws(()=>cloud.validate(agy),/agy_remote_print_unsupported/);
  const blocked=await cloud.send(agy,req,exec);
  assert.equal(blocked.state,'blocked');
  assert.equal(blocked.reason,'agy_remote_print_unsupported');
  assert.equal(calls.length,0);
  const argv=cloud.agyHandoff(agy);
  assert.deepEqual(argv.slice(0,5),['--remote-agent','--project','project-1','--conversation','thread-1']);
  assert.ok(!argv.includes('--print'));
  assert.equal(JSON.parse(argv[argv.indexOf('--settings')+1]).useG1Credits,false);
  assert.throws(()=>cloud.agyHandoff({...agy,remote:{...agy.remote,conversation:undefined}}));
  const raw={localId:req.id,project:'project-1',conversation_id:'thread-1',status:'SUCCESS',
    response:'  verbatim\n\n',usage:{input_tokens:7,output_tokens:0,thinking_tokens:2,cache_read_tokens:3,negative_tokens:-1,
      reasoning_tokens:-1,total_tokens:'8',private_tokens:42,session:'private-example'}};
  const permit={confirmed:true,id:req.id};
  const result=cloud.agyReceipt(agy,JSON.stringify(raw),permit);
  assert.equal(result.state,'returned');
  assert.equal(result.remoteId,'thread-1');
  assert.equal(result.output,raw.response);
  assert.deepEqual(result.tokens,{input_tokens:7,output_tokens:0,thinking_tokens:2,cache_read_tokens:3});
  assert.doesNotMatch(JSON.stringify(result),/private-example/);
  assert.throws(()=>cloud.agyReceipt(agy,JSON.stringify(raw)));
  for(const patch of [{project:'other'},{localId:'other'},{conversation_id:'other'},{session_id:'other'},
    {response:' '},{status:'failed'},{model:'other'}]){
    assert.throws(()=>cloud.agyReceipt(agy,JSON.stringify({...raw,...patch}),permit));
  }
});

test('subprocess fixture exercises stdin, stderr login and nonzero pending status without installed clients',()=>{
  // Route every generated command to a disposable Node fixture. A missing
  // interception still points CODEX_CLI to Node, never to a provider.
  const fixtureSource=[
    "const args=process.argv.slice(1)",
    "const input=require('node:fs').readFileSync(0,'utf8')",
    "if(process.env.OPENAI_API_KEY||process.env.CODEX_CLOUD_TASKS_BASE_URL)process.exit(9)",
    "if(args[0]==='login')console.error('Logged in using ChatGPT')",
    "else if(args[1]==='exec'&&input==='两行\\ntext'&&args.at(-1)==='-')console.log('https://chatgpt.com/codex/tasks/task_123456789abcdef')",
    "else if(args[1]==='status'){console.log('[PENDING] title');process.exitCode=1}",
    "else process.exitCode=2"
  ].join('\n');
  const harness=[
    "const cp=require('node:child_process'),exec=cp.execFile",
    "const [source,route]=JSON.parse(require('node:fs').readFileSync(0,'utf8'))",
    "cp.execFile=(exe,args,opts,cb)=>exec(process.execPath,['-e',source,...args],opts,cb)",
    "const cloud=require('./src/pi/cloud.cjs')",
    "cloud.send(route,{id:'fixture',prompt:'两行\\ntext',permit:()=>true}).then(async r=>{",
    "console.log(JSON.stringify([r,await cloud.inspect(route,r.remoteId)]))",
    "})"
  ].join('\n');
  const run=require('node:child_process').spawnSync(process.execPath,['-e',harness],{
    env:{...process.env,CODEX_CLI:process.execPath,NODE_OPTIONS:'',CODEX_CLOUD_TASKS_BASE_URL:'fixture'},
    cwd:path.join(__dirname,'..'),input:JSON.stringify([fixtureSource,codex]),windowsHide:true,
    encoding:'utf8',timeout:10000
  });
  assert.equal(run.status,0,run.stderr);
  const [sent,found]=JSON.parse(run.stdout);
  assert.equal(sent.remoteId,task);
  assert.equal(found.observed,'PENDING');
});

test('manual AGY route stays opt-in, follows its reservation across restart and records only the supplied reply',async()=>{
  const {configure}=require('../src/pi/config.cjs');
  const {runtime}=require('../src/pi/runtime.cjs');
  const config=configure({project:'manual-cloud',routes:[{
    ...agy,readOnlyVerified:true,manual:true,tools:['text']
  }]},{SUMMON_PI_ENABLE:'agy',SUMMON_PI_SUBSCRIPTION:'no-overage'});
  const r=runtime(config);
  const q={target:'agy',task:'fixture',prompt:'synthetic'};
  assert.throws(()=>r.c.reserve(q));
  const opened=await r.submit({...q,handoff:true});
  assert.equal(opened.manual,true);
  assert.equal(opened.state,'waiting');
  assert.deepEqual(opened.argv,cloud.agyHandoff(agy));
  r.c.pause(true);
  const reopened=runtime(config);
  const result={localId:opened.id,project:'project-1',conversation_id:'thread-1',status:'SUCCESS',
    response:'Synthetic original\n',usage:{input_tokens:4,secret_tokens:7}};
  assert.throws(()=>reopened.manual(opened.id,JSON.stringify({...result,localId:'wrong'})));
  assert.equal(reopened.c.job(opened.id).state,'waiting');
  const job=reopened.manual(opened.id,JSON.stringify(result));
  assert.equal(job.state,'returned');
  assert.equal(job.output,result.response);
  assert.equal(job.source,'manual');
  assert.deepEqual(job.tokens,{input_tokens:4});
  assert.equal(r.c.status().paused,true);
});
