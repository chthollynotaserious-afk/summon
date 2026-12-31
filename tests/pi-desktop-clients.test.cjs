'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {fixture,settle,until}=require('./fixtures/pi-clients.cjs');
const base=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'Summon gui profiles ')));
Object.assign(process.env,{HOME:base,USERPROFILE:base,SUMMON_ROOM_HOME:path.join(base,'isolated ledger')});
const {runtime}=require('../src/pi/runtime.cjs');
const {configure,readConfig}=require('../src/pi/config.cjs');
const {attach}=require('../src/pi/desktop.cjs');
const {locate,prepare,initialize}=require('../src/pi/desktop-project.cjs');
const {snapshot}=require('../src/pi/clients.cjs');
test.after(()=>fs.rmSync(base,{recursive:true,force:true,maxRetries:6}));
function setup(t,mode='managed'){
  const f=fixture();
  const project=f.home('Project Pine');
  const scope=locate(project);
  const live=mode==='live',demo=mode==='demo';
  const launches=[];
  if(live)Object.assign(process.env,f.env,{SUMMON_ROOM_HOME:path.join(base,'isolated ledger')});
  function connect(){
    const cfg=live?readConfig():configure({project:scope.project,...(demo?{demo:true}:{routes:[]})},{});
    if(!demo)cfg.projectRoot=project;
    if(mode==='managed'){prepare(scope);initialize(cfg,scope)}
    if(mode==='reader')cfg.libraryOnly=true;
    const r=runtime(cfg),frames=[];
    const win=attach(r,m=>frames.push(m),()=>{},null,async folder=>launches.push(folder));
    let seq=0,group='default';
    const req=(action,data)=>win.receive({action,group,seq:++seq,...data});
    const last=kind=>frames.findLast(x=>x.kind===kind);
    win.refresh(true);
    const before=async fn=>{const n=frames.length;await fn();return frames.slice(n).find(x=>x.kind==='question')};
    const op=async(op,extra={})=>{await req('catalog',{op,...extra});return last('catalog')};
    const ask=line=>before(()=>req('send',{line}));
    const answer=(yes=true,id=last('question')?.id)=>req('answer',{yes,id});
    const propose=async(form,yes=true)=>{
      const review=await op('prepare',{form});
      assert.equal(review.stage,'review',review.info);
      const q=await before(()=>op('approve',{id:review.id,readOnly:true,noOverage:true}));
      assert(q?.setting,'no explicit long-lived permission');
      assert.match(q.message,/保存本机授权/);
      await answer(yes,q.id);
      return last('catalog');
    };
    const close=()=>win.close();
    t.after(close);
    return {r,frames,last,ask,op,answer,req,propose,close,c:r.c};
  }
  const form=x=>({label:x.label,profile:x.profile,executable:x.executable,script:x.script,
    protocol:x.protocol,home:x.home,roles:'lead work review',timeout:'8',model:x.variants[0].model,
    effort:'low',tier:'1',args:x.args?.join(' ')||''});
  const a=form(f.a),b=form(f.b),other=form(f.other);
  t.after(()=>f.cleanup());
  return {...connect(),connect,f,scope,a,b,other,launches,project};
}
test('desktop settings discover without execution, require two declarations, recheck each approval, swap profiles and uninstall',async t=>{
  const a=setup(t),{op,ask,answer,c,f,scope}=a;
  assert.equal((await op('open')).items.length,0);
  const dir=f.home('Trusted discovery');
  const file=path.join(dir,process.platform==='win32'?'Test light.exe':'Test light');
  f.write(file,'never execute');
  if(process.platform!=='win32')fs.chmodSync(file,0o700);
  const discovered=await op('scan',{folder:dir});
  assert.deepEqual(discovered.items.map(x=>x.key),[file]);
  assert.equal(discovered.items[0].tag,'未授权');
  const form=a.a,review=await op('prepare',{form});
  for(const word of [form.label,form.profile,form.executable,form.script,form.home,form.args,form.model])assert(review.body.includes(word),review.stage+" "+review.info+" "+word);
  assert.equal((await op('approve',{id:review.id,readOnly:true})).stage,'list');
  assert.equal(a.last('question'),undefined);
  assert.equal((await a.propose(form,false)).items.length,0);
  assert.deepEqual(f.calls(f.a),[]);
  assert.equal(process.env.SUMMON_PI_SUBSCRIPTION,undefined);
  const saved=await a.propose(form);
  assert.equal(saved.items.length,1,saved.info);
  assert.equal(saved.items[0].tag,'可用');
  assert.equal(process.env.SUMMON_PI_SUBSCRIPTION,'no-overage');
  const proof=a.last('question').id;
  await answer(true,proof);
  assert.equal((await op('refresh')).items.length,1);
  const routes=(await a.propose(a.b)).items;
  assert.equal(routes.length,2);
  assert.equal((await a.propose(a.other)).items.length,3);
  const set=route=>ask('/summon slot set lead '+route);
  assert.match((await set(routes[0].origin)).message,/blue/);
  await answer();
  assert.equal(f.calls(f.a).length,0);
  assert.equal(await ask('@Lead 和 @Work 不要并行，按顺序处理'),undefined);
  assert.equal(await ask('/summon clients trust '+scope.file),undefined);
  assert.equal(await ask('/summon clients register fake'),undefined);
  const first=await ask('@Lead __hold__ only');
  assert.match(first.details,/blue/);
  await answer();
  await until(()=>f.calls(f.a).length===1);
  assert.equal((await op('open')).items[0].tag,'忙碌');
  assert.equal(a.last('state').activity[0].route,'active');
  assert.equal(await set(routes[1].origin),undefined);
  assert.throws(()=>c.positions('lead','-'),/busy/);
  assert.equal((await settle(c,1)).state,'returned');
  assert.equal(await set(routes[1].origin),undefined);
  await a.req('refresh',{});
  assert.equal(a.last('state').activity[0].route,'review');
  assert.equal(a.last('state').activity[0].tag,'已回复');
  await ask('/summon close 1');await answer();
  const q=await set(routes[1].origin);
  assert.match(q.message,/blue/);assert.match(q.message,/green/);
  await answer();
  await ask('@Lead next');await answer();
  assert.match((await settle(c,2)).output,/json green/);
  await ask('/summon close 2');await answer();
  const bound=(await op('open')).items[1];
  assert.equal((await op('check',{id:bound.key})).id,'');
  assert.match((await op('remove',{id:bound.key})).info,/解绑/);
  await ask('/summon slot drop lead');
  assert.equal(c.positions().length,0);
  const free=(await op('open')).items[1];
  assert.equal((await op('check',{id:free.key})).id,free.key);
  await op('remove',{id:free.key});await answer();
  assert.equal((await op('open')).items.length,2);
  assert.deepEqual([f.calls(f.a).length,f.calls(f.b).length,f.calls(f.other).length],[1,1,0]);
  assert.equal(fs.existsSync(a.b.script),true);
  a.close();
  const reopened=a.connect();
  assert.equal((await reopened.op('open')).items.length,2);
  assert.equal(reopened.c.board().jobs.length,2);
  assert(fs.readdirSync(a.project).length===0);
});
test('native proposals cannot trust a repository, shell, implicit account, secret or drifted bridge',async t=>{
  const a=setup(t),{op,f}=a;
  const local=path.join(a.project,'file.cjs');f.write(local,'// fixture');
  const repo=f.home('repo');
  f.write(path.join(repo,'.git'),'gitdir: x');
  const script=path.join(repo,'script.cjs');f.write(script,'// test');
  for(const patch of [{args:'--token=bad'},{script:local},{script},{executable:'node'},{args:'--exec=sh'},
    {home:''},{args:'x && any'},{args:'--login'},{args:'--config=unsafe'},{model:'foo\nbar'},
    {protocol:'untrusted'},{roles:'admin'},{tier:'0'},{label:'Bearer secret-prompt'}]){
    const result=await op('prepare',{form:{...a.a,...patch}});
    assert.equal(result.stage,'form',JSON.stringify(patch));
    assert(!JSON.stringify(result).includes('secret-prompt'));
  }
  const preview=await op('prepare',{form:a.a});
  await op('approve',{id:preview.id,readOnly:true,noOverage:true});
  f.write(a.a.script,'// changed');
  await a.answer();
  assert.equal(a.c.board().choices.lead.length,0);
  assert.equal(snapshot(a.scope.project).routes.length,0);
  assert.equal(f.calls(f.a).length,0);
  assert.equal(a.c.board().jobs.length,0);
});
for(const mode of ['demo','reader'])test(mode+' cannot authorize or discover programs and opening a separate workspace requires consent',async t=>{
  const a=setup(t,mode);
  assert.equal((await a.op('open')).editable,false);
  for(const op of ['scan','approve','remove','prepare']){
    await a.op(op,{form:a.a,folder:a.project});
    assert.equal(a.last('question'),undefined);
  }
  assert(!fs.existsSync(a.scope.file));
  await a.op('project',{folder:a.project});await a.answer(false);
  assert.deepEqual(a.launches,[]);
  await a.op('project',{folder:a.project});await a.answer();
  assert.deepEqual(a.launches,[a.project]);
  assert(!fs.existsSync(a.scope.file));
  assert.throws(()=>locate(base));
});
test('a manually trusted catalog preserves existing entries, rejects stale confirms and rolls back a failed swap',async t=>{
  const a=setup(t,'live'),{op,ask,answer,f,c}=a;
  const initial=await a.propose(a.a);
  const original=fs.readFileSync(f.file),grant=fs.readFileSync(f.file+'.trusted');
  const row=initial.items[0];
  const ready=await op('prepare',{form:a.b});
  await op('approve',{id:ready.id,readOnly:true,noOverage:true});
  c.positions('lead',row.origin);
  await answer();
  assert.deepEqual(fs.readFileSync(f.file),original);
  assert.deepEqual(fs.readFileSync(f.file+'.trusted'),grant);
  assert.deepEqual(f.calls(f.a),[]);
  const newer=await op('prepare',{form:a.b});
  await op('approve',{id:newer.id,readOnly:true,noOverage:true});
  const rename=fs.renameSync;
  let trapped=false;
  const spy=t.mock.method(fs,'renameSync',(src,dest)=>{
    if(dest===f.file+'.trusted'&&!trapped){trapped=true;throw Error('synthetic failure')}
    return rename(src,dest);
  });
  try{await answer()}finally{spy.mock.restore()}
  assert(trapped);
  assert.deepEqual(fs.readFileSync(f.file),original);
  assert.deepEqual(fs.readFileSync(f.file+'.trusted'),grant);
  assert.equal(snapshot(f.project).revision,a.r.config.clientRevision);
  assert.equal(c.positions()[0].route,row.origin);
  const q=await ask('@Lead 未确认便刷新');
  f.manifest([f.b]);
  await answer(true,q.id);
  assert.deepEqual(f.calls(f.a),[]);
  assert.equal(c.board().jobs.length,0);
  const blocked=await op('refresh');
  assert.match(blocked.info,/异常/);
  assert.equal(blocked.items[0].tag,'异常');
  assert.equal((await op('prepare',{form:a.b})).stage,'form');
  f.write(f.file,original);
  await op('refresh');
  assert.equal(c.positions()[0].state,'idle');
});
test('confirmed variant expansion preserves the binding, reopening restores the exact profile and updating the selected binary fails closed',async t=>{
  const a=setup(t),{f,op,c}=a;
  const row=(await a.propose(a.a)).items[0];
  c.positions('lead',row.origin);
  const next={...a.a,effort:'high',tier:'2',args:'--variant=high'};
  assert.equal((await op('prepare',{form:next})).stage,'review');
  assert.equal(c.memberRoute('lead').effort,'low');
  await op('unbind',{id:'lead'});
  assert.match(a.last('question').message,/解除/);
  await a.answer(false);
  assert.equal(c.positions().length,1);
  const all=(await a.propose(next)).items;
  assert.equal(c.memberRoute('lead').effort,'low');
  assert.equal(c.memberRoute('lead').id,row.origin);
  assert.equal(all.length,2);
  assert.equal(all[0].origin,row.origin);
  assert(!c.board().choices.work.includes(all[1].origin));
  c.positions('lead',all[1].origin);
  a.close();
  const b=a.connect();
  assert.equal(b.c.positions()[0].route,all[1].origin);
  assert.equal(b.c.positions()[0].effort,'high');
  const prompt=await b.ask('@Lead 检查');
  assert.match(prompt.details,/blue.*high/);
  f.write(a.a.script,'// changed after preview');
  await b.answer();
  assert.equal(b.c.board().jobs.length,0);
  assert.equal(f.calls(f.a).length,0);
  assert.deepEqual(fs.readdirSync(a.project),[]);
});
test('opening or checking a stale CLI card never installs a different trusted catalog without explicit refresh',async t=>{
  const {r,op,f}=setup(t,'live');
  f.approve([f.a]);
  const previous=(await op('refresh')).items[0],revision=r.config.clientRevision;
  assert.match(previous.title,/blue/);
  f.approve([f.b]);
  for(const view of [await op('check',{id:previous.key}),await op('open')]){
    assert.equal(r.config.clientRevision,revision);
    assert.equal(view.stage,'list');
    assert.match(view.info,/异常/);
    assert.equal(view.items[0].title,previous.title);
    assert.equal(view.items[0].tag,'异常');
    assert(!view.items[0].enabled);
  }
  const next=await op('refresh');
  assert.notEqual(r.config.clientRevision,revision);
  assert.match(next.items[0].title,/green/);
  assert.equal(next.items[0].tag,'可用');
  assert.deepEqual([f.calls(f.a),f.calls(f.b)],[[],[]]);
});
test('a managed project cannot reuse its old subscription declaration on an operator-only refresh',async t=>{
  const a=setup(t),{scope,op,f,r}=a;
  await a.propose(a.a);
  const old=r.config.clientRevision;
  // A valid standalone review has a fresh proof but no desktop authorization.
  const {inspect,trust}=require('../src/pi/clients.cjs');
  trust(scope.file,inspect(scope.file).proof);
  const result=await op('refresh');
  assert.equal(result.items[0].tag,'异常');
  assert.equal(r.config.clientRevision,old);
  assert.deepEqual(f.calls(f.a),[]);
});

