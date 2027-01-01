'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'desk-compute-'));
const {create,runJob,local}=require('../src/pi/compute/workflow.cjs');
const {view}=require('../src/pi/compute/view.cjs');
const {hash,tx}=require('../src/store.cjs');
const E=require('../src/pi/compute/engine.cjs');
const {api}=require('../src/pi/compute/drive.cjs');
const {attach}=require('../src/pi/compute/desktop.cjs');
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));
const {pins,quota,program,plan,answer,verify}=require('./fixtures/compute-sample.cjs');
function sample(){
  const inputs={'sample.csv':'col\n7'};
  const g={project:'unit',inputs:{'sample.csv':{sha:hash(inputs['sample.csv'])}},routes:pins().map(p=>p.route),subscriptionOnly:true,
    access:{read:true,workspaceWrite:true,execute:true,browser:false,members:true,driveWrite:true},budget:9,outputs:['test.csv','daily.svg','summary.txt'],expires:Date.now()+100000};
  const line='Desk 请求独立复核 Drive https://drive.google.com/drive/folders/test';g.folder='test';g.intent=hash(line);
  const r=create(g,'room',line),sent=[],writes=[];
  const io={root,save(){},pins,quota,
    async invoke(k,p,j){
      sent.push(j.id);
      return {state:'returned',output:answer(j),tokens:{input:5,output:4}};
    },
    drive:{input:async()=>inputs,dirs:async()=>({}),put:async(_,kind,name,v)=>{
      writes.push(name);return {name,kind,sha:hash(v),bytes:Buffer.byteLength(v),id:name,url:'https://drive.google.com/file/d/fileid/view',verified:true};
    },verify:async()=>{}}};
  return {g,r,io,sent,writes,line};
}
test('missing approved input is refetched and both independent seats finish',async()=>{
  const {g,r,io,sent}=sample();let calls=0;const read=io.drive.input;
  io.drive.input=()=>{if(!calls++)throw Error('缺少已准材料');return read()};
  await runJob(g,r,io);
  assert.equal(r.phase,'delivered',r.reason);assert.equal(calls,2);assert.equal(sent.length,4);
  assert.equal(r.jobs[0].seat,'triage');assert.notEqual(r.jobs[1].seat,r.jobs[2].seat);
  assert.equal(view(r).title,'任务完成，已交付');
  assert.equal(view({...r,verified:false}).title,'任务进行中');
  assert.ok(!view(r).body.includes('派发'));assert.ok(view(r).details.includes('派发'));
});
test('unauthorized write directory, symlink and missing permission do not create output',async()=>{
  const {g,r,io,sent}=sample();
  assert.throws(()=>local(root,'../escape.csv','no'));
  const dest=fs.mkdtempSync(path.join(root,'dest-'));fs.symlinkSync(dest,path.join(root,'redirect'),'junction');
  r.id='redirect';await runJob(g,r,io);assert.equal(r.phase,'decision');assert.deepEqual(fs.readdirSync(dest),[]);
  g.access.workspaceWrite=false;const denied=create(g,'room','test');await runJob(g,denied,io);
  assert.match(denied.reason,/workspaceWrite/);assert.deepEqual(sent,[]);
});
test('wrong aggregate triggers rework and full recheck before delivery',async()=>{
  const {g,r,io}=sample();const invoke=io.invoke;
  io.invoke=(k,p,j)=>j.role==='work'&&j.attempt===1?{state:'returned',output:program(9)}:invoke(k,p,j);
  await runJob(g,r,io);assert.equal(r.phase,'delivered',r.reason);
  assert.equal(r.jobs.filter(x=>x.role==='work').length,2);assert.deepEqual(r.comparison.diff,[]);
});
test('interrupted reply never repeats and other branch finishes',async()=>{
  const {g,r,io,sent,writes}=sample();const invoke=io.invoke;
  io.invoke=(k,p,j)=>j.role==='work'?{state:'unknown'}:invoke(k,p,j);
  await runJob(g,r,io);assert.equal(r.phase,'decision');assert.equal(sent.length,2);assert.equal(r.jobs[2].state,'returned');
  const count=r.jobs.length;await runJob(g,r,io);assert.equal(r.jobs.length,count);assert.equal(writes.length,0);
});
test('receipt lost after upload uses hash and unique parent on original only',async()=>{
  const {g,r}=sample();let created=0;
  const id='privatefile01234567',p='privateparent012345',stage='mystage01234567890',data='test';
  g.folder='privatefolder123456';const dir={id:p,title:'dir',mime_type:'application/vnd.google-apps.folder',url:'https://drive.google.com/drive/folders/'+p};
  const dirs={products:dir,transport:{id:stage,title:'t'}};
  r.effects[p+'/test.csv']={started:1,type:'text/csv',digest:hash(data),uncertain:true};
  const m={id,title:'test.csv',url:'https://drive.google.com/file/d/'+id+'/view',size:4,sha256_checksum:hash(data),mime_type:'text/csv'};
  const call=async(n,a)=>{
    if(n==='list_folder_page')return {files:[m]};
    if(n==='get_file_metadata')return {...(a.fileId===id?m:a.fileId===p?dir:dirs.transport),parent_ids:[a.fileId===id?p:g.folder],shared:false};
    if(n==='fetch')return {id,b64_string:Buffer.from(data).toString('base64')};
    created++;throw Error('unexpected write');
  };
  const d=api(call,g,r,()=>{},()=>{});
  assert.equal((await d.put(dirs,'products','test.csv',data)).id,id);assert.equal(created,0);
  m.sha256_checksum=hash('bad');await assert.rejects(d.put(dirs,'products','test.csv',data));assert.equal(created,0);
});
test('restart from durable mid-archive snapshot reuses original receipts and completed uploads',async()=>{
  const {g,r,io,sent,writes}=sample();let snapshot;
  io.save=()=>{if(!snapshot&&r.links.length===2)snapshot=structuredClone(r)};
  const put=io.drive.put;io.drive.put=(...a)=>{if(snapshot)throw Error('crashed');return put(...a)};
  await runJob(g,r,io);assert.equal(r.phase,'decision');assert.equal(snapshot.phase,'running');
  io.drive.put=put;await runJob(g,snapshot,io);
  assert.equal(snapshot.phase,'delivered',snapshot.reason);assert.equal(sent.length,4);
  assert.equal(writes.length,5);assert.equal(new Set(writes).size,5);
});
test('weekly floor, bounded wrong answers and cloud mismatch never display success',async()=>{
  for(const choice of ['floor','wrong','hash']){
    const {g,r,io,writes}=sample();
    if(choice==='floor')io.quota=async()=>({codex:{week:.14,available:true}});
    if(choice==='wrong')io.invoke=async(k,p,j)=>({state:'returned',output:j.role==='work'?program(8):answer(j)});
    if(choice==='hash')io.drive.verify=async()=>{throw Error('hash')};
    await runJob(g,r,io);
    assert.equal(view(r).title,choice==='hash'?'任务需要你决策':'该任务不建议继续',r.reason);
    if(choice!=='hash')assert.equal(writes.length,0);
    assert.ok(r.jobs.length<=7);
  }
});
test('compute has no host I/O, network or process and cannot redirect output',async()=>{
  for(const s of ['require("fs")','process.cwd()','fetch("https://invalid.invalid")','while(true){}']){
    await assert.rejects(E.execute(E.replay('function compute(){'+s+'}',[]),{}));
  }
  assert.throws(()=>E.render({tables:{'../file.csv':[[1]]}}));
});
test('scope bound to room and exact intent, one use, isolated grant and details',async()=>{
  const {g,line,io,sent}=sample();const b={groups:[{id:'room'}],jobs:[],generation:1};
  const desk=attach({c:{board:()=>b}},()=>{},{g,verify:()=>true,io});
  const route={route:'triage'};
  await assert.rejects(desk.intake('room',line+' more',route));await assert.rejects(desk.intake('default',line,route));
  await desk.intake('room',line,route);await assert.rejects(desk.intake('room',line,route));
  for(let i=0;i<100&&desk.pending();i++)await new Promise(f=>setTimeout(f,20));
  assert.equal(sent.length,4);assert.ok(!desk.card('other'));assert.match(desk.card('room').body,/已交付/);
  assert.ok(desk.detail('room',desk.card('room').key));desk.close();
});

