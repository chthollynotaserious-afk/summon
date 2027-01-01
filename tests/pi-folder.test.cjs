'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const base=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'folder-read-')));
process.env.SUMMON_ROOM_HOME=path.join(base,'db');
const reader=require('../src/pi/folder-reader.cjs');
const {attach}=require('../src/pi/desktop.cjs');
const {controller}=require('../src/pi/control.cjs');
const {hash}=require('../src/store.cjs');
test.after(()=>fs.rmSync(base,{recursive:true,force:true,maxRetries:4}));
let seq=0;
function sample(){
  const dir=fs.mkdtempSync(path.join(base,'目录 资料'));
  for(const [n,s] of [['a.txt','sample-A'],['b.md','sample-B'],['c.txt','password=synthetic'],['d.exe','skip']])
    fs.writeFileSync(path.join(dir,n),s);
  return dir;
}
function fixture(t,answers,ds=false){
  const dir=sample(),frames=[],sent=[],project='folder-'+(++seq);
  function route(id){
    return {id,target:id,location:'cli',model:'model-'+id,effort:'default',
      cli:{id,label:id,identity:hash(project+id),profile:'default',seal:hash(project+id),tier:1,protocol:'text',roles:['desk','work']},
      online:true,authorized:true,readOnlyVerified:true,noExtraCost:true,billing:'subscription',tools:['text'],pinnedOnly:true};
  }
  const routes=[route('pine'),route('elm')],config={routes,project,triage:true,clientsEnabled:true,clientRevision:hash(project)};
  if(ds)routes.push({id:'reader',target:'ds',model:'opencode-go/deepseek-v4.1-flash',effort:'low',
    location:'local',authorized:true,online:true,readOnlyVerified:true,billing:'subscription',
    tools:['text'],pinnedOnly:true,pool:'go',expiresAt:Date.now()+3600000});
  const c=controller(config);
  c.installClients(routes.filter(x=>x.cli),config.clientRevision);
  c.positions('triage','pine');c.positions('work',ds?'reader':'elm');
  const w=attach({c,config,async submit(q,prior){
    const j=c.reserve({...q,viaPi:true},prior);assert(c.claim(j.id)&&c.permit(j.id));
    sent.push(q);
    const sentAnswer=answers.shift();
    return c.receive(j.id,{state:'returned',output:sentAnswer?.rawText??JSON.stringify(sentAnswer)});
  }},x=>frames.push(x),()=>{});
  w.refresh(true);t.after(w.close);
  let i=0;
  const last=k=>frames.findLast(x=>x.kind===k);
  const act=(action,extra)=>w.receive({action,...extra,seq:++i,group:'default'});
  const answer=yes=>act('answer',{id:last('question').id,yes});
  const start=async(line='完成任务，阅读'+dir+'里面的四份文件')=>{
    await act('access',{id:'full'});await act('send',{line});
    assert(last('question')?.message.includes('仅本次授权'),last('note')?.body);
  };
  return {c,config,dir,sent,start,act,last,answer,frames};
}
const win={skip:process.platform!=='win32'};
const reply={action:'chat',reply:'依据 F1 行1，已整理。'};
const plan={action:'gather',parts:[{seat:'work',ask:'仅分析第二份',see:[2]}]};
test('folder parse: pasted, quoted, screenshot syntax, reject escapes and ambiguous paths',()=>{
  const dir='C:\\Example\\001';
  for(const line of [dir,'阅读'+dir+'里面的四份文件','阅读“'+dir+'”并汇总','"'+dir+'" 请阅读']){
    const r=reader.request(line);assert.equal(r.folder,dir);assert(!r.goal.includes(dir));
  }
  for(const line of [dir+' 和 '+dir,dir+'\\..\\priv','\\\\files\\shared\\dir','"'+dir])assert.throws(()=>reader.request(line));
  assert.equal(reader.request('普通讨论'),undefined);
  assert.equal(reader.request('参考 https://example.org/path 进行分析'),undefined);
});
test('folder read rejects changed sources, skips links, subfolders and sensitive content',async()=>{
  const dir=sample(),first=path.join(dir,'a.txt');
  fs.mkdirSync(path.join(dir,'child'));
  fs.linkSync(first,path.join(dir,'link.txt'));
  const snap=reader.inspect(dir),r=await reader.extract(snap,()=>{});
  assert.equal(snap.skipped,4);
  assert.equal(r.docs.length,1);assert.match(r.report,/敏感/);
  assert(!JSON.stringify(r).includes('synthetic'));
  fs.writeFileSync(path.join(dir,'b.md'),'changed');
  assert.throws(r.verify,/变化/);
});
test('folder approvals are mandatory even in full mode and refusal stops before reading',win,async t=>{
  const d=fixture(t,[]);
  const read=t.mock.method(reader,'inspect');
  await d.start();await d.answer(false);
  assert.equal(read.mock.callCount(),0);assert.equal(d.sent.length,0);
});
test('folder no dispatch after substitution or second refusal',win,async t=>{
  for(const changed of [false,true]){
    const d=fixture(t,[reply]);await d.start();await d.answer(true);
    assert(d.last('question').details?.includes('sample-A'),d.last('note')?.body);
    if(changed)fs.writeFileSync(path.join(d.dir,'a.txt'),'replacement');
    await d.answer(changed);
    assert.equal(d.sent.length,0);
    if(changed)assert.match(d.last('note').body,/变化/);
  }
});
test('folder Desk delegates approved subset to a text member then summarizes; no path or implicit web access',win,async t=>{
  const d=fixture(t,[plan,{reply:'F2 行1'},reply]);
  await d.start();await d.answer(true);await d.answer(true);
  assert.equal(d.sent.length,1,d.last('note')?.body);
  const q=d.last('question');
  assert.match(q.message,/F2/);assert.match(q.details,/sample-B/);
  assert(!q.details.includes('sample-A'));await d.answer(true);
  assert.match(d.last('question').message,/汇总/,d.last('note')?.body);
  await d.answer(true);
  assert.deepEqual(d.sent.map(x=>x.position),['triage','work','triage']);
  assert.equal(d.c.job(3).task,d.c.job(1).task);
  assert(d.sent.every(x=>!x.web&&!x.prompt.includes(d.dir)&&!x.prompt.includes('synthetic')));
  assert(!JSON.stringify(d.c.job(1)).includes('sample-A'));
});
test('a complex document prompts Desk for its own plan and archives only the final approved answer',win,async t=>{
  const d=fixture(t,[plan,{rawText:'计算结果'},reply]);
  const drive=require('../src/pi/desk-drive.cjs'),captured=[];
  t.mock.method(drive,'settings',()=>({title:'private'}));
  t.mock.method(drive,'archive',async(_,goal,j,text)=>{captured.push([j.number,text]);return 'Drive 已归档并核对'});
  await d.start('请交叉核验并交付报告，分析风险，复算成本，查找根因和修补方案。读取“'+d.dir+'”');
  assert.match(d.last('question').message,/private/);
  await d.answer(true);
  assert.match(d.last('question').details,/第一步使用 gather/);
  assert.match(d.last('question').details,/不需要协作就直接给结论/);
  assert.doesNotMatch(d.last('question').details,/只输出一个 gather/);
  await d.answer(true);await d.answer(true);
  assert.deepEqual(captured,[]);
  await d.answer(true);
  assert.deepEqual(captured,[[3,reply.reply]]);
  const trace=require('../src/pi/demand.cjs').read(d.c.job(1));
  assert.deepEqual(trace.chosen.map(x=>x.seat),['work']);
  assert.deepEqual(trace.actual.map(x=>[x.n,x.seat,x.state]),[[2,'work','returned']]);
  assert.deepEqual(d.sent.map(x=>x.position),['triage','work','triage']);
});
test('complexity alone permits Desk to answer without an extra provider or a missing-reply charge',win,async t=>{
  const d=fixture(t,[reply]);
  await d.start('请交叉核验并交付报告，分析风险，复算成本，查找根因和修补方案。读取“'+d.dir+'”');
  await d.answer(true);
  const prompt=d.last('question').details;
  assert.match(prompt,/能可靠完成就直接用 chat/);
  assert.doesNotMatch(prompt,/只输出一个 gather|不在本轮撰写答案/);
  await d.answer(true);
  assert.deepEqual(d.sent.map(x=>x.position),['triage']);
  const trace=require('../src/pi/demand.cjs').read(d.c.job(1));
  assert.deepEqual(trace.chosen,[]);assert.deepEqual(trace.actual,[]);
  assert.equal(trace.estimate.requested,0);
  assert.ok(trace.candidates.length);
  assert.deepEqual(trace.candidates[0].tools,['text']);
  assert.ok(!JSON.stringify(trace).includes('sample-A'));
});
test('complexity never overrides the refusal of a member handoff',win,async t=>{
  const d=fixture(t,[plan]);await d.start('请交叉核验，分析风险，复算成本，查找根因，提交报告。阅读“'+d.dir+'”');
  await d.answer(true);await d.answer(true);await d.answer(false);
  assert.equal(d.sent.length,1);
});
test('folder local preview is never dispatched, even with a Desk',win,async t=>{
  const d=fixture(t,[]);await d.start('仅本地预览 "'+d.dir+'"');await d.answer(true);
  assert.equal(d.sent.length,0);assert.match(d.last('note').body,/sample-A/);assert(!d.last('note').body.includes('synthetic'));
});
test('folder large input is split, confirmed per batch and summarized without a silent cut',win,async t=>{
  const d=fixture(t,[reply,reply,reply]);
  fs.writeFileSync(path.join(d.dir,'a.txt'),'起始'+'A'.repeat(40500)+'终点');
  await d.start();for(let i=0;i<4;i++)await d.answer(true);
  assert.equal(d.sent.length,3,d.last('note')?.body);
  assert(d.sent[0].prompt.includes('起始')&&d.sent[1].prompt.includes('终点'));
  assert.equal(d.c.job(1).task,d.c.job(3).task);
});
test('folder model output cannot add an unapproved file or invoke an action',win,async t=>{
  for(const bad of [{action:'pause'},{action:'gather',parts:[{seat:'work',see:[3],ask:'read'}]}]){
    const d=fixture(t,[bad]);await d.start();await d.answer(true);await d.answer(true);
    assert.equal(d.sent.length,1);assert(!d.c.preferences().paused);
    assert.equal(d.last('note').title,'未执行');
  }
});

