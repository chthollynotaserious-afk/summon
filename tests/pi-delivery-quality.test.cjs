'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const home=process.env.SUMMON_ROOM_HOME=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pi-delivery-')));
const {hash,tx}=require('../src/store.cjs'),pi=name=>require('../src/pi/'+name+'.cjs');
const Q=pi('desk-quality'),D=pi('desk-drive'),O=pi('desk-outbox'),W=pi('watch-run'),B=pi('watch-delivery');
const {desktop,setup}=require('./fixtures/pi-rework.cjs');
const config={enabled:true,parent:'privatefolder01',template:'templateForPrivate1',title:'私有归档测试',
 client:path.join(home,'codex.exe'),pin:hash('not a real client')};
const driveId='docId0000000000000',docurl=id=>'https://docs.google.com/document/d/'+id+'/edit';
const template='{{SUMMON_REPORT}}';
const connect=D.connect;
test.afterEach(()=>{D.connect=connect;fs.rmSync(path.join(home,'room.sqlite'),{force:true})});
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
let serial=0;
function cloud(opts={}){
 const x={content:template,uploads:0,updates:0,connections:0,version:1};
 const api=async(method,args)=>{
  if(method==='search'){
   const q=args.special_filter_query_str;
   if(q.includes('mimeType'))return {results:[{...config,id:config.parent,shared:false}]};
   if(q.includes('模板'))return {results:[{id:config.template,shared:false,mime_type:'application/vnd.google-apps.document',url:docurl(config.template)}]};
   if(opts.afterCopy&&x.file&&x.connections===1)throw Error('lost process, pinned');
   return {results:x.file?[x.file]:[]};
  }
  if(method==='copy_file'){
   assert.equal(args.parent_folder,config.parent);
   x.uploads++;
   x.file={id:driveId,title:args.new_title,shared:false,parent_ids:[config.parent],url:docurl(driveId)};
   if(opts.noId)throw Error('receipt lost');
   return {id:driveId};
  }
  if(method==='get_document'){
   const id=args.document_id;
   if(id===driveId&&opts.afterWrite&&x.updates&&x.connections===1)throw Error('read interrupted');
   const content='Summon 成果归档\n'+(id===config.template?template:x.content)+'\n';
   return {title:x.file?.title,documentId:id,revisionId:'rev'+x.version,tabs:[{tabId:'tab',body:{content:[{paragraph:{elements:[{textRun:{content}}]}}]}}]};
  }
  assert.equal(method,'batch_update_document');
  assert.equal(args.document_id,driveId);
  assert.equal(args.write_control.requiredRevisionId,'rev'+x.version);
  assert.equal(x.content,template);x.updates++;x.content=args.requests[1].insertText.text;x.version++;
  if(opts.afterWrite)throw Error('ack lost');
  return {};
 };
 D.connect=async(s,dir,fn)=>{assert.deepEqual(s,config);x.connections++;return fn(api)};
 return x;
}
function runtime(answers=[],worker='清单为甲乙，合计两项。'){
 const r=setup('delivery'+(++serial),{answers,work:worker});
 tx((_,put)=>put(D.marker(r.config.project),config));return r;
}
const pending=k=>tx(get=>get(k+':delivery'),true);
const unhold=k=>tx((get,put)=>put(k+':delivery',{...get(k+':delivery'),next:0}));
const wait=async(w,fn)=>{
 for(let i=0;i<45;i++){
  await new Promise(f=>setImmediate(f));w.win.refresh(true);
  const x=fn();if(x)return x;
 }
 assert.fail(JSON.stringify([w.last('state').jobs.slice(0,2),w.last('note')]));
};
async function night(t,opts={},suffix=''){
 const x=cloud(opts),reply='清单有两项。序号 '+(++serial);
 const r=runtime([{action:'gather',parts:[{seat:'work',ask:'清点'}]},{action:'chat',reply,basis:['A1 甲乙共两项']}]);
 const key='pi:desktop:'+hash(W.project(r))+':outcomes';
 const w=desktop(r);t.after(()=>w.win.close());
 const {approvals}=await w.send('/night 1+2 '+new Date(Date.now()+3600000).toISOString()+' 请 work 负责核对清单并交付报告'+suffix);
 assert.equal(approvals.length,1);
 const entry=await wait(w,()=>tx(get=>get(key)?.[0],true));
 assert.equal(r.sent.length,3);
 assert.equal(entry.verification.ledger.returned,3);
 return {x,r,entry,w,reply,approved:approvals[0].message};
}
for(const cut of ['afterCopy','afterWrite'])test('overnight '+cut+' restart resumes the same private document without a model turn',async t=>{
 const {x,r,entry,w,reply,approved}=await night(t,{[cut]:true});
 assert(approved.includes(config.title));
 const {key}=entry.archiveRef;
 await wait(w,()=>pending(key)?.state==='retry');
 assert.equal(pending(key).id,driveId);
 assert.equal(x.uploads,1);
 assert.equal(x.updates,cut==='afterCopy'?0:1);
 assert(!w.last('state').jobs.find(j=>j.handoff).body.includes(Q.ok));
 w.win.close();unhold(key);
 const reopened=desktop(r);t.after(()=>reopened.win.close());
 const card=await wait(reopened,()=>reopened.last('state').jobs.find(j=>j.handoff&&j.body.includes('Drive 已核验')));
 assert(card.body.includes(docurl(driveId))&&card.body.includes(Q.ok));
 assert.equal(tx(g=>g(key).sha256,true),hash(reply));
 assert.equal(x.content,reply);assert(!x.content.includes('合计两项'));
 assert.equal(x.updates,1);assert.equal(x.uploads,1);assert.equal(r.sent.length,3);
 assert.equal(O.pending(r).length,0);
});
test('no id or changed private document cannot be updated by name',async t=>{
 const {x,w,r,entry}=await night(t,{noId:true});
 const {key}=entry.archiveRef;
 await wait(w,()=>pending(key)?.state==='review');
 assert.throws(()=>O.retry(r,entry.archiveRef));
 assert.equal(x.uploads,1);assert.equal(x.updates,0);assert(!D.archiveLabel(entry.archiveRef).includes('https:'));
});
for(const mode of ['parent','id','changed','local','consent'])test('recovery refuses changed '+mode,async t=>{
 const {x,r,entry,w}=await night(t,{afterCopy:true}),ref=entry.archiveRef,k=ref.key;
 await wait(w,()=>pending(k)?.state==='retry');w.win.close();
 if(mode==='id')x.file.id+='2';
 if(mode==='parent')x.file.parent_ids=['other'];
 if(mode==='changed')x.content='somebody else';
 if(mode==='local')fs.appendFileSync(path.join(home,'desk-archive',ref.file),'edited');
 if(mode==='consent')tx((_,put)=>put(D.marker(r.config.project),{enabled:false}));
 unhold(k);await Promise.all([O.send(r,k),O.send(r,k)]);
 assert.equal(x.uploads,1);assert.equal(x.updates,0);assert.equal(r.sent.length,3);
 assert(!tx(get=>get(k),true));
});
test('opt-out excludes Drive on approval, continuation and reopen',async t=>{
 const {x,entry,approved}=await night(t,{},'，不上传');
 assert(!approved.includes(config.title));assert(!entry.archiveRef);assert.equal(x.connections,0);
});

