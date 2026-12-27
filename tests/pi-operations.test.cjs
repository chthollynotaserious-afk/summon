'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-operations-'));
const {controller}=require('../src/pi/control.cjs'),{runtime}=require('../src/pi/runtime.cjs');
const {configure}=require('../src/pi/config.cjs'),{command}=require('../src/pi/commands.cjs');
const usage=require('../src/pi/usage.cjs');
const {hash}=require('../src/store.cjs');
const routes=['codex','claude','agy'].map(target=>({id:'op-'+target,target,model:'test',effort:'low',
  location:'cloud',authorized:true,billing:'subscription',online:true,tools:['text']}));
const text='candidate data';
const yes=async()=>true;
test('reviewed isolated artifact can be saved without touching workspace or reviving a stale version',async()=>{
  const config={project:'artifact',routes};
  const r=runtime(config),{c}=r;
  const j=c.reserve({target:'codex',prompt:'return only text',task:'test',required:['smoke']});
  c.claim(j.id);c.permit(j.id);c.receive(j.id,{state:'returned',output:text});
  const data={id:j.id,version:1,digest:hash(text)};
  await assert.rejects(command(r,'stage '+JSON.stringify({...data,digest:hash('mismatch')}),yes));
  const artifact=JSON.parse(await command(r,'stage '+JSON.stringify(data),yes));
  assert.equal(artifact.sha256,hash(text));assert.equal(fs.readFileSync(artifact.file,'utf8'),text);
  assert.ok(artifact.file.startsWith(home+path.sep));
  fs.appendFileSync(artifact.file,'drift');
  assert.throws(()=>c.review(j.id,{...data,tests:{smoke:'pass'}}));
  c.revise('test',1);
  assert.equal(c.job(j.id).state,'stale');
  await assert.rejects(command(r,'stage '+JSON.stringify(data),yes));
});
test('same native session cannot silently move to a different project under an alias',()=>{
  const route={...routes[1],remote:{session:'session_abcdefghijklmnop'}};
  const c=controller({project:'red',routes:[route]});
  const a=c.reserve({target:'claude',prompt:'private scope'});
  c.claim(a.id);c.permit(a.id);c.receive(a.id,{state:'returned',output:'ok'});
  const b=controller({project:'blue',routes:[{...route,id:'alias'}]});
  assert.throws(()=>b.reserve({target:'claude',prompt:'other'}));
});
test('native original usage counters supplement the same logical job; export only a reviewed subset',async()=>{
  const r=runtime({project:'native',routes}),{c}=r;
  const j=c.reserve({target:'codex',task:'one',prompt:'private'});
  c.claim(j.id);c.permit(j.id);
  c.receive(j.id,{state:'waiting',remoteId:'task_abcdefgh'});
  c.reconcile(j.id,{state:'returned',output:'answer',remoteId:'task_abcdefgh',confirmed:true,evidence:'verified'});
  const row={id:j.id,model:'actual',tokens:{input_tokens:5,output_tokens:4,cached_input_tokens:1}};
  const query=()=>usage.query({project:'native',scope:'task',task:'one'});
  assert.equal(query().metrics.total.full,'UNKNOWN');
  await assert.rejects(command(r,'counts '+JSON.stringify({...row,prompt:'unwanted'}),yes));
  await assert.rejects(command(r,'counts '+JSON.stringify(row)));
  await command(r,'counts '+JSON.stringify(row),yes);
  await command(r,'counts '+JSON.stringify(row),yes);
  assert.equal(query().calls,1);assert.equal(query().metrics.total.full,9);
  assert.equal(query().models[0].model,'actual');
});
test('restart reads an original task once; pause never resubmits nor resolves other waiting jobs',async()=>{
  const r=runtime({project:'inspect',routes}),{c}=r;
  const j=c.reserve({target:'codex',task:'check',prompt:'test'});
  c.claim(j.id);c.permit(j.id);
  c.receive(j.id,{state:'waiting',remoteId:'task_abcdefgh'});
  c.pause(true);
  let calls=0;
  const reopened=runtime({project:'inspect',routes});
  const api=require('../src/pi/cloud.cjs'),old=api.inspect;
  api.inspect=async(route,id)=>{calls++;assert.equal(id,'task_abcdefgh');return {state:'waiting',remoteId:id,observed:'READY'}};
  try{await reopened.recover();assert.equal(calls,1);assert.equal(c.job(j.id).observed,'READY');
    assert.equal(c.status().paused,true);assert.equal(c.status().pending.length,1)}finally{api.inspect=old}
  c.reconcile(j.id,{confirmed:true,evidence:'observer',state:'returned',remoteId:'task_abcdefgh',output:'done'});
});

test('native measured window is reset by compression and new session, not carried across focus',async()=>{
  const r=runtime({project:'context',routes}),c=r.c;
  c.focus('codex');
  const j=c.reserve({task:'scope',prompt:'hello'});c.claim(j.id);c.permit(j.id);
  c.receive(j.id,{state:'returned',output:'yes'});
  const q={id:j.id,model:'test',tokens:{input_tokens:500,cached_input_tokens:400,output_tokens:30},
    context:{used:100,capacity:1000}};
  await command(r,'counts '+JSON.stringify(q),yes);
  const read=()=>usage.footer({...c.preferences(),project:'context',target:'codex'});
  assert.equal(read().context,'10%');assert.equal(read().input,500);
  await command(r,'compact');assert.equal(read().context,'UNKNOWN');assert.equal(read().input,500);
  await command(r,'session new',yes);
  assert.equal(read().input,'UNKNOWN');
  assert.equal(usage.query({project:'context',scope:'project'}).metrics.input.known,500);
});