test('folder capability inventory follows bindings and costs no calls',async t=>{
  const d=fixture(t,[]);
  await d.act('send',{line:'目录读取能力'});
  const note=d.last('note');
  assert.match(note.body,/model-pine/);assert.match(note.body,/model-elm/);
  assert.equal(d.sent.length,0);assert.equal(d.last('question'),undefined);
});

test('single attachment never enumerates siblings and a replaced file or junction is refused',win,async t=>{
  const dir=sample(),a=path.join(dir,'a.txt'),scope=reader.selection(a);
  const snap=reader.inspect(a,scope);
  assert.deepEqual(snap.files.map(x=>x.name),['a.txt']);
  const x=await reader.extract(snap,()=>{});
  assert(!x.report.includes('b.md'));
  fs.writeFileSync(a,'replaced');
  assert.throws(()=>reader.inspect(a,scope));
  assert.throws(()=>reader.selection(dir+'\\..\\'+path.basename(dir)+'\\a.txt'));
  const link=dir+'-adjacent';
  fs.symlinkSync(dir,link,'junction');
  assert.throws(()=>reader.selection(path.join(link,'a.txt')));
  assert.throws(()=>reader.selection(link));
});
test('file evidence survives the user-visible Desk report and does not contain source text',win,async t=>{
  const d=fixture(t,[reply]);await d.start('@Desk 读取 "'+path.join(d.dir,'a.txt')+'"');
  await d.answer(true);await d.answer(true);
  const j=d.c.job(1);
  assert.match(j.attachment,/F1 a.txt/);
  assert.doesNotMatch(j.attachment,/sample-A|b.md/);
  assert.ok(d.last('state').jobs.some(x=>x.handoff&&x.body.includes('任务简报')));
});

