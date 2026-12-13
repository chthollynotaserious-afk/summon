const {EventEmitter}=require('node:events');
const fs=require('node:fs');
const assert=require('node:assert/strict');
require('node:child_process').execFile=(exe,args,opts,callback)=>{
  const arg=k=>args[args.indexOf(k)+1];
  assert.ok(args.includes('--model') && args.includes('--effort'));
  assert.equal(arg('--model'),'future/Model');
  assert.equal(arg('--effort'),'tiny');
  assert.equal(opts.env.ANTHROPIC_API_KEY,undefined);
  const child={stdin:new EventEmitter(),kill:()=>callback(Error('stopped'))};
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
    const output='@work {"model":"other","effort":"UNKNOWN"}\n  reply\n';
    const id=c?arg(prior?'--resume':'--session-id'):'agy-1';
    if(prior)assert.equal(arg(c?'--resume':'--conversation'),id);
    callback(null,c?JSON.stringify({session_id:id,modelUsage:{actual:{}},result:output,subtype:'success'}):
      JSON.stringify({init:{conversationId:id}})+'\n'+JSON.stringify({event:'result',result:{response:output,status:'SUCCESS'}}));
  };
  return child;
};