test('metered desktop registration requires distinct consent and a funded balance even in full mode',async t=>{
  const a=setup(t),form={...a.a,roles:'desk work',billing:'metered',account:'paid',currency:'USD',source:'manual',floor:'',rate:''};
  const review=async()=>a.op('prepare',{form});
  const before=await review();
  assert.equal(before.stage,'review');
  await a.op('approve',{id:before.id,readOnly:true,noOverage:true});
  assert.equal(a.last('question'),undefined);
  await a.op('approve',{id:(await review()).id,readOnly:true,metered:true});
  assert.match(a.last('question').message,/按量付费/);
  await a.answer();
  const item=a.last('catalog').items[0];
  assert(item);
  const view=await a.op('check',{id:item.key});
  assert.match(view.body,/余额|未知/);
  await a.op('balance',{id:view.id,amount:'5.25'});
  await a.answer();
  const q=await a.ask('/summon slot set work '+item.origin);
  assert(q);await a.answer();
  await a.req('access',{id:'full'});
  const paid=await a.ask('@Work 核对标题');
  assert.match(paid.message,/按量付费.*5\.25/);
  assert.equal(a.c.board().jobs.length,0);
  await a.answer();
  await until(()=>a.c.board().jobs[0]?.state==='returned');
  assert.match(a.c.feeLabel(item.origin),/USD 5 ·/);
  assert.equal(a.f.calls(a.f.a).length,1);
  a.c.closePosition(1);
  const next=await a.ask('@Work 再核对');
  assert(next);await a.answer();
  assert.equal(a.c.board().jobs.length,1);
  assert.equal(a.f.calls(a.f.a).length,1);
});