test('confirmed unsent seat changes executor, no charge on missing authorization',async()=>{
  const {g,r,io}=sample();const base=io.invoke;
  io.invoke=(k,p,j)=>j.role==='plan'&&j.attempt===2?{state:'returned',output:plan({review:'lead'})}:
    j.role==='review'&&j.attempt===1?{state:'blocked',reason:'subscription_unavailable'}:base(k,p,j);
  await runJob(g,r,io);
  const attempts=r.jobs.filter(j=>j.role==='review');
  assert.equal(r.phase,'delivered',r.reason);
  assert.equal(attempts.length,2);assert.notEqual(attempts[0].seat,attempts[1].seat);
  assert.notEqual(attempts[1].seat,r.jobs[1].seat);assert.equal(r.decisions.length,2);
  assert.equal(r.jobs.filter(x=>x.role==='work').length,1);assert.equal(r.reused['p1-work0'],r.jobs[1].id);
});
test('loss of cloud acknowledgement immediately after write is reconciled without a second upload',async()=>{
  const {g,r}=sample();let uploads=0,body='\n',docs=0;
  const data=E.canon('first\nsecond');
  const folder=id=>({id,title:id,parent_ids:[g.folder],shared:false,mime_type:'application/vnd.google-apps.folder',url:'https://drive.google.com/drive/folders/'+id});
  g.folder='privatefolder123456';
  const products=folder('products0000000000'),transport=folder('transport000000000');
  const items=[products,transport];
  const call=async(n,a)=>{
    if(n==='get_file_metadata')return items.find(x=>x.id===a.fileId);
    if(n==='list_folder_page')return {files:items.filter(x=>x.parent_ids[0]===a.url.split('/').at(-1))};
    if(n==='create_file'){
      docs++;const id='doc0000000000000000';
      items.push({id,title:a.title,parent_ids:[a.parent_folder_id],shared:false,mime_type:a.mime_type,url:'doc'});
      return {fileId:id};
    }
    if(n==='get_document')return {documentId:a.document_id,revisionId:'rev1',tabs:[{body:{content:[{paragraph:{elements:[{textRun:{content:body}}]}}]}}]};
    if(n==='batch_update_document'){body=a.requests[0].insertText.text+'\n';return {}}
    if(n==='fetch')return {id:items.find(x=>x.url===a.url).id,b64_string:Buffer.from(data).toString('base64'),file_uri:{reference:'test'}};
    if(n==='upload_file'){
      uploads++;
      const id='actual0000000000000000';
      items.push({id,title:a.file_name,parent_ids:[a.parent_folder_id],shared:false,mime_type:a.mime_type,
        url:'https://drive.google.com/file/d/'+id+'/view',sha256_checksum:hash(data),size:Buffer.byteLength(data)});
      throw Error('receipt lost');
    }
    assert.fail(n);
  };
  let saved;
  const d=api(call,g,r,()=>{saved=structuredClone(r)},s=>assert.equal(s,'driveWrite'));
  const result=await d.put({products,transport},'products','check.csv',data);
  const after=api(call,g,saved,()=>{},()=>assert.fail('no new writes'));
  assert.deepEqual(await after.put({products,transport},'products','check.csv',data),result);
  assert.equal(uploads,1);assert.equal(docs,1);
  assert.equal(saved.effects[products.id+'/check.csv'].reconciled,true);
});
test('an explicit request for a paid account holds only the affected branch',async()=>{
  const {g,r,io,writes}=sample();const base=io.invoke;
  io.invoke=(k,p,j)=>j.role==='review'?{state:'returned',output:'BLOCKED 申请付费服务'}:base(k,p,j);
  await runJob(g,r,io);
  assert.equal(r.phase,'decision');assert.equal(r.jobs.length,3);assert.ok(r.jobs[1].hashes);assert.equal(writes.length,0);
});
test('rejected files must pass a second inspection; unavailable report does not count',async()=>{
  const {g,r,io}=sample();const base=io.invoke;
  io.invoke=(k,p,j)=>{
    if(j.role==='accept'&&j.attempt===1)return {state:'returned',output:'{"action":"repair","reason":"改写结论"}'};
    if(j.role==='work'&&j.attempt===2)return {state:'returned',output:program().replace('合成','修订')};
    return base(k,p,j);
  };
  await runJob(g,r,io);
  assert.equal(r.phase,'delivered',r.reason);
  assert.equal(r.jobs.filter(j=>j.role==='accept').length,2);
  assert.equal(r.jobs.filter(j=>j.role==='review').length,1);
  assert.match(r.summary,/修订/);
  const interrupted=structuredClone(r);interrupted.links.pop();
  assert.notEqual(view(interrupted).title,'任务完成，已交付');
});
test('revoked grant after dispatch blocks local files and cloud effects',async()=>{
  const {g,r,io,writes}=sample();let valid=true;
  io.current=()=>valid;const base=io.invoke;
  io.invoke=async(...a)=>{const result=await base(...a);valid=false;return result};
  await runJob(g,r,io);
  assert.equal(r.phase,'decision');assert.ok(!r.jobs.some(j=>j.path));assert.equal(writes.length,0);
});
// Same ticket shape as Pi. The model and Drive are offline fixtures.
async function transcript({design=false,review='review',answerOnly=false}={}){
  const {g,r,io}=sample(),records=[];
  if(answerOnly||!review)r.goal=answerOnly?'列名是什么？':'请处理表格并交付。';
  io.invoke=async (pin,prompt,j)=>{
    const number=records.length+1,id='ticket'+number;
    const output=j.role==='plan'?(answerOnly?'{"action":"answer","reply":"col"}':plan({design,review})):answer(j);
    records.push({id,number,position:pin.name,step:j.step,task:r.task,group:r.room,output,
      digest:hash(output),state:'returned',target:'agent-'+pin.name,dispatched:true});
    return {number,original:id,state:'returned',output,tokens:{input:1,output:3}};
  };
  await runJob(g,r,io);
  const active=()=>({group:r.room,members:pins().map(p=>({key:p.name,title:p.name})),
    tasks:[{key:'1',tag:'待验收'}],events:[{origin:'1',route:'没给出可用的结论'}],
    jobs:[{key:'50',body:'新消息',origin:'后续问题'},...records.slice().reverse().map(x=>({key:String(x.number),provider:x.target,
      title:x.position,seat:x.position,stamp:'01:03',body:x.output,full:x.output,origin:'内部指令',said: '内部指令',hiddenChat:true,enabled:true}))]});
  const feed=(detail=records)=>{
    const state=active();
    const board=records.map(({number,task,step,group,position,state})=>({number,task,step,group,position,state}));
    require('../src/pi/compute/view.cjs').groupFeed(r,state,board,detail);
    return state;
  };
  return {r,records,active,feed};
}
test('file conversations retain individual verified returns, design, actual inspection and one final delivery',async()=>{
  const {r,feed,records}=await transcript({design:true});
  assert.equal(r.phase,'delivered',r.reason);
  const state=feed(),rows=state.jobs.slice(1).filter(x=>!x.hiddenChat).reverse();
  assert.equal(state.jobs[0].body,'新消息');
  assert.deepEqual(rows.map(x=>x.title),['triage','lead','work','review','Desk']);
  assert.deepEqual(rows.map(x=>x.provider),['agent-triage','agent-lead','agent-work','agent-review','agent-triage']);
  assert.equal(rows.filter(x=>x.origin===r.goal).length,1);
  assert.match(rows[0].body,/@lead[\s\S]*@work[\s\S]*@review/);
  assert.match(rows[1].body,/方案与验收条件/);assert.match(rows[2].body,/合成 7/);assert.match(rows[3].body,/核对 7/);
  assert.match(rows[4].body,/任务完成，已交付/);assert.equal(rows[4].handoff,true);
  assert.equal(rows.filter(x=>x.handoff).length,1);
  assert.equal(state.tasks[0].tag,'已交付');
  assert.ok(!state.events.some(e=>e.route==='没给出可用的结论'));
  for(const row of rows){
    assert.doesNotMatch(row.body,/function (?:compute|audit)|https:|内部指令|^@work/);
    assert.ok(!row.said&&!row.full&&!row.quotable&&!row.enabled);
  }
  const {ticketReport,handoff}=require('../src/pi/compute/view.cjs');
  const planNote=ticketReport(r,records[0]);
  assert.match(planNote.body,/按材料完成 work/);
  assert.doesNotMatch(planNote.body,/没有转交|没能读懂/);
  const work=ticketReport(r,records[2]);
  assert.match(work.body,/合成 7/);
  assert(work.technical.some(x=>x.body.includes('function compute')));
  assert.equal(ticketReport(r,{...records[2],group:'other'}),undefined);
  assert.equal(ticketReport(r,{...records[2],task:'other'}),undefined);
  assert.equal(handoff(r).fields.filter(x=>x.body.startsWith('https://')).length,r.links.length);
  assert.deepEqual(feed(),state);
});
test('one member never creates extra speakers and a lost receipt never supplies an attributed summary',async()=>{
  const {r,feed,active,records}=await transcript({review:null});
  const {groupFeed,ticketReport}=require('../src/pi/compute/view.cjs');
  const before=JSON.stringify(r);
  assert.deepEqual(feed().jobs.slice(1).reverse().filter(x=>!x.hiddenChat).map(x=>x.title),['triage','work','Desk']);
  for(const detail of [records.filter(x=>x.number!==2),...[
    {output:'错误回件'},{id:'different'},{number:8},{step:'different'},{group:'other'},{task:'other'}
  ].map(changes=>records.map(x=>x.number===2?{...x,...changes}:x))]){
    const row=feed(detail).jobs.find(x=>x.key==='2');
    assert.match(row.body,/未核实/);
    assert.doesNotMatch(row.body,/错误回件|合成 7/);
  }
  const altered=ticketReport(r,{...records[1],output:'错误回件'});
  assert.doesNotMatch(JSON.stringify(altered),/错误回件|合成 7/);
  const other=active();other.group='other';const original=JSON.stringify(other);
  groupFeed(r,other,records,records);
  assert.equal(JSON.stringify(other),original);assert.equal(JSON.stringify(r),before);
  const check=Object.values(r.checks)[0];
  check.summary='伪造摘录';
  assert.doesNotMatch(feed().jobs.find(j=>j.key==='2').body,/伪造摘录/);
  const q=await transcript({answerOnly:true});
  assert.equal(q.r.phase,'answered');
  assert.deepEqual(q.feed().jobs.slice(1).filter(x=>!x.hiddenChat).map(x=>x.body),['Desk\ncol']);
});
test('in-flight file work identifies the real worker, without showing code or links on an interrupted upload',async()=>{
  const {r,records,feed}=await transcript({review:null});
  const {handoff}=require('../src/pi/compute/view.cjs');
  for(const change of [v=>v.verified=false,v=>v.links[0].sha='changed',v=>v.links[0].id=v.links[1].id,
    v=>v.links.pop(),v=>v.summary='伪造摘录',v=>v.acceptance.source='wrong',v=>v.acceptance.version='wrong',v=>v.phase='decision']){
    const v=structuredClone(r);change(v);
    assert.doesNotMatch(handoff(v).body,/https:|已交付/);
  }
  r.phase='running';records.length=2;records[1].state='running';
  const state=feed(),w=state.jobs.find(x=>x.key==='2');
  assert.ok(w.thinking&&w.busy&&!w.hiddenChat&&!w.body&&!w.full&&!w.origin);
  assert.ok(state.members.find(m=>m.key==='work').doing);
  assert.ok(!state.jobs.some(j=>/已交付|function compute/.test(j.body)));
});

