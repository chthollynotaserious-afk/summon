'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const fs=require('node:fs');
const cp=require('node:child_process');
const backend=require('../src/offline-linux.cjs');
const files=[Buffer.from('synthetic')];

test('Linux real validator handles separate snapshots, CRLF, empty files and fixed failure rules',async t=>{
  const initial=await backend.execute({files});
  if(initial.state==='unavailable'){
    assert.equal(initial.evidence.kind,'declared');
    assert.ok(initial.reason);
    return t.skip(initial.reason);
  }
  assert.equal(initial.state,'passed');
  assert.equal(initial.evidence.kind,'real');
  assert.equal(initial.evidence.launcherLimits['Max cpu time'],backend.policy.cpuSeconds);
  assert.equal(initial.evidence.launcherLimits['Max address space'],backend.policy.addressSpaceBytes);
  assert.equal(initial.evidence.launcherLimits['Max file size'],backend.policy.tmpfsBytes);
  assert.equal(initial.evidence.exitCode,0);
  for(const [text,expected] of [['line\r\n','passed'],['','failed'],['end \r\n','failed'],
    ['end\t','failed'],['<<<<<<< draft','failed'],['=======','failed'],['>>>>>>> next','failed']]){
    const result=await backend.execute({files:[...files,Buffer.from(text),...files]});
    assert.equal(result.state,expected);
    assert.equal(result.evidence.exitCode,expected==='passed'?0:2);
    assert.ok(!JSON.stringify(result).includes('synthetic'));
  }
  const limit=await backend.execute({files:Array.from({length:24},()=>Buffer.alloc(21000,65))});
  assert.equal(limit.state,'passed');

  for(const allowed of [()=>false,()=>{throw Error('ledger unavailable');}]){
    const blocked=await backend.execute({files,allowed});
    assert.equal(blocked.state,'stopped');
    assert.equal(blocked.reason,'authorization_lost');
    assert.equal(blocked.evidence.outputBytes,0);
    assert.equal(blocked.evidence.exitCode,undefined);
    assert.ok(blocked.evidence.namespaces);
  }

  const controller=new AbortController();
  const pending=backend.execute({files,signal:controller.signal});
  controller.abort();
  assert.equal((await pending).state,'stopped');
});

test('preflight refuses missing tools and invalid snapshots without a child',{skip:!backend.probe().available},async t=>{
  for(const invalid of [[],Array(25).fill(files[0]),[Buffer.alloc(64001)],Array(9).fill(Buffer.alloc(64000))]){
    const result=await backend.execute({files:invalid});
    assert.equal(result.local,'not_started');
    assert.equal(result.reason,'invalid_snapshot');
  }
  const stat=fs.statSync;
  t.mock.method(fs,'statSync',(file,...args)=>{
    if(file==='/usr/bin/bwrap')throw Error('missing');
    return stat(file,...args);
  });
  const result=await backend.execute({files});
  assert.equal(result.reason,'bubblewrap_missing');
  assert.equal(result.local,'not_started');
});

// A simulated launcher with no PID, no OS process or actual time delay.
test('simulated launcher withholds data without evidence and caps output, time and status',{skip:!backend.probe().available},async t=>{
  let child;
  t.mock.method(cp,'spawn',()=>{
    child=new EventEmitter();
    child.unref=()=>{};
    child.stdio=[null,...Array.from({length:4},()=>new PassThrough())];
    child.stdout=child.stdio[1];
    child.stderr=child.stdio[2];
    return child;
  });
  t.mock.timers.enable({apis:['setTimeout']});
  const cases=[
    ['unavailable',()=>child.stdio[3].write('{"child-pid":1}\n')],
    ['unknown',()=>child.stdio[3].write('x'.repeat(4097))],
    ['unknown',()=>child.stdout.write('passed\n')],
    ['output_limit',()=>{child.stdout.write('x'.repeat(4096));child.stderr.write('y');}],
    ['timeout',()=>t.mock.timers.tick(backend.policy.wallMs)],
    ['start_failed',()=>child.emit('error',Error('synthetic'))]
  ];
  for(const [expected,simulate] of cases){
    const result=backend.execute({files});
    simulate();
    assert.equal(child.stdio[4].readableLength,0);
    child.emit('close',0,null);
    const receipt=await result;
    assert.equal(receipt.state,expected);
    assert.notEqual(receipt.evidence.kind,'real');
    assert.ok(JSON.stringify(receipt).length<512);
  }
  const controller=new AbortController();
  const pending=backend.execute({files,signal:controller.signal});
  controller.abort();
  t.mock.timers.tick(1000);
  assert.equal((await pending).state,'unknown');
  child.emit('close',0,null);

  t.mock.method(cp,'spawn',()=>new EventEmitter());
  const missing=backend.execute({files});
  const failed=cp.spawn.mock.calls.at(-1).result;
  failed.emit('error',Error('no pipes'));
  failed.emit('close',-2,null);
  assert.equal((await missing).state,'start_failed');
});
