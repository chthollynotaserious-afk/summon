'use strict';
// A returned round is redrafted against the original files. Only the owner of
// a failure is asked again, and one undo always takes back the whole round.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const temp=n=>fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),n)));
const home=process.env.SUMMON_ROOM_HOME=temp('rework06-');process.env.SUMMON_WORKSPACE_HOME=temp('recents06-');
const {setup,desktop}=require('./fixtures/pi-rework.cjs'),G=require('../src/pi/group.cjs'),X=require('../src/pi/workspace-group.cjs');
test.after(()=>{for(const d of [home,process.env.SUMMON_WORKSPACE_HOME])fs.rmSync(d,{recursive:true,force:true})});
const win={skip:process.platform!=='win32'};
// answer(phase, data, seat, nth) returns the member's JSON.
function start(t,name,files,answer){
 const r=setup(name),seen=[],root=r.config.projectRoot=temp('proj06-');
 for(const [f,s] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});fs.writeFileSync(path.join(root,f),s)}
 r.submit=async q=>{
  const j=r.c.reserve({...q,viaPi:true});
  assert.ok(r.c.claim(j.id)&&r.c.permit(j.id));
  const data=JSON.parse(q.prompt.slice(q.prompt.lastIndexOf('{"goal":'))),phase=q.teamLease.phase;
  const nth=seen.filter(s=>s.phase===phase&&s.seat===j.position).length+1;
  seen.push({phase,seat:j.position,data});
  const d=phase==='plan'?{summary:'交接',items:[]}:phase==='work'?answer(j.position,data,nth):
   answer(phase,data,nth)||{digest:data.digest,pass:true,note:'核对',coverage:data.items.map(x=>x.id)};
  return r.c.receive(j.id,{state:'returned',output:JSON.stringify(d),source:'offline'});
 };
 r.c.positions('review','B');
 const w=desktop(r),all=()=>G.list(JSON.stringify([name,false]));
 t.after(()=>{w.win.close();fs.rmSync(root,{recursive:true,force:true})});
 const read=f=>fs.readFileSync(path.join(root,f),'utf8');
 const until=async pred=>{
  for(let n=0;n<300;n++){w.win.refresh(true);if(pred(all()[0]))return all()[0];await new Promise(f=>setTimeout(f,12))}
  const g=all()[0];assert.fail(JSON.stringify([g?.phase,g?.reason,g?.paused,g?.spent,g?.items.map(i=>[i.id,i.status,i.reason]),w.last('note')?.title,w.last('note')?.body]));
 };
 const ready=()=>until(g=>g?.reason?.includes('核对后应用'));
 return {r,w,root,read,seen,until,ready,all};
}
const task=(...args)=>JSON.stringify([{id:'test',exe:'node',args}]);

test('a failing command returns only the responsible author and one undo clears the round',win,async t=>{
 // The check fails while b.js holds the wrong value and names that file.
 const check="const b=require('./b.cjs');if(b!==2){console.error('assertion failed in b.cjs');process.exit(1)}";
 const h=start(t,'rework-a',{'a.js':'module.exports=1','b.cjs':'module.exports=0','check.cjs':check,'summon.tasks.json':task('check.cjs')},
  (seat,data,nth)=>seat==='work'?{edits:[{path:'a.js',old:'=1',new:'=10'}]}:seat==='lead'?{edits:[{path:'b.cjs',old:'=0',new:nth===1?'=5':'=2'}]}:null);
 await h.w.send('/group patch a.js,b.cjs | . | test | Work 改 a，Lead 改 b，Review 盲审');
 let g=await h.ready();
 assert.equal(h.read('b.cjs'),'module.exports=0');
 await h.w.send('/group '+g.id+' apply');
 g=await h.until(g=>g.events.some(e=>e.type==='command-return'));
 // The next draft sees the original text, its own previous patch and the reason.
 g=await h.ready();
 const again=h.seen.filter(s=>s.phase==='work');
 assert.deepEqual(again.map(s=>s.seat).sort(),['lead','lead','work']);
 const second=again.at(-1).data;
 assert.equal(Object.fromEntries(second.files)['b.cjs'],'module.exports=0');
 assert.match(second.correction,/退出码 1/);assert.match(second.correction,/b\.cjs/);
 assert.ok(!second.correction.includes(h.root));
 assert.equal(JSON.parse(second.previous)[0].new,'=5');
 // Nothing changes on disk until the second difference is approved.
 assert.equal(h.read('b.cjs'),'module.exports=5');
 await h.w.send('/group '+g.id+' apply');
 g=await h.until(g=>g.phase==='published');
 assert.equal(h.read('a.js'),'module.exports=10');assert.equal(h.read('b.cjs'),'module.exports=2');
 // The reviewer is told the real command, not only its label.
 const proof=h.seen.findLast(s=>s.phase==='review').data.commands;assert.equal(proof.length,1);
 assert.equal(proof[0].command,'node check.cjs');assert.equal(proof[0].exit,0);assert.ok(!JSON.stringify(proof).includes(h.root));
 await h.w.send('/group '+g.id+' undo');
 assert.equal(h.read('a.js'),'module.exports=1');assert.equal(h.read('b.cjs'),'module.exports=0');
});

