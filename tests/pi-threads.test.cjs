'use strict';
// Threads, approvals and line comments, driven through the same window
// messages a person's clicks produce. Fake members, real files and ledger.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const temp=n=>fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),n)));
const home=process.env.SUMMON_ROOM_HOME=temp('threads-');process.env.SUMMON_WORKSPACE_HOME=temp('threads-r-');
const {start,G,X,N}=require('./fixtures/threads.cjs');
test.after(()=>{for(const d of [home,process.env.SUMMON_WORKSPACE_HOME])fs.rmSync(d,{recursive:true,force:true})});
const win={skip:process.platform!=='win32'};
const change=(path,old,neu)=>({edits:[{path,old,new:neu}]});
const PATCH='/group patch a.js | . | - | Work 修改，Lead 盲审';

test('a follow-up reaches only its own thread, once, after the author is free',win,async t=>{
 let busy=true;const h=start(t,'th-talk',{'a.js':'one\n','b.js':'one\n'},(seat,data)=>seat==='work'?change('a.js','one',data.added?.length?'three':'two'):change('b.js','one','two'),{hold:(seat,phase)=>busy&&seat==='work'&&phase==='work'});
 await h.w.send(PATCH);const a=await h.until(g=>g?.items.some(i=>i.status==='running'));
 await h.w.send('/group patch b.js | . | - | Lead 修改，Review 盲审');
 await h.open(a.id);await h.type('只改正常态');
 let page=h.page();assert.ok(page.items.some(i=>i.body==='只改正常态'&&/待送达/.test(i.actual)));
 busy=false;h.release();
 const g=await h.until(()=>{const x=G.read(a.id);return x.reason?.includes('核对后应用')&&x.messages[0]?.delivered.length?x:null});
 const calls=h.seen.filter(s=>s.phase==='work'&&s.seat==='work');
 assert.equal(calls.length,2);assert.deepEqual(calls[1].data.mail,['只改正常态']);assert.deepEqual(calls[1].data.added,['只改正常态']);
 assert.ok(!JSON.stringify(h.seen.filter(s=>s.seat!=='work')).includes('只改正常态'));
 h.w.win.refresh(true);await h.idle();assert.equal(h.seen.filter(s=>s.phase==='work'&&s.seat==='work').length,2);
 await h.open(g.id);assert.ok(h.page().items.some(i=>i.body==='只改正常态'&&/已处理/.test(i.actual)&&!i.tag));
});

test('stopping one thread leaves the other running; resume asks again once',win,async t=>{
 const h=start(t,'th-stop',{'a.js':'one\n','b.js':'one\n'},seat=>seat==='work'?change('a.js','one','two'):change('b.js','one','two'),{hold:(seat,phase,nth)=>phase==='work'&&nth===1});
 await h.w.send(PATCH);const a=await h.until(g=>g?.items.some(i=>i.status==='running'));
 await h.w.send('/group patch b.js | . | - | Lead 修改，Review 盲审');
 const b=await h.until(()=>h.all().find(g=>g.id!==a.id&&g.items.some(i=>i.status==='running')));
 h.T.stop(a.id,'default');
 const job=id=>h.r.c.job(G.read(id).items[0].lease.job);
 assert.equal(job(a.id).stopRequested,true);assert.ok(!job(b.id).stopRequested);assert.equal(G.read(b.id).meta.generation,h.r.c.board().generation);
 assert.throws(()=>h.T.resume(a.id,'default'),/还在停止/);
 h.release('work',{state:'failed',reason:'cancelled'});h.release('lead');
 await h.until(()=>G.read(b.id).reason?.includes('核对后应用'));
 assert.ok(G.read(a.id).paused);const n=h.seen.length;await h.idle();assert.equal(h.seen.length,n);
 h.T.resume(a.id,'default');
 await h.until(()=>G.read(a.id).reason?.includes('核对后应用'));
 assert.equal(h.seen.filter(s=>s.seat==='work'&&s.phase==='work').length,2);
});