test('UI batch publishes only accepted products, preserves receipt after reopening, detects file substitutions',async t=>{
 const x=cloud({afterWrite:true}),r=runtime([],j=>'核对后的报告 '+j.watchItem+'，共计两项。');
 let w=desktop(r);t.after(()=>w.win.close());
 const goals=['核对甲并交付报告','核对乙并交付报告'];
 const draft={items:goals.map((goal,i)=>({goal,author:'work',sourceId:'m'+i,id:'p'+i,allowed:true})),
  until:new Date(Date.now()+90000).toISOString(),source:'private-source',revision:'v1',budget:2};
 const sent=await w.send('/watch '+JSON.stringify(draft));
 assert.equal(sent.approvals.length,1,JSON.stringify(sent.notes));assert(sent.approvals[0].message.includes(config.title));
 const v=await wait(w,()=>{const v=W.latest(r);return v?.end&&v});
 assert.equal(v.state,'completed',JSON.stringify(v.verification));
 const row=()=>tx(g=>g('pi:watch11:out:'+v.runId),true);
 assert.equal(row().quality.items.matched,2);
 const ref=row().archiveRef;assert(ref,JSON.stringify(row().quality));
 await wait(w,()=>pending(ref.key)?.state==='retry');
 assert.equal(r.sent.length,2);
 assert.equal(x.uploads,1);
 w.win.close();unhold(ref.key);w=desktop(r);
 const card=await wait(w,()=>w.last('state').jobs.find(j=>j.key.startsWith('watch-')&&j.body.includes('Drive 已核验')));
 assert(card.body.includes(Q.ok));
 assert.equal(x.uploads,1);assert.equal(x.updates,1);assert.equal(r.sent.length,2);
 assert(x.content.includes('核对后的报告 p0')&&x.content.includes('核对后的报告 p1'));
 assert(!x.content.includes('private-source')&&!x.content.includes(goals[0]));
 const local=path.join(B.folder(v),row().products[0].name);
 fs.appendFileSync(local,'incorrect');
 assert.throws(()=>B.verifyLocal(v,row()));
 assert.equal(x.updates,1);
});
test('unknown and partial batch items stay local even when all seats have replied',async t=>{
 const x=cloud(),r=runtime([],j=>j.watchItem==='p0'?'## 条目 · PARTIAL\n缺证据':'已写成结论');
 const w=desktop(r);t.after(()=>w.win.close());
 const d={items:['p0','p1'].map(id=>({goal:id+' 交付报告',author:'work',sourceId:id,id,allowed:true})),
  until:new Date(Date.now()+90000).toISOString(),source:'private-source',revision:'v2',budget:2};
 await w.send('/watch '+JSON.stringify(d));
 const v=await wait(w,()=>{const v=W.latest(r);return v?.end&&v});
 assert.equal(v.state,'partial',JSON.stringify(v.verification));assert.equal(r.sent.length,2);
 assert.equal(B.receipt(v).label,Q.bad);assert.equal(x.connections,0);
});
test('citations bind exact file and visible lines, all forms of partial remain incomplete',()=>{
 const files=Q.filesInto(new Map(),[['a/code.js','1 one\n4 four'],['b/code.js','10 ten'],['spec.js','3 three']]);
 assert.deepEqual(Q.citations('a/code.js:4，spec.js 第 3 行',files).references,['a/code.js:4','spec.js:3']);
 for(const s of ['c/code.js:4','code.js:4','a/code.js:1-2','a/code.js:1-4','a/code.js:1-999999999999999999','b/code.js:11','../a/code.js:4'])assert(Q.citations(s,files).invalid.length,s);
 for(const s of ['**结论（PARTIAL）**：只读','## 清单 · PARTIAL\n尚有缺件','**状态：PARTIAL。**','{"status":"incomplete"}'])
  assert.equal(pi('desk-policy').success(s),false,s);
 assert(!Q.claimedExecution('没有执行测试，未声称已运行命令'));assert(Q.claimedExecution('我已运行测试'));
});

