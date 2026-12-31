'use strict';
// The provider is an approved fixture. Exercise the real private pipe,
// detached worker, permission check and adapter instead of faking submit.
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {fixture,until}=require('./fixtures/pi-clients.cjs');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-draft-workers-'));
delete process.env.SUMMON_PI_PIN_FILE;
const {runtime}=require('../src/pi/runtime.cjs');
const {setup,desktop}=require('./fixtures/pi-rework.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
const goal='请安排核对说明';
function start(t,parts,opening=[]){
  const f=fixture();t.after(f.cleanup);
  f.env.SUMMON_ROOM_HOME=home;Object.assign(process.env,f.env);
  const b={...f.b,variants:[f.b.variants[0],{id:'extra',model:'stone-v2',effort:'high',tier:1}]};
  // Record only the synthetic prompts, outside the project being read.
  f.write(b.script,fs.readFileSync(b.script,'utf8').replace('const {version,id,profile,model,effort}=q;',
    "fs.appendFileSync(path.join(process.env.HOME,'inputs'), JSON.stringify(q)+'\\n');const {version,id,profile,model,effort}=q;"));
  f.approve([b]);
  const r=setup(f.project,{answers:[...opening,{action:'gather',parts},{action:'chat',reply:'按证据汇总。'}],work:'fixture'}),{config,c}=r;
  config.projectRoot=f.home('project');
  config.clientsEnabled=true;
  const catalog=require('../src/pi/clients.cjs').snapshot(f.project);
  c.installClients(catalog.routes,catalog.revision);
  c.positions('work',b.id+'.entry');
  const rt=runtime(config),desk=r.submit;
  r.clients=rt.clients;r.submit=(q,prior)=>q.position==='work'?rt.submit(q,prior):desk(q,prior);
  const w=desktop(r);t.after(()=>w.win.close());
  const card=()=>w.last('state')?.jobs.find(j=>j.draft)?.draft;
  const visible=()=>JSON.stringify([w.last('note'),card()]).slice(0,450);
  const read=()=>fs.readFileSync(path.join(b.home,'inputs'),'utf8').trim().split('\n').map(JSON.parse);
  async function propose(line=goal){
    await w.act('access',{id:'full'});await w.act('send',{line,teamCards:true});
    w.win.refresh(true);
  }
  async function accept(){
    assert(card(),visible());
    await w.act('team',{id:card().id,op:'accept'});
    const j=await until(()=>{w.win.refresh(true);return c.board().jobs.find(j=>j.position==='work'&&
      !['reserved','running','waiting'].includes(j.state))});
    const job=c.job(j.number);
    assert.equal(job.state,'returned',JSON.stringify([job.state,job.reason,job.dispatched,visible()]));
    assert.equal(f.calls(b).length,1);
    return job;
  }
  return {c,f,w,b,r,propose,card,read,accept,visible};
}
test('new card preset reaches the detached worker without replacing the default variant',async t=>{
  const h=start(t,[{seat:'work',ask:'起草说明'}]);
  await h.propose();const d=h.card();assert(d,h.visible());
  const fields={teamId:d.id,id:'work',request:'team'};
  await h.w.act('models',{...fields,op:'open'});
  const catalog=await until(()=>h.w.last('models')?.token&&h.w.last('models'));
  await h.w.act('models',{...fields,op:'apply',token:catalog.token,model:'stone-v2',effort:'high'});
  await until(()=>h.w.last('models')?.done);
  assert.equal(h.card().seats[0].model,'stone-v2');
  const job=await h.accept(),[q]=h.read();
  assert.equal(q.model,'stone-v2');assert.equal(q.effort,'high');assert.equal(job.provider.model,q.model);
  assert.equal(h.c.memberRoute('work').model,'stone');
  t.diagnostic(JSON.stringify({saved:'stone',actual:[q.model,q.effort],provider:job.provider}));
});
test('selected file and approved root survive the private worker pipe, including the last UTF-8 marker',async t=>{
  const h=start(t,[{seat:'work',ask:'检查源码'}]);
  fs.writeFileSync(path.join(h.r.config.projectRoot,'test.js'),'// HEAD-源码\nconst x = 1;\n// 尾部-END');
  await h.w.act('workspace',{op:'files'});
  const file=h.w.last('workspace').items.find(x=>x.title==='test.js');
  await h.w.act('workspace',{op:file.route});
  await h.propose('需要协作审查源码');
  const a=h.w.last('question');assert(a?.message.includes('test.js'),h.visible());
  await h.w.act('answer',{id:a.id,yes:true});h.w.win.refresh(true);
  await h.accept();
  const [q]=h.read();assert.match(q.prompt,/HEAD-源码.*尾部-END/s);assert(!h.r.sent[0].prompt.includes('HEAD-源码'));
  t.diagnostic(JSON.stringify({only:'test.js',first:true,last:true,fixtures:h.read().length}));
});

for(const decline of [false,true])test('chat → edit → '+(decline?'reject and replay':'accept → queue → real file delivery → blind check → summary'),async t=>{
  const parts=[{seat:'work',ask:'调查源码'},{seat:'lead',ask:'独立复核',blind:true,after:['work']}];
  const h=start(t,parts,[{action:'chat',reply:'可以先确定调查范围。'}]);
  const {w,c,r,f,b}=h;
  const text='// HEAD-素材\nconst value = 37;\n// END-中文';
  fs.writeFileSync(path.join(r.config.projectRoot,'example.js'),text);
  await w.act('access',{id:'full'});
  await w.act('send',{line:'讨论如何检查项目源码，不要派单',teamCards:true});
  if(!r.sent.length)await w.act('send',{line:'研究如何让 Kimi 检查材料',teamCards:true});
  assert.deepEqual(r.sent.map(x=>x.position),['triage']);assert(!h.card());
  await w.act('workspace',{op:'files'});
  const file=w.last('workspace').items.find(x=>x.title==='example.js');
  await w.act('workspace',{op:file.route});
  await w.act('send',{line:'需要小组协作审查源码',teamCards:true});
  const consent=w.last('question');
  assert(consent?.message.includes('example.js'),h.visible());
  await w.act('answer',{id:consent.id,yes:true});w.win.refresh(true);
  const old=h.card();assert(old,h.visible());assert(!old.seats[0].adjustable);
  assert(!old.available.includes('review'));
  await w.act('send',{line:'把 Work 的任务改成核对 value 的声明位置',teamCards:true});w.win.refresh(true);
  const next=h.card();assert(next.id!==old.id&&!next.blocked,h.visible());
  assert.match(next.seats[0].ask,/value/);assert.deepEqual(f.calls(b),[]);
  await w.act('team',{id:old.id,op:'accept'});
  if(decline){
    await w.act('team',{id:next.id,op:'reject'});await w.act('team',{id:next.id,op:'accept'});
    w.win.refresh(true);assert(!h.card());assert.deepEqual(f.calls(b),[]);
    assert.deepEqual(r.sent.map(x=>x.position),['triage','triage']);
    return t.diagnostic('declined · Desk 2 · workers 0 · replay 0');
  }
  const A=require('../src/pi/approval.cjs');
  const p=A.prepare(r,{position:'work',prompt:'unrelated',phase:'execute',background:true},undefined,
    {...A.scope('default',c.board().generation),seatOnly:true});
  const busy=c.reserve({...p.q,viaPi:true});assert(c.claim(busy.id)&&c.permit(busy.id));
  await w.act('team',{id:next.id,op:'accept'});
  const frame=()=>{w.win.refresh(true);return JSON.stringify(w.last('state').jobs)};
  await until(()=>/排队等待/.test(frame()));
  assert.deepEqual(f.calls(b),[]);assert.equal(r.sent.length,2);
  c.receive(busy.id,{state:'returned',output:'ok',source:'offline'});frame();
  assert.deepEqual(f.calls(b),[]);c.closePosition(busy.id);
  await until(()=>{frame();return r.sent.some(j=>j.step==='summary')});
  const [q]=h.read();
  assert.equal(f.calls(b).length,1);assert.equal(h.read().length,1);
  assert(q.prompt.includes(JSON.stringify(text)));assert.match(q.prompt,/核对 value 的声明位置/);
  assert.deepEqual(r.sent.map(x=>x.position),['triage','triage','lead','triage']);
  const [,,review,summary]=r.sent;
  assert(review.prompt.includes(JSON.stringify(text)));assert.doesNotMatch(review.prompt,/json green stone|其他成员的回复/);
  assert.match(summary.prompt,/已提供材料/);assert.match(frame(),/已提供材料/);
  assert.match(frame(),/核对 value 的声明位置/);
  t.diagnostic(JSON.stringify({edit:true,waitedFor:busy.number,delivered:f.calls(b).length,file:'example.js',
    visibleBytes:Buffer.byteLength(text),blind:true,summary:summary.number}));
});