test('read-only handoff keeps task and budget, rejects duplicate recipient',win,async t=>{
  const d=fixture(t,[reply,{reply:'handoff'}]);
  await d.start();await d.answer(true);await d.answer(true);
  const line='接手 #1 @Work 读取 "'+d.dir+'" 核对证据';
  await d.start(line);await d.answer(true);await d.answer(true);
  assert.equal(d.sent.length,2,d.last('note')?.body);
  assert.equal(d.c.job(1).task,d.c.job(2).task);
  await d.act('send',{line});assert.equal(d.sent.length,2);
  assert.match(d.last('note').body,/原单/);
});

test('missing native worker is fenced, one late receipt may settle, no duplicate completion',win,async t=>{
  const d=fixture(t,[]);
  const a=require('../src/pi/approval.cjs');
  const p=a.prepare(d,{position:'work',phase:'execute',prompt:'synthetic'},undefined,{...a.scope('default',d.c.board().generation),seatOnly:true});
  const j=d.c.reserve({...p.q,viaPi:true});
  const source="const c=require('./src/pi/control.cjs').controller(JSON.parse(process.argv[1]));if(!c.claim(process.argv[2],process.pid))process.exit(2)";
  const child=require('node:child_process').spawnSync(process.execPath,['-e',source,JSON.stringify(d.config),j.id],{windowsHide:true});
  assert.equal(child.status,0);
  assert(d.c.permit(j.id));d.c.reconcileWorkers();
  assert.equal(d.c.job(j.id).reason,'worker_missing');
  assert.equal(d.c.permit(j.id),false);
  const late={state:'returned',output:'synthetic late receipt'};
  d.c.receive(j.id,late);d.c.receive(j.id,late);
  assert.equal(d.c.board().jobs.length,1);assert.equal(d.c.job(j.id).state,'returned');
});
test('neither of two simultaneous requests may write, reads need independent consent',win,t=>{
  const {c}=fixture(t,[]);
  for(const position of ['work','triage']){
    assert.throws(()=>c.reserve({position,phase:position==='work'?'execute':'plan',viaPi:true,prompt:'fixture',write:true,files:['same.txt']}));
  }
  assert.equal(c.board().jobs.length,0);
});