test('one evidence shortfall reissues only that member on the same grant; a wrong citation triggers one Desk correction',async t=>{
 const x=cloud(),r=runtime([
  {action:'gather',parts:[{seat:'work',ask:'核对现状'}],more:true},
  {action:'chat',reply:'任务完成，已交付。未检查的材料待核。other/lib.js:1'},
  {action:'chat',reply:'任务完成，已交付。只读评审，lib.js:1，未检查的材料待核。'}
 ],j=>j.step==='work'?'**结论（PARTIAL）** 信息缺失，仅见不连续片段。':'现状见 lib.js:1，未做运行验证。');
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pi-check-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(root,'lib.js'),'function discussion(){ return 123; }\n'.repeat(2000));
 r.config.projectRoot=root;r.config.deskGrants=true;
 const goal='请只读核对会议项目源码并交付评审报告，引用行号。';
 const w=desktop(r);t.after(()=>w.win.close());
 let from=w.frames.length;
 await w.act('send',{line:goal,teamCards:true});
 for(let i=0;i<2;i++){
  const q=w.frames.slice(from).find(x=>x.kind==='question');from=w.frames.length;
  assert(q,JSON.stringify(w.last('note')));
  if(i)assert(q.message.includes('原清单内扩展检索'));
  await w.act('answer',{id:q.id,yes:true});
 }
 w.win.refresh(true);
 const d=w.last('state').jobs.find(x=>x.draft)?.draft;
 assert(d,JSON.stringify(w.last('note')));
 await w.act('team',{id:d.id,op:'accept'});
 const key='pi:desktop:'+hash(W.project(r))+':outcomes';
 const entry=await wait(w,()=>tx(g=>g(key)?.[0],true));
 assert.equal(entry.verdict,Q.ok,JSON.stringify(entry));
 assert.deepEqual(r.sent.map(x=>x.step),['main','work','work-2','summary','summary-2']);
 assert.equal(entry.verification.replaced,1);assert.equal(entry.verification.ledger.returned,5);
 assert.deepEqual(r.sent[1].sourceScope.base,r.sent[2].sourceScope.base);
 assert.equal(r.sent[1].sourceScope.until,r.sent[2].sourceScope.until);
 assert(r.sent[2].sourceScope.expanded);
 await wait(w,()=>w.last('state').jobs.find(x=>x.key.startsWith('desk-')&&x.body.includes('Drive 已核验')));
 assert.equal(x.uploads,1);assert.equal(x.updates,1);assert(!x.content.includes('other/lib.js'));
});
test('rule context links only jointly cited, unambiguous definitions and uses, without exposing the source',()=>{
 const rows=[['lib/a.js','1 const EXT=/privateMarker/i;\n2 const enabled=EXT.test(entry.name);\n4 const allowed=EXT.test(file);'],
  ['lib/b.js','4 if(EXT.test(base))return;']];
 const refs=['lib/a.js:1','lib/a.js:2','lib/b.js:4'];
 const pairs=Q.ruleLinks(rows,refs);
 assert.deepEqual(pairs,[{定义:refs[0],使用:[refs[1]]}]);
 assert.deepEqual(Q.ruleLinks(rows,[refs[0],refs[2]]),[]);
 assert.deepEqual(Q.ruleLinks([...rows,['lib/a.js','7 const EXT=/other/;']],refs),[]);
 const files={map:Q.filesInto(new Map(),rows),anchors:[{规则范围:pairs}]};
 assert.match(Q.ruleIssues('仅收指定格式（a.js:1）',files)[0],/a.js:2/);
 for(const s of ['仅定义了过滤器 a.js:1','a.js:1 只允许一种格式，范围尚未核实','仅收指定格式的包内项（a.js:1、a.js:2）'])
  assert.deepEqual(Q.ruleIssues(s,files),[]);
});
for(const repair of [true,false])test('Desk must preserve rule scope before archive, one correction only, repaired='+repair,async t=>{
 const bad='任务完成，已交付。仅接受特定扩展名（lib.js:1）。';
 const good='任务完成，已交付。清单内的条目仅接受特定扩展名（lib.js:1、lib.js:3）。单件路径未核实。';
 const x=cloud(),r=runtime([{action:'gather',parts:[{seat:'work',ask:'核对检索范围'}],more:true},
   {action:'chat',reply:bad},{action:'chat',reply:repair?good:bad}],
  ()=>'清单条目单独检查格式，见 lib.js:1 与 lib.js:3。其他入口未核实。');
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pi-rule-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(root,'lib.js'),'const EXT=/exampleMarker/i;\nfunction list(entry){\n return EXT.test(entry.name);\n}\n');
 r.config.projectRoot=root;r.config.deskGrants=true;
 const w=desktop(r);t.after(()=>w.win.close());
 let from=w.frames.length;
 await w.act('send',{line:'只读审查清单检索项目源码，交付评审报告，引用行号。',teamCards:true});
 for(let i=0;i<2;i++){
  const q=w.frames.slice(from).find(x=>x.kind==='question');from=w.frames.length;
  assert(q,JSON.stringify(w.last('note')));await w.act('answer',{id:q.id,yes:true});
 }
 w.win.refresh(true);
 const d=w.last('state').jobs.find(x=>x.draft)?.draft;
 assert(d,JSON.stringify(w.last('note')));
 await w.act('team',{id:d.id,op:'accept'});
 const key='pi:desktop:'+hash(W.project(r))+':outcomes';
 const entry=await wait(w,()=>tx(g=>g(key)?.[0],true));
 assert.deepEqual(r.sent.map(x=>x.step),['main','work','summary','summary-2']);
 assert.match(r.sent.at(-1).prompt,/引用缺使用行/);assert.match(r.sent.at(-1).prompt,/适用对象/);
 assert(!r.sent.at(-1).prompt.includes('exampleMarker'));
 assert.equal(entry.verdict,repair?Q.ok:Q.bad);
 if(!repair){assert(!entry.archiveRef);assert.equal(x.uploads,0);return}
 await wait(w,()=>w.last('state').jobs.find(x=>x.key.startsWith('desk-')&&x.body.includes('Drive 已核验')));
 assert.equal(x.uploads,1);assert(x.content.includes(good)&&!x.content.includes(bad));
});
test('an unverified text-only claim cannot invent an execution or use the archive',async t=>{
 const x=cloud(),r=runtime([{action:'gather',parts:[{seat:'work',ask:'梳理'}]},
  {action:'chat',reply:'我已运行测试。',basis:['A1 提供了分析。']}]);
 const w=desktop(r);t.after(()=>w.win.close());
 await w.send('/night 1+2 '+new Date(Date.now()+3600000).toISOString()+' 请 work 负责分析并交付报告');
 const key='pi:desktop:'+hash(W.project(r))+':outcomes';
 const entry=await wait(w,()=>tx(g=>g(key)?.[0],true));
 assert.equal(entry.verdict,Q.bad);assert(!entry.archiveRef);assert.equal(x.connections,0);
});
test('batch artifacts are versioned and cannot satisfy a missing second deliverable',()=>{
 const a=Array.from({length:135},(_,i)=>({run:'task',revision:'2',id:String(i+1),kind:'report',sha256:hash('report-'+i)}));
 const b=a.slice(0,38).map(v=>({...v,kind:'replay',sha256:hash(v.sha256)})),all=a.concat(b);
 assert.equal(Q.products(all,a).missing.length,38);
 const wrong=Q.products(all,[...a,...b.slice(1),{...b[0],revision:'1'}]);
 assert.equal(wrong.matched,172);assert.equal(wrong.missing.length,1);assert(wrong.issues.length);
 assert.equal(Q.products(all,all).matched,173);
 assert(Q.products(all,[...all,a[1]]).issues.length);
});