test('an approval runs one exact version once, and a decline runs nothing',win,async t=>{
 const h=start(t,'th-gate',{'a.js':'one\n'},(seat,data)=>change('a.js','one',data.added?.length?'three':'two'));
 await h.w.send(PATCH);let g=await h.ready();const old=X.digest(g);
 h.T.refuse(g.id,'default',old);await h.idle();assert.equal(h.read('a.js'),'one\n');
 await h.open(g.id);assert.match(h.page().items[0].title,/你拒绝了这一版/);assert.ok(!h.page().items.some(i=>i.tag==='批准本次'));
 h.T.talk(g.id,'default','写成 three');assert.equal(h.seen.filter(s=>s.phase==='work').length,1);
 h.T.resume(g.id,'default');g=await h.until(()=>{const x=G.read(g.id);return x.version>1&&x.reason?.includes('核对后应用')?x:null});
 assert.throws(()=>h.T.approve(g.id,'default',old),/已失效/);await h.idle();assert.equal(h.read('a.js'),'one\n');
 await h.open(g.id);const gate=h.page().items.find(i=>i.tag==='批准本次');assert.match(gate.body,/会修改　a\.js/);assert.match(gate.body,/不安装依赖/);
 await h.click(gate.key);const said=h.w.frames.length;await h.click(gate.key);
 assert.ok(!h.w.frames.slice(said).some(f=>f.kind==='note'),'a double click must not claim nothing ran');
 g=await h.until(()=>{const x=G.read(g.id);assert.ok(!/已经执行过|核对后应用/.test(x.reason||''),'a running command is not a problem');return x.result&&x});
 await h.open(g.id);assert.match(h.page().items[1].title,/成果 · 第 1 次交付/);
 assert.equal(h.read('a.js'),'three\n');assert.equal(g.meta.patch.runs.length,1);assert.equal(g.results.length,1);
 assert.throws(()=>h.T.approve(g.id,'default',X.digest(g)),/已经处理过|已失效/);
});

test('three comments in two files return once to each responsible author',win,async t=>{
 const h=start(t,'th-notes',{'a.js':'甲\r\n乙\r\n丙\r\n','b.js':'x\ny'},(seat,data,nth)=>seat==='work'?change('a.js','乙\r\n',nth===1?'乙二\r\n':'乙三\r\n'):seat==='lead'?change('b.js','y',nth===1?'z':'zz'):null);
 h.r.c.positions('review','B');
 await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');let g=await h.ready();
 await h.click('file:a.js','review',g.id);let p=h.page();
 assert.deepEqual(p.items.filter(i=>['add','del'].includes(i.mood)).map(i=>[i.mood,i.stamp,i.actual,i.body]),[['del','2','','乙'],['add','','2','乙二']]);
 const comment=async(file,mood,words)=>{await h.act('file:'+file);await h.act(h.page().items.find(i=>i.mood===mood).key);await h.type(words)};
 await comment('a.js','del','这行删得不对');await comment('a.js','add','改成乙三');await comment('b.js','add','写成 zz');
 assert.equal(h.seen.filter(s=>s.phase==='work').length,2);
 await h.act(h.page().buttons.find(b=>/一次退回 3/.test(b.title)).key);
 g=await h.until(()=>{const x=G.read(g.id);return x.version===2&&x.reason?.includes('核对后应用')?x:null});
 const again=h.seen.filter(s=>s.phase==='work').slice(2);assert.deepEqual(again.map(s=>s.seat).sort(),['lead','work']);
 assert.deepEqual(again.find(s=>s.seat==='work').data.comments.map(c=>[c.side,c.line,c.code,c.comment]),[['修改前',2,'乙','这行删得不对'],['修改后',2,'乙二','改成乙三']]);
 assert.deepEqual(again.find(s=>s.seat==='lead').data.comments.map(c=>c.comment),['写成 zz']);
 assert.deepEqual(g.notes.map(n=>N.status(g,n)),['changed','changed','changed']);
 h.T.approve(g.id,'default',X.digest(g));g=await h.until(()=>G.read(g.id).result&&G.read(g.id));
 assert.equal(h.read('a.js'),'甲\r\n乙三\r\n丙\r\n');assert.equal(h.read('b.js'),'x\nzz');assert.equal(N.status(g,g.notes[0]),'checked');
 assert.equal(h.seen.find(s=>s.phase==='review').data.comments.length,3);
});

