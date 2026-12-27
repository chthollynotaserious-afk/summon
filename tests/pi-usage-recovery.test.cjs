'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {spawn} = require('node:child_process');
const home = process.env.SUMMON_ROOM_HOME = fs.mkdtempSync(path.join(os.tmpdir(),'pi-recovery-'));
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
const {tx} = require('../src/store.cjs');
const {query} = require('../src/pi/usage.cjs');
const opts = {project:'demo',scope:'task',task:'task',timezone:'UTC',now:3000};
const run = script => new Promise((resolve,reject)=>{
  const child = spawn(process.execPath,['-e',`
    const usage = require("./src/pi/usage.cjs");
    const {tx} = require("./src/store.cjs");
    const next = i => ({project:"demo",task:"task",target:"codex",model:"sample",phase:"execute",
      localId:"local-"+i,attempt:i+1,at:2000+i,tokens:{total_tokens:10}});
    ` + script],{cwd:path.join(__dirname,'..'),windowsHide:true,
    env:{...process.env,SUMMON_ROOM_HOME:home},stdio:['ignore','pipe','pipe']});
  let out='', err='';
  child.stdout.on('data',d=>out+=d);
  child.stderr.on('data',d=>err+=d);
  child.once('error',reject);
  child.once('close',code=>resolve({code,out,err}));
});

test('competing writers, duplicate import after restart, hard interruption inside tx and exact replay',async()=>{
  tx((_get,put)=>put('older:untouched',{state:'pending'}));
  const [a,b] = await Promise.all([
    run('for(let i=0;i<40;i++) usage.record(next(i));'),
    run('for(let i=20;i<60;i++) usage.record(next(i));')
  ]);
  assert.equal(a.code,0,a.err);
  assert.equal(b.code,0,b.err);
  assert.equal(query(opts).calls,60);
  assert.equal(query(opts).metrics.total.full,600);
  const crash = await run('tx((get,put)=>{usage.write(get,put,next(60));process.exit(71)})');
  assert.equal(crash.code,71,crash.err);
  assert.equal(query(opts).metrics.total.full,600);
  const resume = await run('for(let i=0;i<=60;i++) usage.record(next(i));');
  assert.equal(resume.code,0,resume.err);
  assert.equal(query(opts).metrics.total.full,610);
  const reopened = await run('console.log(JSON.stringify(usage.query('+JSON.stringify(opts)+')))');
  assert.equal(reopened.code,0,reopened.err);
  assert.deepEqual(JSON.parse(reopened.out),query(opts));
  assert.deepEqual(tx(get=>get('older:untouched'),true),{state:'pending'});
});