test('onboarding: find npm bridge without executing shim, bind Desk then members only after review',async t=>{
  const a=setup(t),{op,f,c,answer}=a,dir=f.home('discover');
  // Discovery resolves npm wrappers against the running Node executable.
  // Use the fixture's private copy on hosts with a writable tool cache.
  const savedNode=process.execPath;
  if(f.a.executable!==savedNode){
    process.execPath=f.a.executable;
    t.after(()=>{process.execPath=savedNode});
  }
  const saved=process.env.PATH;
  process.env.PATH=dir;
  t.after(()=>{process.env.PATH=saved});
  const script=path.join(dir,'node_modules','@anthropic-ai','claude-code','cli.js');
  fs.mkdirSync(path.dirname(script),{recursive:true});
  const flag=path.join(dir,'executed');
  f.write(script,'require("fs").writeFileSync('+JSON.stringify(flag)+',"unexpected")');
  f.write(path.join(dir,'claude.cmd'),'@echo off\r\n"%dp0%\\node.exe" "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n');
  f.write(path.join(dir,'qwen.cmd'),'"%dp0%\\..\\outside.js"');
  const form={...a.a,roles:'desk lead work review'};
  await a.propose(form);
  await a.propose({...a.b,roles:form.roles});
  await a.ask('看看还有谁能用');
  const card=a.last('catalog');
  assert.equal(card.stage,'choose');
  const row=card.items.find(x=>x.title==='claude');
  assert.equal(row.subtitle,script);
  assert(!card.items.some(x=>x.title==='qwen'));
  assert.equal(row.enabled,false);assert.match(row.body,/手动设置/);
  // No guessed Claude versions or levels before this bridge is trusted.
  await a.propose({...form,label:'Test Claude',executable:process.execPath,script,home:f.home('bridge-profile'),
    protocol:'text',model:'sonnet',args:'--print --no-session-persistence --strict-mcp-config --tools= --model sonnet --effort low'});
  await op('discover');
  const trusted=a.last('catalog').items.find(x=>x.title==='Test Claude');
  assert(trusted.enabled&&trusted.body.includes('low'));
  await op('pick',{id:trusted.key});
  await op('join');assert.equal(c.positions().length,0);
  const review=a.last('question');
  assert(review.message.includes(script)&&!review.message.includes('.cmd'));
  await answer(true,review.id);
  assert.equal(c.positions()[0]?.name,'triage');
  assert.equal(c.positions()[0]?.effort,'low');
  const members=a.last('catalog');assert.equal(members.stage,'invite');
  assert.equal(members.items.length,2);
  for(const x of members.items)await op('pick',{id:x.key});
  await op('join');assert.equal(c.positions().length,1);
  await answer();
  assert.equal(c.positions().length,3);
  assert.equal(c.board().jobs.length,0);
  assert(!fs.existsSync(flag));
  assert.deepEqual(f.calls(f.a),[]);
  assert(a.last('restoreDraft')?.text.includes('请找一位成员'));
});