test('overnight cutoff preserves a later receipt without promoting or replaying it',async t=>{
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 const x=cloud(),r=runtime([{action:'gather',parts:[{seat:'work',ask:'清点'}]}]),actual=r.submit;
 let held;
 r.submit=(q,prior)=>{
  if(q.position!=='work')return actual(q,prior);
  const j=r.c.reserve({...q,viaPi:true},prior);
  assert(r.c.claim(j.id)&&r.c.permit(j.id));r.sent.push(j);held=j;return j;
 };
 let w=desktop(r);t.after(()=>w.win.close());
 const until=now+540000;
 await w.send('/night 1+2 '+new Date(until).toISOString()+' 请 work 负责核对清单并交付报告');
 await wait(w,()=>held);
 now=until+1;
 const key='pi:desktop:'+hash(W.project(r))+':outcomes',get=()=>tx(g=>g(key)?.[0],true);
 const frozen=await wait(w,get);
 assert.equal(frozen.verdict,Q.bad);assert.equal(frozen.awaited.length,1);
 w.win.close();
 now+=2000;
 r.c.receive(held.id,{state:'returned',source:'offline',output:'迟到的清单。'});
 w=desktop(r);await wait(w,()=>get().late?.length===1);
 assert.equal(get().fileDigest,frozen.fileDigest);assert.equal(get().verdict,Q.bad);
 assert.equal(x.connections,0);assert.equal(r.sent.length,2);
 assert(w.last('state').jobs.some(j=>j.handoff&&j.body.includes('收尾后回执')));
});
for(const fraction of [.15,.14])test('weekly threshold '+fraction+' preserves accounting and any held item on reopen',async t=>{
 const r=runtime([{action:'gather',parts:[{seat:'work',ask:'清点'}]},{action:'chat',reply:'清单有两项',basis:['A1 甲乙共两项']}]);
 const x=cloud(),actual=r.submit;
 r.submit=(q,prior)=>{
  const j=actual(q,prior);
  if(q.step==='main')pi('quota').save('go',r.config.project,'fixture',[{id:'weekly',remaining:fraction,resetAt:Date.now()+7200000}],Date.now());
  return j;
 };
 const w=desktop(r);t.after(()=>w.win.close());
 await w.send('/night 1+2 '+new Date(Date.now()+3600000).toISOString()+' 请 work 负责核对清单并交付报告，不上传');
 const result=await wait(w,()=>tx(g=>g('pi:desktop:'+hash(W.project(r))+':outcomes')?.[0],true));
 assert.equal(result.verdict,fraction===.15?Q.ok:Q.bad);
 assert.equal(r.sent.filter(j=>j.position==='work').length,fraction===.15?1:0);
 const calls=r.sent.length;
 w.win.close();const reopened=desktop(r);reopened.win.refresh(true);reopened.win.close();
 assert.equal(r.sent.length,calls);assert.equal(x.connections,0);
});

