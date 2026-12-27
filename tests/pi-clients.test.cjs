'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {fixture,until,settle}=require('./fixtures/pi-clients.cjs');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-client-ledger-'));
const {runtime}=require('../src/pi/runtime.cjs');
const {configure,readConfig}=require('../src/pi/config.cjs');
const {inspect,absolute,snapshot}=require('../src/pi/clients.cjs');
const {ask,command,usageQuery,widget}=require('../src/pi/commands.cjs');
const {execute,state}=require('../src/pi/ui.cjs');
const yes=async()=>true;
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
function setup(t){
  const f=fixture();t.after(f.cleanup);
  f.env.SUMMON_ROOM_HOME=home;
  Object.assign(process.env,f.env);
  const r=runtime(readConfig()),c=r.c;
  const say=(line,confirm=yes)=>command(r,line,confirm);
  const ui=(line,confirm=yes)=>execute(r,'default',line,confirm,()=>true);
  const bind=(client,variant='entry',name='lead')=>say('slot set '+name+' '+client.id+'.'+variant);
  const terminal=async(line,confirm=yes)=>JSON.parse(await ask(r,line,confirm));
  const load=async clients=>{f.approve(clients);return say('clients refresh')};
  return {...f,r,c,say,ui,terminal,bind,load};
}

test('external catalog: cold start, real stdin and JSON CLI turns, two profiles, rebind, late reply and removal',async t=>{
  const {a,b,other,r,c,load,bind,ui,say,terminal,calls,root}=setup(t);
  const pid=process.pid;
  assert.deepEqual(r.config.routes,[]);
  assert.match(await load([a,b,other]),/Paper Crane/);
  const checked=await say('clients check '+a.id);
  assert.match(checked,/额度未知/);assert.doesNotMatch(checked,/--read-only|client inventory|\.cjs/);
  assert.ok(widget(r,120).join(' ').includes(a.id));
  assert.equal(c.status().routes.length,4);
  assert.ok(c.status().routes.every(x=>x.state==='idle'&&!x.quota.fresh));
  assert.ok(!c.board().choices.work.includes(b.id+'.plus'));
  await assert.rejects(bind(b,'plus','work'));
  await assert.rejects(say('slot set lead '+a.id+'.entry',async()=>false));
  assert.equal(c.positions().length,0);
  await bind(a);
  assert.throws(()=>c.reserve({position:'lead',prompt:'no preview'}),/confirmation/);
  assert.throws(()=>c.reserve({target:a.id,location:'cli',prompt:'implicit'}));
  assert.throws(()=>c.reserve({target:'auto',prompt:'no fallback'}));
  const line='@'+a.id+' 核对 __hold__';
  for(const entry of [ui,x=>ask(r,x,assert.fail)]){
    const result=await entry('@'+a.id+' 和 @'+b.id+' 不要并行').catch(e=>e.message);
    assert.match(result,/分步/);
  }
  assert.equal((await terminal(line,async()=>false)).state,'blocked');
  assert.equal(c.board().jobs.length,0);
  let prompts=0;
  const start=await terminal(line,async msg=>{
    prompts++;assert.ok(msg.includes(line)&&msg.includes('profile blue')&&msg.includes('leaf'));
    assert.equal(calls(a).length,0);return true;
  });
  await until(()=>calls(a).length);
  assert.equal(prompts,1);
  await assert.rejects(bind(b),/busy/);
  await assert.rejects(say('slot drop lead'),/busy/);
  assert.ok(!c.board().choices.review.includes(a.id+'.entry'));
  await assert.rejects(bind(a,'entry','review.a'),/unavailable|busy/);
  await assert.rejects(terminal(line),/busy|pending/);
  const first=await settle(c,start.id);
  assert.equal(first.state,'returned');
  assert.ok(first.output.includes('plain blue --read-only/--variant=leaf')&&first.output.includes(line));
  assert.equal(first.profile,'blue');
  assert.equal(calls(a).length,1);
  await assert.rejects(bind(b),/busy/);
  assert.match(await load([b]),/在途或待验收/);
  assert.equal(c.positions()[0].route,a.id+'.entry');
  await say('close 1');
  await load([a,b,other]);
  await ui('/summon slot set lead '+b.id+'.plus');
  await assert.rejects(ui('@Lead 测试人工拒绝',async()=>false),/未授权/);
  assert.equal(calls(b).length,0);
  await ui('@Lead 核对 __command__',async (msg,details)=>{
    assert.ok(msg.includes('profile green')&&msg.includes('stone-v2')&&details.includes('__command__'));
    return true;
  });
  const second=await settle(c,2);
  assert.equal(second.state,'returned');assert.equal(second.provider.effort,'high');
  assert.equal(second.profile,'green');assert.equal(calls(b).length,1);
  assert.ok(second.output.startsWith('/summon clients refresh'));
  assert.equal(c.board().jobs.length,2);
  c.receive(first.id,{state:'returned',output:'late report'});
  assert.equal(c.job(1).digest,first.digest);assert.equal(c.job(2).digest,second.digest);
  assert.equal(c.positions()[0].route,b.id+'.plus');
  await ui('/summon close 2');
  await bind(other);
  const red=await terminal('@Lead another login');
  assert.match((await settle(c,red.id)).output,/plain red/);
  assert.equal(calls(other).length,1);assert.equal(calls(a).length,1);
  assert.equal(usageQuery(r,'project').calls,3);
  await say('close 3');
  await say('slot drop lead');
  await load([]);
  assert.deepEqual(c.positions(),[]);assert.deepEqual(r.config.routes,[]);
  await assert.rejects(terminal('@'+a.id+' removed'));
  assert.equal(c.job(2).route,b.id+'.plus');assert.equal(process.pid,pid);
  assert.ok(!JSON.stringify([c.status(),state(r),c.job(1)]).includes(root));
  assert.ok(!JSON.stringify(c.job(1)).includes('PRIVATE-STDERR'));
});

