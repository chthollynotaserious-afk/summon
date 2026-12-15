const {EventEmitter}=require('node:events');
const fs=require('node:fs');
process.env.SIGNALBOX_LOCAL_CONFIG=require('node:path').join(__dirname,'empty.json');
const assert=require('node:assert/strict');
const realExec=require('node:child_process').execFile;
require('node:child_process').execFile=(exe,args,opts,callback)=>{
  const arg=k=>args[args.indexOf(k)+1];
  assert.ok(args.includes('--model') && args.includes('--effort'));
  assert.equal(arg('--model'),'future/Model');
  assert.equal(arg('--effort'),'tiny');
  assert.equal(opts.env.ANTHROPIC_API_KEY,undefined);
  if(process.env.SUMMON_DUMMY_CHILD==='yes'){
    // A real, local process with no model or network. Exercise the exit callback.
    return realExec(process.execPath,['-e','process.stdin.resume();setTimeout(()=>process.exit(1),10000)'],opts,callback);
  }
  const child={stdin:new EventEmitter(),kill:()=>{child.signalCode='SIGTERM';callback(Error('stopped'));}};
  child.stdin.end=input=>{
    const c=args.includes('--print');
    const text=c?input:JSON.parse(input).message.content;
    assert.match(text,/@work/);
    const prior=args.includes('--resume')||args.includes('--conversation');
    if(!c)assert.equal(JSON.parse(fs.readFileSync(arg('--settings'))).useG1Credits,false);
    if(process.env.TRACE_TEST)fs.appendFileSync(process.env.TRACE_TEST,JSON.stringify({prior,cwd:opts.cwd})+'\n');
    if(text.endsWith('first') || text.endsWith('second')) {
      assert.match(text,/状态评本单/);
      assert.match(text,/handover/);
    }
    if(text.endsWith('hang'))return;
    if(text.endsWith('fail'))return callback(Error('exit'),'','unsupported');
    if(c&&args.includes('--input-format')){
      const parts=JSON.parse(input).message.content;
      assert.equal(parts.filter(p=>p.type==='image').length,2);
      assert.ok(parts.some(p=>p.text?.includes('approved note')));
      assert.equal(arg('--tools'),'');
      return callback(null,JSON.stringify({type:'result',subtype:'success',result:'two images'}));
    }
    const output=text.endsWith('blank')?'@work {}\n  ':'@work {"model":"other","effort":"UNKNOWN"}\n  reply\n';
    const id=c?arg(prior?'--resume':'--session-id'):'agy-1';
    if(prior)assert.equal(arg(c?'--resume':'--conversation'),id);
    callback(null,c?JSON.stringify({session_id:id,modelUsage:{actual:{}},result:output,subtype:'success'}):
      JSON.stringify({init:{conversationId:id}})+'\n'+JSON.stringify({event:'result',result:{response:output,status:'SUCCESS'}}));
  };
  return child;
};
