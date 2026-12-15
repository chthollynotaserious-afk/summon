'use strict';
// Only used in isolated tests. Intercept the Updream process before the adapter
// loads, and also point the simulated user's home at an empty fixture directory.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.SUMMON_ROOM_HOME;
assert.match(path.basename(root),/^summon-approval-/);
assert.equal(process.env.USERPROFILE,root);
require('node:child_process').execFileSync=(exe,args,opts)=>{
  const arg=name=>args[args.indexOf(name)+1];
  assert.equal(require('node:path').resolve(exe).startsWith(root+path.sep),true);
  assert.ok(opts.windowsHide&&!opts.shell&&!opts.env.UPDREAM_API_KEY);
  assert.deepEqual(args.slice(0,4),['--base-url','https://www.updream.cn/api','--project','412']);
  const fake=data=>JSON.stringify({schema:'updream.cli/v1',ok:true,data});
  if(args[4]==='task'){
    if(['linked','unrelated','too-many'].includes(args[6])){
      const key=fs.readFileSync(path.join(root,'log'),'utf8').trim().split('\n').at(-1);
      return fake({task_id:args[6],idempotency_key:args[6]==='unrelated'?'different':key,
        task:{status:'completed',result_urls:Array(args[6]==='too-many'?2:1).fill('https://test.invalid/private-link')}});
    }
    assert.deepEqual(args.slice(4),['task','get','synth-9']);
    return fake({task_id:'synth-9',task:{status:'completed',result_urls:['https://test.invalid/private-link']}});
  }
  assert.deepEqual(args.slice(4,6),['generate','video']);
  assert.equal(arg('--model'),'fixture-video');
  assert.equal(arg('--node'),'99');
  assert.equal(arg('--prompt'),'private-synthetic');
  assert.ok(!args.includes('--new-node')&&!args.includes('--wait')&&!args.includes('--api-key'));
  assert.deepEqual(args.slice(-6),['--param','duration=5','--param','resolution=720p','--param','aspect_ratio=16:9']);
  const key=arg('--idempotency-key');
  assert.match(key,/^[a-f0-9-]{36}$/);
  fs.appendFileSync(path.join(root,'log'),key+'\n');
  if(fs.existsSync(path.join(root,'offline')))throw Error('simulated failure after dispatch');
  return fake({idempotency_key:key,task_id:'synth-9',node_id:99,status:'pending'});
};
