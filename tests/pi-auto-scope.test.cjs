'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),test=require('node:test');
const tmp=()=>fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'scope-check-')));
const home=process.env.SUMMON_ROOM_HOME=tmp(),root=tmp();
const {setup}=require('./fixtures/pi-rework.cjs'),pi=n=>require('../src/pi/'+n+'.cjs');
const N=pi('workspace-native'),X=pi('workspace-group');
test.after(()=>{for(const d of [root,home])fs.rmSync(d,{recursive:true,force:true})});
const goal='核对项目源码中会议文件的读取，交付报告，引用行号',sub=path.join(root,'lib','core'),file=path.join(sub,'meeting.js');
fs.mkdirSync(sub,{recursive:true});
fs.writeFileSync(file,'function meeting(){ return 123; }\n'.repeat(1500)+'password="synthetic-flag"\n');
test('nested directory, scoped search, redaction, change and binding',()=>{
 assert.deepEqual(N.preview(root,'read','*').paths,['lib/core/meeting.js']);
 const scope=N.discover(root,goal),m=X.indexSources(scope,{task:'x',bindings:{reader:'a'}});
 assert(m.bytes<42000&&scope.plan.bytes>42000);
 const rows=X.boundFiles(m,'x','reader','a',root);
 assert(rows[0][1].includes('1 function meeting'));assert(!rows[0][1].includes('synthetic-flag'));
 assert.throws(()=>X.boundFiles(m,'x','reader','b',root));
 fs.appendFileSync(file,'\nfunction meetingReport(){}');
 assert.throws(()=>X.boundFiles(m,'x','reader','a',root));
});
test('desktop, no selected files, blocked then automatic retry within approved scope',async()=>{
 const id='retryScope',r=setup(id,{answers:[{action:'gather',parts:[{seat:'work',ask:'核对代码'}],more:true},{action:'chat',reply:'任务完成，已交付。meeting.js:1'}],
 work:j=>j.step==='work'?'**判断：BLOCKED。** 缺少读取本地文件的权限。':'备查 meeting.js:1'});
 r.config.projectRoot=root;
 const eng=pi('coordinator').coordinator(r,id,{schedule(){},skip:()=>false,reading:()=>false,done(){},note(){}});
 let draft,questions=[];
 const send=(s,accept=true)=>pi('ui').execute(r,'default',s,async msg=>{questions.push(msg);return accept},()=>true,{nativeTools:true,teamDraft:d=>draft=d,gathered:eng.start,repair:eng.repair});
 const out=await send(goal);assert(draft,out);
 assert(questions.some(x=>x.includes('只读检索')&&x.includes('meeting.js')));
 eng.start(pi('approval').accepted(draft));
 const pump=async()=>{for(let i=0;i<9;i++){eng.advance(r.c.board());await new Promise(f=>setImmediate(f))}};
 await pump();assert.equal(questions.filter(q=>q.includes('原清单内扩展检索')).length,1);
 assert.equal(r.sent.length,4,JSON.stringify(eng.results));
 assert(r.sent[2].sourceScope.expanded);assert(r.sent[1].sourceScope.bytes<r.sent[2].sourceScope.bytes);
 assert.equal(eng.results[0].verdict,'任务完成，已交付');assert.equal(eng.results[0].verification.pairs.length,2);assert.equal(eng.results[0].verification.references.length,1);eng.close();
});
test('shared archive defaults reject untrusted settings and local-only jobs',()=>{
 const d=pi('desk-drive'),cfg={project:'summon-desktop-opt-in'};process.env.SUMMON_WORKSPACE_HOME=root;
 fs.mkdirSync(path.join(root,'state'));fs.writeFileSync(path.join(root,'state','desk-drive.json'),'{"enabled":true}');
 assert(!d.settings(cfg,'交付报告'));assert(!d.settings(cfg,'交付报告，不上传'));
});
test('incomplete replacements and receipt mismatch cannot turn green',()=>{
 const policy=pi('desk-policy'),D=pi('desk-drive'),{tx}=require('../src/store.cjs');
 for(const raw of ['','FAIL','{"s":"PARTIAL","result":"ok"}','{"s":"BLOCKED"}','{"status":"FAIL","text":"ok"}','**判断：BLOCKED。**'])assert.equal(policy.success(raw),false);
 assert(policy.success('{"s":"OK","result":"meeting.js:1"}'));
 const ref={key:'test-receipt',parent:'p',sha256:'body'},id='abcdefghijklmnopqrst';
 assert(!D.archiveLabel(ref).includes('https:'));
 tx((_,put)=>put(ref.key,{...ref,id,url:'https://docs.google.com/document/d/'+id+'/edit'}));
 assert(D.archiveLabel(ref).includes('已核验'));
 assert(!D.archiveLabel({...ref,sha256:'different'}).includes('https:'));
});
