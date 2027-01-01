'use strict';
const fs=require('node:fs'),test=require('node:test'),assert=require('node:assert/strict'),os=require('node:os'),path=require('node:path');
const home=process.env.SUMMON_ROOM_HOME=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'drive-direct-')));
const pi=n=>require('../src/pi/'+n+'.cjs'),{hash}=require('../src/store.cjs');
const I=pi('drive-inbox'),D=pi('desk-drive'),ui=pi('ui');
const id='syntheticDriveDocument123',url='https://drive.google.com/file/d/'+id+'/view',input='Desk，接管最新版工单。\n'+url+'\n先检查录屏，再派单制作。';
const toolProposal=JSON.stringify({action:'lead',tool:'native',memo:'需专用插件验证录屏前置条件，文本席位不可用，一次跨岗调用'});
const doc={id,title:'虚构工单.md',mime_type:'text/markdown',modified_time:new Date().toISOString(),content:'先检查素材，确认前置条件。'};
test('Desk checks only its own local original once without retry or release',async()=>{
 const row={group:'room',position:'lead',target:'agy',location:'local',dispatched:true,id:'original',state:'unknown',number:7,reason:'agy_empty'};
 const seen=[];
 const run=pi('chat-view').deskRecovery({c:{job:()=>row},inspect:async id=>{seen.push(id);return row}},()=>seen.push('refresh'));
 run([row],'other');run([row],'room');run([row],'room');
 await new Promise(setImmediate);
 assert.deepEqual(seen,['original']);assert.equal(row.state,'unknown');
});
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
require('../src/store.cjs').tx(()=>{});
function fixture(t,{jobs=[],plugin=true,answer=toolProposal,changed=false,work=false}={}){
 const sent=[],questions=[],calls=[],room='room';
 t.mock.method(D,'settings',()=>({enabled:true}));
 t.mock.method(D,'connect',async(s,dir,run,ro)=>{
  assert.equal(ro,true);
  return run(async(name,arg)=>{
   assert.equal(name,'fetch');assert.equal(arg.url,url);calls.push(name);
   return changed&&calls.length>1?{...doc,content:'changed'}:doc;
  });
 });
 const routes=['lead','triage',...work?['work']:[]].map(name=>({id:name,tools:['text'],authorized:true,online:true,model:'example',target:name==='lead'?'agy':name==='work'?'ds':'kimi',billing:'subscription',noExtraCost:true,readOnlyVerified:true,pluginLead:name==='lead'&&plugin,location:'local'}));
 const c={board:()=>({generation:1,groups:[{id:room,name:'test'}],jobs,blockedTargets:[]}),
  positions:()=>routes.map(x=>({name:x.id,state:'idle'})),settings:()=>({finish:15,five:0}),memberRoute:name=>routes.find(x=>x.id===name),
  preview:q=>({position:q.position,route:q.position,pluginLead:!!q.leadPlugins,materials:[],text:q.prompt}),
  job:id=>jobs.find(x=>x.id===id),closePosition:id=>{c.job(id).closed=true}};
 const runtime={config:{project:'test',routes},c,submit:async q=>{
  sent.push(q);const j={group:room,id:String(sent.length),number:sent.length,position:q.position,state:'returned',dispatched:true,output:answer,digest:hash(answer)};
  jobs.push(j);return j;
 }};
 return {sent,questions,calls,run:(line=input,until=3)=>ui.execute(runtime,room,line,async msg=>{questions.push(msg);return questions.length<=until},()=>true,{access:'full',team:{}})};
}
test('single file only, no implicit execution for read requests',()=>{
 assert.equal(I.direct('看看这个故事'),undefined);
 assert.equal(I.direct(input).execute,true);
 for(const s of ['只读工单，不派单','这个工单能执行吗？','只让你自己接管工单'])assert.equal(I.direct(s+' '+url).execute,false);
 for(const s of [input+' '+url,input.replace('drive.google.com','drive.google.com.invalid'),input+' '+ 'https://example.invalid'])assert.ok(I.direct(s).stop);
});
test('untrusted version, shortcut, oversized or private document cannot go to a seat',async()=>{
 for(const bad of [{id:'different'},{truncated:true},{mime_type:'application/vnd.google-apps.shortcut'},{content:'仅限本机'},{content:'x'.repeat(16001)}])
  await assert.rejects(I.fileSnapshot(async()=>({...doc,...bad}),I.direct(input)));
});
test('desktop asks before reading, sharing and enabling plugins even with full access',async t=>{
 const f=fixture(t);assert.match(await f.run(),/已交 Lead/);
 assert.deepEqual(f.sent.map(q=>[q.position,!!q.leadPlugins]),[['triage',false],['lead',true]]);
 assert.equal(f.questions.length,3);assert.match(f.questions[2],/原生插件/);assert.equal(f.calls.length,3);
});
for(let n=0;n<3;n++)test('cancel before stage '+n,async t=>{
 const f=fixture(t);await f.run(input,n);assert.equal(f.sent.length,n===2?1:0);assert.equal(f.calls.length,n);
});
test('a Desk response is never silent consent to transfer a file to Lead',async t=>{
 const f=fixture(t,{answer:JSON.stringify({action:'chat',reply:'只需确认前置条件。'})});
 await f.run();assert.deepEqual(f.sent.map(x=>x.position),['triage']);assert.equal(f.questions.length,2);
});
test('the typed Drive plugin proposal is invalid in ordinary conversation or without a rationale',async t=>{
 assert.throws(()=>pi('commands').triageDecision(toolProposal));
 const f=fixture(t,{answer:JSON.stringify({action:'lead',tool:'native'})});
 assert.match(await f.run(),/需要你决策/);assert.equal(f.sent.length,1);
});
test('a design proposal stays text-only on a plugin-capable Lead',async t=>{
 const f=fixture(t,{answer:JSON.stringify({action:'lead',memo:'需要设计方案，限一次文本'})});
 await f.run();assert.equal(f.sent[1]?.position,'lead');assert.equal(f.sent[1].phase,'plan');
 assert(!f.sent[1].leadPlugins);assert.match(f.sent[1].prompt,/只负责设计/);
});
test('a Desk-chosen text implementation reaches Work after the explicit preview',async t=>{
 const f=fixture(t,{work:true,answer:JSON.stringify({action:'dispatch',memo:'单人整理即可'})});
 assert.match(await f.run('请执行这份文字工单 '+url),/已交 Work/);
 assert.deepEqual(f.sent.map(x=>x.position),['triage','work']);assert.equal(f.questions.length,3);
 assert.match(f.questions[2],/Work/);assert(!f.sent[1].leadPlugins);assert.equal(f.sent[1].intake,'1');
});
test('a missing Work offer cannot become a plugin turn',async t=>{
 const f=fixture(t,{answer:JSON.stringify({action:'dispatch',memo:'单人整理即可'})});
 assert.match(await f.run(),/需要你决策/);assert.equal(f.sent.length,1);
});
test('version changed during preview',async t=>{
 const f=fixture(t,{changed:true});await assert.rejects(f.run(),/已变化/);assert.equal(f.sent.length,0);
});
for(const opt of [{plugin:false},{answer:'BLOCKED'},{answer:'unstructured'},{answer:JSON.stringify({action:'clarify',reply:'需核实'})}])test('no execution fallback '+JSON.stringify(opt),async t=>{
 const f=fixture(t,opt);assert.match(await f.run(),/需要你决策/);assert.equal(f.sent.length,1);
});
test('unknown original blocks duplicates before reading or sending',async t=>{
 const row={group:'room',position:'lead',state:'unknown',number:7,reason:'agy_empty'};
 const f=fixture(t,{jobs:[row]});assert.match(await f.run(),/#7/);assert.equal(f.calls.length+f.sent.length,0);
 const display=pi('chat-view').assistant(row,{...row,agyStages:[{code:'tool'}]});
 assert.match(display.body,/Desk 核对原单 #7/);assert.match(display.body,/未启用原生插件/);
});

test('embedded Drive references remain inert and local files remain private',async()=>{
 const content='素材 '+url;
 assert.equal((await I.fileSnapshot(async()=>({...doc,content}),I.direct(input))).content,content);
 await assert.rejects(I.fileSnapshot(async()=>({...doc,content:content+' C:/local/test.txt'}),I.direct(input)));
});
test('read-only request cannot authorize Lead via file contents',async t=>{
 const f=fixture(t);await f.run('只读工单，不派单 '+url);
 assert.deepEqual(f.sent.map(x=>x.position),['triage']);
});
test('Drive SDK links and help references are inert; asset restrictions survive intact',async()=>{
 const content='未经脱敏的录屏留本地，不上传至 Flow、Drive 或其他服务。\n'+url+'?usp=drivesdk\nhttps://support.google.com/flow/answer/12345?hl=en';
 const read=content=>I.fileSnapshot(async()=>({...doc,content}),I.direct(input));
 assert.equal((await read(content)).content,content);
 for(const tail of ['本工单不上传至 Drive','仅限本地','https://example.invalid/private','C:/private/file'])
  await assert.rejects(read(content+'\n'+tail));
});
test('real controller binds mock DS and Desk without touching a pending Lead',async t=>{
 const r=require('./fixtures/pi-rework.cjs').setup('drive-relay-offline');
 fixture(t);
 const c=r.c,submit=[];
 const board=c.board;
 const pending={number:99,state:'unknown',position:'lead',group:'default'};
 c.board=()=>{const b=board();return {...b,jobs:[pending,...b.jobs]}};
 r.submit=async q=>{
  const j=c.reserve({...q,viaPi:true});assert(c.claim(j.id)&&c.permit(j.id));
  submit.push(q);
  c.receive(j.id,{state:'returned',source:'offline',output:j.position==='work'?'事实摘录甲':JSON.stringify({action:'chat',reply:'只见摘录'})});
  return {id:j.id,number:j.number};
 };
 const read='请让 DS 代读这个工单，再告诉 Desk。\n'+url+'?usp=drivesdk';
 const result=await ui.execute(r,'default',read,async()=>true,()=>true,{team:{}});
 assert.match(result,/DS 代读 #/);
 assert.deepEqual(submit.map(x=>x.position),['work','triage']);
 assert.ok(submit[0].prompt.includes(doc.content));
 assert.ok(submit[1].prompt.includes('事实摘录甲')&&!submit[1].prompt.includes(doc.content)&&!submit[1].prompt.includes(id));
 assert.ok(submit.every(x=>!x.leadPlugins));
});

for(const mode of ['dispatch','lead','chat'])test('actual Drive controller and receipts follow '+mode+' without implicit plugin use',async t=>{
 const r=require('./fixtures/pi-rework.cjs').setup('doc-'+mode);
 const m=r.config.routes.find(x=>x.id==='A');
 Object.assign(m,{target:'agy',model:'gemini-4-neon-medium',effort:'medium',location:'local',localLead:true,noExtraCost:true,readOnlyVerified:true,pluginLead:true});
 delete m.remote;
 const c=r.c=pi('control').controller(r.config);c.positions('lead','A');
 fixture(t);
 const answer=mode==='chat'?{action:'chat',reply:'预检完成，无需其他人。'}:{action:mode,memo:'只需一次文字处理，另一人无独立工作。'};
 r.submit=async q=>{
  const j=c.reserve({...q,viaPi:true});assert(c.claim(j.id)&&c.permit(j.id));
  r.sent.push(j);c.receive(j.id,{state:'returned',source:'offline',output:j.position==='triage'?JSON.stringify(answer):'已提出文字建议。'});
  return {id:j.id,number:j.number};
 };
 const result=await ui.execute(r,'default','Desk，执行文字工单 '+url,async()=>true,()=>true,{team:{}});
 const trace=pi('demand').read(c.job(r.sent[0].id));
 assert.deepEqual(trace.candidates.map(x=>x.seat),['lead','work']);
 assert.equal(trace.action,mode);assert(!r.sent.some(j=>j.pluginLead));
 if(mode==='chat'){
  assert.match(result,/未转交/);assert.equal(r.sent.length,1);assert.deepEqual(trace.actual,[]);
 }else{
  assert.equal(r.sent.length,2,result);
  assert.equal(r.sent[1].position,mode==='dispatch'?'work':'lead');
  assert.equal(r.sent[1].intake,r.sent[0].number);
  if(mode==='lead')assert.equal(r.sent[1].lead.mode,'design');
  assert.deepEqual(trace.actual.map(a=>a.seat),[r.sent[1].position]);
 }
});
// Leaves an unresolved shared client in this temporary ledger by design.
test('real controller binds the two approvals to distinct roles and preserves an unknown Lead',async t=>{
 const r=require('./fixtures/pi-rework.cjs').setup('direct-offline');
 const m=r.config.routes.find(x=>x.id==='A');
 Object.assign(m,{target:'agy',model:'gemini-4-neon-medium',effort:'medium',location:'local',localLead:true,noExtraCost:true,readOnlyVerified:true,pluginLead:true});
 delete m.remote;
 const c=r.c=pi('control').controller(r.config);c.positions('lead','A');
 fixture(t);
 r.submit=async q=>{
  const j=c.reserve({...q,viaPi:true});assert(c.claim(j.id)&&c.permit(j.id));
  r.sent.push(j);
  c.receive(j.id,j.position==='triage'?{state:'returned',source:'offline',output:toolProposal}:{state:'unknown',source:'agy-local',reason:'agy_empty'});
  return {id:j.id,number:j.number};
 };
 const run=()=>ui.execute(r,'default',input,async()=>true,()=>true,{team:{}});
 assert.match(await run(),/已交 Lead/);
 assert.deepEqual(r.sent.map(x=>[x.position,!!x.pluginLead]),[['triage',false],['lead',true]]);
 const record=pi('demand').read(c.job(r.sent[0].id));
 assert.equal(record.toolProposal,'native');
 assert.deepEqual(record.actual.map(x=>[x.seat,x.state]),[['lead','unknown']]);
 assert.match(await run(),/未重复/);
 assert.equal(r.sent.length,2);
});
