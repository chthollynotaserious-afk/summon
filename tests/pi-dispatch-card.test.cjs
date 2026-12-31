'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const temp=()=>fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'dispatch-card-')));
process.env.SUMMON_ROOM_HOME=temp();
delete process.env.SUMMON_PI_PIN_FILE;
const {setup,desktop}=require('./fixtures/pi-rework.cjs');
// The simulated Go quota clock is shared across projects on a single ledger.
test.afterEach(()=>fs.rmSync(path.join(process.env.SUMMON_ROOM_HOME,'room.sqlite'),{force:true}));
test.after(()=>fs.rmSync(process.env.SUMMON_ROOM_HOME,{recursive:true,force:true}));
const line='帮我找人起草说明，并独立核对。';
const parts=[{seat:'work',ask:'起草正文',why:'负责文稿'},{seat:'lead',ask:'独立核对',why:'核对要求',after:['work'],blind:true}];
const plan={action:'gather',say:'建议先写，再独立核对。',parts};
const answer={action:'chat',reply:'结论：已汇总。'};
let serial=0;
function host(t,first=plan){
 const r=setup('card'+(++serial),{answers:[first,answer],work:'完成'}),{c}=r;
 const root=r.config.projectRoot=temp();
 c.positions('review','B');
 const w=desktop(r);
 t.after(()=>{w.win.close();fs.rmSync(root,{recursive:true,force:true})});
 const state=()=>w.last('state'),row=()=>state().jobs.find(j=>j.draft),draft=()=>row()?.draft;
 const workers=()=>r.sent.filter(j=>j.position!=='triage'&&j.prompt!=='unrelated');
 async function settle(){for(let i=0;i<10;i++){w.win.refresh(true);await new Promise(f=>setImmediate(f))}}
 const send=async text=>{await w.act('send',{line:text,teamCards:true});w.win.refresh(true)};
 async function start(mode='kimi',goal=line){await w.act('access',{id:mode});await send(goal)}
 async function act(op,id=draft()?.id,extra={}){
   if(!id&&w.last('question')&&['accept','reject'].includes(op))await w.act('answer',{id:w.last('question').id,yes:op==='accept'});
   else await w.act('team',{op,id,...extra});
   await settle();
 }
 const frame=()=>JSON.stringify([w.last('note'),draft()]).slice(0,450);
 return {r,c,w,root,state,draft,row,workers,send,start,act,frame,settle};
}
function fake(t){
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 return ms=>{now+=ms};
}
test('61 seconds expire a transport approval but not an unchanged proposal awaiting its first click',async t=>{
 const h=host(t),advance=fake(t);
 await h.start();assert.equal(h.workers().length,0);
 advance(61000);await h.act('accept');
 assert.deepEqual(h.workers().map(j=>j.position),['work','lead'],h.frame());
});
test('an unrelated ticket counter advance cannot invalidate the proposed team',async t=>{
 const h=host(t);await h.start();
 h.r.submit({position:'review',phase:'discuss',prompt:'unrelated'});
 await h.act('accept');
 assert.equal(h.workers().length,2,h.frame());
});
test('full access still shows the proposal on the Desk message, a double click starts just one group',async t=>{
 const h=host(t);await h.start('full');await h.settle();
 assert.deepEqual(h.r.sent.map(j=>j.position),['triage']);
 const d=h.draft();assert(d,h.frame());
 assert.equal(h.row().key,'1');assert.equal(h.row().seat,'triage');
 assert(!h.w.last('question'));assert.deepEqual(d.seats.map(x=>x.seat),['work','lead']);
 assert.match(d.reply,/建议先写/);assert.equal(d.seats[0].ask,parts[0].ask);
 assert.equal(d.seats[0].why,parts[0].why);assert.deepEqual(d.seats[1].after,['work']);
 for(const row of d.seats)assert(row.model&&row.effort&&row.client&&row.billing);
 assert(!JSON.stringify(d).includes('nonce'));
 await Promise.all([h.act('accept',d.id),h.act('accept',d.id)]);
 assert.equal(h.workers().length,2,h.frame());
 assert(!h.draft());assert(h.workers().every(j=>j.task===h.r.sent[0].task&&j.group===h.r.sent[0].group));
});
test('reject is final for a version, the original chat is still usable',async t=>{
 const h=host(t);await h.start();
 const d=h.draft();assert(d,h.frame());
 await h.act('reject',d.id);await h.act('accept',d.id);
 assert.equal(h.workers().length,0);assert(!h.draft());
 assert.match(h.state().jobs.find(x=>x.key==='1').body,/已拒绝/);
 await h.send('继续聊一聊');assert.deepEqual(h.r.sent.map(j=>j.position),['triage','triage']);
});
test('ordinary chat has no group or extra approval',async t=>{
 const h=host(t,{action:'chat',reply:'先聊需求。'});await h.start('full','怎样准备一份需求说明？');
 assert(!h.draft());assert.equal(h.r.sent.length,1);assert(!h.w.last('question'));
});
test('a route change replaces the visible proposal, and the old button stays invalid',async t=>{
 const h=host(t);await h.start();
 const d=h.draft();assert(d,h.frame());
 h.c.positions('work','C');
 await h.act('accept',d.id);
 const next=h.draft();assert(next&&next.id!==d.id,h.frame());assert.match(next.notice,/work|路线|授权/);
 await h.act('accept',d.id);assert.equal(h.workers().length,0);
});
test('authority withdrawal never reaches the requested client',async t=>{
 const h=host(t);await h.start();
 const d=h.draft();assert(d,h.frame());
 h.r.config.routes.find(x=>x.id==='cheap').authorized=false;
 await h.act('accept',d.id);
 assert.equal(h.workers().length,0);assert(h.draft()?.blocked,h.frame());
});
test('an expired file grant cannot be renewed by accepting an old team',async t=>{
 const h=host(t),advance=fake(t);
 fs.writeFileSync(path.join(h.root,'unit.js'),'// harmless fixture.js');
 await h.w.act('workspace',{op:'files',english:false});
 const file=h.w.last('workspace').items.find(x=>x.title==='unit.js');
 await h.w.act('workspace',{op:file.route,english:false});
 await h.start('full','协作审查源码');
 const q=h.w.last('question');assert(q?.message.includes('unit.js'));
 await h.w.act('answer',{id:q.id,yes:true});await h.settle();
 const d=h.draft();assert(d,h.frame());assert.match(d.material,/unit\.js/);
 advance(3600001);await h.act('accept',d.id);
 assert.equal(h.workers().length,0);assert(h.draft()?.blocked,h.frame());assert.match(h.draft().notice,/过期|到期|重新授权/);
});

