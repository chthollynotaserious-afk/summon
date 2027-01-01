'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'dispatch-q-'));
const {setup,desktop}=require('./fixtures/pi-rework.cjs');
const A=require('../src/pi/approval.cjs'),G=require('../src/pi/group.cjs'),panel=require('../src/pi/gather.cjs');
let seq=0;
function make(answers=[]){
  const r=setup('dispatchq'+(++seq),{answers,work:'ok'}),{c}=r;
  const id='fixture'+seq;
  const identity=require('../src/store.cjs').hash(id);
  const client={target:id,id:id+'.entry',model:'stone',effort:'low',online:true,authorized:true,noExtraCost:true,pinnedOnly:true,
    readOnlyVerified:true,pool:'cli-'+identity.slice(0,24),location:'cli',tools:['text'],billing:'subscription',
    cli:{id,profile:'blue',label:'Orbit',roles:['work','lead','review'],tier:1,seal:identity,identity,protocol:'json-v1'}};
  r.config.clientsEnabled=true;
  c.installClients([client],'test-'+seq);
  c.positions('lead',client.id);c.positions('work',client.id);c.positions('review','B');
  function occupy(state='running'){
    const p=A.prepare(r,{position:'lead',prompt:'existing',phase:'execute'},undefined,{...A.scope('default',c.board().generation),seatOnly:true});
    const j=c.reserve({...p.q,viaPi:true});
    assert(c.claim(j.id)&&c.permit(j.id));
    function receive(status){return c.receive(j.id,{state:status,output:'ready',source:'offline'})}
    if(state!=='running')receive(state);
    return {j,receive,close(){if(c.job(j.id).state==='running')receive('returned');c.closePosition(j.id)}};
  }
  return {r,c,occupy,client,member:name=>c.positions().find(x=>x.name===name),seat:name=>panel.roster(r).find(x=>x.name===name)};
}
const part={seat:'work',ask:'清点材料'};
const plan={action:'gather',parts:[part,{seat:'review',ask:'检查条件'}]};
const done={action:'chat',reply:'汇总完毕'};
const tick=()=>new Promise(f=>setImmediate(f));
async function wait(w,pred,why){
  for(let i=0;i<22;i++){w.win.refresh(true);await tick();if(pred())return}
  assert.fail(why+' '+JSON.stringify(w.last('note')||w.last('state')?.jobs?.[0]||'no note').slice(0,260));
}
const sent=(h,seat)=>h.r.sent.filter(j=>j.position===seat);
const view=(w)=>JSON.stringify(w.last('state').jobs);
function open(t,h){const w=desktop(h.r);t.after(()=>w.win.close());return w}
test('the same client is unavailable on both seats through receipt and explicit settlement',async t=>{
  const h=make(),w=open(t,h),hold=h.occupy();
  for(const state of ['running','returned']){
    if(state==='returned')hold.receive(state);
    w.win.refresh(true);
    const p=h.member('work'),seat=h.seat('work');
    assert.equal(p.state,'busy');assert.equal(p.number,hold.j.number);
    assert.equal(p.busyState,state);
    assert.equal(seat.free,false);assert.equal(seat.waitable,true);
    assert.match(seat.why,state==='running'?/正在做|运行中/:/未结单|等用户看过/);
    const row=w.last('state').members.find(x=>x.key==='work');
    assert(row.busy&&!row.mentionable);assert.match(row.tag+row.doing,/#1/);
    assert(h.seat('review').free);
    assert.throws(()=>h.c.reserve({position:'work',prompt:'sibling',background:true,queuePreview:true}),/busy/);
  }
  hold.close();assert.equal(h.member('work').state,'idle');
});
test('Gather keeps the named recipient, schedules an independent item, survives reload and releases once',async t=>{
  const h=make([plan,done]),hold=h.occupy(),w=open(t,h);
  const response=await w.send('请召集大家形成一份结论');
  assert.deepEqual(response.approvals.at(-1)?.brief?.seats.map(x=>x.seat),['work','review']);
  await wait(w,()=>sent(h,'review').length===1,'independent seat did not run');
  assert.equal(sent(h,'work').length,0);
  await wait(w,()=>view(w).includes('#1')&&view(w).includes('待办'),'missing wait state');
  w.win.close();hold.receive('returned');
  const next=open(t,h);
  for(let i=0;i<3;i++){next.win.refresh(true);await tick()}
  assert.equal(sent(h,'work').length,0);
  hold.close();
  await wait(next,()=>sent(h,'work').length===1,'queue lost');
  await wait(next,()=>sent(h,'triage').length===2,'missing summary');
  assert.equal(sent(h,'work').length,1);assert.match(sent(h,'work')[0].prompt,/清点材料/);
});
test('a race at the last Gather reservation keeps a single item with no duplicate call',async t=>{
  const h=make([{action:'gather',parts:[part]}]),submit=h.r.submit;
  let hold;
  h.r.submit=q=>{
    if(q.position==='work'&&!hold)hold=h.occupy();
    return submit(q);
  };
  const w=open(t,h);
  await w.send('找人帮忙盘点');
  await wait(w,()=>!!hold,'injection point not reached');
  assert.equal(sent(h,'work').length,0);
  hold.close();
  await wait(w,()=>sent(h,'work').length===1,'single task was dropped');
  for(let i=0;i<5;i++){w.win.refresh(true);await tick()}
  assert.equal(sent(h,'work').length,1);assert.equal(sent(h,'triage').length,1);
});
for(const change of ['STOP','withdraw','unknown','exhausted quota','changed model'])test('waiting Gather respects '+change,async t=>{
  const h=make([{action:'gather',parts:[part],more:true},done]),hold=h.occupy(),w=open(t,h);
  await w.send('找人帮忙盘点');
  await wait(w,()=>view(w).includes('待办'),'expected a retained queue');
  if(change==='STOP')await w.send('STOP');
  if(change==='withdraw')h.client.authorized=false;
  if(change==='changed model')h.client.model='other';
  if(change==='exhausted quota')h.client.quota={source:'stub',limit:8,remaining:0,observedAt:Date.now(),resetAt:Date.now()+60000};
  if(change==='unknown')hold.receive('unknown');else hold.close();
  for(let i=0;i<7;i++){w.win.refresh(true);await tick()}
  assert.equal(sent(h,'work').length,0);
  if(change==='unknown')assert.match(view(w),/核对|没收到|未知/);
});
test('a reviewer cannot share the client with the author, even before Desk runs',async t=>{
  const h=make();h.c.positions('review',h.client.id);
  const w=open(t,h);
  await w.send('/group start Work 做正文，Review 独立盲审');
  assert.equal(h.r.sent.length,0);assert.match(JSON.stringify(w.last('note')),/盲审|会话冲突/);
});
for(const race of [false,true])test('Group continues independent work and waits for the busy item before its dependent task, race='+race,async t=>{
  const h=make(),{r,c}=h;
  c.positions('lead.other','C');
  let hold=race?undefined:h.occupy();const seen=[];
  const all=()=>G.list(JSON.stringify([r.config.project,false]));
  r.submit=q=>{
    if(!hold&&q.position==='work')hold=h.occupy();
    const j=c.reserve({...q,viaPi:true});
    assert(c.claim(j.id)&&c.permit(j.id));
    const d=JSON.parse(q.prompt.slice(q.prompt.lastIndexOf('{"goal":')));
    seen.push(d.task||q.teamLease.phase);
    const a=q.teamLease.phase==='plan'?{summary:'分工',items:[]}:d.task?{status:'done',text:'交付 '+d.task}:
      {digest:d.digest,pass:true,note:'独立核对',coverage:d.items.map(x=>x.id)};
    return c.receive(j.id,{state:'returned',output:JSON.stringify(a),source:'offline'});
  };
  c.positions('review.b','A');
  const w=open(t,h);
  await w.send('/group start Work 做接口，然后 lead.other 做文档，Review 做独立说明，review.b 盲审');
  await wait(w,()=>seen.length>=2,'no independent item '+all()[0]?.reason);
  const g=all()[0],ids=Object.fromEntries(g.items.map(x=>[x.seat,x.id]));
  assert.deepEqual(seen,['plan',ids.review]);
  hold.close();
  await wait(w,()=>all()[0]?.result,'group failed to resume');
  assert.deepEqual(seen,['plan',ids.review,ids.work,ids['lead.other'],'review','accept']);
});

