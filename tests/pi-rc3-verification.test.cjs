'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const test=require('node:test'),assert=require('node:assert/strict');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pi-rc3-verify-'));
const home=process.env.SUMMON_ROOM_HOME=path.join(tmp,'ledger');
const file=process.env.SUMMON_PI_CONFIG=path.join(tmp,'config.json');
const {hash}=require('../src/store.cjs');
const {configure}=require('../src/pi/config.cjs');
const {runtime}=require('../src/pi/runtime.cjs'),{command}=require('../src/pi/commands.cjs');
const {sample}=require('./fixtures/pi-lead-samples.cjs');
const project='run-checks';
fs.writeFileSync(file,JSON.stringify({project,routes:[]}));
const config={project,routes:[{id:'one',target:'codex',effort:'low',model:'dummy',location:'cloud',
  tools:['text'],authorized:true,online:true,billing:'subscription'}]};
const r=runtime(config),c=r.c,yes=async()=>true;
const fixture=sample('currency');
const script=path.resolve(__dirname,'../scripts/pi-verify.cjs');
const setup="const fs=require('node:fs'),test=require('node:test'),assert=require('node:assert/strict');\n";
const read="const raw=fs.readFileSync(process.env.SUMMON_TEST_PRODUCT);const h=require('node:crypto').createHash('sha256').update(raw).digest('hex');";
const body=read+"assert.equal(h,process.env.SUMMON_TEST_SHA256);assert.equal(JSON.parse(raw).currency,'GBP');t.diagnostic('summon-product '+h);";
const good="test('run',t=>{"+body+"});";
let count=0;
function suite(source){
  const file=path.join(tmp,'run-'+(++count)+'.cjs');
  fs.writeFileSync(file,setup+source);
  return {file,sha256:hash(fs.readFileSync(file))};
}
function verify(id,{file,sha256}){
  const p=spawnSync(process.execPath,[script,id,file,sha256],{encoding:'utf8',timeout:15000,windowsHide:true});
  assert.ok(!p.error,p.error?.message);
  assert.ok(!p.stderr.includes(tmp));
  if(p.status===0)return JSON.parse(p.stdout);
  return {error:p.stderr.trim()};
}
function job(required=[]){
  const q=c.reserve({prompt:'give currency configuration',target:'codex',lead:'work',required});
  assert.ok(c.claim(q.id)&&c.permit(q.id));
  const j=c.receive(q.id,{state:'returned',output:fixture.output});
  const staged=c.stage(j.id,j);
  return {...j,file:staged.file};
}
test('an empty named test, a different product, omissions, skipped tests and failures cannot prove a run',()=>{
  const j=job();
  for(const invalid of ["test('run',()=>{});","test('run',t=>t.diagnostic('summon-product '+'0'.repeat(64)));",
    "test('unit',t=>{"+body+"});",good+"test.skip('never',()=>{});",good+"test.todo('later');",
    good+"test('no',()=>assert.fail());"]){
    const v=verify(j.id,suite(invalid));
    assert.ok(v.error,invalid);
    assert.equal(c.job(j.id).verification.state,'failed');
    assert.throws(()=>c.review(j.id,{...j,tests:{run:'pass'}}));
  }
});
test('only the declared checks and real product can be accepted, and only once',()=>{
  const j=job(['format']);
  assert.ok(verify(j.id,suite(good)).error);
  const s=suite(good+"test('format',()=>{"+read+"assert.equal(JSON.parse(raw).style,'currency')});");
  const proof=verify(j.id,s);
  assert.equal(proof.state,'verified');assert.equal(proof.passed,2);
  assert.deepEqual(proof.review.tests,{run:'pass',format:'pass'});
  assert.equal(proof.product,hash(fs.readFileSync(j.file)));
  for(const tests of [{format:'pass'},{format:'pass',run:'fail'},{format:'fail',run:'pass'},{format:'pass',run:'pass',extra:'fail'}])
    assert.throws(()=>c.review(j.id,{...proof.review,tests}));
  assert.throws(()=>c.review(j.id,{...proof.review,version:2}));
  assert.throws(()=>c.review(j.id,{...proof.review,proof:hash('other')}));
  const a=c.review(j.id,proof.review);
  assert.equal(a.accepted,true);assert.deepEqual(a.tests,proof.review.tests);
  assert.ok(verify(j.id,s).error);assert.throws(()=>c.review(j.id,proof.review));
});
test('suite and product drift, failure after success, pause, and superseded checks invalidate approval',()=>{
  const j=job(),s=suite(good);
  assert.ok(verify(j.id,{...s,sha256:hash('wrong')}).error);
  assert.ok(verify(j.id,{file:j.file,sha256:hash(fs.readFileSync(j.file))}).error);
  const inLedger=path.join(home,'run.cjs');fs.copyFileSync(s.file,inLedger);
  assert.ok(verify(j.id,{...s,file:inLedger}).error);
  const a=verify(j.id,s);assert.equal(a.state,'verified');
  assert.ok(verify(j.id,suite("test('run',()=>assert.fail())")).error);
  assert.throws(()=>c.review(j.id,a.review));
  const v1=c.verification(j.id),v2=c.verification(j.id);
  assert.notEqual(v1.nonce,v2.nonce);
  assert.throws(()=>c.verification(j.id,{nonce:v1.nonce,failed:true}));
  assert.equal(c.job(j.id).verification.nonce,v2.nonce);
  c.pause(true);assert.ok(verify(j.id,s).error);c.pause(false);
  const b=verify(j.id,s);assert.equal(b.state,'verified');
  fs.appendFileSync(j.file,' ');
  assert.throws(()=>c.review(j.id,b.review));assert.ok(verify(j.id,s).error);
});
test('a literal legacy Pi job can still deliver after an actual matching test',async()=>{
  const j=c.reserve({viaPi:true,target:'codex',prompt:'format sterling'});
  assert.equal(j.prompt,'format sterling');
  assert.ok(c.claim(j.id)&&c.permit(j.id));
  const raw=c.receive(j.id,{state:'returned',output:fixture.fields.artifact});
  assert.throws(()=>c.review(j.id,{...raw,tests:{run:'pass'}}));
  assert.equal(c.stage(j.id,raw).sha256,hash(fixture.fields.artifact));
  const p=verify(j.id,suite(good));
  assert.equal(p.state,'verified');
  assert.ok(JSON.parse(await command(r,'review '+JSON.stringify(p.review),yes)).accepted);
});