test('client pin guards stale previews, trust drift, busy refresh and malformed manifests without fallback',async t=>{
  const {a,b,other,file,config,r,c,load,bind,ui,say,calls,write,manifest,approve}=setup(t);
  await load([a,b]);await bind(a);
  await assert.rejects(ui('@Lead first',async()=>{await bind(b);return true}),/已变/);
  assert.equal(c.board().jobs.length,0);
  await bind(a);
  const original=fs.readFileSync(file);
  assert.match(await ui('@Lead drift',async()=>{manifest([{...a,args:['--different']}]);return true}),/catalog changed/);
  assert.equal(c.board().jobs.length,0);
  write(file,'{broken');
  assert.match(await say('clients refresh'),/清单未核实/);
  assert.equal(r.config.routes.length,3);
  write(file,original);assert.match(await say('clients refresh'),/Paper Crane/);
  assert.equal(c.positions()[0].state,'idle');
  await assert.rejects(ui('@Lead pending',async()=>{await load([a,b,other]);return true}),/已变/);
  await load([{...other,id:a.id},b]);
  assert.equal(c.positions()[0].state,'unavailable');
  await assert.rejects(ui('@Lead missing'));
  assert.equal(calls(a).length+calls(b).length+calls(other).length,0);
  await load([a,b]);await bind(a);
  const source=fs.readFileSync(a.script);
  write(a.script,'process.exit(77)');
  assert.match(await say('clients check'),/清单未核实/);
  assert.ok(snapshot(r.config.project).error);write(a.script,source);
  await say('clients refresh');
  await assert.rejects(say('clients trust '+file));
  await assert.rejects(ui('/summon clients refresh extra'));
  await assert.rejects(ui('/summon slot set lead '+a.id+'.entry --bad'));
  const fake=JSON.parse(fs.readFileSync(config));
  assert.throws(()=>configure({...fake,routes:[{id:'test',target:'codex',cli:{}}]}));
  assert.equal(c.board().jobs.length,0);
  // The worker repeats approval verification on its own side of the pipe.
  const approval=require('../src/pi/approval.cjs');
  const prepared=approval.prepare(r,{position:'lead',prompt:'before change'},null,approval.scope('default',c.board().generation));
  const task=c.reserve({...prepared.q,viaPi:true});
  approve([b]);
  await require('../src/pi/runtime.cjs').worker({project:r.config.project,route:r.config.routes[0],
    clientRevision:r.config.clientRevision,id:task.id,prompt:task.prompt});
  assert.equal(c.job(task.id).state,'blocked');assert.equal(calls(a).length,0);
});