test('an unfinished repair never consumes the call required for final acceptance',async()=>{
  for(const [budget,kind,expected] of [[4,'format',['plan','work','review']],[5,'independent',['plan','work','review']],
      [5,'refused',['plan','work','review','accept']]]){
    const {g,line,io,writes}=sample();
    g.budget=budget;
    const r=create(g,'room',line),sent=[];
    io.invoke=(k,p,j)=>{
      sent.push(j.role);
      if(j.role==='work'&&j.attempt===1&&kind!=='refused')
        return {state:'returned',output:kind==='format'?'wrong format':program(9)};
      if(j.role==='accept'&&j.attempt===1)return {state:'returned',output:'{"action":"repair","reason":"缺少汇总"}'};
      return {state:'returned',output:answer(j)};
    };
    await runJob(g,r,io);
    assert.deepEqual(sent,expected,kind);
    assert.equal(r.phase,'stop');assert.match(r.reason,/预算/);
    assert.deepEqual(writes,[]);assert(!r.sealed);
  }
});
test('a fully budgeted repair recovers all existing receipts even at the limit',async()=>{
  const {g,line,io}=sample();g.budget=6;
  const r=create(g,'room',line);
  let prior,started=0;
  io.save=()=>{if(!prior&&r.jobs.length===6&&r.jobs.at(-1).state==='returned')prior=structuredClone(r)};
  io.invoke=(k,p,j)=>{
    started++;
    return {state:'returned',output:j.role==='work'&&j.attempt===1?program(9):answer(j)};
  };
  await runJob(g,r,io);
  assert.equal(r.phase,'delivered',r.reason);assert.equal(started,6);
  assert.equal(prior.phase,'running');assert.equal(prior.jobs.at(-1).role,'accept');
  await runJob(g,prior,io);
  assert.equal(prior.phase,'delivered',prior.reason);assert.equal(started,6);
  assert.deepEqual(prior.sealed,r.sealed);
});
test('stale handoff descriptions are rejected without treating business statuses as host steps',()=>{
  const {checkSummary}=require('../src/pi/compute/workflow.cjs');
  for(const text of ['待宿主分别归档后下载核对。','成果和验收报告尚待分别归档。','本单成果仍需上传到 Drive。',
    '交付文件尚未下载核对。','验收报告待上传。','未决事项：本单归档及下载核对尚未完成。',
    '尚待系统将成果归档。','宿主还没将验收报告上传。','成果文件正在归档中。','成果与验收报告已在 Drive 归档。'])
    assert.throws(()=>checkSummary(text),/业务结论包含宿主操作状态/,text);
  for(const text of ['三笔退款尚待人工审核，原始凭证仍需归档。','本期有 2 笔订单未结算。','合同要求财务在年底归档。',
    '归档区域的订单有 4 笔。','下载核对清单的销售额为 38 元。','本单原始资料尚未归档，按缺失计入异常。','原始报告尚未上传，按缺失计入异常。','待结算 24 笔，验收报告 2 份。'])
    checkSummary(text);
});

