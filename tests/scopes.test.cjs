'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
// Windows runners may expose an 8.3 alias. Use a canonical temp root for the fixture and its drafts.
if(process.platform==='win32')process.env.TEMP=process.env.TMP=fs.realpathSync.native(os.tmpdir());
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-08-'));
const base=path.resolve(process.env.CANDIDATE||path.join(__dirname,'..'));
const src=name=>require(path.join(base,'src',name+'.cjs'));
const db=src('room'),bg=src('background');
const auth={local_reason:'offline_only',no_extra_cost_confirmed:true,authorized:true};
const route={target:'agy',model:'fixture',effort:'medium'};
const ask={...auth,...route,mode:'raw'};
const file=path.join(root,'test.js');
fs.writeFileSync(file,'const a=0');
const open=async extra=>({...await bg.run('open',{...auth,files:[{file}],...extra}),...auth});
function complete(t,output='synthetic'){
  const x=db.claim(t,true);
  db.finish(t,{state:'returned',output},true);
  return x.request;
}
test('bounded one-level delegation; parent revocation retires descendants',async()=>{
  const s=await open({budget:2});
  const first={...s,...ask,id:'parent',include:['asset0.js'],prompt:'scope root',children:{limit:1,allow:[route]}};
  const ticket=db.grant(first,true);
  const child={...s,...ask,id:'child',parent:first.id,step:'review',prompt:'review change'};
  assert.throws(()=>db.grant(child,true),/parent unavailable/);
  complete(ticket);
  for(const change of [{effort:'high'},{generation:'unauthorized'},{children:first.children},{step:''}])
    assert.throws(()=>db.grant({...child,...change},true));
  const c=db.grant(child,true);
  assert.equal(db.grant(child,true).state,'duplicate');
  assert.throws(()=>db.grant({...child,id:'replay',prompt:'other'},true),/step already/);
  assert.throws(()=>db.grant({...child,id:'second',prompt:'other',step:'second'},true),/budget spent/);
  assert.throws(()=>db.grant({...s,...ask,id:'root2',prompt:'other'},true),/room call budget/);
  db.claim(c,true);
  await bg.run('stop',{...s,id:first.id});
  assert.equal(db.roomActive(c,true),false);
  assert.equal(db.finish(c,{state:'returned',output:'late'},true).state,'stale');
  assert.equal((await bg.run('status',s)).budget.used,2);
  await bg.run('close',s);
});
test('handoff survives restart; waits for in-flight work, consumes once, does not forward raw history',async()=>{
  const s=await open();
  const t=db.grant({...ask,...s,id:'started',prompt:'initial'},true);
  const note={...s,remaining:'review new part',done:'private-note',avoid:'no retry',expected:0};
  assert.equal((await bg.run('handoff',note)).handoff.state,'waiting');
  const next={...s,...ask,target:'codex',model:'test',id:'continue',prompt:'check remaining',resume:1};
  assert.throws(()=>db.grant(next,true),/not ready/);
  complete(t,'not shared');
  await assert.rejects(bg.run('handoff',note),/changed/);
  await bg.run('handoff',{...note,expected:1,verified:['started']});
  const raw=require('node:child_process').execFileSync(process.execPath,[path.join(base,'src/background.cjs'),'recover'],
    {input:JSON.stringify(s),encoding:'utf8',windowsHide:true});
  assert.equal(JSON.parse(raw).handoff.state,'ready');
  assert.ok(!raw.includes('not shared'));
  assert.throws(()=>db.grant(next,true),/not ready/);
  const q={...next,resume:2};
  const ticket=db.grant(q,true);
  assert.equal(db.grant(q,true).state,'duplicate');
  const request=complete(ticket);
  assert.equal(JSON.parse(request.context[0].text).remaining,note.remaining);
  assert.throws(()=>db.grant({...q,id:'another',prompt:'different'},true),/not ready/);
  await bg.run('stop',{...s,id:'started'});
  assert.equal((await bg.run('result',{...s,id:q.id})).state,'stale');
  await bg.run('close',s);
  assert.ok(!fs.readFileSync(path.join(root,'room.sqlite')).includes('private-note'));
});
test('verify binds an adopted draft to the same output before and after close',async t=>{
  const room=await open({files:[]});
  const id='proof';
  const edit={name:'new-note',text:'reviewed'};
  complete(db.grant({...room,...ask,id,prompt:'draft a note'},true),JSON.stringify({edits:[edit]}));
  complete(db.grant({...room,...ask,id:'second',prompt:'check dates'},true),'another result');
  const [turn,other]=(await bg.run('status',room)).turns;
  const request={...room,id,digest:turn.digest,source:root,paths:[{name:edit.name,path:'note.txt',create:true}]};
  const draft=await bg.run('stage',request);
  const proof={...request,candidate:draft.id};
  t.after(()=>bg.run('discard',proof));
  async function checkProof(){
    assert.equal((await bg.run('verify',proof)).verified,true);
    for(const digest of [undefined,'0'.repeat(64),other.digest])
      await assert.rejects(bg.run('verify',{...proof,digest}),/verify output digest first/);
    await assert.rejects(bg.run('verify',{...proof,candidate:'wrong'}),/wrong candidate/);
    await assert.rejects(bg.run('verify',{...proof,revision:'wrong'}),/unknown draft/);
  }
  await checkProof();
  await bg.run('close',{...room,conclusion:'reviewed',adopted:[id,'second']});
  await checkProof();
  // A legacy trace missing the digest is readable, but cannot prove a match.
  src('store').tx((get,put)=>{
    const key='trace:'+room.room, trace=get(key);
    delete trace.turns.find(entry=>entry.id===id).digest;
    put(key,trace);
  });
  assert.equal((await bg.run('trace',room)).turns.length,2);
  await assert.rejects(bg.run('verify',proof),/archived output digest unavailable/);
  await assert.rejects(bg.run('verify',{...proof,digest:undefined}),/archived output digest unavailable/);
  src('work').control({...auth,id:room.work.id,action:'revise',expected:room.work.epoch});
  await assert.rejects(bg.run('verify',proof),/invalidated/);
});
test('stage rejects duplicate edit keys without changing the reply or creating a draft',async()=>{
  const room=await open({files:[],budget:1});
  const id='ambiguous';
  const output='{"edits":[{"name":"new-note","text":"before","te\\u0078t":"after"}]}';
  complete(db.grant({...room,...ask,id,prompt:'write a note'},true),output);
  const {digest}=(await bg.run('status',room)).turns[0];
  const request={...room,id,digest,source:root,paths:[{name:'new-note',path:'note.txt',create:true}]};
  await assert.rejects(async()=>{
    const draft=await bg.run('stage',request);
    await bg.run('discard',{...request,candidate:draft.id});
  },/duplicate JSON key/);
  const status=await bg.run('status',room);
  assert.equal(status.turns[0].draft,undefined);
  assert.equal(status.budget.used,1);
  assert.equal((await bg.run('result',{...room,id})).output,output);
  assert.equal(fs.existsSync(path.join(root,'note.txt')),false);
  await bg.run('close',room);
});
test('stage preserves JSON examples inside the proposed file text',async t=>{
  const room=await open({files:[]});
  const id='example',text='Example: {"a":1,"a":2}\n';
  const output=JSON.stringify({edits:[{name:'new-example',text}]});
  complete(db.grant({...room,...ask,id,prompt:'write an example'},true),output);
  const {digest}=(await bg.run('status',room)).turns[0];
  const request={...room,id,digest,source:root,paths:[{name:'new-example',path:'example.txt',create:true}]};
  const draft=await bg.run('stage',request);
  t.after(()=>bg.run('discard',{...request,candidate:draft.id}));
  assert.equal(fs.readFileSync(path.join(draft.dir,'example.txt'),'utf8'),text);
  await bg.run('close',{...room,conclusion:'example intact',adopted:[id]});
});
test('Lead maps selected aliases to isolated candidate; drift prevents adoption',async()=>{
  const s=await open();
  const t=db.grant({...s,...ask,id:'patch',prompt:'edit',include:['asset0.js']},true);
  complete(t,JSON.stringify({edits:[{name:'asset0.js',text:'const a=2;'}]}));
  const turn=(await bg.run('status',s)).turns[0];
  const q={...s,id:t.id,digest:turn.digest,source:root,paths:[{name:'asset0.js',path:'test.js'}]};
  await assert.rejects(bg.run('stage',{...q,digest:'fake'}));
  const rec=await bg.run('stage',q);
  assert.equal((await bg.run('stage',q)).id,rec.id);
  const {tx,hash}=src('store');
  const key='draft:'+hash(JSON.stringify([s.room,t.id]));
  tx((get,put)=>put(key,{...get(key),state:'preparing',pending:rec.id,record:undefined}));
  await assert.rejects(bg.run('recover_draft',{...q,candidate:rec.id}));
  assert.equal((await bg.run('recover_draft',{...q,candidate:rec.id,verified_idle:true})).id,rec.id);
  assert.equal(fs.readFileSync(file,'utf8'),'const a=0');
  assert.equal(fs.readFileSync(path.join(rec.dir,'test.js'),'utf8'),'const a=2;');
  const proof={...q,candidate:rec.id};
  assert.deepEqual((await bg.run('verify',proof)).checks,['node-check']);
  fs.writeFileSync(file,'user edit');
  await assert.rejects(bg.run('close',{...s,adopted:[q.id],conclusion:'bad'}),/baseline/);
  await bg.run('discard',proof);
  assert.equal(fs.readFileSync(file,'utf8'),'user edit');
  await bg.run('close',s);
});
test.after(()=>{for(const name of ['test.js','room.sqlite'])fs.rmSync(path.join(root,name),{force:true});fs.rmdirSync(root)});