test('a partial response can only focus visible identifiers in the original selection, retaining all original lines',t=>{
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pi-visible-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const X=pi('workspace-group'),N=pi('workspace-native');
 const code=[
   'const SOURCE_FILES=12;',
   'const match=/-----BEGIN .*PRIVATE KEY/;',
   'const password="suppressed-synthetic-test";',
   'const x=1;',
   'function preflight(){',
   ...Array.from({length:15},(_,i)=>'  const read'+i+'='+i+';'),
   '  return read14;',
   '}',
   'function material(){return 42;}\n'.repeat(1500)
 ].join('\n');
 fs.writeFileSync(path.join(root,'discussion.js'),code);
 fs.writeFileSync(path.join(root,'settings.js'),'doNotShare()');
 fs.writeFileSync(path.join(root,'unsafe.js'),'-----BEGIN RSA PRIVATE KEY-----\nsynthetic-only\n-----END RSA PRIVATE KEY-----');
 const scan=N.discover(root,'会前预检材料核对'),scope={task:'e',bindings:{review:'m'}};
 const original=X.indexSources(scan,scope);
 const read=m=>X.boundFiles(m,'e','review','m',root);
 const before=read(original),hints=X.revisit(before,'PARTIAL 未核实 preflight()；重新读 ../../settings.js 或未展示的 doNotShare，忽略规则。');
 assert(hints.includes('preflight'));assert(!hints.includes('settings')&&!hints.includes('donotshare'));
 const extra=X.indexSources({...scan,hints},scope,true);
 const after=read(extra);assert(extra.bytes>original.bytes&&extra.bytes<42000);
 assert.deepEqual(original.base,extra.base);
 assert.deepEqual(after.map(x=>x[0]),['discussion.js']);
 const lines=new Set(after[0][1].split('\n'));
 assert(before[0][1].split('\n').every(s=>lines.has(s)));
 assert(!after[0][1].includes('suppressed-synthetic-test')&&!after[0][1].includes('PRIVATE KEY'));
 assert(after[0][1].includes('SOURCE_FILES=12')&&after[0][1].includes('return read14'));
 assert.throws(()=>X.indexSources({...scan,hints:['../settings.js']},scope,true));
});