test('a tight replan can afford identical finished work but cannot discount a changed assignment',async()=>{
  for(const change of [false,true]){
    const {g,line,io,writes}=sample();g.budget=6;
    const r=create(g,'room',line),turns=[];
    io.invoke=(k,p,j)=>{
      turns.push(j.role);
      if(j.role==='review'&&j.attempt===1)return {state:'blocked',reason:'not_started'};
      if(j.role==='plan'&&j.attempt===2){
        const next=JSON.parse(plan({review:'lead'}));
        if(change)next.parts[0].ask+='，附分析。';
        return {state:'returned',output:JSON.stringify(next)};
      }
      return {state:'returned',output:answer(j)};
    };
    await runJob(g,r,io);
    if(!change){
      assert.equal(r.phase,'delivered',r.reason);
      assert.deepEqual(turns,['plan','work','review','plan','review','accept']);
      assert.equal(r.reused['p1-work0'],r.jobs[1].id);
    }else{
      assert.match(r.reason,/预算/);assert.deepEqual(writes,[]);
      assert.deepEqual(turns,['plan','work','review','plan']);
    }
  }
});
test('do not order a second plan that cannot fund any independent completion',async()=>{
  const {g,line,io,writes}=sample();g.budget=4;
  const r=create(g,'room',line),turns=[];
  io.invoke=(k,p,j)=>{turns.push(j.role);return {state:'returned',output:'{}'}};
  await runJob(g,r,io);
  assert.deepEqual(turns,['plan']);assert.equal(r.phase,'stop');
  assert.match(r.reason,/预算/);assert.deepEqual(writes,[]);
});

