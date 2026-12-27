'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const cp=require('node:child_process'),{promisify}=require('node:util');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-rc3-receipts-'));
const {command,widget}=require('../src/pi/commands.cjs'),{runtime}=require('../src/pi/runtime.cjs');
const {tx}=require('../src/store.cjs'),u=require('../src/pi/usage.cjs');
const route=project=>({target:'agy',manual:true,model:'gemini-4-neon-low',effort:'low',id:'agy-'+project,
  location:'cloud',online:true,authorized:true,noExtraCost:true,billing:'subscription',tools:['text'],
  remote:{verified:true,project:'site',conversation:'session-'+project}});
const host=(project,off=false)=>runtime({project,routes:off?[]:[route(project)]});
const run=(r,line)=>command(r,line,async()=>true);
const open=async r=>JSON.parse(await run(r,'handoff agy synthetic'));
const receipt=(project,id,usage,response='original')=>JSON.stringify({project:'site',localId:id,
  conversation_id:'session-'+project,status:'SUCCESS',response,usage});
const record=(r,j,n,body)=>run(r,'agy-receipt '+receipt(r.config.project,j.id,n===undefined?undefined:{total_tokens:n},body));
const report=(r,opts={})=>u.query({project:r.config.project,scope:'project',details:true,...opts});
const confirm=(r,j,tokens,revision,extra={})=>run(r,'counts '+JSON.stringify({id:j.id,tokens,revision,...extra}));
const worker=`const {runtime}=require(process.argv[1]),{command}=require(process.argv[2]);
 const [project,line]=JSON.parse(process.argv[3]);const r=runtime({project,routes:[]});
 command(r,line,async()=>true).then(v=>console.log(v)).catch(e=>{console.log(e.message);process.exitCode=1})`;
const restart=async(project,line)=>(await promisify(cp.execFile)(process.execPath,['-e',worker,
  require.resolve('../src/pi/runtime.cjs'),require.resolve('../src/pi/commands.cjs'),JSON.stringify([project,line])],
  {timeout:30000,windowsHide:true})).stdout;