test('an unusable draft goes back to its author before anyone is asked to approve',win,async t=>{
 const h=start(t,'rework-b',{'a.js':'x x'},(seat,data,nth)=>seat==='work'?{edits:[{path:'a.js',old:nth===1?'x':'x x',new:'y'}]}:null);
 await h.w.send('/group patch a.js | . | - | Work 修改，Lead 盲审');
 const g=await h.ready();
 assert.equal(h.seen.filter(s=>s.phase==='work').length,2);
 assert.match(h.seen.filter(s=>s.phase==='work')[1].data.correction,/不唯一/);
 assert.ok(g.events.some(e=>e.type==='draft-return'));assert.equal(h.read('a.js'),'x x');
});

test('a rejected review replaces the previous write and still undoes in one step',win,async t=>{
 const h=start(t,'rework-c',{'a.js':'one'},(who,data,nth)=>who==='work'?{edits:[{path:'a.js',old:'one',new:nth===1?'two':'three'}]}:
  who==='review'&&nth===1?{digest:data.digest,pass:false,item:'work',note:'不符合要求',coverage:['work']}:null);
 await h.w.send('/group patch a.js | . | - | Work 修改，Lead 盲审');
 let g=await h.ready();await h.w.send('/group '+g.id+' apply');
 g=await h.until(g=>g.returns===1&&g.reason?.includes('核对后应用'));
 assert.equal(h.read('a.js'),'two');
 await h.w.send('/group '+g.id+' apply');
 g=await h.until(g=>g.phase==='published');
 assert.equal(h.read('a.js'),'three');
 await h.w.send('/group '+g.id+' undo');assert.equal(h.read('a.js'),'one');
});

test('a file the person edited after the write is never overwritten by rework',win,async t=>{
 const h=start(t,'rework-d',{'a.js':'one'},(who,data,nth)=>who==='work'?{edits:[{path:'a.js',old:'one',new:nth===1?'two':'three'}]}:
  who==='review'&&nth===1?{digest:data.digest,pass:false,item:'work',note:'不符合要求',coverage:['work']}:null);
 await h.w.send('/group patch a.js | . | - | Work 修改，Lead 盲审');
 let g=await h.ready();await h.w.send('/group '+g.id+' apply');
 g=await h.until(g=>g.returns===1);
 fs.writeFileSync(path.join(h.root,'a.js'),'mine');
 g=await h.until(g=>g.reason&&!g.reason.includes('核对后应用')||g.phase==='blocked'||g.items[0].status==='blocked');
 await h.w.send('/group '+g.id+' apply');
 assert.equal(h.read('a.js'),'mine');
});

