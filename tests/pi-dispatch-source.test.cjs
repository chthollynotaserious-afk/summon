'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const temp=()=>fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'dispatch-source-')));
process.env.SUMMON_ROOM_HOME=temp();
const {setup,desktop}=require('./fixtures/pi-rework.cjs'),X=require('../src/pi/workspace-group.cjs');
const G=require('../src/pi/group.cjs'),V=require('../src/pi/group-view.cjs');
const task='请协作审查项目源码，明确依据和缺口';
const plan={action:'gather',parts:[{seat:'work',ask:'盘点源码'},{seat:'lead',ask:'独立盲审',blind:true,after:['work']}]};
const end={action:'chat',reply:'源码审查通过，已验证实现。'};
let serial=0;
function code(n){
  const a='START-源码\n',b='\nEND-材料',room=n-Buffer.byteLength(a+b);
  return a+'中'.repeat(Math.floor(room/3))+'x'.repeat(room%3)+b;
}
function host(t,answers=[plan,end]){
  const root=temp(),r=setup('src-test-'+(++serial),{answers,work:'peer-private-comment'}),{c}=r;
  r.config.projectRoot=root;
  const put=(f,s)=>fs.writeFileSync(path.join(root,f),s);
  put('a.js',code(300));
  const calls=[],original=r.submit;
  r.submit=q=>{
    const j=original(q);
    const record=spawnSync(process.execPath,['-e',"process.stdout.write(require('node:fs').readFileSync(0))"],
      {input:r.sent.at(-1).prompt,cwd:root,encoding:'utf8',windowsHide:true,env:{SystemRoot:process.env.SystemRoot}});
    assert.equal(record.status,0);
    calls.push({seat:q.position,body:record.stdout,q});
    return j;
  };
  const w=desktop(r);
  const pick=async f=>{
    await w.act('workspace',{op:'files',english:false});
    const item=w.last('workspace').items.find(x=>x.title===f);assert(item?.route,f);
    await w.act('workspace',{op:item.route,english:false});
  };
  async function settle(until=()=>false){
    for(let i=0;i<22&&!until();i++){w.win.refresh(true);await new Promise(f=>setImmediate(f))}
  }
  const view=()=>JSON.stringify([w.last('state')?.jobs,w.last('note')]);
  const groups=()=>G.list(JSON.stringify([r.config.project,false]));
  t.after(()=>{w.win.close();fs.rmSync(root,{force:true,recursive:true})});
  return {w,c,r,root,put,pick,settle,calls,groups,view};
}
function observe(t,h){
  const read=fs.readFileSync,reads=[];
  fs.readFileSync=function(f,...a){if(typeof f==='string'&&path.resolve(f)===path.join(h.root,'a.js'))reads.push(f);return read.call(this,f,...a)};
  t.after(()=>fs.readFileSync=read);
  return reads;
}
test('manual material counts source bytes only, rejects the exact ceiling and the thirteenth file',t=>{
  const h=host(t),paths=Array.from({length:12},(_,i)=>i+'.js');
  for(const f of paths)h.put(f,'中');
  h.put('0.js',code(41999-33));
  const material=X.attach(h.root,paths),payload=X.material({meta:{material}});
  assert.equal(payload.length,12);assert.equal(payload.reduce((n,[,v])=>n+Buffer.byteLength(v),0),41999);
  assert.throws(()=>X.attach(h.root,[...paths,'a.js']),/12/);
  h.put('0.js',code(42000-33));assert.throws(()=>X.attach(h.root,paths),/42000|42,000/);
});
test('manual group attachment and native preview do not read file bodies on refusal',async t=>{
  const h=host(t),reads=observe(t,h);
  const team=require('../src/pi/group-run.cjs').launch(h.r,()=>false,()=>{});
  await assert.rejects(team.start('分析源码','default',async()=>false,()=>true,{line:'分析源码',material:['a.js']}),/未授权/);
  assert.deepEqual(reads,[]);
  const no=await h.w.send('/native read work | a.js | 分析源码',()=>false);
  assert.equal(no.approvals.length,1);assert.deepEqual(reads,[]);assert.equal(h.calls.length,0);
});
test('Gather forwards selected UTF-8 source verbatim, no peer opinion to a blind recipient, Desk gets the evidence boundary',async t=>{
  const h=host(t);h.put('a.js',code(41999));await h.pick('a.js');
  const id='orbit',identity=require('../src/store.cjs').hash(id);
  h.r.config.clientsEnabled=true;
  h.c.installClients([{target:id,id:id+'.entry',model:'stone',effort:'low',online:true,authorized:true,noExtraCost:true,pinnedOnly:true,
    readOnlyVerified:true,pool:'cli-'+identity.slice(0,24),location:'cli',tools:['text'],billing:'subscription',
    cli:{id,profile:'blue',label:'Orbit',roles:['lead'],tier:1,seal:identity,identity,protocol:'json-v1'}}],'fixture');
  h.c.positions('lead','orbit.entry');h.w.win.refresh(true);
  const reply=await h.w.send(task);await h.settle();
  assert.deepEqual(h.calls.map(x=>x.seat),['triage','work','lead','triage'],h.view().slice(-250));
  assert(reply.approvals.some(q=>/a\.js/.test(q.message)&&/41999/.test(q.message)));
  assert.doesNotMatch(h.calls[0].body,/START-源码/);
  for(const x of h.calls.slice(1,3)){
    assert(x.body.includes(JSON.stringify(code(41999))),x.seat);
    assert(!x.q.web&&!x.q.nativeGrant);
  }
  assert.doesNotMatch(h.calls[2].body,/peer-private-comment/);
  assert.match(h.calls[3].body,/已提供材料/);assert.match(h.view(),/已提供材料/);
  assert.doesNotMatch(h.view(),/源码审查通过/);
});
test('a file selected in the UI is not consent to read or send it',async t=>{
  const h=host(t);await h.pick('a.js');const reads=observe(t,h);
  const answer=await h.w.send(task,q=>q.brief?.seats?.[0]?.seat==='triage');
  assert(answer.approvals.some(q=>q.message.includes('a.js')));
  assert.equal(h.calls.length,1);assert.deepEqual(reads,[]);
});
test('an unselected codebase is explicitly unseen by members and in the user report',async t=>{
  const h=host(t);await h.w.send(task);await h.settle();
  assert.equal(h.calls.length,4);
  for(const x of h.calls.slice(1))assert.match(x.body,/未看到源码/);
  assert.match(h.view(),/未看到源码/);assert.doesNotMatch(h.view(),/源码审查通过/);
});
test('a source-only request cannot be silently truncated to fit the final prompt',async t=>{
  const h=host(t);h.put('a.js','"'.repeat(41000));await h.pick('a.js');
  await h.w.send(task);await h.settle();
  assert.equal(h.calls.length,1);assert.match(h.view(),/60000|60,000/);assert.match(h.view(),/缩小/);
});
test('selection drift during approval invalidates the grant, even at the same byte count',async t=>{
  const h=host(t);await h.pick('a.js');
  await h.w.send(task,q=>{if(q.message.includes('a.js'))h.put('a.js',code(300).replace('START','ALERT'));return true});
  await h.settle();assert.equal(h.calls.length,1);assert.match(h.view(),/变化|改变/);
});
test('a material grant verifies scope and expiry before reading and rechecks file digests',t=>{
  const h=host(t),m=X.attach(h.root,['a.js']),g={meta:{material:m}};
  const until=m.until,reads=observe(t,h);
  m.until=1;assert.throws(()=>X.material(g),/到期/);assert.equal(reads.length,0);
  m.until=until;h.put('a.js','different');assert.throws(()=>X.material(g),/变化/);
});
test('a named team uses the existing file picker when native tools are unavailable',async t=>{
  const h=host(t);await h.pick('a.js');
  const seen=[];
  h.r.submit=q=>{
    const j=h.c.reserve({...q,viaPi:true});assert(h.c.claim(j.id)&&h.c.permit(j.id));
    const data=JSON.parse(q.prompt.slice(q.prompt.lastIndexOf('{"goal":'))),phase=q.teamLease.phase;
    seen.push({phase,data,body:q.prompt});
    const d=phase==='plan'?{summary:'按分工核对',items:[]}:phase==='work'?{status:'done',text:'盘点结论'}:
      {digest:data.digest,pass:true,coverage:data.items.map(x=>x.id),note:'源码审查通过，已验证实现。'};
    return h.c.receive(j.id,{state:'returned',output:JSON.stringify(d),source:'offline'});
  };
  await h.w.send('Kimi 自主分工，Work 盘点源码，Lead 独立盲审');await h.settle(()=>!!h.groups()[0]?.result);
  assert.deepEqual(seen.map(x=>x.phase),['plan','work','review','accept'],h.view().slice(-300));
  assert.equal(seen[0].data.files,undefined);
  for(const x of seen.slice(1))assert.equal(x.data.files[0][1],code(300));
  assert.doesNotMatch(seen[2].body,/盘点结论/);
  const g=h.groups()[0];assert(g?.result,JSON.stringify([g?.phase,g?.reason]));
  const report=JSON.stringify(V.report(g));
  assert.match(report,/已提供材料/);assert.doesNotMatch(report,/源码审查通过/);
});