test('real child failures never expose partial stdout, stderr or secrets and do not launch retries',async t=>{
  const {a,b,c,bind,load,terminal,calls,say}=setup(t);
  const quick={...a,timeoutMs:1300};
  await load([quick,b]);await bind(quick);
  for(const input of ['__exit__','__secret__','__huge__']){
    const ticket=await terminal('@Lead '+input),j=await settle(c,ticket.id);
    assert.equal(j.state,'failed');assert.ok(!j.output);
    assert.doesNotMatch(await say('show '+ticket.number),/PRIVATE|STDERR|PARTIAL/);
  }
  assert.equal(calls(a).length,3);
  await bind(b);
  const corrupt=await terminal('@Lead __wrong__');
  assert.equal((await settle(c,corrupt.id)).reason,'cli_invalid_receipt');
  await bind(quick);
  const hung=await terminal('@Lead __timeout__'),j=await settle(c,hung.id);
  assert.equal(j.state,'unknown');assert.equal(j.reason,'cli_timeout');
  await assert.rejects(bind(b),/busy/);
  await assert.rejects(terminal('@Lead again'),/pending|busy/);
  assert.equal(calls(a).length,4);assert.equal(calls(b).length,1);
});

test('only launcher-approved local files, profile roots and static arguments are accepted',async t=>{
  const {a,b,r,config,file,root,manifest,write,home:mkdir,tool,load,env,calls}=setup(t);
  assert.ok(absolute(String.raw`C:\Program Files\New Brand\client.exe`,true));
  for(const value of ['client.exe','//server/share/x.exe','C:\\Temp\\..\\evil.exe','C:\\bin\\x.exe:ads','C:\\bad\\foo.\\x.exe'])
    assert.ok(!absolute(value,true),value);
  for(const patch of [
    {args:['; echo unsafe']},{args:['--eval']},{args:['--api-key=private']},{args:['--exec=cmd']},{args:['$(touch)']},
    {env:{API_KEY:'forbidden'}},{executable:'node'},{executable:process.execPath,script:undefined,args:['-e','yes']},
    {script:path.resolve(__filename)},{id:'lead'},{id:'codex'},{roles:['triage']},{home:undefined},
    {variants:[{id:'m',model:'x',effort:'low',tier:1,args:['--login']}]}
  ]){
    manifest([{...a,...patch}]);assert.throws(()=>inspect(file));
  }
  manifest([a,{...a,id:b.id}]);assert.throws(()=>inspect(file),/profile/);
  const repo=mkdir('outside repo');fs.mkdirSync(path.join(repo,'.git'));
  write(path.join(repo,'.git','HEAD'),'ref: refs/heads/offline');
  const program=path.join(repo,'agent.cjs');write(program,'process.exit()');
  manifest([{...a,script:program}]);assert.throws(()=>inspect(file),/repositories/);
  if(process.platform!=='win32'){
    const writable=path.join(root,'untrusted-program');
    write(writable,'untrusted');fs.chmodSync(writable,0o720);
    manifest([{...a,executable:writable,script:undefined}]);
    assert.throws(()=>inspect(file),/must not be writable/);
    const link=path.join(root,'link.cjs');fs.symlinkSync(a.script,link);
    manifest([{...a,script:link}]);assert.throws(()=>inspect(file));
    manifest([{...a,executable:fs.realpathSync('/bin/sh'),script:undefined}]);assert.throws(()=>inspect(file));
    manifest([a]);fs.chmodSync(file,0o644);assert.throws(()=>inspect(file));fs.chmodSync(file,0o600);
  }
  manifest([a]);const stale=inspect(file).proof;
  manifest([b]);assert.throws(()=>tool('trust',stale));
  await load([{...a,readOnly:false},{...b,subscription:undefined}]);
  assert.deepEqual(r.c.board().choices.lead,[]);
  assert.ok(snapshot(r.config.project,{...process.env,SUMMON_PI_SUBSCRIPTION:''}).routes.every(x=>!x.online));
  const doctor=()=>spawnSync(process.execPath,['scripts/pi-doctor.cjs','--json'],{encoding:'utf8',env:{...process.env,...env}});
  let report=JSON.parse(doctor().stdout);
  assert.ok(report.routes.every(x=>x.quota==='UNKNOWN'&&x.reason!=='eligible'));
  await load([a]);report=JSON.parse(doctor().stdout);
  assert.equal(report.externalCalls,0);assert.equal(report.routes[0].client,'approved');
  assert.equal(report.routes[0].subscription,'USER_DECLARED');assert.equal(report.routes[0].login,'UNVERIFIED');
  assert.ok(!JSON.stringify(report).includes(root));assert.equal(calls(a).length,0);
  assert.doesNotMatch(fs.readFileSync(config,'utf8'),/executable|script/);
});

