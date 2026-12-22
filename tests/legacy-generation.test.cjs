'use strict';
// This build has no paid generation. Records left by a build that had it must
// stay inspectable and revocable, and must never be adopted, retried or freed.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-legacy-'));
process.env.SUMMON_LOCAL_CONFIG=path.join(__dirname,'empty.json');
const base=path.resolve(process.env.CANDIDATE||path.join(__dirname,'..'));
const src=name=>require(path.join(base,'src',name+'.cjs'));
const db=src('room'),bg=src('background'),gen=src('generation'),work=src('work');
const {tx,hash}=src('store');
// A build that ships its own generation module sets SUMMON_TOOL_BUILD=1 and tests it itself.
const toolBuild=process.env.SUMMON_TOOL_BUILD==='1';
const paid=toolBuild&&'this build ships its own generation module';
const auth={local_reason:'offline_only',no_extra_cost_confirmed:true,authorized:true},neon='gemini-4-neon-medium';
// Legacy records are opaque here: only their shape as this build reads it matters.
const plan={opaque:'legacy-plan'};
const slot=id=>'legacy-slot:'+id,approval=id=>'legacy-approval:'+id;
const open=async()=>({...await bg.run('open',auth),...auth});
const get=k=>tx(g=>g(k),true);

// Write the records an earlier build left after approve + send (+ handoff).
function legacy(s,id,stage){
  const operation_id=randomUUID(),ticket=randomUUID(),at=new Date().toISOString();
  tx((get,put)=>{
    const key='background:'+s.room,r=get(key);
    const op={room:s.room,revision:s.revision,binding:r.binding,id,effort:'medium',plan,
      digest:hash(id),grant:approval(id),state:'ready',operation_id,approved:at,expires:Date.now()+600000};
    put(op.grant,operation_id);
    const job={ticket,ops:['legacy_tool'],planHash:hash(id),work:r.binding,generation:operation_id,state:'queued',
      expires:Date.now()+900000,request:{aliases:[],context:[],room:s.room,revision:s.revision,id,target:'agy',
        model:neon,effort:'medium',prompt:'call approved tool once',mode:'raw',authorized:true,disposable:true}};
    r.events.push({at,type:'grant',id,target:'agy',model:neon,effort:'medium',aliases:[],feedback:[],
      ops:['legacy_tool'],work:r.binding,signature:hash('sig-'+id)});
    work.begin(get,put,r.binding,id);
    if(stage!=='approved'){
      job.state='running';
      delete job.request.prompt;delete job.request.context;
      r.events.push({at,id,type:'claimed'});
      put(slot(id),operation_id);
      delete op.plan;
      Object.assign(op,{state:'unconfirmed',issued:at});
      if(stage==='completed')Object.assign(op,{state:'completed',task_id:'legacy-task',count:1,updated:at});
    }
    put('generation:'+s.room,op);
    put('job:'+id,job);
    put(key,r);
  });
  return {token:{room:s.room,revision:s.revision,id,ticket},operation_id};
}

test('no approval, forged generation turn or provider call is accepted; ordinary Neon still works',{skip:paid},async()=>{
  const s=await open();
  for(const action of ['preview','approve'])
    await assert.rejects(bg.run(action,{...s,id:'paid',model:neon,effort:'medium',plan}),/unavailable in this build/);
  await assert.rejects(bg.run('send',{...s,id:'forged',target:'agy',model:neon,effort:'medium',mode:'raw',
    prompt:'call approved tool once',generation:randomUUID()}),/unavailable in this build/);
  assert.throws(()=>gen.consume({...s,id:'forged',ticket:randomUUID()}),/unavailable in this build/);
  assert.throws(()=>db.grant({...s,id:'tools',target:'agy',model:neon,effort:'medium',mode:'raw',prompt:'x',ops:['legacy_tool']},true));
  assert.equal(get('generation:'+s.room),null);
  const ordinary=db.grant({...s,id:'neon-ok',target:'agy',model:neon,effort:'medium',mode:'creative',prompt:'review'},true);
  assert.ok(ordinary.ticket);
  const claimed=db.claim(ordinary,true);
  assert.deepEqual(claimed.ops,[]);
  db.finish(ordinary,{state:'returned',output:'fine'},true);
  await bg.run('close',{...s,adopted:['neon-ok'],conclusion:'ok'});
});