test('advisory reservations distinguish readers, overlapping writers, siblings and confirmed exit',()=>{
  const dir=sample(),a=path.join(dir,'a.txt'),b=path.join(dir,'b.md');
  const read=reader.reservePath(dir,'read1'),second=reader.reservePath(a,'read2');
  assert.throws(()=>reader.reservePath(a,'other','write'),/占用/);
  read();assert.throws(()=>reader.reservePath(dir,'other','write'),/占用/);
  second();
  const writer=reader.reservePath(a,'original','write');
  assert.throws(()=>reader.reservePath(a,'other','write'),/占用/);
  assert.throws(()=>reader.reservePath(dir,'other'),/占用/);
  reader.reservePath(b,'diff','write')();writer();
  const child=require('node:child_process').spawnSync(process.execPath,['-e',
    'require("./src/pi/folder-reader.cjs").reservePath(process.argv[1],"dead","write")',a],{windowsHide:true,cwd:path.resolve(__dirname,'..')});
  assert.equal(child.status,0);
  reader.reservePath(dir,'recovered','write')();
});

test('desktop test failure prompts before repair, then demands fresh tests and a separate review',win,async t=>{
  const d=fixture(t,[{value:1},{value:2}]);
  const file=path.join(d.dir,'check.cjs');
  const source=`const test=require('node:test'),fs=require('node:fs'),assert=require('node:assert/strict');
    test('run',t=>{const text=fs.readFileSync(process.env.SUMMON_TEST_PRODUCT);
      t.diagnostic('summon-product '+require('node:crypto').createHash('sha256').update(text).digest('hex'));
      assert.equal(JSON.parse(text).value,2)});`;
  fs.writeFileSync(file,source);d.config.suite={file,sha256:hash(source)};
  const send=line=>d.act('send',{line});
  await send('@Work 给出配置');await d.answer(true);
  assert.equal(d.sent.length,1);
  await send('/summon verify 1');await d.answer(true);
  assert.equal(d.sent.length,1);assert.equal(d.c.job(1).verification?.state,'failed');
  assert.match(d.last('question').details,/失败测试序号 1/);
  await d.answer(true);
  assert.equal(d.sent.length,2);assert.equal(d.c.job(2).task,d.c.job(1).task);
  assert(!d.c.job(2).accepted);
  await send('/summon verify 2');await d.answer(true);
  assert.equal(d.c.job(2).verification?.state,'passed');
  await send('/summon review 2');await d.answer(true);
  assert(d.c.job(2).accepted);assert.equal(d.sent.length,2);
});
async function dropQuestion(d,body,line='请总结要点'){
  const file=path.join(d.dir,'a.txt');
  fs.writeFileSync(file,body);
  await d.act('drop',{path:file});
  const p=d.last('local');
  assert.equal(p?.stage,'preview',d.last('note')?.body);
  await d.act('use',{id:p.id});
  await d.act('send',{line,citation:p.id});
  return file;
}
test('relay cross-check shares approved DS evidence, never fills missing text from the source',win,async t=>{
  const rawText=['主张｜1. 三个生产缺陷','依据｜备选单 #84、#93 由同一人提交。',
    '依据｜不存在的来源已核实。','缺口｜缺第二页'].join('\n');
  const d=fixture(t,[{rawText},{action:'chat',reply:'1. 部分待核。F1 行2 只显示两张单，无法确定缺陷数。'}],true);
  const line='请让 DS 代读，逐条核对一句草稿。90 字内写证据。';
  await dropQuestion(d,'1. 三个生产缺陷\n备选单 #84、#93 由同一人提交。\nUNSELECTED-SENTENCE',line);
  assert.match(d.last('question').message,/可能含原句/);
  await d.answer(true);assert.match(d.last('question').details,/取证员/);
  await d.answer(true);assert.equal(d.sent.length,1);
  const preview=d.last('question');
  assert.match(preview.message,/独立核对/);
  assert.doesNotMatch(preview.details,/UNSELECTED-SENTENCE|请概述所选文件/);
  await d.answer(true);
  assert.equal(d.sent.length,2);
  assert.deepEqual(d.sent.map(x=>x.position),['work','triage']);
  assert(preview.details.includes(d.sent[1].prompt));
  const handoff=JSON.parse(d.sent[1].prompt.split('\n').at(-1));
  const proof=handoff.回件[0];
  assert.deepEqual(proof.本机定位.map(r=>r.出处),['F1·行1','F1·行2']);
  assert.equal(proof.本机定位[1].行内不同井号数,2);
  assert.deepEqual(proof.未定位或缺口,['依据｜不存在的来源已核实。','缺口｜缺第二页']);
  assert(!handoff.资料&&!proof.摘要);
  assert.match(d.sent[1].prompt,/上限 90 字/);
  assert.match(JSON.stringify(d.frames),/摘录定位 2 条.*条号 1\/1.*1 条未定位/);
});
test('relay cross-check rejects stale or refused extracts without a second call',win,async t=>{
  for(const changed of [true,false]){
    const d=fixture(t,[{rawText:'依据｜数量为七'}],true);
    const file=await dropQuestion(d,'数量为七','请核对事实');
    await d.answer(true);await d.answer(true);
    assert.match(d.last('question').message,/独立核对/);
    if(changed)fs.writeFileSync(file,'数量为九');
    await d.answer(changed);
    assert.equal(d.sent.length,1);
  }
});
test('an unsupported review stays distinguishable from a verified quotation; no repair charge',win,async t=>{
  const d=fixture(t,[{rawText:'未经定位的推断'},reply],true);
  await dropQuestion(d,'仅此一行，其余未提供。','独立核对两项，最多 6 字');
  await d.answer(true);await d.answer(true);await d.answer(true);
  assert.equal(d.sent.length,2);
  assert.match(d.sent[1].prompt,/未定位或缺口/);
  assert.doesNotMatch(d.sent[1].prompt,/其余未提供/);
  assert.match(d.last('state').jobs.find(x=>x.local&&x.title==='Summon').body,/无可定位摘录.*请核对 2 条是否齐全.*正文超限/);
  assert.equal(d.c.job(2).output,JSON.stringify(reply));
});
test('drop DS batches use separate approvals and only notes reach Desk',win,async t=>{
  const d=fixture(t,['note-A','note-B',reply],true);
  await dropQuestion(d,'RAW-MARKER https://example.org '+'a'.repeat(9000));
  assert.match(d.last('question')?.message||'',/DS/,d.last('note')?.body);
  await d.answer(true);
  assert.match(d.last('question').details||'',/RAW-MARKER/,d.last('note')?.body);
  await d.answer(true);await d.answer(true);
  assert.deepEqual(d.sent.map(x=>x.position),['work','work'],d.last('note')?.body);
  const q=d.last('question');
  assert.match(q.details,/note-A/);assert.match(q.details,/note-B/);
  assert.doesNotMatch(q.details,/RAW-MARKER|example.org/);
  await d.answer(true);
  assert.equal(d.sent[2]?.position,'triage',d.last('note')?.body);
  assert(d.sent.every(x=>!x.web&&!x.prompt.includes(d.dir)));
  assert(d.last('state').jobs.some(j=>j.title==='Desk'&&j.body.includes('已整理')));
  assert.match(JSON.stringify(d.frames),/DS 代读 #1、#2/);
});
test('drop DS refuses forwarding and respects changed and sensitive files',win,async t=>{
  const d=fixture(t,['evidence'],true);
  await dropQuestion(d,'small','@Desk 请读一下');
  await d.answer(true);await d.answer(true);await d.answer(false);
  assert.equal(d.sent.length,1,d.last('note')?.body);
  const file=await dropQuestion(d,'another');
  await d.answer(true);fs.writeFileSync(file,'replacement');await d.answer(true);
  assert.equal(d.sent.length,1);
  await dropQuestion(d,'token=synthetic');await d.answer(true);
  assert.match(d.last('note').body,/敏感/);assert.equal(d.sent.length,1);
});
test('drop DS never substitutes another member',win,async t=>{
  const d=fixture(t,[]);
  await dropQuestion(d,'sample');
  assert.match(d.last('note').body,/DeepSeek/);assert.equal(d.sent.length,0);
});
for(const line of ['请让 DS 代读夜班合单','让ds代读，然后把结果告诉desk','@Desk 请由 DeepSeek 代读，列出附件的要求']){
  test('selected document recognizes explicit relay wording / '+line,win,async t=>{
    const d=fixture(t,['relay-note',reply],true);
    await dropQuestion(d,'relay-marker',line);
    assert.match(d.last('question')?.message||'',/DS/,d.last('note')?.body);
    await d.answer(true);await d.answer(true);await d.answer(true);
    assert.deepEqual(d.sent.map(x=>x.position),['work','triage']);
    assert.match(d.sent[0].prompt,/relay-marker/);
    assert.doesNotMatch(d.sent[1].prompt,/relay-marker/);
    assert.match(d.sent[1].prompt,/relay-note/);
  });
}
for(const line of ['不要让 DS 代读','请让 DS 代读后转给 @Claude','请让 DS 代读，等我同意再转给 Desk','假设让 DS 代读','请让 DS 代读，别告诉 Desk']){
  test('document relay never erases a veto, condition or another addressee / '+line,win,async t=>{
    const d=fixture(t,['relay-note',reply],true);
    await dropQuestion(d,'relay-marker',line);
    assert.equal(d.sent.length,0);
    assert.equal(d.last('question'),undefined);
  });
}
test('drop DS local preview, substitution and budget checks precede any call',win,async t=>{
  const d=fixture(t,[],true);
  await dropQuestion(d,'https://example.org','仅本地预览');
  await d.answer(true);
  assert.match(d.last('note').body,/example.org/);
  const file=await dropQuestion(d,'z'.repeat(9000));
  fs.writeFileSync(file,'replacement');
  await d.answer(true);
  assert.match(d.last('note').body,/变化/);
  d.config.budget=2;
  await dropQuestion(d,'x'.repeat(9000));await d.answer(true);
  assert.match(d.last('note').body,/上限/);
  assert.equal(d.sent.length,0);
});