test('plain language edits only this card, never dispatch from the last clause',async t=>{
 const h=host(t);await h.start('full');
 const first=h.draft();
 await h.send('把 Work 的任务改成核对交付范围');
 const d=h.draft();assert.notEqual(d.id,first.id,h.frame());
 assert.equal(d.seats[0].ask,'核对交付范围');
 assert.equal(h.r.sent.length,1);
 await h.act('accept',first.id);assert.equal(h.workers().length,0);
 await h.act('accept',d.id);
 assert.equal(h.workers().length,2,h.frame());assert.match(h.workers()[0].prompt,/核对交付范围/);
 const assigned=h.state().jobs.find(x=>x.key===h.row()?.key||x.key==='1');
 assert.match(assigned.body,/核对交付范围/);assert.doesNotMatch(assigned.body,/起草正文/);
});
test('removing a prerequisite lists every affected task and prevents launch until repaired',async t=>{
 const h=host(t);await h.start();
 const first=h.draft();await h.act('remove',first.id,{seat:'work'});
 const next=h.draft();
 assert(next.blocked,h.frame());assert.notEqual(first.id,next.id);
 assert.deepEqual(next.seats.map(x=>x.seat),['lead']);assert.match(next.notice,/lead.*work/i);
 await h.act('accept',first.id);await h.act('accept',next.id);
 assert.equal(h.workers().length,0);
 await h.send('让 Lead 不再等待 Work，独立核对交付说明');
 const fixed=h.draft();assert(!fixed.blocked,h.frame());assert.deepEqual(fixed.seats[0].after,[]);
 await h.act('accept');assert.deepEqual(h.workers().map(j=>j.position),['lead'],h.frame());
 assert.match(h.workers()[0].prompt,/独立核对交付说明/);
});
test('adding a bound member needs a visible assignment, then removal or role edits stay local',async t=>{
 const h=host(t);await h.start();
 const d=h.draft();assert(d.available?.includes('review'),h.frame());
 await h.act('add',d.id,{seat:'review'});
 assert.equal(h.draft().seats.length,3);assert(h.draft().blocked);
 await h.send('让 Review 负责检查引用');
 assert(!h.draft().blocked,h.frame());assert.match(h.draft().seats[2].ask,/检查引用/);
 await h.send('移除 Review');assert.equal(h.draft().seats.length,2);
 const id=h.draft().id;
 await h.send('Codex 只做 Lead，Work 全交给 DS');
 assert.notEqual(h.draft().id,id,h.frame());assert.deepEqual(h.draft().seats.map(x=>x.seat),['work','lead']);
 assert.equal(h.r.sent.length,1);
 await h.send('研究如何让 Kimi 检查材料');
 assert(h.draft()&&h.r.sent.length===1,'ambiguous input waits for clarification');
 await h.send('不要派给 Claude');assert.equal(h.r.sent.length,1);
});
async function change(h,effort,model,op='apply'){
 const send=async d=>{
   await h.w.act('models',{teamId:h.draft()?.id,id:'work',request:'demo',...d});
   await h.settle();
   return h.w.last('models');
 };
 const opened=await send({op:'open'});assert(opened?.token,JSON.stringify(opened));
 return send({op,token:opened.token,model:model||h.c.memberRoute('work').model,effort});
}
test('08 selector changes effort for this approved gathering only; no write to profile or saved choices',async t=>{
 const h=host(t);await h.start();
 const before=h.c.modelSnapshot(),d=h.draft();
 const reply=await change(h,'high');assert(reply.done,JSON.stringify(reply));
 assert.deepEqual(h.c.modelSnapshot(),before);
 assert.equal(h.draft().seats[0].effort,'high');assert.notEqual(h.draft().id,d.id);
 await h.send('把 Lead 的任务改成复核目录');assert.equal(h.draft().seats[0].effort,'high');
 await h.act('accept',d.id);assert.equal(h.workers().length,0);await h.act('accept');
 assert.equal(h.workers().length,2,h.frame());
 const j=h.workers()[0];
 assert.equal(j.effort,'high');assert.equal(h.c.memberRoute('work',j.taskChoice).effort,'high');
 assert.equal(h.c.memberRoute('work').effort,'low');
 assert.deepEqual(h.c.modelSnapshot(),before);
});
test('expired edit token cannot fall through to global member changes',async t=>{
 const h=host(t);await h.start();
 const d=h.draft(),before=h.c.modelSnapshot(),q={teamId:d.id,id:'work',request:'x'};
 await h.w.act('models',{...q,op:'open'});await h.settle();
 const token=h.w.last('models').token;
 await h.act('reject');
 await h.w.act('models',{...q,op:'apply',token,model:h.c.memberRoute('work').model,effort:'high'});await h.settle();
 assert.deepEqual(h.c.modelSnapshot(),before);assert.equal(h.workers().length,0);
});
test('current member changed once or A to B to A requires explicit review even on the same seat',async t=>{
 const h=host(t);await h.start();
 const d=h.draft(),r=h.c.memberRoute('work');
 const set=effort=>h.c.changeModels(h.c.modelSnapshot(),[{name:'work',choice:{model:r.model,family:r.model,effort,effortMode:'variant'}}]);
 set('high');
 await h.act('accept',d.id);
 let next=h.draft();assert(next&&!next.blocked&&next.id!==d.id,h.frame());assert.equal(next.seats[0].effort,'high');
 assert.match(next.notice,/low.*high/s);assert.equal(h.workers().length,0);
 set('low');set('high');
 await h.act('accept',next.id);
 assert.equal(h.workers().length,0);assert.notEqual(next.id,h.draft().id);
 await h.act('accept');assert.equal(h.workers()[0]?.effort,'high',h.frame());
});