test('this build ships no tool bridge or room tools',{skip:paid},()=>{
  assert.equal(gen.bridge,null);
  assert.deepEqual(gen.tools,[]);
  assert.equal(gen.toolsAllowed({target:'agy',model:neon}),false);
  assert.ok(!fs.existsSync(path.join(base,'src','bridge.cjs')),'no tool bridge');
});

test('an approved but unsent legacy turn cannot start and its approval can be revoked',{skip:paid},async()=>{
  const s=await open(),{token,operation_id}=legacy(s,'old-approval','approved');
  assert.equal((await bg.run('status',s)).generation.state,'ready');
  assert.throws(()=>db.claim(token,true),/unavailable in this build/);
  assert.equal(get('job:'+token.id).state,'queued');
  assert.throws(()=>gen.consume(token));
  await assert.rejects(bg.run('revoke',{...s,operation_id:randomUUID()}),/wrong operation/);
  await assert.rejects(bg.run('revoke',{room:s.room,revision:s.revision,operation_id}));
  const revoked=await bg.run('revoke',{...s,operation_id});
  assert.equal(revoked.state,'revoked');assert.ok(revoked.revoked_at);
  assert.equal((await bg.run('revoke',{...s,operation_id})).revoked_at,revoked.revoked_at);
  assert.equal((await bg.run('stop',{...s,id:token.id})).state,'stale');
  await assert.rejects(bg.run('close',{...s,adopted:[token.id],conclusion:'x'}),/invalid turn/);
  await bg.run('close',{...s,conclusion:'nothing adopted'});
  const trace=await bg.run('trace',s);
  assert.equal(trace.generation.state,'revoked');
  assert.ok(get(approval('old-approval')),'a spent approval id stays spent');
  assert.equal(get('job:'+token.id),null);
});

test('a handed-off legacy request stays unconfirmed, keeps its slot and is never adopted',{skip:paid},async()=>{
  const s=await open(),{token,operation_id}=legacy(s,'old-handoff','unconfirmed');
  assert.throws(()=>gen.consume(token),/unavailable in this build/);
  const looked=await bg.run('refresh',{...s,operation_id,reconcile:true,verify_task_id:'linked'});
  assert.equal(looked.refresh,'unavailable');
  assert.equal(looked.state,'unconfirmed');assert.equal(looked.task_id,undefined);
  assert.equal(get('generation:'+s.room).task_id,undefined);
  await assert.rejects(bg.run('refresh',{...s,operation_id:randomUUID()}),/wrong operation/);
  // The original worker may still report back; its reply is not evidence.
  db.finish(token,{state:'returned',output:'model claims success'},true);
  await assert.rejects(bg.run('close',{...s,adopted:[token.id],conclusion:'x'}),/not verified/);
  assert.throws(()=>db.grant({...s,id:'cite',target:'agy',model:neon,effort:'medium',mode:'raw',
    prompt:'x',feedback:[token.id]},true),/not verified/);
  const late=await bg.run('revoke',{...s,operation_id});
  assert.ok(late.revoked_at);assert.equal(late.state,'unconfirmed');
  await bg.run('close',{...s,conclusion:'left unconfirmed'});
  assert.equal(get(slot('old-handoff')),operation_id,'the pending slot is not released');
  const trace=await bg.run('trace',s);
  assert.equal(trace.generation.state,'unconfirmed');
  assert.equal(trace.generation.operation_id,operation_id);
});

test('a legacy request already confirmed complete keeps its verified status',async()=>{
  const s=await open(),{token}=legacy(s,'old-complete','completed');
  db.finish(token,{state:'returned',output:'done'},true);
  await bg.run('close',{...s,adopted:[token.id],conclusion:'confirmed earlier'});
  assert.equal((await bg.run('trace',s)).generation.state,'completed');
});

test.after(()=>{
  fs.rmSync(path.join(root,'room.sqlite'),{force:true});
  fs.rmdirSync(root);
});