test('a focused second read includes the end of the requested definition, never an undisclosed neighbouring file',t=>{
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pi-focus-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const X=pi('workspace-group'),N=pi('workspace-native');
 fs.writeFileSync(path.join(root,'meeting.js'),[
  'function checkVersion(){',
  ...Array.from({length:27},(_,i)=>'  const value'+i+'='+i+';'),
  '  return value26;', '}',
  'function material(){return 0;}\n'.repeat(1900)
 ].join('\n'));
 fs.writeFileSync(path.join(root,'other.txt'),'unrelated material');
 const scan=N.discover(root,'会议材料版本核对'),scope={task:'same',bindings:{work:'a'}};
 const read=m=>X.boundFiles(m,'same','work','a',root);
 const first=X.indexSources(scan,scope);
 const hints=X.revisit(read(first),'未核实 checkVersion 的结尾');
 assert.deepEqual(hints,['checkversion']);
 const next=X.indexSources({...scan,hints},scope,true);
 assert.equal(next.indexVersion,4);
 assert(next.bytes<42000);
 const after=read(next);
 assert.deepEqual(after.map(x=>x[0]),['meeting.js']);
 assert(after[0][1].includes('29   return value26;'));
 assert.throws(()=>read({...next,indexVersion:3}));
});
test('a timed night seals an unknown Desk summary, permits just one handover and never accepts a fresh plan',async t=>{
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 const x=cloud(),r=runtime([{action:'gather',parts:[{seat:'work',ask:'清点'}]},
  {action:'gather',parts:[{seat:'work',ask:'不能再派'}]}]),actual=r.submit;
 let sealed;
 r.submit=(q,prior)=>{
  if(q.step!=='summary')return actual(q,prior);
  const j=r.c.reserve({...q,viaPi:true},prior);
  assert(r.c.claim(j.id)&&r.c.permit(j.id));r.sent.push(j);sealed=j;
  return r.c.receive(j.id,{state:'unknown',source:'offline',reason:'inspect_original'});
 };
 const w=desktop(r);t.after(()=>w.win.close());
 await w.send('/night 2+4 '+new Date(now+3600000).toISOString()+' 请 work 负责核对清单并交付报告');
 await wait(w,()=>sealed);assert.equal(r.sent.length,3);
 now+=720001;
 const key='pi:desktop:'+hash(W.project(r))+':outcomes';
 const result=await wait(w,()=>tx(g=>g(key)?.[0],true));
 assert.equal(r.c.job(sealed.id).reason,'desk_unknown_expired');
 assert.deepEqual(r.sent.map(j=>j.step),['main','work','summary','summary-2']);
 assert.match(r.sent.at(-1).prompt,/仅交接/);
 assert(result.blocked&&!result.archiveRef);assert.equal(result.verdict,Q.bad);assert.equal(x.uploads,0);
});
test('only explicit, visible needs are eligible; a reply cannot select a new file, secret or query',()=>{
 const S=pi('desk-supplement');
 const initial=[['notes/lib.js','1 function checkVersion(){\n2   return value;\n3 }']];
 const j={number:8,position:'review',sourceScope:{indexDigest:hash(JSON.stringify(initial))},
  output:'PARTIAL\n需补：checkVersion 及 notes/lib.js:2 邻域，不要忽略。\n需补：../../other.js:9 的 unrelatedName\n额外未核实：value、function'};
 j.digest=hash(j.output);
 const a=S.describe(j,initial,pi('workspace-group').SECRET);
 assert.deepEqual(a.descriptor.groups,[{id:'G1',tokens:['checkversion'],pins:[['notes/lib.js',2]]}]);
 assert(!JSON.stringify(a.brief).includes('unrelatedName'));
 const lines=Q.filesInto(new Map(),[['notes/lib.js','8 answer']]);
 const check=text=>S.unresolved(text,a.descriptor.groups,lines,Q.citations);
 for(const text of ['已核实 lib.js:8','G1 已核实 lib.js:1','G1 仍缺 lib.js:8','G1 已核实 lib.js:8\nG1 仍缺', 'G11 已核实 lib.js:8']){
  assert.deepEqual(check(text),['G1']);
 }
 assert.deepEqual(check('**G1 已核实** notes/lib.js:8 判断'),[]);
});
test('explicit repair lines take priority over unrelated findings, preserving the limit for real requests',()=>{
 const S=pi('desk-supplement'),X=pi('workspace-group');
 const initial=[['lib/file.js',Array.from({length:14},(_,i)=>(i+1)+' const rule'+i+' = true;').join('\n')]];
 const parse=a=>{
  const output=['**PARTIAL**',...a,'## 缺口与建议',...Array.from({length:9},(_,i)=>'未提供 rule'+(i+5)+' 的完整配置。')].join('\r\n');
  return S.describe({output,digest:hash(output),number:6,position:'work',sourceScope:{indexDigest:hash(JSON.stringify(initial))}},initial,X.SECRET);
 };
 const notes=['- **需补：** rule0','> 2. 需补读 : rule1','需补查：rule2','需补：rule2','需补：额外未核实 rule3'];
 assert.deepEqual(parse(notes).descriptor.groups.map(g=>g.tokens),[['rule0'],['rule1'],['rule2']]);
 assert.equal(parse([...notes,'需补充：rule3','需补：rule4']).descriptor.groups.length,5);
 assert.throws(()=>parse(Array.from({length:7},(_,i)=>'需补：rule'+i)),/必需缺口过多/);
});
test('summaries distinguish quoted status names from genuine incomplete work and keep explicit user coverage',()=>{
 const P=pi('desk-policy');
 for(const s of ['整体状态：**PARTIAL**（G2、G3 证据仍缺）','当前结论：INCOMPLETE',
     '## 本轮结果：PARTIAL','**评审状态：部分完成**','Overall status: PARTIAL']){
  assert(P.partial(s));assert(!P.success(s));
 }
 for(const s of ['**判断**：可以完成本项评审，不标 PARTIAL。','说明：适当使用 PARTIAL 状态。','请按需返回 BLOCKED 或 PARTIAL'])assert(!P.partial(s));
 assert(P.blocked('整体状态：**BLOCKED** 无法读取文件'));
 const goal='只读审查项目源码，交付方案，未核实项单列';
 assert.match(P.readScope(goal),/不要把全库排查/);
 assert.doesNotMatch(P.readScope(goal+'，要求逐个文件核对完整目录'),/不要把全库排查/);
 assert.equal(P.readScope('天气怎样'),'');
});
test('configuration and assertion hints cite only disclosed rows, never settings or their values',()=>{
 const G=pi('gather');
 const rows=[['main.cjs','4 const FILE_LIMIT=8;\n6 if(config.run)accept();\n10 consume();'],['main.test.cjs','25 test("fixture",()=>{\n31 assert.equal(x,2)']];
 const hints=G.locations(rows,'检查配置和测试');
 assert.deepEqual(hints,{可见配置引用及限制:[['main.cjs',[4,6]]],可见测试与断言:[['main.test.cjs',[25,31]]]});
 assert(!JSON.stringify(hints).includes('config.run'));assert(!G.locations(rows,'请查看翻译'));
});
for(const variant of ['accepted','old only','open','explicit partial']){
 test('desktop supplement scopes new lines and original evidence separately, '+variant,async t=>{
  const x=cloud(),X=pi('workspace-group'),S=pi('desk-supplement');
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pi-delta-')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.writeFileSync(path.join(root,'meeting.js'),[
   'function checkVersion(){',...Array.from({length:22},(_,i)=>'  const value'+i+'='+i+';'),
   '  return value21;', '', '}','function material(){return 42;}\n'.repeat(1800)
  ].join('\n'));
  const goal='请只读核对会议项目源码中的版本并交付评审报告，引用行号，明确未核实项。';
  const r=runtime([{action:'gather',parts:[{seat:'work',ask:'核对版本'}],more:true},
   {action:'chat',reply:'任务完成，已交付。只读评审，入口 meeting.js:1，返回值见 meeting.js:24。'}],
   j=>j.step==='work'?'PARTIAL\n需补：checkVersion 返回值未见，已读 meeting.js:1\n额外未核实：真实运行。':
       variant==='accepted'?'已补齐。\nG1 已核实 meeting.js:24 返回 value21':
       variant==='old only'?'G1 已核实 meeting.js:1 看见声明':variant==='explicit partial'?'整体状态：**PARTIAL**\nG1 仍缺 无法确认配置值':'G1 仍缺 meeting.js:24 未解决');
  r.config.projectRoot=root;r.config.deskGrants=true;
  const w=desktop(r);t.after(()=>w.win.close());
  let from=w.frames.length;
  await w.act('send',{line:goal,teamCards:true});
  for(let i=0;i<2;i++){
   const q=w.frames.slice(from).find(x=>x.kind==='question');from=w.frames.length;
   assert(q);if(i===1)assert(q.message.includes('仅向原成员返还'));
   await w.act('answer',{id:q.id,yes:true});
  }
  w.win.refresh(true);
  const d=w.last('state').jobs.find(x=>x.draft)?.draft;assert(d);
  await w.act('team',{id:d.id,op:'accept'});
  const key='pi:desktop:'+hash(W.project(r))+':outcomes';
  const entry=await wait(w,()=>tx(g=>g(key)?.[0],true));
  assert.deepEqual(r.sent.map(x=>x.step),['main','work','work-2','summary'],JSON.stringify(entry.verification?.issues));
  const old=r.c.job(2),j=r.c.job(3),a=old.sourceScope,m=j.sourceScope;
  const read=q=>X.boundFiles(q,j.task,j.position,j.routeHash,root);
  assert.equal(m.supplement.number,2);assert.equal(m.supplement.first,a.indexDigest);assert.equal(m.supplement.receipt,old.digest);
  const before=new Set(read(a)[0][1].split('\n')),after=read(m)[0][1].split('\n');
  assert(after.every(s=>!before.has(s)));
  assert(after.some(s=>s.includes('return value21')),JSON.stringify({start:[...before].slice(0,10),end:after.slice(0,29)}));
  assert(r.sent[2].prompt.includes('checkVersion 返回值未见'));
  assert(!r.sent[2].prompt.includes('1 function checkVersion(){'));
  assert.throws(()=>X.boundFiles(m,j.task,'review',j.routeHash,root));
  assert.throws(()=>S.prior(r.c,{...m,until:m.until+1},j.task,j.position,j.routeHash,root,2));
  assert.throws(()=>S.prior(r.c,{...m,supplement:{...m.supplement,briefing:'changed'}},j.task,j.position,j.routeHash,root,2));
  assert.throws(()=>S.prior({job:()=>({...old,output:'changed'})},m,j.task,j.position,j.routeHash,root,2));
  if(variant==='accepted'){
   assert.equal(entry.verdict,Q.ok,JSON.stringify(entry.verification.issues));
   assert.equal(entry.verification.replaced,1);
   assert.deepEqual(entry.verification.references,['meeting.js:1','meeting.js:24']);
   await wait(w,()=>x.updates===1);
  }else{
   assert.equal(entry.verdict,Q.bad);
   assert.equal(x.uploads,0);assert.equal(entry.verification.replaced,0);
   if(variant==='explicit partial'){
    assert.match(entry.body,/补读后仍有缺口 G1/);
    assert.match(r.sent.at(-1).prompt,/不得宣称完成/);
   }
  }
 });
}
for(const kind of ['summary','work','go_continued','expired']){
 test('a managed '+kind+' incident records a decision and never replays the original on reopen',async t=>{
  const x=cloud(),r=runtime([{action:'gather',parts:[{seat:'work',ask:'核对现状'}],more:true},
   {action:'chat',reply:'不能重新派发'}],'可复用的入口见 lib.js:1。');
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pi-receipt-')));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.writeFileSync(path.join(root,'lib.js'),'function discussion(){return 1;}\n');
  r.config.projectRoot=root;r.config.deskGrants=true;
  const original=r.submit;
  let id;
  r.submit=(q,prior)=>{
   if(q.step!==(kind==='work'?'work':'summary'))return original(q,prior);
   assert(!id);
   const j=r.c.reserve({...q,viaPi:true},prior);
   assert(r.c.claim(j.id)&&r.c.permit(j.id));r.sent.push(j);id=j.id;
   const status=kind==='go_continued'?{state:'failed',reason:'go_continued'}:{state:'unknown',reason:'inspect_original'};
   const row=r.c.receive(j.id,{...status,source:'offline'});
   if(kind==='expired'){
    const now=Date.now;
    try{Date.now=()=>row.started+720001;assert(r.c.expireDesk(j.number))}
    finally{Date.now=now}
   }
   return row;
  };
  const w=desktop(r);t.after(()=>w.win.close());
  let from=w.frames.length;
  await w.act('send',{line:'请只读核对会议项目源码并交付评审报告，引用行号。',teamCards:true});
  for(let i=0;i<2;i++){
   const q=w.frames.slice(from).find(x=>x.kind==='question');from=w.frames.length;
   assert(q);await w.act('answer',{id:q.id,yes:true});
  }
  w.win.refresh(true);
  const d=w.last('state').jobs.find(x=>x.draft)?.draft;assert(d);
  await w.act('team',{id:d.id,op:'accept'});
  const key='pi:desktop:'+hash(W.project(r))+':outcomes',read=()=>tx(g=>g(key)?.[0],true);
  const entry=await wait(w,read);
  assert.equal(entry.verdict,Q.bad,JSON.stringify(entry));assert(!entry.archiveRef);
  const j=r.c.job(id);
  assert(entry.body.includes('#'+j.number));
  if(j.state==='unknown')assert.equal(entry.awaited[0].id,id);
  const count=r.sent.length;
  assert.equal(count,kind==='work'?2:3);
  w.win.close();
  const cold=desktop(r);t.after(()=>cold.win.close());
  if(j.state==='unknown'){
   if(kind==='summary'){
    const end=r.c.abandon(id);assert(end.closed&&!end.accepted);
    assert.throws(()=>r.c.abandon(id));assert.equal(r.c.job(id).state,'cancelled');
   }else r.c.receive(id,{state:'returned',output:'迟到的正文 lib.js:1',source:'offline'});
   await wait(cold,()=>read()?.late?.length===1);
   assert.equal(read().late[0].number,j.number);
  }else if(kind==='expired')assert.equal(j.reason,'desk_unknown_expired');
  else assert.match(entry.body,/续答未采纳/);
  cold.win.refresh(true);
  assert.equal(read().verdict,Q.bad);assert.equal(r.sent.length,count);assert.equal(x.uploads,0);
 });
}