test('a progress question reads this file order, never the latest worker source or any other room',async()=>{
  const {g,line,io,sent}=sample();g.project+='-progress';
  const b={groups:[{id:'room'}],jobs:[],generation:1};
  let resume;
  io.drive.dirs=()=>new Promise(resolve=>{resume=resolve});
  const provider=io.invoke;
  io.invoke=async(k,p,j)=>{
    const v=await provider(k,p,j);
    const n=b.jobs.length+1;
    b.jobs.push({task:run().task,number:n,position:j.seat,step:j.step,group:'room'});
    return {...v,number:n};
  };
  const run=()=>tx(get=>get('desk:compute:'+g.project),true);
  const desk=attach({c:{board:()=>b}},()=>{},{g,verify:()=>true,io});
  await desk.intake('room',line,{route:'triage'});
  for(let i=0;i<100&&!resume;i++)await new Promise(f=>setTimeout(f,15));
  assert.ok(resume);const prior=run();
  try{
    assert.ok(desk.pending());assert.equal(desk.progress('elsewhere',{},b.jobs),undefined);
    assert.equal(desk.progress('room',{number:77},b.jobs),undefined);
    for(const q of [{},{number:2},{role:'work'},{number:1}]){
      const note=desk.progress('room',q,b.jobs);
      assert.match(note,/任务进行中/);assert.match(note,/归档/);assert.doesNotMatch(note,/function|已交付|https:/);
    }
    const pct=desk.progress('room',{percent:true},b.jobs);
    assert.match(pct,/阶段进度 71%/);
    assert.doesNotMatch(pct,/100%|已交付/);
    assert.deepEqual(run(),prior);assert.equal(sent.length,4);
  }finally{resume({})}
  for(let i=0;i<100&&desk.pending();i++)await new Promise(f=>setTimeout(f,15));
  assert.match(desk.progress('room',{},b.jobs),/已交付/);assert.equal(sent.length,4);
  const extended=[...b.jobs,{number:8,group:'room',position:'work',task:'different'}];
  assert.equal(desk.progress('room',{},extended),undefined);
  assert.match(desk.progress('room',{number:2},extended),/已交付/);
  desk.close();
});