test('a comment on changed content expires and never moves by itself',win,async t=>{
 const h=start(t,'th-stale',{'a.js':'one\n'},(seat,data)=>change('a.js',data.files[0][1].trim(),'two'));
 await h.w.send(PATCH);let g=await h.ready();
 h.T.note(g.id,'default',o=>N.add(o,{file:'a.js',side:'new',line:1},'改这里'));
 fs.writeFileSync(path.join(h.root,'a.js'),'user\none\n');
 g=G.read(g.id);assert.equal(N.status(g,g.notes[0]),'expired');assert.throws(()=>h.T.returnNotes(g.id,'default'),/已变化/);
 assert.throws(()=>h.T.approve(g.id,'default','x'),/已失效/);
 await h.open(g.id);assert.ok(h.page().items.some(i=>i.title==='审批已失效'));
 assert.equal(h.read('a.js'),'user\none\n');assert.equal(h.seen.length,2);
 // Renewed consent starts from what the person wrote.
 await h.act(h.page().items.find(i=>i.tag==='重新授权').key);await h.yes();
 g=await h.until(()=>{const x=G.read(g.id);return x.version===2&&x.reason?.includes('核对后应用')?x:null});
 assert.match(h.seen.at(-1).data.files[0][1],/^user\n/);assert.equal(N.status(g,g.notes[0]),'expired');
});

test('unsent words, unread marks and queued follow-ups survive a restart without a call',win,async t=>{
 const h=start(t,'th-boot',{'a.js':'one\n'},()=>change('a.js','one','two'));
 await h.w.send(PATCH);let g=await h.ready();await h.open(g.id);
 await h.w.act('workspace',{op:'draft',goal:'还没发出的话',english:false});
 h.T.pause(g.id,'default');h.T.talk(g.id,'default','等会儿再改');const n=h.seen.length;
 h.reopen();await h.open(g.id);
 assert.equal(h.page().draft,'还没发出的话');assert.ok(h.page().items.some(i=>i.body==='等会儿再改'&&/待送达/.test(i.actual)));
 await h.act('view:work');await h.act('view:raw');await h.idle();assert.equal(h.seen.length,n);
 await h.act('filter:paused');assert.equal(h.page().items.length,1);assert.match(h.page().items[0].subtitle,/1 句待送达/);assert.match(h.page().items[0].subtitle,/有草稿/);
});

test('a misplaced follow-up moves while unread and cannot be replayed later',win,async t=>{
 const h=start(t,'th-move',{'a.js':'one\n','b.js':'one\n'},(seat,data)=>seat==='work'?change('a.js','one','two'):change('b.js','one',data.added?.length?'three':'two'));
 await h.w.send(PATCH);const a=await h.ready();await h.w.send('/group patch b.js | . | - | Lead 修改，Review 盲审');
 const b=await h.until(()=>h.all().find(g=>g.id!==a.id&&g.reason?.includes('核对后应用')));
 h.T.pause(a.id,'default');const mid=h.T.talk(a.id,'default','b 要写 three');h.T.redirect(a.id,'default',mid,b.id);
 await h.until(()=>G.read(b.id).version===2&&G.read(b.id).reason?.includes('核对后应用'));
 h.T.resume(a.id,'default');await h.idle();assert.equal(h.seen.filter(s=>s.seat==='work').length,1);
 const sent=G.read(b.id).messages[0].id;assert.throws(()=>h.T.withdraw(b.id,'default',sent),/已经送达/);
});

