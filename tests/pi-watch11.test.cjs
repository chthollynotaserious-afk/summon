'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),test=require('node:test');
const home=process.env.SUMMON_ROOM_HOME=fs.realpathSync.native(fs.mkdtempSync(path.join(process.env.WATCH11_EVIDENCE||os.tmpdir(),'watch11-')));
const {setup,desktop}=require('./fixtures/pi-rework.cjs'),W=require('../src/pi/watch-run.cjs'),
 G=require('../src/pi/group.cjs'),D=require('../src/pi/watch-delivery.cjs'),{hash}=require('../src/store.cjs');
test.after(()=>{if(!process.env.WATCH11_EVIDENCE)fs.rmSync(home,{recursive:true,force:true});else console.log(home)});
const row=(id,extra={})=>({id,sourceId:id,goal:'synthetic '+id,allowed:true,author:'work',...extra});
const draft=(items,budget=10)=>({source:'fixture',revision:'1',items,budget,until:new Date(Date.now()+120000).toISOString()});
const start=(r,d)=>W.commit(r,W.preview(r,'default',d));
function fixture(name,opt={}){
 const r=setup(name),{c}=r,identity=hash(name),id='orbit';
 const client={target:id,id:id+'.entry',model:'stone',effort:'low',online:true,authorized:true,noExtraCost:true,pinnedOnly:true,
  readOnlyVerified:true,pool:'cli-'+identity.slice(0,24),location:'cli',tools:['text'],billing:'subscription',
  cli:{id,profile:'blue',label:'Orbit',roles:['work','lead','review'],tier:1,seal:identity,identity,protocol:'json-v1',overnightConsent:true}};
 r.config.clientsEnabled=true;c.installClients([client],'test-'+name);c.positions('review',client.id);
 r.submit=async q=>{
  const j=c.reserve({...q,viaPi:true});
  if(opt.reserve)return;
  assert(c.claim(j.id)&&c.permit(j.id));
  const phase=q.teamLease?.phase||'light';
  r.sent.push({id:j.id,seat:j.position,phase,item:j.watchItem,at:new Date().toISOString()});
  if(opt.hold===j.watchItem)return;
  let output='synthetic result';
  if(q.teamLease){
   const data=JSON.parse(q.prompt.slice(q.prompt.lastIndexOf('{"goal":')));
   if(phase==='review')assert.equal(data.review,undefined);
   output=JSON.stringify(phase==='plan'?{summary:'test',items:[]}:phase==='work'?{status:'done',text:'synthetic candidate',...opt.edits}:
    {digest:data.digest,pass:true,verified:!opt.fail,coverage:data.items.map(x=>x.id),note:'checked'});
  }
  c.receive(j.id,{state:'returned',source:'offline',output});
 };
 return r;
}
async function pump(r,done=()=>W.latest(r).end){
 const team=require('../src/pi/group-run.cjs').launch(r,()=>false,()=>{});
 try{
  for(let i=0;i<45;i++){
   W.advance(r,()=>{});
   await team.tick(r.c.board());
   await new Promise(f=>setImmediate(f));
   if(done())return W.latest(r);
  }
  assert.fail(JSON.stringify([W.latest(r).items,G.list(W.project(r)).map(g=>[g.phase,g.reason,g.spent]),r.sent]));
 }finally{team.close()}
}
test('A B C D E · durable restart, single blind group and upload-only retry',async()=>{
 const r=fixture('five',{hold:'D'}),d=draft([row('A'),row('B',{allowed:false}),row('C',{after:['B']}),row('D'),row('E',{after:['A'],reviewer:'review'})]);
 r.watchDelivery={destination:'local-fixture'};const id=start(r,d);delete r.watchDelivery;
 await pump(r,()=>r.sent.some(a=>a.item==='D'));
 const j=r.sent.find(x=>x.item==='D');assert(j);
 assert.equal(W.latest(r).items[0].state,'accepted');
 r.c.receive(j.id,{state:'returned',source:'offline',output:'delayed result'});
 const v=await pump(r);console.log(JSON.stringify([v.items.map(i=>[i.id,i.state,i.reason]),r.sent]));
 assert.deepEqual(v.items.map(i=>i.state),['accepted','blocked','blocked','accepted','accepted']);
 assert.deepEqual(r.sent.map(x=>x.item),['A','D','E','E','E','E']);
 const g=G.read(v.items[4].group);
 assert(W.pass(g));
 assert(!W.pass({...g,result:{...g.result,verified:false}}));
 assert(!W.pass({...g,version:g.version+1}));
 assert(!W.pass({...g,reviewer:g.items[0].by}));
 assert(!W.pass({...g,goal:'different version'}));
 assert.throws(()=>start(r,d));
 const data=fs.readFileSync(path.join(D.folder(v),'latest-run.json'),'utf8');
 assert.equal(D.consume(data,id).items.length,5);assert.throws(()=>D.consume(data,'wrong'));assert.throws(()=>D.consume(data,id,Date.now()+90000000));
 let count=0;
 const files=new Map(),fake={destination:'local-fixture',
  async upsert(name,body,sha){count++;assert.equal(hash(body),sha);files.set(name,body);return {id:name,version:2,link:'./'+name}},
  async latest(seq,body,sha){assert.equal(seq,v.seq);return this.upsert('latest-run.json',body,sha)},
  async read(name){return count===1?'wrong':files.get(name)}};
 assert.equal((await D.deliver(id,fake)).state,'retry');
 assert.equal((await D.deliver(id,fake)).state,'verified');
 await D.deliver(id,fake);assert.equal(count,6);assert.equal(files.get('latest-run.json'),data);assert.equal(r.sent.length,6);
});
test('verified false cannot unlock a dependency',async()=>{
 const r=fixture('unverified',{fail:true});start(r,draft([row('A',{reviewer:'review'}),row('B',{after:['A']})]));
 const v=await pump(r);
 assert.equal(v.items[0].state,'blocked');assert.equal(v.items[1].state,'blocked');assert(!r.sent.some(x=>x.item==='B'));
});
test('desktop rejection, editable approval, detach and scoped stop',async t=>{
 const r=fixture('desktop11',{hold:'A'}),w=desktop(r);t.after(()=>w.win.close());
 const input='/watch '+JSON.stringify(draft([row('A')]));
 const reply=await w.send(input,()=>false);
 assert.equal(reply.approvals.length,1,JSON.stringify(reply.notes));assert.equal(reply.approvals[0].brief.text,input);
 assert(!W.latest(r));await w.send(input);w.win.detach();
 await new Promise(f=>setImmediate(f));
 const v=W.latest(r);assert(v);
 const a=require('../src/pi/approval.cjs'),q=a.prepare(r,{position:'review',prompt:'manual',phase:'execute'},undefined,{...a.scope('default',r.c.board().generation),seatOnly:true});
 const manual=r.c.reserve({...q.q,viaPi:true});assert(r.c.claim(manual.id)&&r.c.permit(manual.id));
 await w.act('send',{line:'STOP '+v.runId});
 assert(r.c.job(v.items[0].job).stopRequested);assert(!r.c.job(manual.id).stopRequested);
 for(const id of [manual.id,v.items[0].job]){
  r.c.receive(id,{state:'returned',output:'late',source:'offline'});r.c.closePosition(id);
 }
 W.advance(r,()=>{});
});
test('budget and deadline race between reserve and permit',async()=>{
 const b=fixture('budget');start(b,draft([row('A'),row('B')],1));
 const v=await pump(b);assert.equal(v.calls.length,1);assert.equal(v.items[1].state,'blocked');
 const r=fixture('cut',{reserve:true}),id=start(r,draft([row('A')]));
 await pump(r,()=>W.read(id).calls.length);
 const j=W.read(id).calls[0].job;assert(r.c.claim(j));
 const now=Date.now;try{
  const cut=W.read(id).until;Date.now=()=>cut+1;
  assert(!r.c.permit(j));W.advance(r,()=>{});
 }finally{Date.now=now}
 assert.equal(W.read(id).state,'deadline');assert.equal(W.read(id).calls[0].state,'released');
});
test('fingerprint change, duplicate identity, explicit redo',async()=>{
 const r=fixture('change'),d=draft([row('A')]);
 assert.throws(()=>start(r,draft([row('A'),row('A')])));
 start(r,d);r.config.routes.find(m=>m.id==='cheap').model='other';
 const v=await pump(r);assert.equal(v.items[0].state,'blocked');assert.equal(r.sent.length,0);
 const s=fixture('redo');start(s,d);const old=await pump(s);
 assert.throws(()=>start(s,d));d.items[0].redo=true;start(s,d);const next=await pump(s);
 D.publish(old);assert.equal(JSON.parse(fs.readFileSync(path.join(D.folder(old),'latest-run.json'))).runId,next.runId);
});


