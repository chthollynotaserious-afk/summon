'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const home=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'desk-swap-')));
process.env.SUMMON_ROOM_HOME=home;
const {controller}=require('../src/pi/control.cjs');
const {attach}=require('../src/pi/desktop.cjs');
const {hash}=require('../src/store.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:5}));
let seq=0;
function host(t,target,answers,alone=false,scope=''){
  const project='swap-'+(++seq);
  const route=id=>{
    const custom=['pine','elm'].includes(id),go=['ds','kimi'].includes(id);
    const cli={id,label:id,identity:hash(scope+id),profile:id,seal:hash(id),tier:1,protocol:'text',roles:['desk','work','lead','review']};
    return {id:id+'-one',target:id,model:go?'opencode-go/'+(id==='ds'?'deepseek-v4.1-flash':'kimi-k3.2-flash'):'model-'+id,effort:'low',
      location:custom?'cli':go?'local':'cloud',...(custom?{cli}:go?{pool:'go',expiresAt:Date.now()+3600000}:{remote:{environment:project,branch:'test'}}),
      online:true,authorized:true,readOnlyVerified:true,noExtraCost:true,billing:'subscription',tools:['text'],pinnedOnly:true};
  };
  const routes=[route(target),route('elm')];
  const config={project,triage:true,clientsEnabled:true,clientRevision:hash(project),routes};
  const c=controller(config);
  c.installClients(routes.filter(r=>r.cli),config.clientRevision);
  c.positions('triage',routes[0].id);
  if(!alone)c.positions('work',routes[1].id);
  const frames=[],sent=[];
  const r={config,c,submit(q){
    const j=c.reserve({...q,viaPi:true});
    assert(c.claim(j.id)&&c.permit(j.id));
    sent.push(j);
    const v=j.position==='triage'?answers.shift():'材料';
    return c.receive(j.id,{state:'returned',output:typeof v==='string'?v:JSON.stringify(v)});
  }};
  const w=attach(r,x=>frames.push(x),()=>{});
  t.after(w.close);w.refresh(true);
  let n=0;
  const act=(action,data={})=>w.receive({action,group:'default',seq:++n,...data});
  const last=kind=>frames.findLast(x=>x.kind===kind);
  async function until(fn){
    for(let i=0;i<100;i++){w.refresh();if(fn())return;await new Promise(ok=>setTimeout(ok,12))}
    assert.fail('missing state, dispatched '+sent.map(x=>x.position).join(',')+' '+last('note')?.title);
  }
  return {act,c,sent,last,until,frames,config};
}
const plan={action:'gather',parts:[{seat:'work',ask:'比较材料'}],more:true};
const reply={action:'chat',reply:'可以'};
for(const target of ['ds','kimi','codex','agy','claude','pine']){
  test('hotplug '+target+' chat, night, follow-up and summary',async t=>{
    const d=host(t,target,[reply,plan,{...plan,parts:[{seat:'work',ask:'再核对一项'}]},{action:'chat',reply:'建议先看材料\nR1 完成 #3 #5 已比较'}]);
    await d.act('access',{id:'full'});
    await d.act('send',{line:'谈谈晴天'});
    assert.equal(d.sent[0]?.target,target,d.last('note')?.body||d.last('question')?.brief?.kind);
    await d.act('send',{line:'/night 6 07:00 比较两份材料'});
    const card=d.last('question');assert(card?.message.includes(d.sent[0].model));
    await d.act('answer',{id:card.id,yes:true});
    await d.until(()=>d.last('state').jobs.some(x=>x.handoff));
    assert.deepEqual(d.sent.map(j=>j.target),[target,target,'elm',target,'elm',target]);
    assert(d.last('state').jobs.find(x=>x.handoff).body.includes('建议先看材料'));
  });
}
test('fenced JSON and exactly one rewrite',async t=>{
  const fence='\x60\x60\x60';
  const d=host(t,'pine',['{bad',fence+'json\n'+JSON.stringify(reply)+'\n'+fence,'{bad','{bad']);
  await d.act('access',{id:'full'});
  for(let i=1;i<=2;i++){
    await d.act('send',{line:'谈谈晴天'});
    assert.equal(d.sent.length,2*i);
    assert.equal(d.sent.at(-1).step,'replan');
    assert.match(d.sent.at(-1).prompt,/格式错误/);
  }
});
test('only Desk can chat, no member is invented',async t=>{
  const d=host(t,'pine',[reply,plan],true);
  await d.act('access',{id:'full'});
  await d.act('send',{line:'谈谈晴天'});
  await d.act('send',{line:'请召集成员讨论'});
  assert.deepEqual(d.sent.map(j=>j.target),['pine','pine']);
  assert(d.frames.some(x=>x.kind==='state'&&x.jobs.some(j=>j.body.includes('成员空闲'))));
});

test('replacement fences outstanding approval, profile, history and active work',async t=>{
  const d=host(t,'pine',[reply,reply]),{c}=d;
  const {prepare,scope}=require('../src/pi/approval.cjs');
  const runtime={c,config:d.config};
  const approved=()=>prepare(runtime,{position:'triage',phase:'plan',prompt:'ask'},null,
    {...scope('default',c.board().generation),seatOnly:true}).q;
  await d.act('access',{id:'full'});
  await d.act('send',{line:'谈谈天气'});
  const before=approved(),identity=d.last('state').members.find(x=>x.key==='triage').note_key;
  c.positions('triage','elm-one');
  assert.throws(()=>c.reserve(before),/changed|expired/);
  const j=c.reserve(approved());
  assert(c.claim(j.id)&&c.permit(j.id));
  assert.throws(()=>c.positions('triage','pine-one'),/busy/);
  c.receive(j.id,{state:'returned',output:JSON.stringify(reply)});
  await d.act('refresh');
  const state=d.last('state');
  assert.notEqual(state.members.find(x=>x.key==='triage').note_key,identity);
  assert(state.jobs.find(x=>x.key==='1').subtitle.includes('model-pine'));
  assert(state.jobs.find(x=>x.key==='2').subtitle.includes('model-elm'));
  c.positions('triage','-');
  await d.act('send',{line:'再讨论一下'});
  assert(d.frames.some(x=>x.jobs?.some(j=>j.body.includes('还没有 Desk'))));
});
test('only the pool shared with the current Desk reserves headroom',async()=>{
  const {gate}=require('../src/pi/desk-quota.cjs');
  const calls=[],runtime={c:{pressure:(t,f)=>{calls.push([t,f]);return {holds:[]}}}};
  const p={deskTarget:'ds',limits:{finish:15}};
  await gate(runtime,p,'kimi');
  await gate(runtime,p,'ds',false,true);
  p.deskTarget='codex';
  await gate(runtime,p,'kimi');
  await gate(runtime,p,'codex');
  assert.deepEqual(calls,[['kimi',15],['ds',0],['kimi',0],['codex',15]]);
});

const funds=require('../src/pi/metered.cjs');
const {tx}=require('../src/store.cjs');
const policy=(account,x={})=>funds.policy({account,source:'manual',currency:'USD',...x});
const balance=(m,balance)=>funds.update(m,{at:Date.now(),currency:m.currency,balance});
test('metered decimal floors, currencies and incomplete inputs',()=>{
  const usd=policy('basic',{floor:''});
  assert.equal(usd.floor,5000000);
  assert.equal(funds.cost(usd,'a'),250000);
  for(const floor of ['-1','nan','1e4',' ','.5','1.0000001'])assert.throws(()=>policy('basic',{floor}));
  assert.throws(()=>policy('basic',{currency:'CNY',rate:'1'}));
  const cny=policy('basic',{currency:'CNY',floor:'6',rate:'0.1'});
  balance(usd,'5.25');balance(cny,'100');
  assert.match(funds.label(cny),/CNY 100/);
  assert.match(funds.label(usd),/USD 5\.25/);
  assert.throws(()=>funds.update(usd,{at:Date.now(),currency:'CNY',balance:'12'}));
});
test('metered last reservation shared across clients, uncertainty retained and recharge',()=>{
  const a=policy('last'),b=policy('last');
  const book=(m,id)=>tx((get,put)=>funds.reserve(get,put,m,id,'abc'));
  assert.throws(()=>book(a,'one'),/未知/);
  for(const amount of ['4','5','5.249999']){
    balance(a,amount);assert.throws(()=>book(a,'one'),/底线/);
  }
  balance(a,'5.25');const first=book(a,'one');
  assert.throws(()=>book(b,'two'),/底线/);
  tx((get,put)=>funds.settle(get,put,{id:'one',funds:first,dispatched:1,state:'cancelled',reason:'desk_timeout'}));
  assert.throws(()=>book(b,'two'),/底线/);
  balance(a,'7');assert(book(b,'two'));
});
test('metered provider refresh rejects stale, missing, wrong currency and failed readings',async()=>{
  const m=policy('live',{source:'deepseek'}),ok=async()=>({currency:'USD',at:Date.now(),balance:'9'});
  await funds.refresh(m,ok);
  for(const query of [async()=>({...(await ok()),at:Date.now()-61000}),async()=>({...(await ok()),currency:'CNY'}),async()=>null,async()=>{throw Error('do-not-store')} ]){
    await assert.rejects(funds.refresh(m,query),/余额读取失败/);
    assert.throws(()=>tx((get,put)=>funds.reserve(get,put,m,'x','text')),/未知/);
    assert(!funds.label(m).includes('do-not-store'));
  }
  await funds.refresh(m,ok);assert.match(funds.label(m),/USD 9/);
});
for(const paid of [false,true])test('metered night consent '+paid,async t=>{
  const d=host(t,'pine',[{action:'chat',reply:'建议记录\nR1 完成 本人判断'}],true);
  const route=d.config.routes[0];
  route.billing='metered';route.noExtraCost=false;route.meter=policy(paid?'on':'off');
  balance(route.meter,'5.25');
  await d.act('access',{id:'full'});
  await d.act('send',{line:'/night 5 07:00 核对'});
  const card=d.last('question');assert(card.message.includes('按量付费'));
  await d.act('answer',{yes:true,paid,id:card.id});
  if(paid)await d.until(()=>d.last('state').jobs.some(x=>x.handoff));
  assert.equal(d.sent.length,paid?1:0);
  assert.match(funds.label(route.meter),paid?/USD 5 ·/:/USD 5\.25/);
});

test('metered no implicit substitution and no credential fields in receipts',async t=>{
  const d=host(t,'codex',[plan]);
  const route=d.config.routes[1];
  route.billing='metered';route.noExtraCost=false;route.meter=policy('limited');
  balance(route.meter,'8');
  const list=require('../src/pi/gather.cjs').roster({config:d.config,c:d.c});
  assert.equal(list[0].free,false);
  require('../src/pi/quota.cjs').save('codex',d.config.project,'test',[{id:'weekly',remaining:0,resetAt:Date.now()+1e7}],Date.now());
  await d.act('access',{id:'full'});
  await d.act('send',{line:'请召集大家讨论'});
  assert.equal(d.sent.length,0);
  const m=policy('redact',{source:'deepseek'});
  await funds.refresh(m,async()=>({currency:'USD',at:Date.now(),balance:'6',extra:'not-for-storage'}));
  const x=tx(get=>get(funds.account(m)));
  assert(!JSON.stringify(x).includes('not-for-storage'));
});

test('final review is pinned to the selected custom Desk and cannot survive a swap',async t=>{
  const d=host(t,'pine',[]);
  await d.act('access',{id:'full'});
  await d.act('send',{line:'@Work 核对总数'});
  const {c,config}=d;
  assert.equal(c.job(1).state,'returned');
  const {command}=require('../src/pi/commands.cjs');
  let selected;
  await command({c,config,submit:q=>{selected=q;return {state:'reserved'}}},'final 1 比较两份核算结果',async msg=>msg.includes('model-pine'));
  assert.equal(selected.target,'pine');
  c.positions('triage','-');
  assert.throws(()=>c.reserve(selected));
  c.positions('triage','pine-one');
  assert.throws(()=>c.reserve(selected));
  await command({c,config,submit:q=>c.reserve(q)},'final 1 比较两份核算结果',async()=>true);
  assert.equal(c.job(2).target,'pine');
  assert(c.job(2).acceptance);
});

test('managed subscriptions require individual night opt-ins including Desk',async t=>{
  for(const subscriptions of [[],[false,true],[true,false],[true,true]]){
    const d=host(t,'pine',[{action:'chat',reply:'建议记录\nR1 完成 本人判断'}],false,'consent-'+seq);
    d.config.managed={};
    await d.act('send',{line:'/night 5 07:00 核对'});
    const card=d.last('question');
    assert.deepEqual(card.brief.subscriptions,['Desk · model-pine','work · model-elm']);
    await d.act('answer',{id:card.id,yes:true,subscriptions});
    if(subscriptions[0]){
      await d.until(()=>d.sent.length);
      assert.equal(d.sent[0].prompt.includes('model-elm'),subscriptions[1]);
    }else assert.equal(d.sent.length,0);
  }
});
test('Codex exec is a closed preset, Qwen requires plan and Kimi Code is unavailable',()=>{
  const {proposed,preset}=require('../src/pi/clients.cjs');
  const file=path.join(home,'candidate.json');
  function propose(name,model,argv){
    const executable=path.join(home,name+'.exe');
    fs.writeFileSync(executable,'fixture',{mode:0o700});
    return proposed(file,{version:1,project:'demo',clients:[{id:'sample',profile:'default',executable,
      protocol:'text',timeoutMs:3000,roles:['desk'],readOnly:true,subscription:'no-overage',
      variants:[{id:'v1',model,effort:'default',tier:1,args:argv}]}]});
  }
  for(const [name,model] of [['codex','gpt-6.3-astra'],['qwen','qwen3-coder-plus']]){
    const args=preset(name,model);
    assert(args.includes(name==='codex'?'read-only':'plan'));
    assert.deepEqual(propose(name,model,args).entries[0].exec.args,args);
    assert.throws(()=>propose(name,model,[...args,'--other']));
  }
  assert.throws(()=>propose('kimi','default',[]),/暂不支持/);
});

test('balance helper uses isolated Node without PowerShell or credential output',{skip:process.platform!=='win32'},async t=>{
  const cp=require('node:child_process'),m=policy('restricted',{source:'deepseek'});
  let ran=false;
  t.mock.method(cp,'execFile',(exe,args,opts,cb)=>{
    assert.equal(exe,process.execPath);
    assert.deepEqual(Object.keys(opts.env),['SystemRoot']);
    assert.deepEqual(args,['--no-addons',require.resolve('../scripts/deepseek-balance.cjs'),'USD']);
    // Synthetic registry and HTTPS in a disposable process. Never query this machine.
    const mock=[
      "const {Readable}=require('node:stream');",
      "require('node:child_process').execFileSync=()=> ' DEEPSEEK_API_KEY REG_SZ fixture-value';",
      "require('node:https').get=(url,opts,done)=>{",
      "if(url!=='https://api.deepseek.com/user/balance'||opts.headers.Authorization!=='Bearer fixture-value')throw Error();",
      "const r=Readable.from([JSON.stringify({is_available:true,balance_infos:[{currency:'USD',total_balance:'8.50'}],extra:'fixture-value'})]);",
      "r.statusCode=200;done(r);return r};",
      "require(process.argv[1])"
    ].join('\n');
    const child=cp.spawnSync(exe,['--no-addons','-e',mock,...args.slice(1)],{...opts,env:{SystemRoot:process.env.SystemRoot||'mock'},maxBuffer:4096});
    assert.equal(child.status,0);
    assert(!child.stdout.includes('fixture-value')&&!child.stderr);
    ran=true;cb(null,child.stdout);
  });
  await funds.refresh(m);assert(ran);assert.match(funds.label(m),/USD 8\.5/);
});
