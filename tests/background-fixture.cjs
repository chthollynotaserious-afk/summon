'use strict';
// Preload only in isolated tests. Start the real hidden node worker but intercept
// every provider subprocess, including login checks and local cleanup.
const cp=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const {EventEmitter}=require('node:events');
const assert=require('node:assert/strict');
const at=name=>path.join(process.env.SUMMON_ROOM_HOME,name);
const spawn=cp.spawn;
cp.spawn=(exe,args,opts)=>{
  assert.equal(exe,process.execPath);
  assert.equal(args.length,2);
  assert.equal(args[1],'_worker');
  assert.ok(opts.detached&&opts.windowsHide);
  assert.deepEqual(opts.stdio,['pipe','ignore','ignore']);
  assert.equal(opts.env.OPENAI_API_KEY,undefined);
  return spawn(exe,['--require',__filename,...args],opts);
};
const session='00000000-0000-4000-b000-000000000123';
cp.execFile=(exe,args,opts,done)=>{
  assert.ok(opts.windowsHide);
  assert.equal(opts.env.OPENAI_API_KEY,undefined);
  if(args[0]==='login'){
    assert.deepEqual(args,['login','status']);
    return done(null,'',fs.existsSync(at('block'))?'not verified':'Logged in using ChatGPT\n');
  }
  if(args[0]==='conversations'){
    assert.deepEqual(args,['conversations','clean','--yes',session]);
    return done(null);
  }
  const codex=args[0]==='exec',claude=args.includes('--print');
  const target=codex?'codex':claude?'claude':'agy';
  let hold;
  const child={stdin:new EventEmitter(),kill(){clearTimeout(hold);child.signalCode='SIGTERM';done(Error('stopped'),'','');}};
  child.stdin.end=input=>{
    const arg=k=>args[args.indexOf(k)+1];
    assert.equal(arg('--model'),'fixture');
    if(codex){
      assert.ok(args.includes('--ephemeral')&&args.includes('--ignore-user-config')&&args.includes('--ignore-rules'));
      assert.equal(arg('--sandbox'),'read-only');
      for(const x of ['approval_policy="never"','forced_login_method="chatgpt"','model_reasoning_effort="low"','shell_tool','unified_exec','apps','hooks','multi_agent'])assert.ok(args.includes(x));
      assert.equal(args.at(-1),'-');
      assert.deepEqual(fs.readFileSync(arg('--image')),fs.readFileSync(path.join(__dirname,'fixtures','a.png')));
      assert.match(input,/private-question/);
    }else if(claude){
      assert.ok(args.includes('--no-session-persistence')&&args.includes('--strict-mcp-config'));
      assert.equal(arg('--tools'),'');
      assert.match(input,/private-codex-answer/);
      assert.ok(!input.includes('private-question')&&!input.includes('asset0.png'));
    }else{
      assert.equal(arg('--mode'),'plan');
      const cfg=JSON.parse(fs.readFileSync(arg('--settings')));
      assert.equal(cfg.useG1Credits,false);
      assert.equal(cfg.toolPermission,'strict');
      assert.match(input,/private-claude-answer/);
      assert.ok(!input.includes('private-codex-answer'));
    }
    fs.appendFileSync(at('calls'),target+'\n');
    const answer='private-'+target+'-answer';
    const output=codex?[{type:'item.completed',item:{type:'agent_message',text:answer}},
      {type:'turn.completed',usage:{input_tokens:15}}]:
      claude?[{type:'result',result:answer,subtype:'success'}]:
      [{event:'init',conversation_id:session,init:{cwd:opts.cwd}},{event:'result',result:{status:'SUCCESS',response:answer}}];
    const finish=()=>done(null,output.map(e=>JSON.stringify(e)).join('\n'),'');
    if(input.includes('hold-forever')){hold=setTimeout(()=>done(Error('timeout'),'',''),10000);return;}
    if(!codex)return finish();
    // Do not complete until the actual CLI that sent this request has exited.
    let remaining=200;
    const timer=setInterval(()=>{
      if(fs.existsSync(at('release'))){clearInterval(timer);finish();}
      else if(--remaining===0){clearInterval(timer);done(Error('missing signal'),'','');}
    },40);
  };
  return child;
};
