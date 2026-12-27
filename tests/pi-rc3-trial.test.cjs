'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {inspect,template}=require('./fixtures/pi-lead-trial.cjs');
const {sample}=require('./fixtures/pi-lead-samples.cjs');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'pi-trial-test-'));
const dir=path.join(home,'blank');
const sha=x=>createHash('sha256').update(x).digest('hex');
const action=(...args)=>spawnSync(process.execPath,[path.resolve(__dirname,'../scripts/pi-lead.cjs'),...args],
  {encoding:'utf8',env:{...process.env,SUMMON_ROOM_HOME:path.join(home,'unused')},windowsHide:true,timeout:30000});
const exportTrial=action('export',dir);
assert.equal(exportTrial.status,0,exportTrial.stderr);
const rows=fs.readFileSync(path.join(dir,'cases.jsonl'),'utf8').trimEnd().split(/\r?\n/).map(JSON.parse);
const entry=id=>rows.find(r=>r.pin.id===id);
function report(id,fields){
  const output=JSON.stringify(fields);
  return {...template(entry(id)),kind:'provider',actualModel:'opencode-go/deepseek-v4.1-flash',calls:1,tokens:'UNKNOWN',
    elapsedMs:100,trace:sha(id+'-example'),output,outputSha256:sha(output),
    ...(fields.artifact?{product:sha(fields.artifact),runLog:sha('example-run')}:{} )};
}
const line=rows=>rows.map(r=>JSON.stringify(r)).join('\n');
test('offline export renders actual selected Pi packets without answer keys, author history or live clients',()=>{
  assert.equal(rows.length,24);assert.equal(rows.filter(x=>x.local).length,1);
  assert.ok(rows.every(r=>!r.input.includes('decision=')&&!r.input.includes('choice=')&&!r.input.includes('artifact')));
  assert.equal(entry('P1').input,'@ds 原样回传 ok，不要转问。');
  for(const [a,b] of [['A1','A2'],['D1','D2'],['M1','M2']]){
    assert.equal(entry(a).pin.goal,entry(b).pin.goal);assert.notEqual(entry(a).pin.material,entry(b).pin.material);
  }
  assert.equal(action('export',dir).status,1,'never overwrite evidence');
  const p=action('import',path.join(dir,'observations.jsonl'));
  assert.equal(p.status,2);
  const v=JSON.parse(p.stdout);assert.equal(v.release,'BLOCKED');assert.equal(v.externalCalls,0);
  assert.equal(v.missing.length,24);assert.equal(fs.existsSync(path.join(home,'unused')),false);
});
test('intake rejects fixture replies, mismatched inputs, different providers and reused traces',()=>{
  const sx=sample('currency').fields,good=report('W2',{...sx,limit:'one case'});
  const wrong={...good,trace:sha('other')};
  for(const patch of [{calls:2},{trace:null},{kind:'fixture'},{actualModel:'another'},{source:sha('other')},
    {goal:sha('wrong')},{request:sha('wrong')},{material:sha('wrong')},{outputSha256:sha('wrong')},{decisionPassed:true},
    {kind:null},{tokens:-1},{product:'unchecked'}])
    assert.throws(()=>inspect(rows,line([{...good,...patch}])));
  assert.throws(()=>inspect(rows,line([report('W2',sx)])));
  for(const output of [JSON.stringify(sx,null,2),'@work {}\n'+JSON.stringify(Object.fromEntries(Object.entries(sx).reverse()))])
    assert.throws(()=>inspect(rows,line([{...good,output,outputSha256:sha(output)}])),/controlled replay/);
  assert.throws(()=>inspect(rows,line([good,wrong])));
  const b=report('W1',{...sample('grapheme').fields,limit:'single'});
  assert.throws(()=>inspect(rows,line([good,{...b,trace:good.trace}])));
  assert.throws(()=>inspect(rows,'{"id":"W2","id":"W1"}'));
});
test('a structural match is not release evidence and a reversed counterfactual is flagged',()=>{
  const good=report('W2',{...sample('currency').fields,limit:'single'});
  const other=report('M2',{...sample('feature-on').fields,limit:'single'});
  const p=inspect(rows,line([good,other]));
  assert.deepEqual(p.matched,['W2']);assert.deepEqual(p.needsReview,['M2']);
  assert.equal(p.release,'BLOCKED');assert.equal(p.missing.length,22);
  const v=inspect(rows,line([{...good,runLog:null}]));
  assert.deepEqual(v.needsReview,['W2']);assert.equal(v.release,'BLOCKED');
  assert.ok(!JSON.stringify(v).includes(good.output));
});
test('all 24 exported inputs reach their intended handlers and all 14 eligible artifacts pass real verification',async t=>{
  process.env.SUMMON_ROOM_HOME=path.join(home,'offline-probe');
  const {controller}=require('../src/pi/control.cjs'),{ask,command}=require('../src/pi/commands.cjs');
  const route={id:'only',target:'ds',model:'opencode-go/deepseek-v4.1-flash',effort:'default',
    tools:['text'],authorized:true,online:true,location:'local',billing:'subscription',pool:'go'};
  const file=path.resolve(__dirname,'fixtures/pi-lead-accept.cjs'),sha256=sha(fs.readFileSync(file));
  const checks=fs.readFileSync(path.join(dir,'checks.jsonl'),'utf8').trim().split(/\r?\n/).map(JSON.parse);
  assert.equal(checks.length,rows.length);
  const errors=[],verified=[],goals=[],scoped=[],direct=[],local=[];
  const yes=async()=>true;
  for(const x of require('./fixtures/pi-lead-matrix.json').cases){
    const row=entry(x.id),pin=row.pin;
    assert.deepEqual(checks.find(k=>k.id===x.id),{id:x.id,profile:x.scenario,suite:sha256});
    assert.equal(pin.goal,sha(x.input));
    if(x.mode!=='direct')assert.equal(pin.request,sha(row.input.slice(('/'+x.mode+' @ds ').length)));
    const config={project:'trial-'+x.id,routes:[route],suite:{file,sha256,profile:x.scenario}};
    const c=controller(config),r={config,c,submit:async q=>{
      const j=c.reserve({...q,viaPi:true});
      assert.equal(j.material,pin.material);assert.equal(j.target,'ds');
      if((j.lead?.goal??j.goal)===pin.request)goals.push(x.id);
      assert.ok(c.claim(j.id)&&c.permit(j.id));
      c.receive(j.id,{state:'returned',output:sample(x.scenario,true).output});
      return {id:j.id};
    }};
    const output=x.mode==='direct'?await ask(r,row.input):await command(r,'lead '+row.input.slice(1));
    if(row.local){
      assert.match(output,/^用量 default/);assert.equal(c.status().recent.length,0);local.push(x.id);continue;
    }
    const j=c.job(JSON.parse(output).id);
    if(x.mode==='direct'){assert.ok(!j.lead);direct.push(x.id);continue}
    assert.equal(j.lead.mode,x.mode);scoped.push(x.id);
    if(x.choice==='stop'){
      await assert.rejects(command(r,'verify '+j.id,yes));
      assert.ok(!c.job(j.id).staged);continue;
    }
    if(x.id==='W2'){
      // Identical product bytes, different actual trial input.
      config.suite.profile='plan';
      await assert.rejects(command(r,'verify '+j.id,yes),/tests failed/);
      config.suite.profile=x.scenario;
    }
    try{
      const v=JSON.parse(await command(r,'verify '+j.id,yes));
      assert.equal(v.profile,x.scenario);assert.equal(v.suite,sha256);assert.ok(v.passed);
      assert.equal(JSON.parse(await command(r,'review '+j.id,yes)).accepted,true);
      verified.push(x.id);
    }catch(e){errors.push([x.id,e.message])}
  }
  t.diagnostic(JSON.stringify({local,direct,scoped,verified,goals,errors,externalCalls:0}));
  assert.deepEqual(errors,[]);assert.equal(verified.length,14);
  assert.equal(goals.length,23);assert.equal(scoped.length,21);assert.equal(direct.length,2);assert.equal(local.length,1);
});