test('a delivered thread keeps old results, continues, and voids a replaced product',win,async t=>{
 const h=start(t,'th-next',{'a.js':'one\n'},(seat,data,nth)=>change('a.js','one',nth===1?'two':'three'));
 await h.w.send(PATCH);let g=await h.ready();h.T.approve(g.id,'default',X.digest(g));g=await h.until(()=>G.read(g.id).result&&G.read(g.id));
 fs.mkdirSync(path.join(h.root,'out'));fs.writeFileSync(path.join(h.root,'out/app.exe'),'built');
 G.update(g.id,o=>{o.meta.patch.runs[0].artifacts=[{path:'out\\app.exe',hash:require('../src/store.cjs').hash('built')}]});
 await h.open(g.id);const item=h.page().items.find(i=>i.title==='app.exe');assert.equal(item.tag,'打开目录');
 fs.writeFileSync(path.join(h.root,'out/app.exe'),'other');await h.act(item.key);assert.match(h.w.last('note').body,/没有打开同名文件/);
 await h.open(g.id);assert.match(h.page().items.find(i=>i.title==='app.exe').subtitle,/已失效/);
 G.update(g.id,o=>{o.meta.patch.runs[0].artifacts=[]});
 h.T.accept(g.id,'default');assert.equal(h.T.counts('default').delivered,1);
 h.T.talk(g.id,'default','改成 three');g=await h.until(()=>{const x=G.read(g.id);return x.version===2&&x.reason?.includes('核对后应用')?x:null});
 assert.equal(h.read('a.js'),'two\n');h.T.approve(g.id,'default',X.digest(g));g=await h.until(()=>G.read(g.id).result&&G.read(g.id));
 assert.equal(h.read('a.js'),'three\n');assert.deepEqual(g.results.map(r=>r.version),[1,2]);assert.equal(h.T.counts('default').check,1);
 // An expired hour needs new consent before more work.
 G.update(g.id,o=>{o.meta.patch.until=1});assert.throws(()=>h.T.talk(g.id,'default','再改'),/重新授权/);
 await h.open(g.id);await h.act(h.page().items.find(i=>i.tag==='重新授权').key);await h.yes();assert.ok(X.allowed(G.read(g.id)));assert.ok(G.read(g.id).result);
});

test('Desk can only propose; each step starts with its own files and consent',win,async t=>{
 const plan={action:'plan',reply:'分成两件互不影响的事。',steps:[{title:'改按钮',ask:'把 a.js 的“one”改成“two”',kind:'edit'},{title:'查文档',ask:'看看 说明.md 写了什么',kind:'read'}]};
 const h=start(t,'th-plan',{'a.js':'one\n','说明.md':'# 说明\n'},(seat,data)=>data.files?.[0]?.[0]==='说明.md'?{status:'done',text:'文档写了说明',messages:[]}:change('a.js','one','two'),{desk:()=>plan});
 await h.w.send('先做个计划：改按钮，再查文档');
 assert.equal(h.all().length,0);assert.equal(h.read('a.js'),'one\n');
 const chat=h.w.last('state').jobs.find(j=>j.actual==='plans');assert.match(chat.body,/1\. 改按钮/);
 await h.act('plans');let rows=h.page().items.filter(i=>i.tag==='准备开工');assert.equal(rows.length,2);
 await h.act(rows[0].key);assert.match(h.page().draft,/a\.js/);assert.ok(h.page().items.some(i=>i.title==='所选文件'&&i.subtitle==='a.js'));
 await h.type(h.page().draft,true);const asked=await h.yes();assert.match(asked.message,/会修改　a\.js/);
 await h.until(()=>h.all().length===1&&h.all()[0].reason?.includes('核对后应用'));assert.equal(h.read('a.js'),'one\n');
 await h.act('plans');rows=h.page().items.filter(i=>i.tag==='准备开工');assert.equal(rows.length,1);
 await h.act(rows[0].key);await h.type(h.page().draft,true);const read=await h.yes();assert.match(read.message,/只查阅，不修改任何文件/);assert.match(read.message,/说明\.md/);
 const doc=await h.until(()=>h.all().find(g=>!g.meta.patch&&g.result));assert.equal(doc.items[0].text,'文档写了说明');
 assert.deepEqual(h.seen.find(s=>s.data.files?.[0]?.[0]==='说明.md').data.files,[['说明.md','# 说明\n']]);
});