test('the approval card speaks plainly and keeps the exact record in details',win,async t=>{
 const root=temp('card06-');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(root,'a.js'),'x');fs.writeFileSync(path.join(root,'t.cjs'),'');fs.writeFileSync(path.join(root,'summon.tasks.json'),task('t.cjs'));
 const q=X.grant(root,{files:'a.js',sub:'.',tasks:'test'}),card=X.card(q,['work'],'lead',6);
 assert.ok(!card.includes(root)&&!/\/group|digest|sha256|\.exe/i.test(card));
 assert.match(card,/没有沙箱隔离/);assert.ok(X.describe(q).includes(root));
});

test('failure details never carry locations or credentials to a member',()=>{
 const {redact}=require('../src/pi/workspace-run.cjs'),root='E:\\Work\\My (App)';
 const out=redact(['file:///E:/Work/My (App)/src/a.js:3','\\\\?\\E:\\Work\\My (App)\\b.js','at C:\\Users\\someone\\x.js:1','\\\\server\\share\\y','e:\\work\\my (app)\\c.rs:9 error','api_key=123','see https://host/x'].join('\n'),root);
 assert.match(out,/^src\/a\.js:3$/m);assert.match(out,/^b\.js$/m);assert.match(out,/^c\.rs:9 error$/m);
 assert.ok(!/Work|Users|someone|server|api_key|host/i.test(out),out);
});

test('an open task page follows progress and marks a ready change for review',win,async t=>{
 const h=start(t,'rework-live',{'a.js':'one'},who=>who==='work'?{edits:[{path:'a.js',old:'one',new:'two'}]}:null);
 await h.w.send('/group patch a.js | . | - | Work 修改，Lead 盲审');
 await h.w.act('workspace',{op:'tasks',english:false});
 await h.ready();
 const pages=()=>h.w.frames.filter(f=>f.kind==='workspace');
 for(let n=0;n<100&&!pages().at(-1)?.items.some(i=>i.tag==='审批');n++)await new Promise(f=>setTimeout(f,20));
 const page=pages().at(-1),apply=page.items.find(i=>i.tag==='审批');
 assert.equal(page.live,true);assert.ok(apply);assert.match(page.items[0].subtitle,/待审批/);assert.equal(page.filters.find(f=>f.title==='待处理').tag,'1');
 const row=h.w.last('state').tasks.find(x=>x.actual.startsWith('thread:'));
 assert.equal(row.tag,'待确认');assert.equal(row.mood,'wait');
 // An idle page is not sent again.
 const n=pages().length;h.w.win.refresh(true);await new Promise(f=>setTimeout(f,250));assert.equal(pages().length,n);
});

test('command outcomes read as plain results',()=>{
 assert.equal(X.outcome({code:1,summary:['ℹ tests 2','ℹ pass 1','ℹ fail 1','ℹ skipped 0']}),'失败，退出码 1 · 通过 1，失败 1');
 assert.equal(X.outcome({code:0,summary:['test result: ok. 21 passed; 0 failed; 0 ignored']}),'成功 · 通过 21，失败 0');
 assert.equal(X.outcome({code:0,summary:[]}),'成功');assert.equal(X.outcome({code:-1,why:'stopped',summary:[]}),'已停止');
});
const rejectOnce=(who,data,nth)=>who==='work'?{edits:['a.js','b.js'].map(f=>({path:f,old:'one',new:nth===1?'two':'three'}))}:
 who==='review'&&nth===1?{digest:data.digest,pass:false,item:'work',note:'不符合要求',coverage:['work']}:null;
async function reworking(t,name){
 const h=start(t,name,{'a.js':'one','b.js':'one'},rejectOnce);
 await h.w.send('/group patch a.js,b.js | . | - | Work 修改，Lead 盲审');
 let g=await h.ready();await h.w.send('/group '+g.id+' apply');
 g=await h.until(g=>g.returns===1&&g.reason?.includes('核对后应用'));
 assert.equal(h.read('a.js'),'two');
 return [h,g];
}