test('a different task or route cannot use the approved file grant, even for a preflight read',t=>{
  const h=host(t),paths=['a.js'],m=X.attach(h.root,paths,X.outline(h.root,paths),{task:'main',bindings:{work:'one'}});
  const reads=observe(t,h);
  for(const row of [['other','work','one'],['main','lead','one'],['main','work','other']])
    assert.throws(()=>X.boundFiles(m,...row,h.root),/对象/);
  assert.equal(reads.length,0);
  assert.equal(X.boundFiles(m,'main','work','one',h.root)[0][1],code(300));
});
test('a change after reservation is checked again before a child can start',async t=>{
  const h=host(t),submit=h.r.submit,blocked=[];
  await h.pick('a.js');
  h.r.submit=q=>{
    if(q.position!=='work')return submit(q);
    const j=h.c.reserve({...q,viaPi:true});
    assert(h.c.claim(j.id));h.put('a.js','changed');
    blocked.push(!h.c.permit(j.id));
    return h.c.receive(j.id,{state:'blocked',reason:'not_sent'});
  };
  await h.w.send(task);await h.settle();
  assert.deepEqual(blocked,[true]);assert.equal(h.calls.length,1);assert.match(h.view(),/未看到源码/);
});
test('a changed file between dependent deliveries preserves the first receipt and reports the actual gap',async t=>{
  const h=host(t),submit=h.r.submit;await h.pick('a.js');
  h.r.submit=q=>{
    const result=submit(q);
    if(q.position==='work')h.put('a.js','new version');
    return result;
  };
  await h.w.send(task);await h.settle();
  assert.equal(h.calls.filter(x=>x.seat==='work').length,1);
  assert(!h.calls.some(x=>x.seat==='lead'));
  assert.match(h.view(),/已提供材料/);assert.match(h.view(),/lead.{0,16}未看到源码/);
});
test('stale and missing selections disclose the gap and do not dispatch a worker',async t=>{
  const h=host(t);await h.pick('a.js');fs.unlinkSync(path.join(h.root,'a.js'));
  await h.w.send(task);await h.settle();
  assert.deepEqual(h.calls.map(x=>x.seat),['triage']);assert.match(h.view(),/未看到源码.*缺少文件/);
});

test('the cloud transport is limited to 12000 characters including the envelope, before any worker starts',async t=>{
  const h=host(t);h.put('a.js','x'.repeat(12000));await h.pick('a.js');
  await h.w.send(task);await h.settle();
  assert.deepEqual(h.calls.map(x=>x.seat),['triage']);assert.match(h.view(),/lead.*12000.*缩小/);
});