test('onboarding: two independent custom CLI processes, no built-in providers',async t=>{
  const a=setup(t),{op,answer,c,f}=a;
  f.write(f.a.script,[
    "const raw=require('fs').readFileSync(0,'utf8');",
    "const plan={action:'gather',parts:[{seat:'review',ask:'核算总数'}],more:true};",
    "console.log(JSON.stringify(raw.includes('只读调研，下面是')?{action:'chat',reply:'汇总完毕'}:plan));"
  ].join('\n'));
  const roles='desk lead work review';
  const x=(await a.propose({...a.a,roles})).items[0].origin;
  const y=(await a.propose({...a.b,roles})).items[1].origin;
  assert((await a.ask('/summon slot set triage '+x)).setting!==true);
  await answer();
  assert.equal(a.last('catalog').stage,'invite');
  const row=a.last('catalog').items.find(item=>item.title===f.b.label);
  assert(row);await op('pick',{id:row.key});await op('join');await answer();
  assert.deepEqual(c.positions().map(p=>p.route),[x,y]);
  await a.req('access',{id:'full'});
  await a.ask('请组织一次讨论');
  await until(()=>c.board().jobs.some(j=>j.step==='summary'&&j.state==='returned'));
  assert.deepEqual([1,2,3].map(n=>c.job(n).route),[x,y,x]);
  assert.equal(c.job(3).output,JSON.stringify({action:'chat',reply:'汇总完毕'})+'\n');
  assert.equal(f.calls(f.b).length,1);
});