test('a failed local client check before reservation is a confirmed non-send, not an unknown return',async t=>{
  const members=require('../src/pi/compute/members.cjs'),{routeKey}=require('../src/pi/control.cjs');
  const {g,r}=sample(),route={id:'review',target:'review',model:'offline',effort:'test'};
  const s={...pins().find(x=>x.name==='review'),stamp:routeKey(route)};
  let submits=0;
  r.rootId='original';
  const rt={config:{triage:true,routes:[route]},c:{memberRoute:()=>route,board:()=>({jobs:[],blockedTargets:[]}),
     positions:()=>[{name:'triage',route:'review',target:'review',state:'idle'},{...s,grant:undefined}]},
    clients:{bound:()=>true,verify(){throw Error('client changed')}},
    submit(){submits++;throw Error('never submit')}};
  Object.assign(route,{readOnlyVerified:true,authorized:true,online:true,billing:'subscription',noExtraCost:true,location:'local',tools:['text']});
  s.stamp=routeKey(route);
  t.mock.method(require('../src/pi/gather.cjs'),'roster',()=>[s]);
  const io=members.bridge(rt,g,r,()=>{},()=>true);
  const before=await io.invoke(s,'核对本单。',{step:'review',role:'review'});
  assert.equal(before.state,'blocked');assert.equal(before.reason,'not_started');assert.equal(before.gate,'client');
  assert.equal(submits,0);
  const interrupted=await io.invoke(s,'核对本单。',{step:'review',role:'review'},true);
  assert.equal(interrupted.state,'unknown');assert.equal(submits,0);
});
test('the next Desk sees a failed client and can reuse a verified Work return without re-hiring its busy author',async()=>{
  for(const mandatory of [false,true]){
    const {g,io,line}=sample();
    g.budget=mandatory?5:4;
    const r=create(g,'room',mandatory?line:'按口径交付每日图和 CSV。'),seen=[];
    let busy=false;
    io.pins=()=>pins().map(p=>p.name==='work'&&busy?{...p,free:false,why:'已忙'}:p);
    io.invoke=(pin,text,j)=>{
      seen.push([j.role,j.seat]);
      if(j.role==='review'&&j.attempt===1){
        busy=true;
        return {state:'blocked',reason:'not_started',gate:'client',detail:'客户端不可用'};
      }
      if(j.role==='plan'&&j.attempt===2){
        const offer=r.decisions[1].offer;
        assert.equal(offer.candidates.find(p=>p.seat==='review').free,false);
        assert.equal(offer.candidates.find(p=>p.seat==='work').free,false);
        assert.equal(offer.reusable.ticket,2);assert.match(text,/reuseWork/);
        const next=JSON.parse(plan({review:mandatory?'lead':null}));
        next.parts=next.parts.filter(x=>x.role!=='work');next.reuseWork=2;
        return {state:'returned',output:JSON.stringify(next),number:4};
      }
      return {state:'returned',output:answer(j),number:seen.length};
    };
    await runJob(g,r,io);
    assert.equal(r.phase,'delivered',r.reason+' '+r.jobs.map(j=>j.reason));
    assert.equal(r.jobs.filter(j=>j.role==='work').length,1);
    assert.equal(r.reused['p1-work0'],r.sealed.work);
    assert.equal(r.jobs.length,g.budget+1); // Includes one declined local preview.
    assert.equal(r.jobs.filter(j=>j.state==='returned').length,g.budget);
    assert.equal(r.decisions.at(-1).plan.reuseWork,2);
    assert.equal(!!r.checks['p1-0'].audit,mandatory);
    assert.equal(seen.filter(([k])=>k==='review').length,mandatory?2:1);
  }
});
test('reuse is limited to the current offered author ticket with unchanged outputs and required independent review',()=>{
  const P=require('../src/pi/compute/plan.cjs');
  const p=JSON.parse(plan()),[work]=p.parts;
  const offer={remaining:3,candidates:pins().slice(1).map(s=>({seat:s.name,tools:['text'],free:true,identity:s.session})),
    reusable:{ticket:17,work,outputs:p.outputs}};
  const old={...p,parts:[],reuseWork:17},goal='请生成图和表格。';
  assert.throws(()=>P.parse(JSON.stringify(old),offer,goal+'独立复核。'));
  for(const draft of [{...old,reuseWork:18},{...old,outputs:['other.csv','summary.txt']},{...old,parts:[work]}])
    assert.throws(()=>P.parse(JSON.stringify(draft),offer,goal));
  assert.throws(()=>P.parse(JSON.stringify(old),{...offer,reusable:undefined},goal));
  assert.equal(P.parse(JSON.stringify(old),offer,goal).reuseWork,17);
});

test('a declined local preview does not consume a model call and never increases the approved cap',async()=>{
  for(const [cap,receipt,success] of [[4,{},true],[3,{},false],[4,{number:2},false],[4,{remoteId:'existing'},false],
    [4,{tokens:{input:3}},false],[4,{gate:undefined},false],[4,{state:'unknown'},false]]){
    const {g,io,writes}=sample();g.budget=cap;
    const r=create(g,'room','处理表格，不必另行复核。交付数据。'),called=[];
    io.invoke=(k,p,j)=>{
      if(j.seat==='work')return {state:'blocked',reason:'not_started',gate:'client',...receipt};
      called.push(j.role);
      if(j.role==='plan')return {state:'returned',output:plan({work:j.attempt===1?'work':'lead',review:null}),number:called.length};
      return {state:'returned',output:answer(j),number:called.length};
    };
    await runJob(g,r,io);
    assert.equal(r.budget,cap);
    assert.ok(called.length<=cap);
    if(success){
      assert.equal(r.phase,'delivered',r.reason);
      assert.equal(r.decisions[1].offer.remaining,2);
      assert.deepEqual(called,['plan','plan','work','accept']);
      assert.equal(r.jobs.length,cap+1);
      assert.equal(new Set(r.jobs.map(j=>j.id)).size,r.jobs.length);
    }else{
      assert.deepEqual(called,['plan']);
      assert.equal(r.phase,receipt.state==='unknown'?'decision':'stop');
      assert.deepEqual(writes,[]);
    }
  }
});