test('the version on disk can be undone while its rework waits for review',win,async t=>{
 const [h,g]=await reworking(t,'rework-undo');
 await h.w.send('/group '+g.id+' pause');
 await h.w.act('workspace',{op:'thread:'+g.id,english:false});
 assert.ok(h.w.last('workspace').buttons.some(i=>i.title==='撤销修改'));
 assert.equal(h.w.last('workspace').items.filter(i=>i.tag==='只撤销这个文件').length,2);
 const asked=await h.w.send('/group '+g.id+' undo');
 assert.match(JSON.stringify(asked.approvals),/不会运行任何命令/);assert.doesNotMatch(JSON.stringify(asked.approvals),/会运行　/);
 assert.equal(h.read('a.js'),'one');assert.equal(h.read('b.js'),'one');
 await h.w.act('workspace',{op:'thread:'+g.id,english:false});
 assert.match(h.w.last('workspace').items[0].title,/已撤销/);assert.ok(!h.w.last('workspace').buttons.some(i=>i.title==='继续'));
 // The unapproved redraft can never be written by "restore".
 await h.w.send('/group '+g.id+' redo');assert.equal(h.read('a.js'),'one');
});

test('a stop between taking back the old version and writing the new one can continue',win,async t=>{
 const E=require('../src/pi/workspace-edit.cjs');
 for(const partial of [false,true]){
  const [h,g]=await reworking(t,'rework-stop-'+partial),old=g.meta.patch.runs[0];
  G.update(g.id,o=>o.meta.patch.runs.push({tx:path.join(home,'tx','never-'+partial),state:'writing',version:o.version,commands:[],artifacts:[]}));
  if(partial)fs.writeFileSync(path.join(h.root,'a.js'),'one');else E.undo(old.tx,null,()=>true);
  X.restart(G.read(g.id));
  assert.equal(h.read('a.js'),'one');assert.equal(h.read('b.js'),'one');
  assert.equal(G.read(g.id).meta.patch.runs[0].state,'replaced');
  await h.w.send('/group '+g.id+' retry');
  const now=G.read(g.id);assert.equal(now.paused,false,h.w.last('note')?.body);
  await h.w.send('/group '+g.id+' apply');
  await h.until(g=>g.phase==='published');assert.equal(h.read('a.js'),'three');
 }
});