test('terminal AGY reversals remain one adopted receipt with a visible dispute across all views',async()=>{
  for(const [a,b] of [[12,80],[80,12],[0,12],[12,0]]){
    const project='replay-'+a+'-'+b,r=host(project),j=await open(r);
    await record(r,j,a);const initial=report(r);
    await record(r,j,a);assert.deepEqual(report(r).details,initial.details);
    await assert.rejects(record(r,j,b,'different'),/closed/);
    assert.equal(report(r).metrics.total.full,a);
    assert.match(await record(r,j,b),/用量待核/);
    const q=report(r);
    assert.equal(q.calls,0);assert.equal(q.pending,1);assert.equal(q.countDisputes,1);
    assert.equal(q.metrics.total.known,'UNKNOWN');assert.equal(q.coordination.percent,'UNKNOWN');
    assert.deepEqual(q.details[0].native.filter(x=>x.state==='returned').map(x=>x.tokens.total_tokens).sort((a,b)=>a-b),[a,b].sort((a,b)=>a-b));
    assert.ok(q.details[0].countDispute);assert.equal(r.c.status().recent[0].countDispute,true);
    assert.equal(r.c.status().pending.length,0);assert.equal(r.c.job(j.id).output,'original');
    for(const line of ['status','show '+j.id,'check '+j.id,'usage','usage session','usage today','usage task '+j.task,'usage overhead '+j.task]){
      assert.match(await run(r,line),/用量待核/,line);
    }
    assert.match(widget(r,54).join(' '),/用量待核/);
    await confirm(r,j,{input_tokens:2},1);
    assert.equal(report(r).pending,1,'a partial correction does not settle the disputed total');
    await confirm(r,j,{total_tokens:7,input_tokens:2},2);
    await record(r,j,b);
    const fixed=report(r);assert.equal(fixed.calls,1);assert.equal(fixed.pending,0);
    assert.equal(fixed.metrics.total.full,7);assert.doesNotMatch(await run(r,'status'),/用量待核/);
  }
});
test('paused, offline concurrent receipts and counts reconcile across processes without a new adoption',async()=>{
  const project='parallel',r=host(project),j=await open(r);
  r.c.pause(true);
  const send=n=>restart(project,'agy-receipt '+receipt(project,j.id,{total_tokens:n}));
  await Promise.all([12,12,80,80,12,80].map(send));
  assert.match(await restart(project,'status'),/用量待核/);
  const off=host(project,true),s=off.c.status(),q=report(off);
  assert.ok(s.paused);assert.equal(s.recent.length,1);assert.equal(s.pending.length,0);
  assert.equal(s.recent[0].attempt,1);assert.equal(q.countDisputes,1);
  assert.equal(q.details[0].native.filter(x=>x.state==='returned').length,2);
  assert.equal(off.c.job(j.id).output,'original');
  await Promise.all([confirm(off,j,{total_tokens:80},1),send(12)]);
  assert.equal(report(off).metrics.total.full,80);
  assert.equal(report(off).calls,1);assert.equal(off.c.status().paused,true);
  await assert.rejects(open(r),/paused/);
});
test('absence, explicit zero, complementary fields, dual endpoints and two identical replies keep their own IDs',async()=>{
  const project='twins',r=host(project),j=await open(r);
  await record(r,j);assert.equal(report(r).calls,1);assert.equal(report(r).metrics.total.known,'UNKNOWN');
  await record(r,j,0);await record(r,j);assert.equal(report(r).metrics.total.full,0);
  const other=await open(r);
  const local={project,task:other.task,localId:other.id,at:Date.now(),target:'agy',source:'pi'};
  for(const [i,n] of [5,11,17].entries())u.record({...local,state:'snapshot',sequence:i+1,tokens:{total:n}});
  assert.equal(report(r).inFlight,1);assert.equal(report(r).calls,1);
  await record(r,other,19);
  const native={account:'offline',callId:'remote-2'};
  await confirm(r,other,{input_tokens:15},0,native);
  await confirm(r,other,{totalTokenCount:19,output_tokens:4},0,native);
  u.record({...local,...native,source:'native',state:'returned',localId:'other-device',timeBasis:'receipt',tokens:{total:19}});
  u.record({...local,state:'snapshot',sequence:2,tokens:{total:11}});
  const result=report(r);assert.equal(result.calls,2);assert.equal(result.metrics.total.full,19);
  assert.equal(result.metrics.input.known,15);assert.equal(result.metrics.output.known,4);
  await confirm(r,other,{totalTokenCount:21},0,native);
  assert.equal(report(r).metrics.total.known,0);assert.equal(report(r).countDisputes,1);
});
test('a saved receipt whose meter write failed is replayed before its next conflicting observation',async()=>{
  const project='gap',r=host(project),j=await open(r);
  tx((g,p,d,db)=>{db.exec("CREATE TRIGGER meter_break BEFORE INSERT ON records WHEN NEW.k GLOB 'pi:usage:v1:*' BEGIN SELECT RAISE(ABORT,'offline'); END")});
  try{await record(r,j,12);assert.ok(r.c.job(j.id).meterGap)}finally{
    tx((g,p,d,db)=>{db.exec('DROP TRIGGER meter_break')});
  }
  await record(r,j,80);
  assert.equal(r.c.job(j.id).output,'original');assert.ok(!r.c.job(j.id).meterGap);
  assert.equal(report(r).pending,1);assert.equal(report(r).countDisputes,1);
  assert.equal(r.c.status().recent.length,1);
});
test('a partial count revision cannot reopen a settled total or erase an undisputed zero',async()=>{
  for(const [a,b,correction,input] of [[17,41,38,30],[41,17,38,30],[17,17,17,13],[0,0,0,0]]){
    const p='patch-'+a+'-'+b,r=host(p),j=await open(r);
    await record(r,j,a);await record(r,j,b);
    if(a!==b){
      assert.equal(report(r).countDisputes,1);
      await confirm(r,j,{totalTokenCount:correction},1,{model:'verified'});
      assert.equal(report(r).metrics.total.full,correction);
    }
    await confirm(r,j,{input_tokens:input},2);
    await record(r,j,b);
    const item=r.c.job(j.id);
    for(const scope of ['default','project','today','task','overhead','session']){
      const v=report(r,{scope,session:item.session,task:item.task});
      assert.equal(v.metrics.total.full,correction,scope);
      assert.equal(v.metrics.input.known,input);
      assert.equal(v.pending,0);assert.equal(v.countDisputes,0);assert.equal(v.calls,1);
      if(a!==b)assert.equal(v.details[0].model,'verified');
    }
    assert.equal(r.c.status().recent.length,1);
    assert.doesNotMatch(await restart(p,'show '+j.id),/用量待核/);
    assert.doesNotMatch(await restart(p,'usage'),/用量待核/);
  }
});
test('each disputed field requires its own explicit correction even across higher unrelated revisions',async()=>{
  const p='field-revision',r=host(p),j=await open(r);
  await record(r,j,17);await record(r,j,41);
  await confirm(r,j,{input_tokens:12},1);await confirm(r,j,{input:13},1);
  await confirm(r,j,{total_tokens:18},2);await confirm(r,j,{output_tokens:5},3);
  assert.equal(report(r).countDisputes,1);
  assert.match(await restart(p,'status'),/用量待核/);
  await confirm(r,j,{input_tokens:13},4);
  assert.equal(report(r).countDisputes,0);assert.equal(report(r).metrics.total.full,18);
  assert.equal(report(r).metrics.output.known,5);
  await confirm(r,j,{total_tokens:20},2);
  assert.equal(report(r).countDisputes,1,'late contradiction at the current total revision');
  await confirm(r,j,{total:18},5);
  assert.equal(report(r).metrics.total.full,18);
});
test('stream changes and event mode changes do not borrow fields from a previous meter',()=>{
  for(const [i,patch] of [{stream:'other'},{reset:true},{sequence:2,reset:true},{mode:'call'}].entries()){
    const project='stream-'+i,r=host(project);
    const event={project,task:'t',localId:'l',target:'codex',mode:'cumulative',stream:'s',
      sequence:1,at:Date.now()-1,tokens:{total:17}};
    u.record(event);u.record({...event,...patch,tokens:{input:13},revision:1});
    assert.equal(report(r).metrics.total.known,'UNKNOWN');
  }
});