test('Windows patch approval by exact digest and real offline command',{skip:process.platform!=='win32'},async t=>{
 const X=require('../src/pi/workspace-group.cjs');
 const r=fixture('patch11',{edits:{edits:[{path:'a.js',old:'one',new:'two'}]}});
 const root=r.config.projectRoot=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'patch11-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const file=path.join(root,'a.js');
 fs.writeFileSync(file,'one');fs.writeFileSync(path.join(root,'check.cjs'),"require('assert').equal(require('fs').readFileSync('a.js','utf8'),'two')");
 fs.writeFileSync(path.join(root,'summon.tasks.json'),JSON.stringify([{id:'test',exe:'node',args:['check.cjs']}]));
 const id=start(r,draft([row('P',{reviewer:'review',requirement:'patch',files:['a.js'],commands:['test']})]));
 const team=require('../src/pi/group-run.cjs').launch(r,()=>false,()=>{});t.after(()=>team.close());
 let approved=false;
 for(let i=0;i<120&&!W.read(id).end;i++){
  W.advance(r,()=>{});await team.tick(r.c.board());const g=G.list(W.project(r))[0];
  if(g&&X.awaiting(g)&&!approved){
   assert.equal(fs.readFileSync(file,'utf8'),'one');
   assert.throws(()=>team.threads.approve(g.id,'default','stale'));
   team.threads.approve(g.id,'default',X.digest(g));approved=true;
  }
  await new Promise(f=>setTimeout(f,15));
 }
 const v=W.read(id),x=v.items[0];
 assert.equal(x.state,'accepted',JSON.stringify([x.reason,G.list(W.project(r))[0]?.reason,x.evidence,r.sent]));
 assert(approved);assert.equal(fs.readFileSync(file,'utf8'),'two');assert.equal(x.evidence.commands[0].exit,0);
 assert(W.pass(G.read(x.group)));
 fs.writeFileSync(file,'three');assert(!W.pass(G.read(x.group)));
});
test('separate core processes resume receipts and reconcile without watcher or window',()=>{
 fs.writeFileSync(path.join(home,'child.fixture'),'offline');
 for(const mode of ['interrupt','resume','detach']){
  const child=require('node:child_process').spawnSync(process.execPath,[path.join(__dirname,'fixtures','watch11-child.cjs'),home,mode],
   {windowsHide:true,timeout:20000,encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
 }
 const events=fs.readFileSync(path.join(home,'child.log'),'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(new Set(events.map(x=>x.pid)).size,3);assert.equal(events.at(-1).calls,1);
});

test('floor equality, fallback identity, Night ownership and one-hour expiry',async()=>{
 const r=fixture('floor11');
 const quota=require('../src/pi/quota.cjs');
 quota.save('ds',r.config.project,'fixture',[{id:'weekly',remaining:0.15,resetAt:Date.now()+60000}],Date.now());
 assert.throws(()=>start(r,draft([row('A')])),/没有可派发项/);
 const s=fixture('owner11');
 assert.throws(()=>start(s,draft([row('E',{fallback:'review',reviewer:'review'})])));
 const d=draft([row('A',{sourceId:undefined,locator:'notes.txt#A'})]);
 const preview=W.preview(s,'default',d);
 const idem=W.preview(s,'default',d);
 const key='pi:desktop:'+hash(W.project(s));
 const engine=require('../src/pi/coordinator.cjs').coordinator(s,key,{schedule(){}});
 const night={goal:d.items[0].goal,root:{task:'night'},until:Date.now()+50000,spent:0,group:'default'};
 const id=W.commit(s,preview);
 assert.throws(()=>W.commit(s,idem));assert.throws(()=>engine.start(night),/执行权/);
 assert.throws(()=>G.create({project:W.project(s),goal:night.goal,members:['work'],id:'other',budget:5}),/值守/);
 await pump(s);
 d.items[0].locator='moved';assert.throws(()=>start(s,d));
 assert.equal(W.read(id).calls.length,1);
 assert.match(W.london(Date.parse('2027-07-01T08:00:00Z')),/GMT\+01:00/);
 assert.match(W.london(Date.parse('2027-01-01T08:00:00Z')),/GMT\+00:00/);
 const u=fixture('hour11'),long=draft([row('J')]);long.until=new Date(Date.now()+7200000).toISOString();
 const ref=start(u,long),v=W.read(ref);
 assert(v.items[0].until<v.until);
 v.items[0].until=Date.now()-1;require('../src/store.cjs').tx((get,put)=>put('pi:watch11:'+ref,v));W.advance(u,()=>{});
 assert.equal(W.read(ref).items[0].state,'blocked');assert(!u.sent.length);
});

test('two Groups share one budget and one live ownership slot',async()=>{
 const r=fixture('groups11'),d=draft(['one','two','three'].map(id=>row(id,{reviewer:'review'})),8);
 const id=start(r,d);
 const v=await pump(r,()=>{
  assert(W.read(id).items.filter(x=>x.group&&x.state==='running').length<=1);
  return W.read(id).end;
 });
 assert.deepEqual(v.items.map(i=>i.state),['accepted','accepted','blocked']);
 assert.equal(v.calls.filter(a=>a.state==='spent').length,8);
 assert.deepEqual(r.sent.map(j=>j.item),['one','one','one','one','two','two','two','two']);
});
test('light task interrupted after permit stays unknown without repeat',async()=>{
 const r=fixture('lost11',{hold:'A'}),d=draft([row('A'),row('B',{after:['A']})]);
 start(r,d);await pump(r,()=>r.sent.length);
 r.c.receive(r.sent[0].id,{state:'unknown',reason:'worker_missing',source:'offline'});
 const v=await pump(r);assert.equal(v.items[0].state,'unknown');assert.equal(v.items[1].state,'blocked');
 assert.equal(v.items[0].evidence.code,'worker_missing');assert.match(v.items[0].reason,/请勿重发/);
 d.items[0].redo=true;assert.throws(()=>start(r,d));assert.equal(r.sent.length,1);
});
test('one group host observes to the deadline, old core cannot claim it and counters are bounded',async t=>{
 const O=require('../src/pi/watch-observation.cjs');
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 const r=fixture('observed11'),g=r.c.createGroup('one hour trial');
 r.watchHost=true;
 const d={...draft([row('A',{author:'review'}),row('B',{author:'review',audit:true,notBefore:new Date(now+30000).toISOString()})],2),
  observe:{seconds:30,streams:['project-a','project-b']},parallel:1};
 const id=W.commit(r,W.preview(r,g.id,d)),other={...r,watchHost:false};
 assert.equal(W.latest(other),null);
 assert.equal(W.visible(other,g.id).runId,id);
 assert.equal(W.visible(other,'default'),null);
 assert.match(await W.command(other,g.id,'/watch status'),/采样 1 次 · 漏采 0 次 · 调用 0\/2/);
 await assert.rejects(W.command(other,'default','/watch stop '+id));
 assert.equal(W.advance(other,()=>{}),Infinity);
 assert.equal(r.sent.length,0);
 assert.throws(()=>start(other,draft([row('X')])),/另一核心/);
 const signal={stream:'project-a',sequence:1,digest:hash('not forwarded'),passed:4,failed:0};
 assert.throws(()=>O.record(r,id,{...signal,body:'not forwarded'}));
 const a=O.record(r,id,signal);assert.deepEqual(O.record(r,id,signal),a);
 assert.throws(()=>O.record(r,id,{...signal,passed:6}));
 O.record(r,id,{...signal,stream:'project-b'});
 await pump(r,()=>W.latest(r).items[0].state==='accepted');
 assert.equal(r.sent.length,1);assert.equal(W.latest(r).state,'running');
 now+=30000;
 await pump(r,()=>W.latest(r).items[1].state==='accepted');
 const x=W.latest(r).items[1];
 assert.equal(x.measurement.streams[1].passed,4);assert.equal(x.measurement.samples,2);
 assert.equal(x.measurement.calls,1);assert.doesNotMatch(JSON.stringify(x.measurement),/not forwarded/);
 assert.ok(r.c.board().jobs.every(j=>j.group===g.id));assert.equal(r.sent.length,2);
 for(let i=0;i<3;i++){now+=30000;W.advance(r,()=>{})}
 assert.equal(W.latest(r).state,'completed');assert.equal(W.latest(r).observation.samples,5);
 assert.throws(()=>O.record(r,id,{...signal,sequence:2}));
 assert.equal(r.sent.length,2);
});
test('observation gaps are reported even when every member returned',async t=>{
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 const r=fixture('lost-sample11'),d={...draft([row('A',{author:'review'})]),observe:{seconds:30,streams:['offline']}};
 start(r,d);
 await pump(r,()=>W.latest(r).items[0].state==='accepted');
 now+=120000;W.advance(r,()=>{});
 assert.equal(W.latest(r).state,'partial');
 assert.equal(W.latest(r).observation.gaps,3);
});
test('project STOP fences a hosted job before its first possible send',()=>{
 const r=fixture('stopped-observe');r.watchHost=true;
 const id=start(r,{...draft([row('A')]),observe:{seconds:30,streams:['a']}});
 r.c.pause(true,undefined,true);W.advance(r,()=>{});r.c.pause(false);
 W.advance(r,()=>{});
 assert.equal(W.read(id).state,'stopped');
 assert.equal(r.sent.length,0);
});
test('a hosted batch is on the right desktop card and accepts STOP from its chat only',async t=>{
 const r=fixture('hosted-card'),host={...r,watchHost:true};
 const id=start(host,{...draft([row('X',{author:'review',audit:true,notBefore:new Date(Date.now()+60000).toISOString()})]),
  observe:{seconds:30,streams:['checks']}});
 const w=desktop(r);t.after(()=>w.win.close());
 const view=w.last('state');
 assert.ok(view.jobs.some(x=>x.key==='watch-'+id&&x.body.includes('/watch stop '+id)));
 assert.equal(view.groups.find(g=>g.key==='default').tag,'值守');
 assert.equal(view.running,0);
 assert.match(view.jobs.find(x=>x.key==='watch-'+id).body,/^值守中 · 下次巡检 (?:\d\d-\d\d )?\d\d:\d\d:\d\d · 截止 /);
 const report=require('../src/pi/desktop-reports.cjs');
 assert.doesNotMatch(report.watchSummary(W.read(id),true),/下次巡检/);
 assert.match(report.watchSummary(W.read(id),false,Date.now()+130000),/^值守收尾中/);
 assert.equal(r.sent.length,0);
 await w.send('STOP '+id);
 assert.equal(W.read(id).state,'stopped');
 assert.match(report.watchSummary(W.read(id)),/^值守已停止/);
 assert.equal(w.last('state').groups.find(g=>g.key==='default').tag,'0');
 W.advance(host,()=>{});assert.equal(r.sent.length,0);
});
test('final handoff rechecks the accepted reply and all descendants without repeating work',async t=>{
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 const r=fixture('handoff-recheck');
 const d={...draft([row('A',{audit:true}),row('B',{after:['A']}),row('C')].map(x=>({...x,author:'review'}))),observe:{seconds:30,streams:['offline']}};
 const id=start(r,d);
 const O=require('../src/pi/watch-observation.cjs'),{tx}=require('../src/store.cjs');
 O.record(r,id,{stream:'offline',sequence:1,digest:hash('one'),passed:1,failed:0});
 const v=await pump(r,()=>W.latest(r).items.every(x=>x.state==='accepted'));
 assert.match(O.prompt(v.items[0]),/时间采样数.+任务数/);
 // The client returned successfully but the copy to be handed off was replaced.
 tx((get,put)=>{const k='pi:watch11:'+id,a=get(k);a.items[0].product='different';put(k,a)});
 for(let i=0;i<4;i++){now+=30000;W.advance(r,()=>{})}
 const final=W.read(id);
 assert.equal(final.state,'partial');
 assert.deepEqual(final.items.map(x=>x.state),['blocked','blocked','accepted']);
 assert.equal(final.items[0].product,undefined);
 assert.equal(tx(get=>get(final.items[0].identity).state,true),'blocked');
 assert.deepEqual(final.observation.lastCounts,{blocked:2,accepted:1});
 assert.equal(final.calls.length,3);
 const result=JSON.parse(fs.readFileSync(path.join(D.folder(final),'latest-run.json'),'utf8'));
 assert.deepEqual(result.links,['./'+id+'.json','./'+id+'-C.json']);
});
