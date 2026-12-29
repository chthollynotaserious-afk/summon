'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-brief-'));
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));
const b=require('../src/pi/brief.cjs');
const now=+new Date(2026,11,28,8);
const base={kind:'早报',project:'fixture',now,jobs:[
  {number:1,task:'a',step:'a',state:'failed',started:now-10*3600000,finished:now-9*3600000},
  {number:2,task:'a',step:'a',state:'returned',started:now-7*3600000,finished:now-6*3600000},
  {number:3,task:'b',state:'running',started:now-3*3600000},
  {number:4,task:'c',state:'failed',started:now-3600000,finished:now,reason:'tool_request_unexecuted'}
]};
test('overnight counts tasks once and separates replies and acceptance',()=>{
  const p=b.build(base);assert.deepEqual(p.metrics.map(x=>x[1]),[2,3,1,0]);
  assert.deepEqual(p.parts.map(x=>x[1]),[0,1,1,0]);
  assert.match(b.render(b.build({...base,kind:'晚报'})),/仅有请求，未执行/);
  assert.match(b.render(b.build({...base,jobs:[]})),/暂无记录/);
  assert.throws(()=>b.build({...base,number:8}));
});
test('brief schema rejects fabricated refs, code, counts and extra fields; chart failure retains data',()=>{
  const p=b.build(base),v={headline:'仍有任务等待回件',next:'核对原单',attention:[{text:'待核对',ref:'#2'}]};
  assert.match(b.validate(JSON.stringify(v),p).by,/Kimi/);
  for(const bad of [{attention:[{text:'x',ref:'#4'}]},{headline:'<script>'},{count:5},{next:'ok'.repeat(200)},{headline:'已通过'}])
    assert.throws(()=>b.validate(JSON.stringify({...v,...bad}),p));
  p.project='<svg onload="bad">';p.rows[0].attachment='<iframe>';
  const out=b.render(p,()=>{throw Error()});
  assert.doesNotMatch(out,/<svg|<iframe/);assert.match(out,/&lt;iframe&gt;/);assert.match(out,/交回未验收/);
});
test('local snapshot history is stable and ignores changed file',()=>{
  const p=b.build(base),e=b.publish(p,'fixture','room');
  assert.equal(b.publish(p,'fixture','room').id,e.id);
  assert.equal(b.list('fixture').length,1);
  fs.appendFileSync(path.join(root,'briefs',e.id+'.html'),'changed');
  assert.throws(()=>b.open(e.id));
});
test('offline Desk and false evidence use facts, no raw JSON or retry',async()=>{
  const jobs=base.jobs.map(x=>({...x,group:'default'}));
  let calls=0;
  const c={positions:()=>[{state:'idle',target:'kimi',name:'triage',route:'local'}],board:()=>({jobs}),jobDetails:ids=>ids.map(n=>jobs[n-1]),job:()=>({state:'returned',output:'{"fake":1}'})};
  const runtime={config:{project:'fixture',routes:[{id:'local',online:true,noExtraCost:true,pool:'go',target:'kimi'}]},c,async submit(){calls++;return {id:1}}};
  const e=await b.run({runtime,match:['','','任务简报','1'],group:'default',confirm:()=>true,prepare:()=>({q:{}}),valid(){},key:'test'});
  for(let i=0;i<4;i++)assert.equal(b.list('test')[0].body,e.body);
  assert.equal(calls,1);assert.doesNotMatch(e.body,/fake/);
  runtime.submit=async()=>{throw Error('offline')};
  assert.ok((await b.run({runtime,match:['','','任务简报','1'],group:'default',confirm:()=>true,prepare:()=>({q:{}}),valid(){},key:'test'})).body);
});


test('receipt navigation only accepts the live viewer origin, exact snapshot numbers and current group',async t=>{
  let live=true;const calls=[];
  const v=await b.viewer(b.render(b.build(base)),n=>live&&calls.push(n));
  t.after(v.close);
  const origin=new URL(v.url).origin;
  const page=await fetch(v.url);
  assert.match(await page.text(),/method="post"/);
  const post=(n,from=origin)=>fetch(v.url+n,{method:'POST',headers:{origin:from}});
  assert.equal((await fetch(v.url+'1')).status,404);
  assert.equal((await post(1,'https://example.com')).status,404);
  assert.equal((await post(999)).status,404);
  assert.equal((await post(1)).status,204);
  live=false;assert.equal((await post(1)).status,404);
  assert.deepEqual(calls,[1]);v.close();await assert.rejects(fetch(v.url));
});

test('local task conclusion binds evidence to the same task and hides invalid JSON',async()=>{
  const item={...base.jobs[1],group:'default',number:2,attachment:'本机提取\nF2 title.pdf · 页1',position:'triage'};
  const c={board:()=>({jobs:[item]}),jobDetails:()=>[item],positions:()=>[]};
  for(const [reply,ok] of [['F2 页1有分歧，见 #2',true],['F1 的结论',false],['引用 #21',false],['已验收',false]]){
    item.output=JSON.stringify({action:'chat',reply});
    const e=await b.run({runtime:{c,config:{routes:[],project:'demo'}},group:'default',match:['','本地','任务简报','2'],valid(){},key:'tasks'});
    assert.equal(e.body.includes(reply),ok);
    assert.equal(fs.readFileSync(path.join(root,'briefs',e.id+'.html'),'utf8').includes('结论、分歧'),ok);
  }
});
test('attempts with missing evidence, review drift and unchanged repairs remain visible',()=>{
  for(const defect of [{repair:{unchanged:true}},{verification:{state:'failed',reason:'candidate_drift'}},{attachment:'F4 解析超时'}]){
    const p=b.build({...base,jobs:[{...base.jobs[1],...defect}]});
    assert.equal(p.metrics[3][1],1);assert.equal(p.alerts[0].number,2);
  }
});