test('in-Pi verification uses only the reviewed launcher preset and explicit local consent',async()=>{
  const j=job(),s=suite(good),cmd='verify '+j.id;
  const raw={project,suite:s,routes:[]},empty=runtime(configure(raw,{}));
  await assert.rejects(command(empty,cmd,yes));
  const env={SUMMON_PI_SUITE:s.file,SUMMON_PI_SUITE_SHA256:s.sha256};
  const host=runtime(configure(raw,env));
  await assert.rejects(command(host,cmd,async()=>false));
  await assert.rejects(command(host,cmd+' '+s.file,yes));
  assert.equal(c.job(j.id).verification,undefined);
  let prompt;
  const proof=JSON.parse(await command(host,cmd,async m=>{prompt=m;return true}));
  assert.ok(prompt.includes(s.sha256)&&prompt.includes(j.id));
  assert.equal(proof.state,'verified');
  assert.equal(JSON.parse(await command(host,'review '+JSON.stringify(proof.review),yes)).accepted,true);
  assert.equal(c.status().pending.length,0);
});
test('the Pi operator can verify and accept by number without copying a digest or using a second window',async()=>{
  const q=c.reserve({prompt:'format a price',target:'codex',lead:'work'});
  assert.ok(c.claim(q.id)&&c.permit(q.id));
  const j=c.receive(q.id,{state:'returned',output:fixture.output});
  const s=suite(good);
  const host=runtime(configure({project,routes:[]},{SUMMON_PI_SUITE:s.file,SUMMON_PI_SUITE_SHA256:s.sha256}));
  await assert.rejects(command(host,'review '+j.number,yes));
  await assert.rejects(command(host,'verify '+j.number,async()=>false));
  assert.ok(!c.job(j.id).staged);
  const prompts=[],ok=async m=>{prompts.push(m);return true};
  const v=JSON.parse(await command(host,'verify '+j.number,ok));
  assert.ok(c.job(j.id).staged);assert.equal(v.state,'verified');assert.ok(!c.job(j.id).accepted);
  const a=JSON.parse(await command(host,'review '+j.number,ok));
  assert.ok(a.accepted);assert.equal(a.proof,v.review.proof);
  assert.equal(prompts.length,2);
  assert.ok(prompts.every(p=>p.includes(j.id)&&p.includes(j.digest)&&p.includes(s.sha256)));
  assert.ok(prompts.at(-1).includes(v.product));
});
test('legacy internal check results keep their exact version and required-test diagnostics',()=>{
  const q=c.reserve({target:'codex',prompt:'legacy',required:['unit']});
  assert.ok(c.claim(q.id)&&c.permit(q.id));
  const j=c.receive(q.id,{state:'returned',output:'receipt'});
  const confirm=(version,unit)=>c.review(j.id,{digest:j.digest,version,tests:{unit}});
  assert.throws(()=>confirm(2,'pass'),{message:'version mismatch'});
  assert.throws(()=>confirm(1,'skip'),{message:'required test missing'});
  assert.ok(confirm(1,'pass').accepted);
});
const pin=(s,profile='v21')=>({SUMMON_PI_SUITE:s.file,SUMMON_PI_SUITE_SHA256:s.sha256,
  SUMMON_PI_SUITE_PROFILE:profile});