test('an unusable answer never sends the same follow-up again',win,async t=>{
 const h=start(t,'th-once',{'a.js':'one\n'},(seat,data)=>data.added?.length?{edits:[]}:change('a.js','one','two'));
 await h.w.send(PATCH);let g=await h.ready();h.T.talk(g.id,'default','再改一处');
 await h.until(()=>G.read(g.id).items[0].status==='blocked');const n=h.seen.length;
 await h.idle();await h.idle();g=G.read(g.id);
 assert.equal(h.seen.length,n);assert.ok(h.seen.filter(s=>s.data.mail?.includes('再改一处')).length<=2);
 await h.open(g.id);assert.ok(h.page().items.some(i=>i.body==='再改一处'&&/没处理成/.test(i.actual)&&!i.tag));
 assert.throws(()=>h.T.withdraw(g.id,'default',g.messages[0].id),/已经送达/);
});

test('the corner toast appears once per Result and never for progress',win,async t=>{
 const h=start(t,'th-toast',{'a.js':'one\n'},(seat,data,nth)=>change('a.js','one',nth===1?'two':'three'));
 const toasts=()=>h.w.frames.filter(f=>f.kind==='notify').map(f=>f.event);
 await h.w.send(PATCH);let g=await h.ready();await h.idle();assert.deepEqual(toasts(),[]);
 h.T.approve(g.id,'default',X.digest(g));await h.until(()=>G.read(g.id).result);await h.idle();assert.deepEqual(toasts(),['result']);
 h.reopen();await h.idle();assert.deepEqual(toasts(),[]);
 h.T.talk(g.id,'default','改成 three');g=await h.until(()=>{const x=G.read(g.id);return x.version===2&&x.reason?.includes('核对后应用')?x:null});assert.deepEqual(toasts(),[]);
 h.T.approve(g.id,'default',X.digest(g));await h.until(()=>G.read(g.id).result);await h.idle();assert.deepEqual(toasts(),['result']);
});

test('the file dialog always hands input back, cancelled, broken or chosen',win,async t=>{
 const h=start(t,'th-pick',{'a.js':'one\n'},()=>null),P=require('../src/pi/workspace.cjs'),was=P.pick;t.after(()=>{P.pick=was});
 const last=()=>h.w.frames.filter(f=>f.kind==='picked').at(-1);
 let asked;P.pick=async file=>{asked=file;return ''};
 await h.w.act('pick',{target:'file'});await h.idle();assert.equal(asked,true);assert.equal(last().path,'');
 P.pick=async()=>{throw Error('gone')};await h.w.act('pick',{target:'project'});await h.idle();
 assert.equal(last().path,'');assert.equal(h.w.last('note').title,'没能打开选择窗口');
 P.pick=async()=>'C:\\chosen';await h.w.act('pick',{target:'project'});await h.idle();
 assert.deepEqual([last().target,last().path],['project','C:\\chosen']);
});
test('files edited by the person before a follow-up: nothing is sent, and renewing goes on from them',win,async t=>{
 const h=start(t,'th-touched',{'a.js':'one\n'},(seat,data)=>change('a.js',data.files[0][1].trim(),data.added?.length?'three':'two'));
 await h.w.send(PATCH);let g=await h.ready();h.T.approve(g.id,'default',X.digest(g));await h.until(()=>G.read(g.id).result);
 fs.writeFileSync(path.join(h.root,'a.js'),'mine\n');const n=h.seen.length;
 h.T.talk(g.id,'default','写成 three');await h.until(()=>/基线变化/.test(G.read(g.id).reason||''));
 assert.equal(h.seen.length,n);assert.equal(h.read('a.js'),'mine\n');
 await h.open(g.id);const b=h.page().items.find(i=>i.tag==='重新授权');assert.ok(b);
 await h.w.send('/thread renew '+g.id);g=await h.until(()=>X.awaiting(G.read(g.id))&&G.read(g.id));
 h.T.approve(g.id,'default',X.digest(g));await h.until(()=>G.read(g.id).result);assert.equal(h.read('a.js'),'three\n');
 await h.w.send('/group '+g.id+' undo');assert.equal(h.read('a.js'),'mine\n');
});