test('an approved write interrupted before its commands can be approved again',win,async t=>{
 const E=require('../src/pi/workspace-edit.cjs');
 for(const state of ['writing','executing']){
  const h=start(t,'rework-landed-'+state,{'a.js':'one'},who=>who==='work'?{edits:[{path:'a.js',old:'one',new:'two'}]}:null);
  await h.w.send('/group patch a.js | . | - | Work 修改，Lead 盲审');
  const g=await h.ready(),tx=E.apply(g.meta.patch.base,X.edits(g),()=>true,undefined,g.id);
  G.update(g.id,o=>o.meta.patch.runs.push({tx,state,version:o.version,commands:[],artifacts:[]}));
  X.restart(G.read(g.id));
  assert.equal(G.read(g.id).paused,true);assert.equal(h.read('a.js'),'two');
  await h.w.send('/group '+g.id+' retry');assert.equal(G.read(g.id).paused,false,h.w.last('note')?.body);
  await h.w.send('/group '+g.id+' apply');
  await h.until(g=>g.phase==='published');assert.equal(h.read('a.js'),'two');
  await h.w.send('/group '+g.id+' undo');assert.equal(h.read('a.js'),'one');
 }
});
test('07 applied script gets one mock run and a receipt before independent review',win,async t=>{
 const H=require('../src/pi/group-help.cjs'),script='print(37)\n',file='tts_calibration.py';
 const help={action:'fixture',input:file,reason:'measure',expected:'run and artifacts'};
 const h=start(t,'patch07',{},(seat,data,n)=>{
   if(seat!=='work')return;
   if(n===2)assert.equal(data.receipt.run,'run07');
   return {edits:[{path:file,old:null,new:script}],...(n===1?{help}:{})};
 });
 let calls=0;
 t.mock.method(H,'adapter',name=>name==='fixture'?{label:'isolated fixture',run(input){
   calls++;
   assert.equal(h.read(file),script);assert.equal(input,script);
   fs.writeFileSync(path.join(h.root,'metrics.json'),JSON.stringify({bytes:Buffer.byteLength(input)}));
   const wav=Buffer.alloc(46);wav.write('RIFF');wav.writeUInt32LE(38,4);wav.write('WAVEfmt ',8);
   wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
   wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
   wav.write('data',36);wav.writeUInt32LE(2,40);wav.writeUInt16LE(input.length,44);
   fs.writeFileSync(path.join(h.root,'sample.wav'),wav);
   return {run:'run07',metrics:'metrics.json',audio:'sample.wav'};
 }}:undefined);
 await h.w.send('/group patch '+file+' | . | - | Work: create calibration, Review: blind review');
 let g=await h.ready();
 assert.equal(fs.existsSync(path.join(h.root,file)),false);
 await h.w.send('/group '+g.id+' apply');
 await h.until(g=>g.reason?.includes('requested'));
 const a=await h.w.send('/group '+g.id+' tool work');
 assert.equal(a.approvals.length,1,JSON.stringify(a.notes));
 await h.until(g=>g.version===2&&g.reason?.includes('核对后应用'));
 await h.w.send('/group '+g.id+' apply');
 g=await h.until(g=>g.phase==='published');
 assert.equal(calls,1);assert.equal(JSON.parse(h.read('metrics.json')).bytes,script.length);
 assert.equal(fs.readFileSync(path.join(h.root,'sample.wav')).readUInt16LE(44),script.length);
 assert.equal(g.actionHistory[0].receipt.run,'run07');
 assert.deepEqual(h.seen.map(x=>x.seat),['triage','work','work','review','triage']);
});
test('07 partial edits cannot write and fallback inherits draft',win,async t=>{
 const h=start(t,'patch07b',{'a.py':'x=1'},(seat,data)=>seat==='work'?
  {status:'partial',text:'x=',edits:[{path:'a.py',old:'1',new:'9'}]}:
  seat==='lead'?{edits:[{path:'a.py',old:'1',new:'2'}]}:null);
 await h.w.send('/group patch a.py | . | - | Work 修改 [fallback=lead]，Review 盲审');
 const g=await h.ready();assert.equal(h.read('a.py'),'x=1');
 assert.equal(h.seen.at(-1).data.partial,'x=');assert.equal(g.items[0].by,'lead');
 await h.w.send('/group '+g.id+' apply');await h.until(g=>g.phase==='published');assert.equal(h.read('a.py'),'x=2');
});

for(const mode of ['drift','revoke'])test('07 invalidate saved-file approval on '+mode,win,async t=>{
 const h=start(t,'changed07'+mode,{'t.py':'x=1'},seat=>seat==='work'?{edits:[{path:'t.py',old:'1',new:'2'}],
   help:{action:'sha256',input:'t.py',reason:'checksum',expected:'digest'}}:null);
 await h.w.send('/group patch t.py | . | - | Work 修改，Lead 盲审');
 const g=await h.ready();
 await h.w.send('/group '+g.id+' apply');
 await h.until(g=>g.reason?.includes('requested'));
 const a=await h.w.send('/group '+g.id+' tool work',()=>{
   if(mode==='drift')fs.writeFileSync(path.join(h.root,'t.py'),'x=3');
   else G.update(g.id,o=>{o.meta.patch.revoked=true});
   return true;
 });
 assert.equal(a.approvals.length,1);assert.equal(h.all()[0].events.some(e=>e.type==='tool-started'),false);
});
test('07 missing edits cannot write before replacement approval',win,async t=>{
 const h=start(t,'missing07',{'t.py':'x=1'},seat=>seat==='work'?{status:'done',text:'invalid'}:
   seat==='lead'?{edits:[{path:'t.py',old:'1',new:'2'}]}:null);
 await h.w.send('/group patch t.py | . | - | Work 修改 [fallback=lead]，Review 盲审');
 const g=await h.ready();
 assert.match(g.items[0].handoff.reason,/Missing edits/);assert.equal(h.read('t.py'),'x=1');
});