function hostFor(env){return runtime(configure({project,routes:[]},env))}
function afterRestart(id,env){
  const cli=`const {readConfig}=require(process.argv[1]),{runtime}=require(process.argv[2]),{command}=require(process.argv[3]);
    command(runtime(readConfig()),'review '+process.argv[4],async()=>true).then(console.log)
      .catch(e=>{console.error(e.message);process.exitCode=1})`;
  const p=spawnSync(process.execPath,['-e',cli,require.resolve('../src/pi/config.cjs'),
    require.resolve('../src/pi/runtime.cjs'),require.resolve('../src/pi/commands.cjs'),id],
    {env:{...process.env,SUMMON_PI_SUITE:'',SUMMON_PI_SUITE_SHA256:'',SUMMON_PI_SUITE_PROFILE:'',...env},
      encoding:'utf8',timeout:15000,windowsHide:true});
  assert.ok(!p.error);return p;
}
const profiled="test('run',t=>{assert.equal(process.env.SUMMON_TEST_PROFILE,'v21');"+body+"});";
test('a changed verification profile, suite, or removal cannot authorize yesterday’s proof after restart',async()=>{
  const s=suite(profiled),other=suite("test('run',()=>assert.fail());");
  for(const change of [pin(s,'v22'),pin(other),{}]){
    const j=job(),r=hostFor(pin(s));
    const proof=JSON.parse(await command(r,'verify '+j.id,yes));
    const p=afterRestart(j.id,change);
    assert.equal(p.status,1,p.stdout);assert.match(p.stderr,/verification preset changed/);
    assert.ok(!c.job(j.id).accepted);
    assert.throws(()=>hostFor(change).c.review(j.id,proof.review),/verification preset changed/);
    const restored=afterRestart(j.id,pin(s));
    assert.equal(restored.status,0,restored.stderr);assert.ok(JSON.parse(restored.stdout).accepted);
  }
});
test('recheck the reviewed test bytes and profile before and after confirmation, without running them',async()=>{
  const j=job(),s=suite(profiled),r=hostFor(pin(s)),review='review '+j.id;
  const proof=JSON.parse(await command(r,'verify '+j.id,yes));
  assert.equal(proof.profile,'v21');assert.equal(c.job(j.id).verification.profile,'v21');
  for(const marker of [s.sha256,'v21'])assert.ok((await command(r,'show '+j.id,yes)).includes(marker));
  let calls=0;
  await assert.rejects(command(r,review,async msg=>{
    ++calls;assert.ok(msg.includes('v21')&&msg.includes(s.sha256));
    r.config.suite.profile='v22';return true;
  }),/verification preset changed/);
  await assert.rejects(command(r,review,async()=>{++calls;return true}),/verification preset changed/);
  assert.equal(calls,1);r.config.suite.profile='v21';
  await assert.rejects(command(r,review,async()=>{fs.appendFileSync(s.file,'\n');return true}),/matching digest/);
  assert.ok(!c.job(j.id).accepted);
  fs.writeFileSync(s.file,setup+profiled);
  assert.ok(JSON.parse(await command(r,review,yes)).accepted);
});
test('standalone CLI cannot substitute a different approved profile when a preset is active',async()=>{
  const j=job(),s=suite(good),env=pin(s);
  const p=spawnSync(process.execPath,[script,j.id,s.file,s.sha256,'v22'],
    {env:{...process.env,...env},encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(p.status,1);assert.match(p.stderr,/verification preset changed/);
  assert.ok(!c.job(j.id).verification);
  const explicit=verify(j.id,s);assert.equal(explicit.state,'verified');
  assert.throws(()=>hostFor(env).c.review(j.id,explicit.review),/verification preset changed/);
  assert.ok(c.review(j.id,explicit.review).accepted);
});
test('a verifier change during the first confirmation cannot silently run the new profile',async()=>{
  const j=job(),s=suite(good),r=hostFor(pin(s));
  await assert.rejects(command(r,'verify '+j.id,async msg=>{
    assert.ok(msg.includes('v21'));
    r.config.suite.profile='v22';return true;
  }),/verification preset changed/);
  assert.equal(c.job(j.id).verification,undefined);
});
function oldJob(prompt,{staged=false,phase='execute'}={}){
  const j=c.reserve({prompt,phase,target:'codex'});
  assert.ok(c.claim(j.id)&&c.permit(j.id));
  const finished=c.receive(j.id,{state:'returned',output:fixture.fields.artifact});
  if(staged)c.stage(j.id,finished);
  const {tx}=require('../src/store.cjs');
  tx((get,put)=>{
    const key='pi:job:'+hash(JSON.stringify([j.id])),row=get(key);
    delete row.discussion;delete row.goal;put(key,row);
  });
  return c.job(j.id);
}
test('legacy execute without scope cannot turn an old discussion into an approved work item',async()=>{
  const prompt='只讨论可行性，未经我确认不要实际改文件。',j=oldJob(prompt);
  const s=suite(good),r=hostFor(pin(s));
  assert.equal(j.discussion,undefined);
  assert.match(await command(r,'show '+j.id,yes),/旧单.*原话/);
  assert.throws(()=>c.stage(j.id,j),/original request/);
  assert.throws(()=>c.stage(j.id,{...j,prompt:'请交付'}),/original request/);
  assert.throws(()=>c.stage(j.id,{...j,prompt}),/discussion/);
  await assert.rejects(command(r,'verify '+j.id,yes),/original request/);
  await assert.rejects(command(r,'verify '+j.id+' '+prompt,yes),/discussion/);
  assert.throws(()=>c.review(j.id,{...j,tests:{}}));
  assert.ok(!c.job(j.id).staged&&!c.job(j.id).accepted);
  const talk=oldJob('交付本地配置',{phase:'discuss'});
  assert.throws(()=>c.stage(talk.id,{...talk,prompt:'交付本地配置'}),/discussion/);
});
test('an actual old product can be rechecked in Pi with the matching original, without a new turn or stored prompt',async()=>{
  const s=suite(good),r=hostFor(pin(s)),prompt='交付一份离线货币配置。';
  for(const staged of [false,true]){
    const j=oldJob(prompt,{staged}),n=c.status().recent.length;
    if(staged)assert.throws(()=>c.verification(j.id));
    const cmd='verify '+j.id+' --work '+prompt;
    await assert.rejects(command(r,cmd,async()=>false));
    assert.equal(c.job(j.id).discussion,undefined);
    await assert.rejects(command(r,cmd+' Extra',yes),/original request/);
    const proof=JSON.parse(await command(r,cmd,yes));
    assert.ok(proof.review);const item=c.job(j.id);
    assert.equal(item.discussion,false);assert.equal(item.goal,hash(prompt));
    assert.ok(!JSON.stringify(item).includes(prompt));assert.equal(c.status().recent.length,n);
    assert.equal(afterRestart(j.id,pin(s)).status,0);
  }
});
test('a runnable artifact cannot stand in for the pinned method and upstream check',async()=>{
  const goal='交付配置，必须沿用指定组件。';
  const inspect="test('run',t=>{"+body+
    "assert.equal(process.env.SUMMON_TEST_GOAL,'"+hash(goal)+"');"+
    "assert.equal(process.env.SUMMON_TEST_CHOICE,'configure');"+
    "assert.equal(process.env.SUMMON_TEST_SOURCES_SHA256,'"+hash(JSON.stringify(['approved@2']))+"');"+
    "assert.match(process.env.SUMMON_TEST_MATERIAL,/^[a-f0-9]{64}$/);});";
  const r=hostFor(pin(suite(inspect)));
  for(const [choice,sources,ok,prompt=goal] of [['use',['silver@3'],false],['build',['approved@2'],false],
    ['configure',['silver@3'],false],['configure',['approved@2'],false,goal+'还需通过附加验收。'],
    ['configure',['approved@2'],true]]){
    const q=c.reserve({prompt,lead:'work'});assert.ok(c.claim(q.id)&&c.permit(q.id));
    const output=JSON.stringify({...fixture.fields,choice,sources,gap:'claim only'});
    const j=c.receive(q.id,{state:'returned',output});
    const trial=command(r,'verify '+j.id,yes);
    if(!ok){
      await assert.rejects(trial,/tests failed/);await assert.rejects(command(r,'review '+j.id,yes));
      assert.ok(!c.job(j.id).accepted);
    }else{
      await trial;
      const asks=[];
      const result=await command(r,'review '+j.id,async msg=>{asks.push(msg);return true});
      assert.ok(JSON.parse(result).accepted);assert.equal(asks.length,1);
      assert.match(asks[0],/覆盖目标、方法和版本/);
    }
  }
});
test('only an explicit review requirement adds an independent check to the existing product suite',async()=>{
  for(const [prompt,required] of [['交付伦敦日期配置，必须由 AGY 独立检查后验收。',true],
    ['交付伦敦日期配置。请由另一位同事复查后再验收。',true],['交付伦敦日期配置。之前讨论过独立复核，但这一次免去复核。',false],
    ['请独立复核后交付配置。',true],['交付配置，指定由 AGY 独立复核。',true],
    ['Deliver the configuration after independent review.',true],['交付配置，不需要独立复核。',false],
    ['交付前请务必进行一次独立的复核。',true],['请单独交给 AGY 复核后再交付可运行的 TSV 配置。',true],
    ['交付之前由同事单独审核。',true],['不需要独立的复核，交付配置。',false],
    ['无需单独交给 AGY 验收，交付配置。',false],['不要独立审查。请交付配置。',false],
    ['独立完成配置并交付。',false],['交付“独立复核”按钮配置。',false]]){
    const q=c.reserve({prompt,lead:'work',limits:required?{independent:true}:undefined});assert.ok(c.claim(q.id)&&c.permit(q.id));
    const j=c.receive(q.id,{state:'returned',output:fixture.output});
    const r=hostFor(pin(suite(good))),n=c.status().recent.length;
    const first=command(r,'verify '+j.id,yes);
    if(required){
      await assert.rejects(first,/required suite test missing/);
      assert.match(await command(r,'show '+j.id,yes),/独立复核/);
      await assert.rejects(command(r,'review '+j.id,yes));
      const empty=hostFor(pin(suite(good+"test('independent',()=>{});")));
      await assert.rejects(command(empty,'verify '+j.id,yes),/independent evidence/);
      const product=hash(fixture.fields.artifact);
      const reviewer=prompt.includes('AGY')?'agy':'';
      const record=JSON.stringify({kind:'synthetic comparison',sample:'£12,345.50',product,reviewer});
      const evidence=hash(record);
      const fixed=suite(good+"test('independent',t=>{const row="+record+";"+
        "assert.equal(row.product,process.env.SUMMON_TEST_SHA256);assert.equal(row.sample,'£12,345.50');"+
        "t.diagnostic('summon-independent '+row.product+' "+evidence+"'+(row.reviewer?' '+row.reviewer:''))});");
      const corrected=hostFor(pin(fixed));
      const pass=JSON.parse(await command(corrected,'verify '+j.id,yes));
      assert.equal(pass.review.tests.independent,'pass');
      assert.equal(c.job(j.id).verification.independent,evidence);
      assert.ok(JSON.parse(await command(corrected,'review '+j.id,async msg=>msg.includes(evidence))).accepted);
    }else assert.equal(JSON.parse(await first).passed,1);
    assert.equal(c.status().recent.length,n,'no extra dispatch');
  }
});
test('loaded suite inputs survive an identical move and reject source or JSON drift on review and restart',async()=>{
  const dir=fs.mkdtempSync(path.join(tmp,'proof-inputs-'));
  const script=setup+"const value=require('./helper.cjs');test('run',t=>{assert.equal(value.version,21);"+body+"});";
  const create=(name,version)=>{
    const base=path.join(dir,name),file=path.join(base,'approved.cjs');
    fs.mkdirSync(base);fs.writeFileSync(file,script);
    const data=path.join(base,'runtime.json'),helper=path.join(base,'helper.cjs');
    fs.writeFileSync(data,JSON.stringify({version}));fs.writeFileSync(helper,"module.exports=require('./runtime.json');");
    return {file,sha256:hash(script),helper,data};
  };
  const a=create('original',21),b=create('moved',21),d=create('changed',22),r=hostFor(pin(a));
  for(const kind of ['moved-data','same-path-data','helper','deleted','during-review']){
    const j=job();
    await command(r,'verify '+j.id,yes);
    const current=c.job(j.id);
    assert.ok(!JSON.stringify(current).includes(path.basename(dir)));
    const holder=kind==='helper'?a.helper:a.data,prior=fs.readFileSync(holder);
    if(kind==='during-review'){
      await assert.rejects(command(r,'review '+j.id,async()=>{
        fs.writeFileSync(a.data,'{"version":22}');return true;
      }),/suite input/);
    }else{
      if(kind==='helper')fs.appendFileSync(holder,'\n');
      if(kind==='deleted')fs.unlinkSync(holder);
      if(kind==='same-path-data')fs.writeFileSync(holder,'{"version":22}');
      const p=afterRestart(j.id,pin(kind==='moved-data'?d:a));
      assert.equal(p.status,1,kind);assert.match(p.stderr,/suite input/);
      assert.doesNotMatch(p.stderr,/proof-inputs-/);
    }
    assert.ok(!c.job(j.id).accepted);
    fs.writeFileSync(holder,prior);
    fs.writeFileSync(path.join(path.dirname(b.file),'unused.json'),'unrelated');
    const ok=afterRestart(j.id,pin(b));
    assert.equal(ok.status,0,ok.stderr);assert.ok(JSON.parse(ok.stdout).accepted);
  }
});
test('changed inputs during testing cannot become a proof, external CLI suites can be relocated by preset',async()=>{
  const file=path.join(tmp,'runtime-setting.json');
  fs.writeFileSync(file,'{"version":"21"}');
  const load="const version=require('./runtime-setting.json').version;assert.equal(version,'21');";
  const drift=suite(load+good+"fs.writeFileSync(require.resolve('./runtime-setting.json'),'{}');");
  const j=job(),p=verify(j.id,drift);
  assert.match(p.error,/suite inputs/);assert.equal(c.job(j.id).verification.state,'failed');
  fs.writeFileSync(file,'{"version":"21"}');
  const approved=suite(load+good);
  const verified=verify(j.id,approved);assert.equal(verified.state,'verified');
  assert.throws(()=>c.review(j.id,verified.review),/suite preset/);
  assert.ok(hostFor(pin(approved,'')).c.review(j.id,verified.review).accepted);
});

test('history after handover keeps prior acceptance distinct from current permission across restart',async()=>{
  const spec={...config,suite:suite(good)},host=runtime(spec);
  const all=[];
  for(const lead of ['work',undefined])for(const approved of [false,true]){
    const q=c.reserve({target:'codex',lead,viaPi:true,prompt:'交付 GBP 配置'});
    assert.ok(c.claim(q.id)&&c.permit(q.id));
    const j=c.receive(q.id,{state:'returned',output:lead?fixture.output:fixture.fields.artifact});
    await command(host,'verify '+j.number,yes);
    if(approved)await command(host,'review '+j.number,yes);
    const shown=await command(host,'show '+j.number,yes);
    assert.match(shown,approved?/已验收/:/未验收/);
    all.push({j,approved});
  }
  const {epoch}=JSON.parse(await command(host,'take codex',yes));
  await command(host,'release codex '+epoch,yes);
  const other=runtime(spec);
  for(const {j,approved} of all){
    const state=other.c.job(j.id);
    assert.equal(state.state,'stale');assert.equal(Boolean(state.accepted),approved);
    for(const cmd of ['show ','check ']){
      const result=await command(other,cmd+j.number,yes);
      assert.match(result,approved?/旧版 · 曾验收 · 当前失效/:/旧版 · 未验收/);
      assert.doesNotMatch(result,approved?/未验收/:/曾验收/);
    }
    let prompts=0;
    const count=async()=>{++prompts;return true};
    await assert.rejects(command(other,'review '+j.number,count));
    await assert.rejects(command(other,'stage '+JSON.stringify({id:j.id,version:j.version,digest:j.digest}),count));
    await assert.rejects(command(other,'verify '+j.number,count));
    assert.equal(prompts,0,'reject stale before asking for approval');
    assert.throws(()=>other.c.stage(j.id,j));assert.throws(()=>other.c.candidate(j.id));
  }
});

test('a matching prior root acceptance is history only, never a current proof or a retry hint',async()=>{
  const {tx}=require('../src/store.cjs'),cmds=['show ','check '];
  const records=[];
  for(const mode of ['accepted','open','unstaged','other','digest','version']){
    const j=oldJob('配置 '+mode,{staged:mode!=='unstaged'});
    const root='pi:root:'+hash(JSON.stringify([project,j.task]));
    if(mode!=='open')tx((get,put)=>{
      const t=get(root);
      t.accepted={id:mode==='other'?'another':j.id,version:mode==='version'?j.version+1:j.version,
        digest:mode==='digest'?hash('different'):j.digest,tests:{run:'pass'},at:123};
      put(root,t);
    });
    records.push({mode,j,root,prior:tx(get=>get(root),true)});
  }
  for(const state of ['returned','stale']){
    const host=runtime(config);
    if(state==='stale'){
      const lease=host.c.control('codex','take');host.c.control('codex','release',lease.epoch);
    }
    for(const {j,mode,root,prior} of records){
      const item=host.c.job(j.id);
      assert.equal(item.state,state);assert.equal(item.accepted,undefined);
      assert.equal(item.verification,undefined);
      for(const cmd of cmds){
        const body=await command(host,cmd+j.number,yes);
        if(mode==='accepted'||mode==='unstaged'){
          assert.match(body,/曾验收.*未按当前口径验证/);
          assert.doesNotMatch(body,/候选未验收|旧版 · 未验收|验收前用/);
        }else{
          assert.doesNotMatch(body,/曾验收|已验收/);
          if(mode==='open'&&state==='returned')assert.match(body,/验收前用/);
          if(mode==='other')assert.match(body,/其他回执/);
          if(['digest','version'].includes(mode))assert.match(body,/历史验收待核/);
        }
        if(mode!=='open')assert.doesNotMatch(body,/验收前用/);
      }
      if(mode!=='open'){
        assert.throws(()=>host.c.candidate(j.id));
        assert.throws(()=>host.c.review(j.id,{...j,tests:{run:'pass'}}));
        assert.deepEqual(tx(get=>get(root),true),prior);
        const dbJob=tx(get=>get('pi:job:'+hash(JSON.stringify([j.id]))),true);
        assert.equal(dbJob.reviewHistory,undefined);
      }
    }
  }
});

test('a designated reviewer cannot be replaced by anonymous or differently attributed evidence',async()=>{
  const product=hash(fixture.fields.artifact);
  const reviewSuite=(person,extra='')=>{
    const record=JSON.stringify({kind:'synthetic independent validation',by:person||'unattributed',product});
    const proof=hash(record);
    const s=suite(good+"test('independent',t=>{const evidence="+record+";"+
      "assert.equal(evidence.product,process.env.SUMMON_TEST_SHA256);"+
      "t.diagnostic('summon-independent '+evidence.product+' "+proof+"'+(evidence.by==='unattributed'?'':' '+evidence.by));"+extra+"});");
    return {proof,r:hostFor(pin(s))};
  };
  for(const [prompt,roles] of [
    ['交分段配置，不再请 Claude 复核，只要 AGY 核验。','agy'],
    ['交分段配置，前一次由 AGY 审核，本次请 Claude 复核。','claude'],
    ['交付配置，必须由 AGY 独立检查后验收。','agy'],['交付配置，指定由 Claude 单独复核。','claude'],
    ['交付配置，指定由 AGY 独立复核，交付前必须请 Claude 独立审核。','agy,claude'],
    ['交配置，AGY 负责验收，Claude 负责复查。','agy,claude'],
    ['交配置，审核由 Claude 独立完成。','claude'],
    ['交配置，验收时必须由 Claude 独立审核。','claude'],
    ['交通过率配置，交付前 Claude 与 AGY 各自独立验收。','agy,claude'],
    ['交通过率配置。最后把关的是 AGY，需要独立审核。','agy'],
    ['交通过率配置，验收时必须由 Claude 独立把关。','claude'],
    ['交通过率配置，由 AGY 独立检查，不用 Claude 参与。','agy'],
    ['交付英文序数配置。复核时只请 AGY，不要请 Claude。','agy'],
    ['交付英文名单配置，最终由 AGY 审核后再交付。','agy'],
    ['交付英文货号排序配置，独立复核人是 AGY。','agy'],
    ['请交付一个只打印 85 的本地脚本。需 AGY 与 Claude 两位独立复核。','agy,claude'],
    ['交付英文名单配置，实施由你负责，验收由 AGY 负责。','agy'],
    ['交付英文名单配置，需要 AGY 和 Claude 分别独立复核。','agy,claude'],
    ['请交付一个只打印 85 的本地脚本。由 AGY 独立复核。','agy'],
    ['请交付一个只打印 85 的本地脚本。由 AGY 复核，Claude 也独立复核。','agy,claude'],
    ['请交付一个只打印 85 的本地脚本。由 AGY 和 Claude 独立复核后再验收。','agy,claude']]){
    const q=c.reserve({target:'codex',prompt,lead:'work',viaPi:true,limits:{reviewers:roles.split(',')}});assert.ok(c.claim(q.id)&&c.permit(q.id));
    const j=c.receive(q.id,{state:'returned',output:fixture.output}),n=c.status().recent.length;
    for(const other of roles.includes(',')?['','agy','claude']:['',roles==='agy'?'claude':'agy']){
      const {r}=reviewSuite(other);
      await assert.rejects(command(r,'verify '+j.number,yes),/reviewer|independent evidence/);
      await assert.rejects(command(r,'review '+j.number,yes));
      assert.ok(!r.c.job(j.id).accepted);
    }
    const ok=reviewSuite(roles.split(',').reverse().join(','));
    assert.equal(ok.r.c.job(j.id).reviewers,roles);
    assert.ok((await command(ok.r,'show '+j.number,yes)).includes(roles));
    const v=JSON.parse(await command(ok.r,'verify '+j.number,yes));
    assert.equal(v.review.tests.independent,'pass');
    const reopened=hostFor(pin(ok.r.config.suite));
    assert.equal(reopened.c.job(j.id).verification.reviewers,roles);
    assert.ok(JSON.parse(await command(reopened,'review '+j.number,async msg=>msg.includes(roles)&&msg.includes(ok.proof))).accepted);
    assert.equal(c.status().recent.length,n);
  }
});

test('explicit parallel work can verify a separate configuration once, while the same answer in discussion cannot stage',async()=>{
  const pair=runtime({...config,routes:[config.routes[0],{...config.routes[0],target:'claude',id:'two'}]});
  const sent=[],sink={...pair,submit:async q=>{
    const j=pair.c.reserve({...q,viaPi:true});
    assert.ok(pair.c.claim(j.id)&&pair.c.permit(j.id));
    sent.push(j);
    return pair.c.receive(j.id,{state:'returned',output:fixture.fields.artifact});
  }};
  const text='各自交一份英镑币种配置，不改变原有排行榜。';
  const checks=suite(good),local=()=>hostFor(pin(checks));
  await command(sink,'work claude,codex '+text,yes);
  assert.equal(sent.length,2);assert.equal(sent[0].task,sent[1].task);
  for(const j of sent){
    const result=JSON.parse(await command(local(),'verify '+j.number,yes));
    assert.equal(result.state,'verified');assert.equal(result.product,hash(fixture.fields.artifact));
    assert.ok(!c.job(j.id).accepted);
  }
  const picked=JSON.parse(await command(local(),'review '+sent[0].number,yes));
  assert.ok(picked.accepted);assert.ok(!c.job(sent[1].id).accepted);
  await assert.rejects(command(local(),'review '+sent[1].number,yes));
  await command(sink,'discuss claude,codex '+text,yes);
  assert.equal(sent.length,4);
  for(const j of sent.slice(2)){
    await assert.rejects(command(local(),'verify '+j.number,yes));
    assert.ok(!c.job(j.id).staged&&!c.job(j.id).accepted);
  }
  assert.equal(sent.length,4);
});

test('a reply to a no-file request cannot create an isolated artifact, even if the operator would approve a test',async()=>{
  const {ask}=require('../src/pi/commands.cjs');
  const received=[],sink={...r,submit:async q=>{
    const j=c.reserve({...q,viaPi:true});
    assert.ok(c.claim(j.id)&&c.permit(j.id));
    received.push(j.id);
    return c.receive(j.id,{state:'returned',output:fixture.output});
  }};
  const s=suite(good),local=()=>hostFor(pin(s)),dir=path.join(home,'pi-candidates');
  const files=()=>fs.existsSync(dir)?fs.readdirSync(dir).sort():[];
  const initial=files();
  let clicks=0;
  const vetoes=['不要写任何文件','不新增任何文件','只在聊天里展示，不能生成或修改任何文件','不得创建任何文件','只输出文本，禁止保存文件']
    .map(x=>'请交付一份英镑配置，'+x+'。').concat(['日期参数只贴在这里，不要写成文件。','请在答复中列出参数即可，不能建立文件。',
      '交配置，禁止另存为文件。','这里只要参数，别存成文件。','交配置，请只在答复里列出参数。','交配置，不要写到文件里。']);
  for(const clause of vetoes){
    await ask(sink,'@codex '+clause,yes,'chat');
    const j=c.job(received.at(-1));
    await assert.rejects(command(local(),'verify '+j.number,async()=>{++clicks;return true}),/expected current product/,clause);
    assert.deepEqual(files(),initial,clause);assert.ok(!c.job(j.id).staged&&!c.job(j.id).accepted);
    assert.equal(clicks,0);
  }
  await ask(sink,'@codex 请交付一份英镑配置，不能修改已有的文件。',yes,'work');
  const j=c.job(received.at(-1));
  assert.equal(JSON.parse(await command(local(),'verify '+j.number,yes)).state,'verified');
  assert.deepEqual(files(),[...initial,j.id+'.txt'].sort());
  assert.ok(JSON.parse(await command(local(),'review '+j.number,yes)).accepted);
  assert.equal(received.length,vetoes.length+1);
});

test('the protected source remains unchanged while a separate script text is checked and accepted after restart',async()=>{
  const {ask}=require('../src/pi/commands.cjs'),received=[];
  const source=path.join(tmp,'original.txt'),baseline='synthetic input';
  fs.writeFileSync(source,baseline,{flag:'wx'});
  const artifact='console.log(85)',proof=hash(JSON.stringify({artifact,reviewers:['agy','claude']}));
  const answer=JSON.stringify({...JSON.parse(fixture.output),goal:'本地打印数字',result:'单行文本',
    basis:'使用内置控制台',why:'无需额外模块',choice:'use',artifact});
  const sink={...r,submit:async q=>{
    const j=c.reserve({...q,viaPi:true});assert.ok(c.claim(j.id)&&c.permit(j.id));
    received.push(j.id);return c.receive(j.id,{state:'returned',output:answer});
  }};
  const tests=suite("test('run',t=>{"+read+
    "assert.equal(h,process.env.SUMMON_TEST_SHA256);assert.equal(raw.toString(),'console.log(85)');"+
    "t.diagnostic('summon-product '+h);});test('independent',t=>{"+read+
    "t.diagnostic('summon-independent '+h+' "+proof+" agy,claude');});");
  const reopen=()=>hostFor(pin(tests));
  for(const protect of ['不要修改原文件','禁止生成或修改任何文件','不要交付任何文件']){
    await sink.submit({target:'codex',prompt:'请交付一份只打印 85 的本地脚本文本。由 AGY 和 Claude 分别独立复核。'+protect+'。',lead:protect==='不要修改原文件'?'work':'chat',limits:protect==='不要修改原文件'?{reviewers:['agy','claude']}:undefined});
    const j=c.job(received.at(-1));
    if(protect==='不要修改原文件'){
      assert.equal(j.reviewers,'agy,claude');
      assert.equal(JSON.parse(await command(reopen(),'verify '+j.number,yes)).product,hash(artifact));
      assert.ok(JSON.parse(await command(reopen(),'review '+j.number,yes)).accepted);
    }else{
      await assert.rejects(command(reopen(),'verify '+j.number,yes));
      assert.ok(j.discussion&&!c.job(j.id).staged&&!c.job(j.id).accepted);
    }
    assert.equal(fs.readFileSync(source,'utf8'),baseline);
  }
  assert.equal(received.length,3);
});

test('the present reviewer can sign a grapheme configuration while the withdrawn and prior reviewers cannot',async()=>{
  const {ask}=require('../src/pi/commands.cjs'),received=[];
  const artifact=JSON.stringify({locale:'en',granularity:'grapheme'});
  const output=JSON.stringify({...JSON.parse(fixture.output),goal:'分段配置',result:'可见字符分段',
    basis:'内置 Intl.Segmenter',why:'无需额外模块',choice:'configure',artifact});
  const sink={...r,submit:async q=>{
    const j=c.reserve({...q,viaPi:true});assert.ok(c.claim(j.id)&&c.permit(j.id));
    received.push(j.id);return c.receive(j.id,{state:'returned',output});
  }};
  const run="test('run',t=>{"+read+
    "const p=JSON.parse(raw),s=new Intl.Segmenter(p.locale,p);"+
    "assert.deepEqual([...s.segment('e\\u0301e')].map(x=>x.segment),['e\\u0301','e']);"+
    "t.diagnostic('summon-product '+h);});";
  const host=name=>{
    const tag=hash(JSON.stringify({name,artifact}));
    const check=name!==null?"test('independent',t=>{"+read+"t.diagnostic('summon-independent '+h+' "+tag+(name?' '+name:'')+"');});":'';
    return hostFor(pin(suite(run+check)));
  };
  for(const [clause,current,old] of [['不再请 Claude 复核，只要 AGY 核验','agy','claude'],
    ['不再请 AGY 复核，只要 Claude 核验','claude','agy'],['前一次由 AGY 审核，本次请 Claude 复核','claude','agy'],
    ['只要 AGY 核验','agy','claude'],['不再请 Claude 复核','','']]){
    await sink.submit({target:'codex',prompt:'交分段配置，'+clause+'。',lead:'work',limits:current?{reviewers:[current]}:undefined});
    const j=c.job(received.at(-1)),verify='verify '+j.number,review='review '+j.number;
    if(current)for(const by of [old,'']){
      const wrong=host(by);
      await assert.rejects(command(wrong,verify,yes),/reviewer|independent evidence/,clause);
      await assert.rejects(command(wrong,review,yes));
      assert.ok(!c.job(j.id).accepted);
    }
    assert.equal(j.reviewers||'',current);
    const right=host(current||null);
    assert.equal(JSON.parse(await command(right,verify,yes)).product,hash(artifact));
    const reopened=hostFor(pin(right.config.suite));
    assert.ok(JSON.parse(await command(reopened,review,yes)).accepted);
    assert.equal(c.job(j.id).verification.reviewers||'',current);
  }
  assert.equal(received.length,5);
});

test('natural importable parameters reach a real verifier without editing the source file',async()=>{
  const {ask}=require('../src/pi/commands.cjs'),sent=[],q='只返回可直接导入的参数，原文件保持不变。';
  const original=path.join(tmp,'original-parameters.txt'),preserved='synthetic original';
  fs.writeFileSync(original,preserved,{flag:'wx'});
  const sink={...r,submit:async request=>{
    const j=c.reserve({...request,viaPi:true});assert.ok(c.claim(j.id)&&c.permit(j.id));
    sent.push(j);return c.receive(j.id,{state:'returned',output:fixture.output});
  }};
  await command(sink,'lock codex',yes);
  await ask(sink,q,yes,'work');
  const [j]=sent;assert.equal(sent.length,1);assert.ok(j.prompt.endsWith(q));
  assert.equal(j.lead?.mode,'work');assert.equal(j.phase,'execute');assert.ok(!j.discussion);
  const checks=suite(good),local=()=>hostFor(pin(checks));
  assert.equal(JSON.parse(await command(local(),'verify '+j.number,yes)).product,hash(fixture.fields.artifact));
  assert.ok(JSON.parse(await command(local(),'review '+j.number,yes)).accepted);
  assert.equal(fs.readFileSync(original,'utf8'),preserved);assert.equal(sent.length,1);
});

test('a technical confirmation resumes the same mixed ticket with an ordinal test and new evidence',async()=>{
  const {ask}=require('../src/pi/commands.cjs'),sent=[],text='先确认现有英文序数规则能区分 11 和 21，确认后再交付参数。';
  const artifact=JSON.stringify({locale:'en',type:'ordinal'}),base=JSON.parse(fixture.output);
  const initial=JSON.stringify({...base,decision:'uncertain',choice:'stop',result:'待验证',artifact:undefined,rollback:undefined});
  const fixed=JSON.stringify({...base,goal:'英文序数',basis:'内置 Intl.PluralRules',choice:'configure',artifact});
  const run="test('run',t=>{"+read+
    "const p=JSON.parse(raw),rule=new Intl.PluralRules(p.locale,p);"+
    "assert.equal(rule.select(11),'other');assert.equal(rule.select(21),'one');"+
    "t.diagnostic('summon-product '+h);});";
  const pinned=pin(suite(run));
  function open(){
    const h=runtime({...config,suite:hostFor(pinned).config.suite});
    return {...h,submit:async(request,prior)=>{
      const j=h.c.reserve({...request,viaPi:true},prior);assert.ok(h.c.claim(j.id)&&h.c.permit(j.id));
      sent.push(j);h.c.receive(j.id,{state:'returned',output:prior?fixed:initial});return {id:j.id};
    }};
  }
  await ask(open(),'@codex '+text,yes,'mixed');
  const first=sent[0];
  await assert.rejects(command(open(),'verify '+first.number,yes));
  assert.ok(!c.job(first.id).staged&&!c.job(first.id).accepted);
  const rules=new Intl.PluralRules('en',{type:'ordinal'});
  const note='本机 '+process.version+' 运行 ordinal，11 为 '+rules.select(11)+'，21 为 '+rules.select(21)+'。';
  assert.equal(rules.select(11),'other');assert.equal(rules.select(21),'one');
  const revision='revise #'+first.number+' '+text+' -- '+note;
  await command(open(),revision,yes);
  const next=sent[1];
  assert.equal(first.lead.mode,'mixed');assert.equal(next.lead.mode,'mixed');
  assert.equal(next.task,first.task);assert.equal(next.version,2);assert.equal(next.phase,'rework');
  assert.equal(next.lead.goal,first.lead.goal);assert.equal(next.lead.evidence,hash(note));
  assert.ok(next.prompt.includes(note)&&next.prompt.endsWith(text));
  assert.equal(c.job(first.id).state,'stale');
  assert.equal(JSON.parse(await command(open(),'verify '+next.number,yes)).product,hash(artifact));
  assert.ok(JSON.parse(await command(open(),'review '+next.number,yes)).accepted);
  await assert.rejects(command(open(),revision,yes));assert.equal(sent.length,2);
});

test('a compatible product and matching source label cannot establish a mixed premise without the original reading',async()=>{
  const goal='先查指定版本是否把 8 度标为正常，符合才交付报警配置，否则停止。';
  const sources=['温控器 v2'],artifact='{"min":2,"max":8}';
  const common="test('run',t=>{"+read+
    "assert.equal(h,process.env.SUMMON_TEST_SHA256);t.diagnostic('summon-product '+h);"+
    "assert.equal(process.env.SUMMON_TEST_GOAL,'"+hash(goal)+"');"+
    "assert.equal(process.env.SUMMON_TEST_SOURCES_SHA256,'"+hash(JSON.stringify(sources))+"');"+
    "const a=JSON.parse(raw);const judge=n=>n<a.min||n>a.max;"+
    "for(let n=-50;n<=41;n++)assert.equal(judge(n),n<2||n>8);});";
  // The fixture is pinned by the operator. Neither a label in a reply
  // nor an implementation returned by a model supplies its measurement.
  const bound=max=>suite(common+"test('premise',()=>{const original=n=>n>"+max+"?'high':'normal';assert.equal(original(8),'normal')});");
  const prepare=correct=>{
    const q=c.reserve({prompt:goal,lead:'mixed',viaPi:true});
    assert.ok(c.claim(q.id)&&c.permit(q.id));
    const obs=correct?'8 度正常':'8 度报高温';
    return c.receive(q.id,{state:'returned',output:JSON.stringify({...fixture.fields,
      goal,sources,artifact,decision:'supported',choice:'configure',basis:obs,result:obs})});
  };
  const wrong=prepare(false),generic=hostFor(pin(suite(common)));
  // The minimum generic check really does pass. Withhold acceptance and
  // invalidate it by checking the same product against the original.
  await command(generic,'verify '+wrong.id,yes);
  assert.equal(c.job(wrong.id).verification.passed,1);
  const first=hostFor(pin(bound(7)));
  await assert.rejects(command(first,'verify '+wrong.id,yes),/tests failed/);
  await assert.rejects(command(first,'review '+wrong.id,yes));
  await assert.rejects(command(generic,'review '+wrong.id,yes));
  assert.ok(!c.job(wrong.id).accepted);
  const right=prepare(true),last=hostFor(pin(bound(8))),seen=[];
  for(const step of ['verify','review'])await command(last,step+' '+right.id,async text=>{seen.push(text);return true});
  assert.equal(c.job(right.id).verification.passed,2);assert.ok(c.job(right.id).accepted);
  const shown=await command(last,'show '+right.id,yes);
  assert.equal(seen.length,2);
  for(const msg of seen)assert.match(msg,/独立核对前提/);
  assert.match(shown,/执行者判断[^\n]*证据支持/);assert.match(shown,/已验收产物[^\n]*仅限必测项/);
});

test('real failed suite feeds a bounded repair on the original route and invalidates prior review',async()=>{
  const suiteConfig=hostFor(pin(suite(good))).config.suite;
  const system=runtime({...config,suite:suiteConfig}),sent=[],goal='return a currency configuration';
  const host={...system,submit:async(q,prior)=>{
    const j=system.c.reserve({...q,viaPi:true},prior);
    assert.ok(c.claim(j.id)&&c.permit(j.id));sent.push(j);
    c.receive(j.id,{state:'returned',output:prior?fixture.output:fixture.output.replaceAll('GBP','USD')});
    return {id:j.id};
  }};
  await require('../src/pi/commands.cjs').ask(host,'@codex '+goal,yes,'work');
  const first=sent[0];
  await assert.rejects(command(host,'verify '+first.number,yes));
  const original=c.job(first.id);
  assert.equal(original.verification.state,'failed');
  assert.deepEqual(original.verification.failure.failed,[1]);
  await command(host,'revise #'+first.number+' '+goal,yes);
  const next=sent[1];
  assert.equal(next.task,first.task);assert.equal(next.route,first.route);
  assert.ok(next.prompt.includes(original.verification.failure.log));
  assert.ok(!next.prompt.includes('AssertionError'));
  await assert.rejects(command(host,'review '+next.number,yes));
  await command(host,'verify '+next.number,yes);
  assert.equal(c.job(next.id).accepted,undefined);
  assert.ok(JSON.parse(await command(host,'review '+next.number,yes)).accepted);
});

test('startup fences a changed candidate and an interrupted verifier without replay',()=>{
  const j=job();
  const child=spawnSync(process.execPath,['-e',
    'require("./src/pi/control.cjs").controller(JSON.parse(process.argv[1])).verification(process.argv[2])',JSON.stringify(config),j.id],
    {windowsHide:true,cwd:path.resolve(__dirname,'..')});
  assert.equal(child.status,0);
  assert.equal(c.job(j.id).verification.state,'checking');
  c.reconcileWorkers();assert.equal(c.job(j.id).verification.reason,'verifier_missing');
  fs.appendFileSync(j.file,'changed');
  c.reconcileWorkers();assert.equal(c.job(j.id).verification.reason,'candidate_drift');
  assert.throws(()=>c.rework(j.id));
});