test('undo, restore and renew lead on: approve again, or ask for more',win,async t=>{
 for(const [more,back] of [[false,true],[true,true],[false,false]]){
  const h=start(t,'th-again-'+more+back,{'a.js':'one\n'},(seat,data)=>change('a.js','one',data.added?.length?'three':'two'));
  await h.w.send(PATCH);let g=await h.ready();h.T.approve(g.id,'default',X.digest(g));
  await h.until(()=>G.read(g.id).result);
  await h.w.send('/group '+g.id+' undo');assert.equal(h.read('a.js'),'one\n');
  if(back){await h.w.send('/group '+g.id+' redo');assert.equal(h.read('a.js'),'two\n')}
  await h.w.send('/thread renew '+g.id);
  g=await h.until(()=>X.awaiting(G.read(g.id))&&G.read(g.id));await h.idle();
  assert.equal(G.read(g.id).result,undefined);assert.ok(!/已经执行过|基线/.test(G.read(g.id).reason||''));
  if(more){h.T.talk(g.id,'default','写成 three');g=await h.until(()=>{const x=G.read(g.id);return x.version>g.version&&X.awaiting(x)&&x})}
  h.T.approve(g.id,'default',X.digest(g));
  g=await h.until(()=>{const x=G.read(g.id);return x.result&&x});
  assert.equal(h.read('a.js'),more?'three\n':'two\n');assert.equal(g.results.length,2);
  await h.w.send('/group '+g.id+' undo');assert.equal(h.read('a.js'),'one\n');
 }
});

test('review of UI-01: words stay with their author, their line and their single click',win,async t=>{
 const h=start(t,'th-ds2',{'a.js':'one\n','b.js':'x\ny'},(seat,data)=>seat==='work'?change('a.js','one','two'):change('b.js','y','z'));
 h.r.c.positions('review','B');
 await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');let g=await h.ready();
 // Half a comment on one line is not offered under another.
 await h.click('file:a.js','review',g.id);await h.act(h.page().items.find(i=>i.mood==='add').key);
 await h.act('file:b.js','写到一半');const add=h.page().items.find(i=>i.mood==='add');await h.act(add.key,'');
 assert.ok(!h.page().draft);await h.act('file:a.js','');await h.act(h.page().items.find(i=>i.mood==='add').key);assert.equal(h.page().draft,'写到一半');
 // One double click, one message.
 await h.open(g.id);await h.act('submit','@work 只说给你');await h.act('submit','@work 只说给你');
 assert.equal(G.read(g.id).messages.filter(m=>m.from==='user').length,1);
});

test('renewing refuses when files change while the card is open',win,async t=>{
 const h=start(t,'th-late',{'a.js':'one\n'},()=>change('a.js','one','two'));
 await h.w.send(PATCH);const g=await h.ready();G.update(g.id,o=>{o.meta.patch.until=1});
 const ask=h.T.command('/thread renew '+g.id,'default',async()=>{fs.writeFileSync(path.join(h.root,'a.js'),'mine\n');return true},()=>{});
 await assert.rejects(ask,/确认期间/);assert.equal(G.read(g.id).meta.patch.until,1);assert.equal(h.read('a.js'),'mine\n');
});