test('members bridge maps only confirmed terminal tool-only failures to rejected',async()=>{
  const members=require('../src/pi/compute/members.cjs');
  const {routeKey}=require('../src/pi/control.cjs');
  const route='member:work',pin={name:'work',route,stamp:routeKey(route)};
  const g={routes:[route],expires:Date.now()+100000},prompt='完成本单。',started=Date.now()-10000;
  const base=()=>({id:'job-orig',number:1,group:'room',step:'work',task:'task',position:'work',
    material:hash(prompt),routeHash:pin.stamp,state:'failed',reason:'tool_request_unexecuted',
    diagnostic:'tool_markup',dispatched:started+100,started,finished:started+500,remoteId:'remote-1',
    stopRequested:false,output:'',nativeGrant:null});
  let job=base(),submits=0;
  const c={board:()=>({jobs:job?[job]:[]}),job:()=>job,memberRoute:()=>route,
    reconcileWorkers(){},submit(){submits++;}};
  const run={task:'task',room:'room',rootId:'root-1',grant:hash(JSON.stringify(g)),save(){}};
  const rt={...run,c,run};
  const io=members.bridge(rt,g,run,()=>{},()=>true);
  const call=()=>io.invoke(pin,prompt,{step:'work',role:'work'},true);
  const ok=await call();
  assert.equal(ok.state,'rejected');assert.equal(ok.reason,'tool_request_unexecuted');
  assert.equal(ok.number,1);assert.equal(ok.original,'job-orig');assert.equal(ok.remoteId,'remote-1');
  assert.equal(submits,0);
  for(const [key,val] of [['reason','other'],['diagnostic','other'],['stopRequested',true],
    ['output','text'],['nativeGrant','grant'],['remoteId',''],['finished',started-1],['id','']]){
    job={...base(),[key]:val};
    assert.equal((await call()).state,'unknown',key);assert.equal(submits,0);
  }
  job=null;
  const none=await call();
  assert.equal(none.state,'unknown');assert.equal(submits,0);
});
test('a confirmed rejected work replans and reuses the original review', async () => {
  const { g, line, io, writes } = sample();
  for (const budget of [6, 5]) {
    writes.length = 0;
    g.budget = budget;
    const r = create(g, 'room', line);
    const turns = [];
    const workSeats = [];
    let rejected = false;
    let plans = 0;
    io.invoke = (k, p, j) => {
      turns.push(j.role);
      if (j.role === 'work') workSeats.push(j.seat);
      if (j.role === 'work' && j.seat === 'work' && !rejected) {
        rejected = true;
        return {
          state: 'rejected',
          reason: 'tool_request_unexecuted',
          number: 9001,
          original: 'original-1',
          remoteId: 'remote-1',
          tokens: { input: 11, output: 7 },
        };
      }
      if (j.role === 'plan') {
        plans++;
        if (plans === 2) {
          return { state: 'returned', output: plan({ work: 'lead' }), tokens: { input: 5, output: 4 } };
        }
      }
      return { state: 'returned', output: answer(j), tokens: { input: 5, output: 4 } };
    };
    await runJob(g, r, io);
    const oldWork = r.jobs.find(j => j.role === 'work' && j.seat === 'work') || r.jobs.find(j => j.state === 'rejected');
    assert.ok(oldWork, 'original rejected work job');
    assert.equal(oldWork.state, 'rejected');
    assert.deepEqual(oldWork.tokens, { input: 11, output: 7 });
    if (budget === 6) {
      assert.equal(r.phase, 'delivered', r.reason);
      assert.deepEqual(turns, ['plan', 'work', 'review', 'plan', 'work', 'accept']);
      assert.deepEqual(workSeats, ['work', 'lead']);
      assert.equal(workSeats.filter(s => s === 'work').length, 1);
      const review = r.jobs.find(j => j.role === 'review') || r.jobs.find(j => j.id === 'p1-review0');
      assert.ok(review, 'original review job');
      assert.equal(r.reused['p1-review0'], review.id);
      const usage = JSON.stringify(r.usage);
      assert.ok(usage.includes('模型调用 6 次'), usage);
      assert.ok(usage.includes('输入 36，输出 27 tokens'), usage);
      const candidate = r.decisions[1].offer.candidates.find(c => c.seat === 'work');
      assert.ok(candidate, 'old work candidate');
      assert.equal(candidate.free, false);
      assert.match(candidate.restriction, /仅收工具请求未执行/);
      const outs = Array.isArray(g.outputs) ? g.outputs : Object.values(g.outputs || {});
      assert.ok(outs.length > 0, 'expected outputs');
      for (const o of outs) {
        const f = typeof o === 'string' ? o : (o.file || o.path || o.name || o.filename || o.id);
        assert.ok(writes.includes(f), `missing write for ${f}`);
      }
    } else {
      assert.equal(r.phase, 'stop');
      assert.match(r.reason, /剩余预算不足以重排/);
      assert.deepEqual(turns, ['plan', 'work', 'review']);
      assert.deepEqual(writes, []);
    }
  }
});

test('复核程序可识别数量归属对调', async () => {
  const weak = (function audit(files, actual) {
    const ok = !!files['in.csv'] && !!actual['out.csv'] && !!actual['summary.txt'];
    return { pass: ok, reason: '检查' };
  }).toString();
  const input = { 'in.csv': 'A,B\n1,2' };
  const actual = { 'out.csv': 'A,3\nB,5', 'summary.txt': 'A 3个\nB 5个' };
  const old = await E.audit(weak, input, actual);
  assert.equal(old.pass, true);
  assert.equal(Object.prototype.hasOwnProperty.call(old, 'pairControl'), false);
  await assert.rejects(E.audit(weak, input, { ...actual }, true), /数量归属/);
});
test('真复核识别对调且不误触不改原对象', async () => {
  const strong = (function audit(files, actual) {
    const input = files['in.csv'] || '';
    const out = actual['out.csv'] || '';
    const summary = actual['summary.txt'] || '';
    if (!input || !out || !summary) return { pass: false, reason: '检查' };
    const map = {};
    for (const line of out.split('\n')) {
      const p = line.split(',');
      if (p.length !== 2 || !/^[A-Z]+$/.test(p[0]) || Object.prototype.hasOwnProperty.call(map, p[0])) return { pass: false, reason: '检查' };
      const n = Number(p[1]);
      if (!Number.isInteger(n)) return { pass: false, reason: '检查' };
      map[p[0]] = n;
    }
    const seen = {};
    for (const line of summary.split('\n')) {
      const p = line.split(' ');
      if (p.length !== 2) return { pass: false, reason: '检查' };
      const n = Number(p[1].slice(0, -1));
      if (!Object.prototype.hasOwnProperty.call(map, p[0]) || map[p[0]] !== n) return { pass: false, reason: '检查' };
      seen[p[0]] = 1;
    }
    return { pass: Object.keys(map).length > 0 && Object.keys(seen).length === Object.keys(map).length, reason: '检查' };
  }).toString();
  const input = { 'in.csv': 'A,B\n1,2' };
  const actual = { 'out.csv': 'A,3\nB,5', 'summary.txt': 'A 3个\nB 5个' };
  const snapshot = JSON.parse(JSON.stringify(actual));
  const result = await E.audit(strong, input, actual, true);
  assert.equal(result.pass, true);
  assert.equal(result.pairControl, true);
  assert.deepEqual(actual, snapshot);
  const mixed = { 'out.csv': 'A,3\nB,5', 'summary.txt': 'A 3个\nB 5笔' };
  const none = await E.audit(strong, input, mixed, true);
  assert.equal(none.pass, true);
  assert.equal(none.pairControl, 'UNKNOWN');
});
test('分类对应与旧版行为', () => {
  const text = 'ALPHA 5\nBETA 3';
  const value = { metrics: { ALPHA: 3, BETA: 5 }, files: { 'summary.txt': text }, summary: text };
  assert.doesNotThrow(() => E.checkFigures(value));
  assert.throws(() => E.checkFigures(value, true), /分类对应/);
});