test('hotplug: local once accepts explicitly approved CLI bindings and checks each program',async t=>{
  const a=setup(t),{f,c}=a;
  const roles='desk lead work review';
  f.write(f.a.script,'require("fs").readFileSync(0);console.log(JSON.stringify({action:"dispatch"}))');
  const first=(await a.propose({...a.a,roles})).items[0].origin;
  const work=(await a.propose({...a.b,roles})).items[1].origin;
  const lead=(await a.propose({...a.other,roles})).items[2].origin;
  c.positions('triage',first);c.positions('work',work);c.positions('lead',lead);
  const questions=[];
  const outcome=await require('../src/pi/commands.cjs').command(a.r,'once 核算总数',async s=>{questions.push(s);return true});
  assert.deepEqual(JSON.parse(outcome).tickets,[1,2]);
  assert.equal(questions.length,3);
  assert.equal(c.job(2).route,work);
});

test('typed model IDs use locked read-only args in the existing settings form',async t=>{
  const a=setup(t),dir=a.f.home('model choices');
  for(const [name,model,flag] of [['qwen','qwen3.7-plus','plan'],['codex','future-123','read-only']]){
    const executable=path.join(dir,name+(process.platform==='win32'?'.exe':''));
    a.f.write(executable,'not executed');fs.chmodSync(executable,0o700);
    const form={...a.a,executable,script:'',args:'',model};
    const card=await a.op('prepare',{form});
    assert.equal(card.stage,'review',card.info);
    assert(card.body.includes(flag)&&card.body.includes('"--model","'+model+'"'));
    for(const override of [{args:'--yolo'},{model:'--help'},{model:'x --yolo'}])
      assert.equal((await a.op('prepare',{form:{...form,...override}})).stage,'form');
  }
  const rows=require('../src/pi/discover.cjs').candidates({projectRoot:a.project},{PATH:dir},dir);
  assert.deepEqual(rows.find(x=>x.name==='qwen').variants,[]);
});
test('manual registration rejects both Moonshot Kimi Code packages',async t=>{
  const a=setup(t);
  for(const name of ['kimi-code','kimi-cli']){
    const script=path.join(a.f.home(name),'node_modules','@moonshot-ai',name,'dist','index.js');
    fs.mkdirSync(path.dirname(script),{recursive:true});
    a.f.write(script,'not executed');
    const card=await a.op('prepare',{form:{...a.a,script,args:''}});
    assert.equal(card.stage,'form');assert.match(card.info,/暂不支持/);
  }
});
test('proxies reach the worker and CLI but echoed values are rejected before storage',async t=>{
  const a=setup(t);
  const mock={HTTP_PROXY:'http://alice:synthetic-pass@mock.invalid:81',HTTPS_PROXY:'http://mock.invalid:82',NO_PROXY:'test.invalid'};
  for(const [key,value] of Object.entries(mock)){
    const prior=process.env[key];process.env[key]=value;
    t.after(()=>{if(prior===undefined)delete process.env[key];else process.env[key]=prior});
  }
  a.f.write(a.f.a.script,[
    "const text=require('fs').readFileSync(0,'utf8');",
    "for(const [k,v] of Object.entries("+JSON.stringify(mock)+")) if(process.env[k]!==v)process.exit(81);",
    "console.log(text.includes('echo')?process.env.HTTP_PROXY:'present');"
  ].join('\n'));
  const bind=await a.ask('/summon slot set work '+(await a.propose(a.a)).items[0].origin);
  await a.answer(true,bind.id);
  for(const [i,word] of ['check','echo'].entries()){
    const q=await a.ask('@Work 核对标题 '+word);
    if(q)await a.answer(true,q.id);
    assert.equal(a.c.board().jobs.length,i+1);
    const j=await settle(a.c,i+1);
    assert.equal(j.state,i?'failed':'returned');
    if(!i){assert.equal(j.output.trim(),'present');a.c.closePosition(1)}
    assert(!/synthetic-pass|mock\.invalid|test\.invalid/.test(JSON.stringify([j,a.frames])));
  }
});