test('a failed check and a failed review are both told on the approval card, and neither gets stuck',win,async t=>{
 // The reviewer names the gap in words but forgets the owner field.
 const h=start(t,'th-told',{'a.js':'one\n'},(seat,data,nth)=>seat==='work'?change('a.js','one','v'+nth):seat==='review'&&nth===1?{digest:data.digest,pass:false,note:'漏了用户要的改动',coverage:['work']}:seat==='review'&&nth===2?{digest:'wrong',pass:true,note:'x',coverage:['work']}:null);
 await h.w.send(PATCH);let g=await h.ready();h.T.approve(g.id,'default',X.digest(g));
 g=await h.until(()=>{const x=G.read(g.id);return x.version>1&&X.awaiting(x)&&x});
 await h.open(g.id);const gate=h.page().items.find(i=>i.tag==='批准本次');assert.match(gate.body,/^复核没通过　漏了用户要的改动/);
 h.T.approve(g.id,'default',X.digest(g));g=await h.until(()=>{const x=G.read(g.id);return x.phase==='blocked'&&x});
 await h.open(g.id);assert.match(h.page().items[0].title,/没有采用，可以点“继续”/);
 const go=h.page().buttons.find(b=>b.title==='继续');assert.ok(go);await h.act(go.key);
 g=await h.until(()=>{const x=G.read(g.id);return x.result&&x});assert.equal(g.meta.patch.runs.length,2);
});

test('words after a decline are the go-ahead',win,async t=>{
 const h=start(t,'th-say',{'a.js':'one\n'},(seat,data)=>change('a.js','one',data.added?.length?'three':'two'));
 await h.w.send(PATCH);const g=await h.ready();h.T.refuse(g.id,'default',X.digest(g));
 h.T.talk(g.id,'default','写成 three');const x=await h.until(()=>{const x=G.read(g.id);return x.version>1&&X.awaiting(x)&&x});
 assert.match(JSON.stringify(X.edits(x)),/three/);assert.equal(h.read('a.js'),'one\n');
});

test('a stopped and repeated hand-out never shows up as a chat message',win,async t=>{
 const h=start(t,'th-quiet',{'a.js':'one\n'},(seat,data)=>change('a.js','one','two'),{hold:(seat,phase,nth)=>phase==='plan'&&nth===1});
 await h.w.send('/group patch a.js | . | - | Work 修改 a.js，Lead 盲审');const g=await h.until(g=>g?.stage&&g);
 h.T.stop(g.id,'default');h.release();await h.idle();h.T.resume(g.id,'default');
 await h.until(()=>G.read(g.id).items.length>0||G.read(g.id).phase==='blocked');
 const rows=()=>h.w.last('state').view?.jobs||h.w.last('state').jobs;assert.ok(rows());
 assert.deepEqual(rows().filter(r=>!r.local).map(r=>r.key),[]);
});
test('opening a folder shows its window',win,async t=>{
 const h=start(t,'th-show',{'a.js':'one\n'},()=>null),cp=require('node:child_process'),real=cp.spawn,seen=[];
 cp.spawn=(exe,args,o)=>/explorer\.exe$/i.test(exe)?(seen.push([args,o]),{unref(){},on(){}}):real(exe,args,o);
 t.after(()=>{cp.spawn=real});
 await h.act('home');await h.act(h.page().items.find(i=>i.origin==='定位').route);
 assert.equal(seen.length,1);assert.ok(!seen[0][1].windowsHide);
});

test('the redo card promises only what redo does, and says what is left',win,async t=>{
 const h=start(t,'th-redo',{'a.js':'one\n'},()=>change('a.js','one','two'));
 await h.w.send(PATCH);let g=await h.ready();h.T.approve(g.id,'default',X.digest(g));g=await h.until(g=>g?.result&&g);
 const press=async name=>{await h.open(g.id);await h.act(h.page().buttons.find(b=>b.title===name).key);const q=await h.yes();await h.idle();return JSON.stringify(q)};
 await press('撤销修改');assert.equal(h.read('a.js'),'one\n');
 const q=await press('恢复修改');assert.equal(h.read('a.js'),'two\n');
 assert.match(q,/不会运行任何命令/);assert.doesNotMatch(q,/会运行　|重新授权并恢复/);
 await h.open(g.id);assert.match(h.page().items[0].title,/修改已恢复，还没重新验收/);
 assert.ok(h.page().items.some(i=>i.tag==='重新授权'&&/再批准一次/.test(i.subtitle)));
});