test('STOP fences the running client and a low weekly reading blocks new client confirmations',async t=>{
  const {a,r,c,say,terminal,bind,load,calls}=setup(t);
  await load([a]);await bind(a);
  const ticket=await terminal('@Lead __hold__');
  await until(()=>calls(a).length);
  await ask(r,'STOP',assert.fail);
  const interrupted=await settle(c,ticket.id);
  assert.equal(interrupted.stopRequested,true);
  assert.equal(interrupted.state,'unknown');
  assert.equal(interrupted.reason,'cli_interrupted');
  assert.equal(calls(a).length,1);
  await say('resume');
  await require('../src/pi/quota.cjs').updateCodex(r.config.project,async()=>({
    primary:{windowDurationMins:10080,usedPercent:91,resetsAt:Math.floor(Date.now()/1000)+900}}));
  assert.ok(c.board().halted);
  await assert.rejects(terminal('@Lead next',assert.fail),/weekly quota/);
  assert.equal(calls(a).length,1);
  await require('../src/pi/quota.cjs').updateCodex(r.config.project,async()=>({
    primary:{windowDurationMins:10080,usedPercent:80,resetsAt:Math.floor(Date.now()/1000)+900}}));
});

// On Windows point this explicitly at a local build of fixtures/cli-echo-win.c.
const echoProgram=process.platform==='linux'?'/usr/bin/cat':
  process.platform==='win32'?process.env.SUMMON_TEST_WIN_ECHO:undefined;
test('a standalone executable with spaces receives raw text without an interpreter or shell',
  {skip:!echoProgram},async t=>{
  const {a,root,c,load,bind,terminal,say,home:mkdir}=setup(t);
  // Multicall builds of coreutils select "cat" by argv[0]. Exercise the
  // unquoted path with spaces without changing the selected applet.
  const executable=process.platform==='win32'?path.join(root,'Local Program With Spaces.exe'):
    path.join(mkdir('Local Program With Spaces'),'cat');
  fs.copyFileSync(echoProgram,executable);fs.chmodSync(executable,0o700);
  const native={...a,executable,script:undefined,args:[],variants:[{...a.variants[0],args:[]}]};
  await load([native]);await bind(native,'entry','review.a');
  const line='@review.a echo "$(literal)"\n保留换行 ; &';
  const ticket=await terminal(line);
  const receipt=await settle(c,ticket.id);
  assert.equal(receipt.state,'returned',receipt.reason);assert.equal(receipt.output,line);
  await say('close '+ticket.number);
});