test('a single Desk dispatch to a busy member waits without calling Desk to choose somebody else',async t=>{
 const h=host(t,{action:'dispatch'});
 const old=h.c.reserve({position:'work',phase:'execute',prompt:'unrelated',viaPi:true,background:true});
 assert(h.c.claim(old.id)&&h.c.permit(old.id));
 await h.start('full');
 assert.equal(h.r.sent.filter(j=>j.position==='triage').length,1,h.frame());
 const d=h.draft();assert(d?.seats[0].waiting.includes('#1'),h.frame());
 await h.act('accept');assert(!h.draft()&&!h.workers().length);
 h.c.receive(old.id,{state:'returned',source:'offline',output:'done'});h.c.closePosition(old.id);await h.settle();
 assert.deepEqual(h.workers().map(j=>j.position),['work'],h.frame());
});
test('a team decision after an invalid initial reply belongs to the replanning message',async t=>{
 const r=setup('cardreplan',{answers:[{action:'typo'},plan,answer],work:'ok'}),w=desktop(r);
 t.after(()=>w.win.close());
 await w.act('access',{id:'full'});await w.act('send',{line,teamCards:true});w.win.refresh(true);
 const d=w.last('state').jobs.find(j=>j.draft);
 assert.equal(d?.key,'2',JSON.stringify(w.last('note')));
 await w.act('send',{line:'把 Work 的任务改成复查事项',teamCards:true});w.win.refresh(true);
 await w.act('team',{op:'accept',id:w.last('state').jobs.find(j=>j.draft).draft.id});
 for(let i=0;i<12;i++){w.win.refresh(true);await new Promise(f=>setImmediate(f))}
 const rows=w.last('state').jobs;
 assert.equal(r.sent.filter(j=>j.position==='work').length,1);
 assert.match(rows.find(j=>j.key==='2').body,/复查事项/);assert.doesNotMatch(rows.find(j=>j.key==='1').body,/复查事项/);
});
test('an accepted team cannot silently add a followup or change its cast',async t=>{
 const r=setup('cardfollow',{answers:[plan,{action:'gather',parts:[{seat:'work',ask:'额外工作'}]}],work:'ok'}),w=desktop(r);
 t.after(()=>w.win.close());
 await w.act('access',{id:'full'});await w.act('send',{line,teamCards:true});w.win.refresh(true);
 await w.act('team',{op:'accept',id:w.last('state').jobs.find(j=>j.draft).draft.id});
 for(let i=0;i<10;i++){w.win.refresh(true);await new Promise(f=>setImmediate(f))}
 assert.deepEqual(r.sent.map(j=>j.position),['triage','work','lead','triage']);
});
test('the draft reset leaves both the model and the saved effort intact',async t=>{
 const h=host(t);await h.start();
 const before=h.c.modelSnapshot();assert((await change(h,'high')).done);
 assert((await change(h,'',undefined,'reset')).done);
 assert.equal(h.draft().seats[0].effort,'default');
 await h.act('accept');assert.equal(h.workers()[0]?.effort,'default');
 assert.deepEqual(h.c.modelSnapshot(),before);
});
async function grant(h,native=false){
 const f=path.join(h.root,'unit.js');
 fs.writeFileSync(f,'// original snippet');
 async function toggle(){
   await h.w.act('workspace',{op:'files',english:false});
   const x=h.w.last('workspace').items.find(x=>x.title==='unit.js');assert(x);
   await h.w.act('workspace',{op:x.route,english:false});
 }
 if(!native)await toggle();
 await h.start('full','协作审查源码');
 const q=h.w.last('question');assert(q,h.frame());
 assert.match(q.message+(q.details||''),native?/授权只读调查/:/授权本单只读材料/);
 await h.w.act('answer',{id:q.id,yes:true});await h.settle();
 assert(h.draft(),h.frame());
 return {f,toggle};
}
test('team acceptance alone enables neither search nor native tools',async t=>{
 const h=host(t);await h.start('full');
 assert(h.draft().seats.every(x=>!x.web));
 await h.act('accept');
 assert.equal(h.workers().length,2);
 for(const j of h.workers())assert(!j.web&&!j.nativeGrant&&!j.sourceScope&&!j.pluginLead&&!j.funds);
});
test('deselecting an approved file before acceptance invalidates the original card',async t=>{
 const h=host(t),{toggle}=await grant(h);
 await toggle();await h.act('accept');
 assert.equal(h.workers().length,0,h.frame());
 assert(h.draft()?.blocked);assert.match(h.draft()?.notice,/材料|选择/);
});
test('a material change while waiting cancels the unsent work and the dependent item',async t=>{
 const h=host(t),{f}=await grant(h);
 const old=h.c.reserve({position:'work',phase:'execute',prompt:'unrelated',viaPi:true,background:true});
 assert(h.c.claim(old.id)&&h.c.permit(old.id));
 await h.act('accept');assert(!h.draft()&&!h.workers().length,h.frame());
 fs.writeFileSync(f,'// modified snippet');
 h.c.receive(old.id,{state:'returned',source:'offline',output:'done'});h.c.closePosition(old.id);
 await h.settle();assert.equal(h.workers().length,0);
 assert.match(JSON.stringify(h.state().jobs),/未看到源码/);
});
for(const expiry of [false,true])test('original native read scope is '+(expiry?'not renewed':'carried unchanged'),async t=>{
 const h=host(t,{action:'gather',parts:[{seat:'work',ask:'核对源码'}]});
 const advance=fake(t);
 await grant(h,true);
 assert.match(h.draft().material,/原生只读/);
 advance(expiry?3600001:61000);
 await h.act('accept');
 assert.equal(h.workers().length,expiry?0:1,h.frame());
 if(expiry)assert(h.draft().blocked);
 else{
   const j=h.workers()[0];assert.equal(j.nativeGrant.mode,'read');
   assert.deepEqual(j.nativeGrant.paths,['unit.js']);assert.equal(j.nativeGrant.until-Date.now(),3600000-61000);
 }
});
test('a read grant cannot survive a seat rebinding away and back',async t=>{
 const h=host(t);await grant(h);
 h.c.positions('work','C');h.c.positions('work','cheap');
 await h.act('accept');
 assert.equal(h.workers().length,0);
 assert(h.draft()?.blocked,h.frame());
});

test('a blind recipient sees the approved first-round question but no previous opinion',async t=>{
 const task='核查第 37 条限制，不预设结论';
 const h=host(t,{...plan,parts:[parts[0],{...parts[1],ask:task}]});
 await h.start();assert.equal(h.draft().seats[1].ask,task);
 await h.act('accept');
 const input=JSON.parse(h.workers()[1].prompt.split('\n').at(-1));
 assert(input.你的问题.includes(task));assert.equal(input.其他成员的回复,undefined);
});
test('many unrelated receipts cannot hide the pending card from the 24-row desktop window',async t=>{
 const h=host(t);await h.start();const first=h.draft();
 for(let n=0;n<25;n++)h.r.submit({position:'review',phase:'discuss',prompt:'unrelated'});
 h.w.win.refresh(true);
 assert(h.state().jobs.slice(0,24).some(x=>x.draft?.id===first.id));
 await h.act('reject',first.id);assert(!h.draft());assert.equal(h.workers().length,0);
});