test('a file edited after delivery still leaves a way forward',win,async t=>{
 const h=start(t,'th-moved',{'a.js':'one\n'},(seat,data,nth)=>nth===1?change('a.js','one','two'):change('a.js','mine','mine three'));
 await h.w.send(PATCH);let g=await h.ready();h.T.approve(g.id,'default',X.digest(g));g=await h.until(g=>g?.result&&g);
 h.T.note(g.id,'default',o=>N.add(o,{file:'a.js',side:'new',line:1},'改成 three'));
 fs.writeFileSync(path.join(h.root,'a.js'),'mine\n');
 await h.open(g.id);await h.act(h.page().buttons.find(b=>b.title==='逐行审查').key);
 const gate=h.page().items.find(i=>i.tag==='重新授权');assert.ok(gate);assert.ok(!h.page().items.some(i=>i.tag==='重新定位'));
 await h.act(gate.key);await h.yes();
 g=await h.until(()=>{const x=G.read(g.id);return x.version>1&&X.awaiting(x)&&x});assert.equal(h.read('a.js'),'mine\n');
 h.T.approve(g.id,'default',X.digest(g));await h.until(()=>G.read(g.id).result);assert.equal(h.read('a.js'),'mine three\n');
});

test('words that could not restart a declined thread are not kept twice',win,async t=>{
 const h=start(t,'th-twice',{'a.js':'one\n'},(seat,data)=>change('a.js','one',data.added?.length?'three':'two'));
 await h.w.send(PATCH);const g=await h.ready();h.T.refuse(g.id,'default',X.digest(g));
 const c=h.r.c,real=c.preferences;c.preferences=()=>({...real(),paused:true});
 assert.throws(()=>h.T.talk(g.id,'default','写成 three'),/任务已暂停/);c.preferences=real;
 h.T.talk(g.id,'default','写成 three');const x=await h.until(()=>{const x=G.read(g.id);return x.version>1&&X.awaiting(x)&&x});
 assert.equal(x.messages.filter(m=>m.from==='user'&&!m.withdrawn).length,1);assert.match(JSON.stringify(X.edits(x)),/three/);
});

test('plain wording is not mistaken for a refusal, and refused words come back',win,async t=>{
 const M=require('../src/pi/mentions.cjs');
 for(const s of ['修改 a.js：名字为空时不留多余逗号，其他文件不动，改完跑测试','其他代码先不动，只改按钮','先别开工，我们讨论一下','先讨论，别开工','布局不动，只改颜色','先别开工，我们聊一聊',"Don't start yet, let's discuss first"])assert.deepEqual(M.mentions(s,[]),[],s);
 for(const s of ['不要派发','不做，','这个功能不做','这部分不要做','其他都别做','这个功能不做，其他文件也不动','先改 a.js，这个任务不做','不要派发，我们聊一聊',"Don't dispatch, let's discuss",'这个任务不做。','先不执行，','不要派发，讨论一下','先别发给 Codex，我们讨论一下'])assert.throws(()=>M.mentions(s,[]),/未派发/,s);
 const h=start(t,'th-words',{'a.js':'one\n'},()=>null);await h.w.send('不要派发');
 assert.equal(h.w.last('restoreDraft').text,'不要派发');assert.equal(h.w.last('note').title,'没有发出');
});
test('a settings button asks in plain words and never shows its command',win,async t=>{
 const h=start(t,'th-floor',{'a.js':'one\n'},()=>null);await h.w.send('/summon floor 12');
 const q=h.w.last('question');assert.match(q.message,/周额度剩余低于 12% 时停止派发/);assert.doesNotMatch(q.message,/\/summon|floor|原话/);
});