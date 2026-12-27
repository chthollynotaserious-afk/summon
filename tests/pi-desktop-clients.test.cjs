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
test('variant expansion needs unbinding, reopening restores the exact profile and updating the selected binary fails closed',async t=>{
  const a=setup(t),{f,op,c}=a;
  const row=(await a.propose(a.a)).items[0];
  c.positions('lead',row.origin);
  const next={...a.a,effort:'high',tier:'2',args:'--variant=high'};
  assert.equal((await op('prepare',{form:next})).stage,'form');
  await op('unbind',{id:'lead'});
  assert.match(a.last('question').message,/解除/);
  await a.answer(false);
  assert.equal(c.positions().length,1);
  await op('unbind',{id:'lead'});await a.answer();
  const all=(await a.propose(next)).items;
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