test('folder transfer through verified CLI workers sends only the approved subset and returns a summary',{skip:process.platform!=='win32'},async t=>{
  const a=setup(t),{f,c,op,answer}=a;
  const dir=f.home('Folder fixture');
  f.write(path.join(dir,'A.txt'),'alpha-fixture');
  f.write(path.join(dir,'B.txt'),'beta-fixture');
  f.write(f.a.script,[
    "const raw=require('fs').readFileSync(0,'utf8');",
    "if(!raw.includes('alpha-fixture')||!raw.includes('beta-fixture')||raw.includes('Folder fixture'))process.exit(15);",
    "const invite={action:'gather',parts:[{seat:'review',ask:'核对第二份',see:[2]}]};",
    "console.log(JSON.stringify(raw.includes('member-result')?{action:'chat',reply:'F2 行1 归纳完毕'}:invite));"
  ].join('\n'));
  f.write(f.b.script,[
    "const {version,id,profile,model,effort,prompt}=JSON.parse(require('fs').readFileSync(0,'utf8'));",
    "if(!prompt.includes('beta-fixture')||prompt.includes('alpha-fixture')||prompt.includes('Folder fixture'))process.exit(16);",
    "console.log(JSON.stringify({version,id,profile,model,effort,output:'member-result'}));"
  ].join('\n'));
  const roles='desk lead work review';
  const desk=(await a.propose({...a.a,roles})).items[0].origin;
  await a.propose({...a.b,roles});
  await a.ask('/summon slot set triage '+desk);await answer();
  const row=a.last('catalog').items.find(item=>item.title===f.b.label);
  await op('pick',{id:row.key});await op('join');await answer();
  const local=await a.ask('请阅读“'+dir+'”并逐份整理');
  assert(local.message.includes('仅本次授权'));
  for(const word of ['本次授权','Desk','F2','汇总']){
    assert(a.last('question').message.includes(word),word);
    await answer();
  }
  assert.deepEqual([1,2,3].map(n=>c.job(n).state),['returned','returned','returned']);
  assert.match(c.job(3).output,/归纳完毕/);
});