test('弱校验复核与预算不足不派', async () => {
  const workflow = async budget => {
    const { g, io, line, writes } = sample();
    g.budget = budget;
    const r = create(g, 'room', line);
    const roles = [];
    io.invoke = async (pin, text, j) => {
      roles.push(j.role);
      let output;
      if (j.role === 'work') {
        output = program().replace('合成 7 异常0', '合成 7笔，异常 0笔');
      } else if (j.role === 'review' && roles.filter(x => x === 'review').length === 1) {
        output = verify();
      } else if (j.role === 'review') {
        output = verify().replace('!!output["summary.txt"]', 'output["summary.txt"]?.includes("合成 7笔，异常 0笔")');
      } else {
        output = answer(j);
      }
      return { state: 'returned', output };
    };
    await runJob(g, r, io);
    return { r, roles, writes };
  };

  const ok = await workflow(5);
  assert.deepStrictEqual(ok.roles, ['plan', 'work', 'review', 'review', 'accept']);
  assert.strictEqual(ok.r.phase, 'delivered');
  assert.ok(Object.values(ok.r.checks).some(x => x.audit?.pairControl === true));

  const stopped = await workflow(4);
  assert.deepStrictEqual(stopped.roles, ['plan', 'work', 'review']);
  assert.strictEqual(stopped.r.phase, 'stop');
  assert.match(stopped.r.reason, /预算/);
  assert.deepStrictEqual(stopped.writes, []);
});

test('复跑弱校验触发配对复核与预算不足不派', async () => {
  const workflow = async budget => {
    const { g, io, line, writes } = sample();
    g.budget = budget;
    const r = create(g, 'room', line);
    const roles = [];
    const prompts = [];
    io.invoke = async (pin, text, j) => {
      roles.push(j.role);
      if (j.role === 'review') prompts.push(text);
      let output;
      if (j.role === 'work') {
        output = program().replace('合成 7 异常0', '合成 7笔，异常 0笔');
      } else if (j.role === 'review' && roles.filter(x => x === 'review').length === 1) {
        output = verify();
      } else if (j.role === 'review') {
        output = verify().replace('!!output["summary.txt"]', 'output["summary.txt"]?.includes("合成 7笔，异常 0笔")');
      } else {
        output = j.role === 'plan' ? plan({method:'rerun'}) : answer(j);
      }
      return { state: 'returned', output };
    };
    await runJob(g, r, io);
    return { r, roles, writes, prompts };
  };

  const ok = await workflow(5);
  assert.deepStrictEqual(ok.roles, ['plan', 'work', 'review', 'review', 'accept']);
  assert.strictEqual(ok.r.phase, 'delivered');
  assert.ok(Object.values(ok.r.checks).some(x => x.audit?.pairControl === true));
  assert.ok(ok.prompts[0].includes('用实际输入与成品核对同单位数量和所属项目'));
  assert.ok(ok.prompts[0].includes('对调时须返回 pass:false'));

  const stopped = await workflow(4);
  assert.deepStrictEqual(stopped.roles, ['plan', 'work', 'review']);
  assert.strictEqual(stopped.r.phase, 'stop');
  assert.match(stopped.r.reason, /预算/);
  assert.deepStrictEqual(stopped.writes, []);
});

test('旧单复跑保持旧校验且无新提示', async () => {
  const { g, io, line, writes } = sample();
  const r = create(g, 'room', line);
  r.pairProof = 1;
  const roles = [];
  const prompts = [];
  io.invoke = async (pin, text, j) => {
    roles.push(j.role);
    if (j.role === 'review') prompts.push(text);
    let output;
    if (j.role === 'work') {
      output = program().replace('合成 7 异常0', '合成 7笔，异常 0笔');
    } else if (j.role === 'review') {
      output = verify();
    } else {
      output = j.role === 'plan' ? plan({method:'rerun'}) : answer(j);
    }
    return { state: 'returned', output };
  };
  await runJob(g, r, io);
  assert.deepStrictEqual(roles, ['plan', 'work', 'review', 'accept']);
  assert.strictEqual(r.phase, 'delivered');
  assert.ok(!Object.values(r.checks).some(x => x.audit?.pairControl === true));
  assert.strictEqual(prompts.length, 1);
  assert.ok(!prompts[0].includes('用实际输入与成品核对同单位数量和所属项目'));
});
