'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'group04-'));
const {setup,desktop}=require('./fixtures/pi-rework.cjs'),G=require('../src/pi/group.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
function fixture(project,respond=x=>x){
 const r=setup(project),seen=[];
 r.submit=async q=>{
   const j=r.c.reserve({...q,viaPi:true});
   assert.ok(r.c.claim(j.id)&&r.c.permit(j.id));
   const data=JSON.parse(q.prompt.slice(q.prompt.lastIndexOf('{"goal":')));
   const phase=q.teamLease.phase;
   seen.push({phase,seat:j.position,data});
   const d=phase==='exception'?{note:'repair',item:'left',after:[]}:phase==='plan'?{summary:'接口交付',items:[{id:'api',ask:'实现接口',after:[]}]}:
     phase==='work'?{status:'done',text:'function sum(a,b){return a+b}'}:
     {digest:data.digest,pass:true,note:phase==='review'?'独立复核':'逐项确认，未运行',coverage:data.items.map(x=>x.id)};
   return r.c.receive(j.id,{state:'returned',output:JSON.stringify(respond(d,phase,data)),source:'offline'});
 };
 const all=()=>G.list(JSON.stringify([project,false]));
 return {r,all,seen};
}
async function until(w,pred,all){
 for(let n=0;n<80;n++){w.win.refresh(true);if(pred())return;await new Promise(f=>setTimeout(f,12))}
 const g=all()[0];assert.fail([g?.phase,g?.reason,g?.spent,w.last('note')?.title].join(' '));
}
test('G02 G07 G08 desktop workflow and durable Result',async t=>{
 const {r,all,seen}=fixture('e2e04');
 let w=desktop(r);t.after(()=>w.win.close());
 await w.send('组队开工：提供加法函数，只交付文本。');
 await until(w,()=>all()[0]?.phase==='published',all);
 const g=all()[0];
 assert.deepEqual(seen.map(x=>x.phase),['plan','work','review','accept']);
 assert.equal(seen[2].data.review,undefined);
 assert.equal(g.events.at(-2).type,'sealed');assert.equal(g.results.length,1);
 w.win.close();w=desktop(r);w.win.refresh(true);
 assert.equal(all()[0].results.length,1);
 await w.send('/group '+g.id+' pause');
 await w.send('/group '+g.id+' change api 添加注释');
 assert.ok(all()[0].paused);assert.ok(!all()[0].approval);
 await w.send('/group '+g.id+' resume');
 await until(w,()=>all()[0]?.results.length===2,all);
 assert.equal(seen.length,7);
});


test('G03 concurrent SQLite clients can reserve the same work only once',async()=>{
 const {Worker}=require('node:worker_threads');
 G.create({id:'race',members:['a','b'],goal:'demo',budget:5,items:[{id:'job',after:[]}]});
 const gate=new SharedArrayBuffer(4),flag=new Int32Array(gate);
 const run=seat=>new Promise((resolve,reject)=>{
   const w=new Worker("const {workerData:d,parentPort:p}=require('node:worker_threads'),g=require(d.module),a=new Int32Array(d.gate);p.postMessage('ready');Atomics.wait(a,0,0,3000);p.postMessage(g.claim('race',d.seat))",
     {eval:true,workerData:{seat,gate,module:require.resolve('../src/pi/group.cjs')}});
   w.on('error',reject);w.on('message',v=>{if(v==='ready'){if(++ready===2){Atomics.store(flag,0,1);Atomics.notify(flag,0)}}else resolve(v)});
 });
 let ready=0;
 const winners=(await Promise.all(['a','b'].map(run))).filter(Boolean);
 assert.equal(winners.length,1);assert.equal(G.read('race').spent,1);
 assert.equal(G.finish('race',{...winners[0],seat:'other'},'forged'),false);
 assert.equal(G.finish('race',winners[0],'ok'),true);
 assert.equal(G.finish('race',winners[0],'duplicate'),false);
});
test('G05 eligibility, capability and path conflict, cycle and independent work',()=>{
 G.create({id:'cycle',members:['a','b'],goal:'demo',budget:2,items:[
  {id:'a',after:['b']},{id:'b',after:['a']},{id:'write',needs:['shell'],after:[]},
  {id:'one',file:'x.txt',after:[]},{id:'two',file:'X.TXT',after:[]}]});
 assert.equal(G.read('cycle').items[0].reason,'依赖环');
 assert.equal(G.claim('cycle','outsider'),null);
 const one=G.claim('cycle','a');assert.equal(one.id,'one');assert.equal(G.claim('cycle','b'),null);
 G.finish('cycle',one,'ok');assert.equal(G.claim('cycle','b').id,'two');
 assert.equal(G.claim('cycle','a'),null);
});
test('G06 directed messages, scoped changes, no cross-recipient leakage',()=>{
 const id='msg';
 G.create({id,members:['a','b'],goal:'demo',budget:8,items:[
  {id:'api',after:[]},{id:'ui',after:['api']},{id:'out',after:[]}]});
 G.message(id,{id:'msg1',to:'a',body:'private'});
 assert.equal(G.inbox(G.read(id),'a').length,1);assert.equal(G.inbox(G.read(id),'b').length,0);
 assert.throws(()=>G.message(id,{id:'msg2',to:'a',body:'C:\\Users\\sample'}));
 for(let i=0;i<3;i++)G.finish(id,G.claim(id,'a'),'source');
 G.change(id,'ui','new layout');
 assert.deepEqual(G.read(id).items.map(x=>x.version),[1,2,1]);
 G.change(id,'api','new interface');
 assert.deepEqual(G.read(id).items.map(x=>x.version),[2,3,1]);
 assert.equal(G.read(id).items[2].status,'done');
});
test('G04 draft survives desktop restart and carries scoped input to the real controller',async t=>{
 const {r,seen,all}=fixture('persistent04');
 let w=desktop(r);t.after(()=>w.win.close());
 await w.send('设计计数器，上限七。暂不派单。');
 await w.send('补充：负数返回零。等我说开始。');w.win.close();
 assert.equal(seen.length,0);
 w=desktop(r);await w.send('/group start 交付函数文本');
 await until(w,()=>all()[0]?.result,all);
 for(const x of seen)assert.match(x.data.goal,/计数器[\s\S]*负数返回零[\s\S]*交付函数文本/);
});
test('G02 G04 Desk unavailable while members run; restart before publication does not call any model twice',async t=>{
 const {r,seen,all}=fixture('restart04');
 let w=desktop(r);t.after(()=>w.win.close());
 const positions=r.c.positions;
 let offline=false;
 r.c.positions=(...args)=>{const xs=positions(...args);return offline&&!args.length?xs.map(x=>x.name==='triage'?{...x,state:'busy'}:x):xs};
 const submit=r.submit;
 r.submit=async q=>{const j=await submit(q);if(q.step==='main')offline=true;return j};
 await w.send('组队开工：制作加法示例');
 await until(w,()=>all()[0]?.phase==='accept'&&all()[0].reason,all);
 assert.deepEqual(seen.map(x=>x.phase),['plan','work','review']);
 w.win.close();offline=false;w=desktop(r);
 await until(w,()=>all()[0]?.phase==='paused',all);
 w.win.close();w=desktop(r);
 await until(w,()=>all()[0]?.result,all);
 assert.equal(seen.length,4);assert.equal(all()[0].results.length,1);
});



test('G07 failed review targets responsible task, next blind review sees no review notes',async t=>{
 let once=true;
 const {r,all,seen}=fixture('return04',(d,phase)=>{
   if(once&&phase==='review'){once=false;return {...d,pass:false,item:'api',note:'private-review-verdict'}}
   return d;
 });
 const w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：交付加法示例');
 await until(w,()=>all()[0]?.result,all);
 assert.deepEqual(seen.map(x=>x.phase),['plan','work','review','work','review','accept']);
 assert.match(seen[3].data.correction,/private-review-verdict/);
 assert.doesNotMatch(JSON.stringify(seen[4].data),/private-review-verdict/);
 assert.equal(all()[0].version,2);
});
test('G07 changed content after approval cannot publish',async t=>{
 const {r,all}=fixture('drift04'),w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：交付加法示例');
 await until(w,()=>all()[0]?.phase==='paused',all);
 G.update(all()[0].id,g=>{g.items[0].text='drift'});
 await until(w,()=>all()[0]?.phase==='blocked',all);
 assert.ok(!all()[0].result);
});
test('G05 failed syntax check and missing coverage stop acceptance; check never executes user source',async t=>{
 const {r,all,seen}=fixture('syntax04',(d,phase)=>phase==='work'?{...d,text:'function f( {'}:d);
 const w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：交付 JavaScript 源码');
 await until(w,()=>all()[0]?.items[0]?.status==='blocked',all);
 assert.equal(all()[0].items[0].proof.exit,1);
 assert.equal(seen.length,3);
 assert.equal(all()[0].phase,'blocked');
 assert.equal(all()[0].events.filter(x=>x.type==='syntax-return').length,1);
 const f=fixture('coverage04',(d,phase)=>phase==='accept'?{...d,coverage:[]}:d);
 const u=desktop(f.r);t.after(u.win.close);
 await u.send('组队开工：交付 JavaScript 源码');
 await until(u,()=>f.all()[0]?.phase==='blocked',f.all);
 assert.equal(f.all()[0].items[0].proof.exit,0);
 assert.ok(!f.all()[0].result);
});
test('G04 G06 message replay and normal waiting remain idle, privacy is preserved',()=>{
 const id='inbox04';
 G.create({id,goal:'demo',members:['a','b'],budget:5,items:[{id:'original',seat:'a',after:[]}]});
 const l=G.claim(id,'a');G.recover(id,()=>undefined);
 assert.equal(G.read(id).items[0].status,'running');
 assert.equal(G.claim(id,'b'),null);
 G.finish(id,l,'ok');
 G.message(id,{id:'x',source:'original',to:'b',from:'a',body:'private change'});
 assert.equal(G.inbox(G.read(id),'b').length,1);
 G.change(id,'original','new spec');
 assert.equal(G.inbox(G.read(id),'b').length,0);
 const {bubble}=require('../src/pi/group-view.cjs');
 assert.doesNotMatch(bubble(G.read(id),true).full,/private change/);
 assert.match(bubble(G.read(id),true).full,/ready/);
});



test('G05 one exception wake repairs a plan cycle only after independent work',async t=>{
 const {r,all,seen}=fixture('cycle04',(d,phase)=>phase==='plan'?{...d,items:[
  {id:'left',after:['right'],ask:'A'},{id:'right',after:['left'],ask:'B'},{id:'third',after:[],ask:'C'}]}:d);
 const w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：三件独立文本交付');
 await until(w,()=>all()[0]?.result,all);
 assert.deepEqual(seen.map(x=>x.phase),['plan','work','exception','work','work','review','accept']);
 assert.equal(seen[1].data.task,'third');
});
test('G05 quota holds preserve ready work without background model churn',async t=>{
 const {r,seen,all}=fixture('quota04'),board=r.c.board;
 const w=desktop(r);t.after(w.win.close);
 let held=false;
 r.c.board=()=>{const b=board();if(held)b.blockedTargets=['ds','codex'];return b};
 const submit=r.submit;
 r.submit=async q=>{const j=await submit(q);if(q.step==='main')held=true;return j};
 await w.send('组队开工：交付示例');
 await until(w,()=>all()[0]?.reason,all);
 assert.equal(seen.length,1);
 for(let i=0;i<4;i++)w.win.refresh(true);
 assert.equal(seen.length,1);
 held=false;await until(w,()=>all()[0].result,all);
 assert.equal(seen.length,4);
});
test('G06 pause, local progress query, unrelated chat and resume',async t=>{
 const {r,seen,all}=fixture('pause04'),w=desktop(r);t.after(w.win.close);
 await w.send('组队协作可以吗？');assert.equal(all().length,0);
 await w.send('组队开工：交付示例');
 await w.send('暂停协作');
 const count=seen.length;
 await w.send('你好');await w.send('现在进度怎么样了？');
 assert.equal(seen.length,count);
 assert.ok(all()[0].paused);
 await w.send('继续协作');await until(w,()=>all()[0].result,all);
 assert.doesNotMatch(JSON.stringify(seen),/你好|进度怎么样/);
 await w.send('确认结束协作');assert.equal(all().length,0);
});



test('G08 bilingual preview prioritizes blockers, masks paths and clips whole Unicode code points',()=>{
 const {bubble,report}=require('../src/pi/group-view.cjs');
 const g={id:'demo',phase:'blocked',version:2,spent:2,budget:8,reason:'C:\\Users\\sample\\file',items:[{id:'ui',status:'custom'}],
   meta:{summary:'/home/member/key '+'🌱'.repeat(300)},messages:[{delivered:[],body:'secret-private-message'}]};
 const cn=bubble(g),en=bubble(g,true);
 assert.ok(cn.full.split('\n')[1].startsWith('⚠'));assert.match(cn.full,/resume/);
 assert.match(en.full,/blocked/);assert.match(en.full,/Messages pending/);assert.match(en.full,/custom/);
 assert.doesNotMatch(cn.full+en.full,/Users|member|secret-private-message/);
 assert.equal([...cn.body].length,260);assert.ok(cn.body.isWellFormed()&&cn.body.endsWith('…'));
 const result={...g,phase:'published',result:{at:1,digest:'a'.repeat(64)}};
 assert.match(bubble(result,true).full,/change ui revision/);
 assert.equal(report(result).rows.length,1);
});


test('G04 subprocess exits after claim; restarted process sees the same lease and fences old output',()=>{
 const launch=source=>require('node:child_process').execFileSync(process.execPath,['-e',
   'const G=require("./src/pi/group.cjs");'+source],{cwd:path.resolve(__dirname,'..'),encoding:'utf8',windowsHide:true});
 G.create({id:'reboot',members:['first'],goal:'keep goal',budget:3,items:[{id:'api',after:[]}]});
 launch('G.claim("reboot","first")');
 const old=G.read('reboot').items[0].lease;
 assert.ok(old.token);
 assert.equal(launch('process.stdout.write(String(G.claim("reboot","first")));G.recover("reboot",()=>false)'), 'null');
 G.change('reboot','api','updated goal');
 assert.equal(G.finish('reboot',old,'late'),false);
 assert.equal(G.read('reboot').spent,1);
 assert.equal(G.read('reboot').goal,'keep goal');
});
test('G04 change between reservation and permit prevents stale send; unrelated group stays runnable',async t=>{
 const {r,all}=fixture('fenced04'),normal=r.submit;
 let denied=false;
 r.submit=async q=>{
   if(q.teamLease.phase!=='work'||denied)return normal(q);
   const j=r.c.reserve({...q,viaPi:true});
   assert.ok(r.c.claim(j.id));
   G.change(q.teamLease.group,'api','new interface');
   denied=!r.c.permit(j.id);
   return r.c.receive(j.id,{state:'blocked',reason:'not_sent'});
 };
 const w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：交付接口');
 await until(w,()=>all()[0]?.result,all);
 assert.ok(denied);
 assert.equal(all()[0].version,2);
 assert.equal(all()[0].items[0].number,3);
 await w.send('暂停协作');
 await w.send('组队开工：再交付一个独立任务');
 await until(w,()=>all()[1]?.result,all);
 assert.ok(all()[0].paused);
});


test('G08 STOP leaves published groups intact and permits explicit archival of stopped groups',async t=>{
 const {r,all}=fixture('stop04'),w=desktop(r);t.after(w.win.close);
 for(const line of ['请开启协作组 做方案，先不执行','请多人协作开工 做方案可以吗？','组队开工：Desk 盲审，其他人做代码']){
   await w.send(line);
   assert.equal(all().length,0);
 }
 await w.send('组队开工：做一个加法示例');
 await until(w,()=>all()[0]?.result,all);
 const g=all()[0];
 await w.send('组队开工：第二个示例');
 const other=all()[1];
 await w.send('STOP');
 assert.equal(G.read(g.id).phase,'published');
 assert.equal(G.read(other.id).phase,'blocked');
 assert.equal(require('../src/pi/group-view.cjs').report(G.read(other.id)),null);
 await w.send('/group '+other.id+' close');
 assert.equal(G.read(other.id).phase,'archived');
 await w.send('/group '+g.id+' close');
 assert.equal(all().length,0);
});
test('G06 capacity failure cannot publish the first half of a member message batch',async t=>{
 const {r,all}=fixture('batch04',(d,p)=>p==='work'?{...d,messages:[{to:'*',body:'first'},{to:'*',body:'second'}]}:d);
 const w=desktop(r);t.after(w.win.close);
 const normal=r.submit;
 r.submit=async q=>{
   if(q.teamLease.phase==='work')G.update(q.teamLease.group,g=>{
     for(let i=0;i<127;i++)G.post(g,{id:'u'+i,to:'*',body:'previous'});
   });
   return normal(q);
 };
 await w.send('组队开工：做一个示例');
 await until(w,()=>all()[0]?.items[0]?.status==='blocked',all);
 assert.equal(all()[0].messages.length,127);
});


test('G05 parser skips executable side effects and returns syntax errors once to the author',async t=>{
 const marker='group04-never-created-'+require('node:crypto').randomUUID();
 const code='import fs from "node:fs"; fs.writeFileSync("'+marker+'","unexpected"); throw Error("must not run")';
 let first=true;
 const {r,all,seen}=fixture('neverexec04',(d,p)=>{
   if(p!=='work')return d;
   if(first){first=false;return {...d,text:'function f('}}
   return {...d,text:'\x60\x60\x60js\n'+code+'\n\x60\x60\x60'};
 });
 const w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：交付 JavaScript 示例');
 await until(w,()=>all()[0]?.result,all);
 assert.equal(fs.existsSync(marker),false);
 assert.equal(all()[0].items[0].proof.exit,0);
 assert.equal(seen[1].seat,seen[2].seat);
 assert.deepEqual(seen.map(x=>x.phase),['plan','work','work','review','accept']);
});
test('G06 partial reply retains unread directed message at next authorized execution boundary',async t=>{
 const {r,all}=fixture('partial04',(d,p)=>p==='work'?{status:'partial',text:'missing'}:d);
 const normal=r.submit;
 r.submit=async q=>{
   const j=await normal(q);
   if(q.teamLease.phase==='plan')G.message(q.teamLease.group,{id:'once',to:'work',body:'keep'});
   return j;
 };
 const w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：Work 做接口，最后 Lead 盲审');
 await until(w,()=>all()[0]?.items[0]?.status==='blocked',all);
 assert.equal(G.inbox(all()[0],'work').length,1);
 assert.equal(G.inbox(all()[0],'lead').length,0);
});


for(const phase of ['plan','work','review','accept'])test('G04 pause after reserve before claim resumes safely at '+phase,async t=>{
 const {r,all,seen}=fixture('refund04'+phase),normal=r.submit;
 let paused=false;
 r.submit=async q=>{
   if(q.teamLease.phase!==phase||paused)return normal(q);
   const j=r.c.reserve({...q,viaPi:true});
   G.update(q.teamLease.group,g=>{g.paused=true});
   paused=true;
   if(r.c.claim(j.id))throw Error('stale claim');
   return r.c.job(j.id);
 };
 const w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：交付代码文本');
 await until(w,()=>paused,all);
 await w.send('/group '+all()[0].id+' resume');
 await until(w,()=>all()[0].result,all);
 assert.equal(all()[0].spent,4);
 assert.deepEqual(seen.map(x=>x.phase),['plan','work','review','accept']);
 assert.equal(all()[0].events.filter(e=>e.type==='not-sent').length,1);
});
test('G08 change is atomic when either member or Desk budget cannot cover another acceptance',async t=>{
 const {r,seen,all}=fixture('limit04');
 const w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：任意函数');
 await until(w,()=>all()[0]?.result,all);
 const g=all()[0];
 for(const limit of [{kimi:2,day:20},{kimi:20,day:2}]){
   G.update(g.id,x=>Object.assign(x.meta,limit));
   await w.send('/group '+g.id+' change api 不足以完成的变更');
   assert.deepEqual(all()[0].result,g.result);
   assert.equal(all()[0].phase,'published');
   assert.equal(seen.length,4);
 }
});



test('G08 changes cannot erase a published result after project pause, workspace or binding drift',async t=>{
 const {r,all,seen}=fixture('scope04'),w=desktop(r);t.after(w.win.close);
 await w.send('组队开工：交付示例');
 await until(w,()=>all()[0]?.result,all);
 const g=all()[0];
 const attempt=async()=>{
   await w.send('/group '+g.id+' change api 新要求');
   assert.equal(all()[0].phase,'published');assert.deepEqual(all()[0].result,g.result);
   assert.equal(seen.length,4);
 };
 const root=r.config.projectRoot;
 r.config.projectRoot='unrelated-workspace';await attempt();r.config.projectRoot=root;
 r.c.pause(true);await attempt();
 assert.throws(()=>r.c.reviseGroup(g.id,g.room,'api','new',g.version),/已变化/);
 r.c.pause(false);await attempt();
 await w.send('/group '+g.id+' resume');
 r.c.positions('lead','B');await attempt();
 await w.send('/group '+g.id+' result');
 assert.match(w.last('note').body,/function sum/);
});


test('07 desktop takes over a draft once, keeps the independent reviewer',async t=>{
 const {r,all,seen}=fixture('take07',(d,p,data)=>p==='work'&&!data.handoff?{status:'partial',text:'function sum(a,b){',remaining:'return a+b'}:d);
 r.c.positions('review','B');
 const w=desktop(r);t.after(w.win.close);
 await w.send('/group start Work: implement sum [fallback=lead], Review: blind review');
 await until(w,()=>all()[0]?.phase==='published',all);
 assert.deepEqual(seen.map(x=>x.seat),['triage','work','lead','review','triage']);
 assert.equal(seen[2].data.partial,'function sum(a,b){');
 assert.equal(seen[2].data.handoff.remaining,'return a+b');
 assert.equal(all()[0].items[0].by,'lead');
});
test('07 one native syntax check returns to the author',async t=>{
 const {r,all,seen}=fixture('native07',(d,p,data)=>p==='work'&&!data.receipt?{status:'blocked',text:'export const n=1',help:{action:'node-check',input:'draft',reason:'syntax',expected:'exit'}}:d);
 const w=desktop(r);t.after(w.win.close);
 await w.send('/group start Work 做模块，Lead 盲审');
 const g=await (async()=>{await until(w,()=>all()[0]?.reason?.includes('requested'),all);return all()[0]})();
 await w.send('/group '+g.id+' tool work');assert.ok(!w.last('note'),JSON.stringify(w.last('note')));
 await until(w,()=>all()[0]?.phase==='published',all);
 assert.deepEqual(seen.map(x=>x.seat),['triage','work','work','lead','triage']);
 assert.equal(seen[2].data.receipt.exit,0);
});

test('07 no extra wake on success, no takeover by blind reviewer',async t=>{
 const {r,all,seen}=fixture('normal07');
 r.c.positions('review','B');
 const w=desktop(r);t.after(w.win.close);
 await w.send('/group start Work 做接口 [fallback=review]，Review 盲审');
 assert.equal(all().length,0);
 await w.send('/group start Work 做接口 [fallback=lead]，Review 盲审');
 await until(w,()=>all()[0]?.phase==='published',all);
 assert.deepEqual(seen.map(i=>i.seat),['triage','work','review','triage']);
 assert.equal(all()[0].events.some(e=>e.type.startsWith('tool-')),false);
});
for(const mode of ['denied','unsupported','budget','route','unknown','stop','changed'])test('07 tool fence '+mode,async t=>{
 const {r,all,seen}=fixture('fence07'+mode,(d,p)=>p==='work'?{status:'blocked',text:'let a=4',
   help:{action:mode==='unsupported'?'inventory-only':'node-check',input:'draft',reason:'check',expected:'exit'}}:d);
 const H=require('../src/pi/group-help.cjs'),real=H.adapter;
 let calls=0;
 t.mock.method(H,'adapter',name=>name==='node-check'?{label:'fixture',run(){
   calls++;throw Error('lost receipt');
 }}:real(name));
 let w=desktop(r);t.after(()=>w.win.close());
 await w.send('/group start Work 做模块，Lead 盲审');
 await until(w,()=>all()[0]?.reason?.includes(mode==='unsupported'?'unsupported':'requested'),all);
 const id=all()[0].id,cmd='/group '+id+' tool work';
 if(mode==='stop')await w.send('STOP');
 if(mode==='budget')G.update(id,o=>o.budget=o.spent);
 await w.send(cmd,()=>{
   if(mode==='route')G.update(id,o=>o.meta.bindings.work='drift');
   if(mode==='changed')G.update(id,o=>o.items[0].partial='changed');
   return mode!=='denied';
 });
 if(mode==='unknown'){
   assert.equal(all()[0].items[0].action.state,'unknown');
   G.update(id,o=>o.items[0].action.state='started');
   w.win.close();w=desktop(r);
   assert.equal(all()[0].items[0].action.state,'unknown');
 }
 if(mode==='denied')assert.equal(all()[0].items[0].action.state,'denied');
 if(!['changed','route'].includes(mode))await w.send(cmd);
 assert.equal(calls,mode==='unknown'?1:0);assert.equal(seen.length,2);
});
test('07 confirmed process failure switches once, late finish cannot replace the new author',async t=>{
 const {r,all,seen}=fixture('fail07');r.c.positions('review','B');
 const normal=r.submit;
 let old;
 r.submit=async q=>{
   if(q.position!=='work')return normal(q);
   const j=r.c.reserve({...q,viaPi:true});assert.ok(r.c.claim(j.id)&&r.c.permit(j.id));
   old=all()[0].items[0].lease;
   return r.c.receive(j.id,{state:'failed',reason:'process_exit',source:'offline'});
 };
 const w=desktop(r);t.after(w.win.close);
 await w.send('/group start Work 做接口 [fallback=lead]，Review 盲审');
 await until(w,()=>all()[0]?.phase==='published',all);
 assert.equal(G.finish(all()[0].id,old,'late'),false);
 assert.equal(all()[0].items[0].by,'lead');
 assert.match(seen[1].data.handoff.draft,/No draft/);
});

test('07 a Review seat may finish when a different session is blind',async t=>{
 const {r,all,seen}=fixture('review07',(d,p,data)=>p==='work'&&!data.handoff?{status:'blocked',text:'draft'}:d);
 r.c.positions('review','B');r.c.positions('review.b','C');
 const w=desktop(r);t.after(w.win.close);
 await w.send('/group start DS 做接口 [fallback=review]，Review.b 盲审');
 await until(w,()=>all()[0]?.phase==='published',all);
 assert.deepEqual(seen.map(s=>s.seat),['triage','work','review','review.b','triage']);
});
test('07 a second unsuccessful draft hands off within the existing return limit',async t=>{
 let rejects=0;
 const {r,all,seen}=fixture('redo07',(d,p)=>p==='review'&&rejects++<2?{...d,pass:false,note:'fix output'}:d);
 r.c.positions('review','B');
 const w=desktop(r);t.after(w.win.close);
 await w.send('/group start Work 做接口 [fallback=lead]，Review 盲审');
 await until(w,()=>all()[0]?.phase==='published',all);
 assert.deepEqual(seen.filter(i=>i.phase==='work').map(i=>i.seat),['work','work','lead']);
 assert.equal(all()[0].returns,2);
});
test('07 unknown worker retained until original confirmed failed',async t=>{
 const {r,all}=fixture('lost07');r.c.positions('review','B');
 const normal=r.submit;
 r.submit=async q=>{
   if(q.position!=='work')return normal(q);
   const j=r.c.reserve({...q,viaPi:true});assert.ok(r.c.claim(j.id)&&r.c.permit(j.id));
   return r.c.receive(j.id,{state:'unknown',reason:'inspect_original'});
 };
 const w=desktop(r);t.after(w.win.close);
 await w.send('/group start Work 做接口 [fallback=lead]，Review 盲审');
 await until(w,()=>all()[0]?.reason?.includes('未知'),all);
 assert.equal(all()[0].spent,2);
 r.c.reconcile(all()[0].items[0].lease.job,{state:'failed',evidence:'process_exit',confirmed:true});
 await until(w,()=>all()[0]?.phase==='published',all);
 assert.equal(all()[0].items[0].by,'lead');
});