test('08 bound custom CLI appends an explicitly approved manual model in place without disturbing its other profile',async t=>{
  const a=setup(t),{c,f,req,answer,last}=a;
  const blue=(await a.propose(a.a)).items[0].origin;
  const green=(await a.propose(a.b)).items.find(x=>x.origin!==blue).origin;
  c.positions('lead',green);c.positions('review',blue);
  const prior=c.memberRoute('review'),file=fs.readFileSync(a.scope.file,'utf8');
  let serial=0;
  async function model(op,fields={}){
    const request=String(++serial);
    await req('models',{id:'lead',request,op,token:last('models')?.token,...fields});
    await until(()=>last('models')?.request===request&&!last('models')?.busy);
    return last('models');
  }
  for(const allow of [false,true]){
    const open=await model('open');
    assert(open.manual,open.info);
    const m=await model('apply',{model:'new-manual',effort:''});
    assert(m.done,m.info);
    const review=last('catalog');
    assert.equal(review.stage,'review',review.info);
    assert.match(review.body,/new-manual/);
    assert.equal(c.memberRoute('lead').model,'stone');
    assert.equal(fs.readFileSync(a.scope.file,'utf8'),file);
    await a.op('approve',{id:review.id,readOnly:true,noOverage:true});
    assert.match(last('question').message,/保存本机授权/);
    await answer(allow);
    assert.equal(c.memberRoute('lead').model,allow?'new-manual':'stone',last('catalog').info);
    assert.deepEqual(c.memberRoute('review'),prior);
    assert.equal(f.calls(f.b).length,0);
  }
  assert.equal(c.memberRoute('lead').effort,'default');
  const old=await model('open');
  assert.equal(old.items.find(i=>i.model==='stone').saved,'low');
  const approval=await a.ask('@Lead check fixture');
  assert.match(approval.details,/new-manual/);
  await answer();
  const j=await settle(c,1);
  assert.equal(j.state,'returned',j.reason);assert.match(j.output,/green new-manual/);
  assert.equal(f.calls(f.b).length,1);assert.equal(f.calls(f.a).length,0);
  a.close();
  const restarted=a.connect();
  assert.equal(restarted.c.memberRoute('lead').model,'new-manual');
  assert.equal(restarted.c.memberRoute('review').model,'leaf');
});
