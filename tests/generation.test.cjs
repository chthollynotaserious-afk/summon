'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');
const base=path.resolve(process.env.CANDIDATE||'.');
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-approval-'));
process.env.USERPROFILE=process.env.HOME=root;
process.env.SIGNALBOX_LOCAL_CONFIG=path.join(__dirname,'empty.json');
require('./updream-fixture.cjs');
const src=name=>require(path.join(base,'src',name+'.cjs'));
const db=src('room'),bg=src('background'),gen=src('generation');
const auth={authorized:true},neon='gemini-4-neon-medium';
const params={duration:5,resolution:'720p',aspect_ratio:'16:9'};
const plan={kind:'video',project:'412',node:'99',count:1,model:'fixture-video',prompt:'private-synthetic',params,ceiling_credits:3,max_credits:4};
const request=async id=>({...await bg.run('open',auth),...auth,plan,neon,effort:'medium',id});
async function approve(q,receipt='receipt-'+q.id){
  const preview=await bg.run('preview',q);
  assert.equal(preview.submitted,false);
  return bg.run('approve',{...q,approval:{digest:preview.digest,id:receipt,expires:Date.now()+60000,
    authorize_charge:true,public_prompt:true,one_output_verified:true,ceiling_verified:true}});
}
function send(q,op){
  return {...auth,room:q.room,revision:q.revision,id:q.id,model:neon,target:'agy',effort:'medium',mode:'raw',
    prompt:'call approved tool once',generation:op.operation_id};
}
const lines=()=>fs.existsSync(path.join(root,'log'))?fs.readFileSync(path.join(root,'log'),'utf8').trim().split('\n'):[];
function invoke(server,args={}){
  return new Promise((resolve,reject)=>{
    const env={...src('summon').systemEnv(),...server.env,HOME:root,USERPROFILE:root};
    const child=spawn(process.execPath,['--require',path.join(__dirname,'updream-fixture.cjs'),...server.args],
      {env,windowsHide:true,stdio:['pipe','pipe','pipe'],timeout:6500});
    let out='',err='';
    child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>err+=x);
    child.on('error',reject);
    child.on('close',code=>{
      try{
        assert.equal(code,0,err);
        const [tools,response]=out.trim().split(/\r?\n/).map(x=>JSON.parse(x));
        assert.deepEqual(tools.result.tools.map(t=>t.name),['generate_one']);
        resolve(response.error?'denied':JSON.parse(response.result.content[0].text));
      }catch(e){reject(e);}
    });
    child.stdin.end([{id:1,method:'tools/list'},{id:2,method:'tools/call',params:{name:'generate_one',arguments:args}}].map(x=>JSON.stringify(x)).join('\n')+'\n');
  });
}
test('bound Neon only, no overrides, one concurrent CLI handoff, independent read-only confirmation',async()=>{
  const q=await request('fixture1');
  for(const changes of [{count:2},{ceiling_credits:5},{params:{...params,n:2}},{prompt:'--new-node'},{kind:'other'}])
    await assert.rejects(bg.run('preview',{...q,plan:{...plan,...changes}}));
  const preview=await bg.run('preview',q);
  await assert.rejects(bg.run('approve',{...q,approval:{digest:preview.digest}}));
  const op=await approve(q),turn=send(q,op);
  assert.equal((await approve(q)).operation_id,op.operation_id);
  await assert.rejects(approve({...q,plan:{...plan,prompt:'changed'}}));
  for(const edit of [{target:'claude',credits_off_confirmed:true},{id:'other'},{effort:'high'},{generation:'bad'},{ops:['generate_one']}])
    assert.throws(()=>db.grant({...turn,...edit},true));
  const token=db.grant(turn,true),{request:req,files,ops}=db.claim(token,true);
  const tmp=src('temporary').create(),share={token:{...token,background:true},ops,files};
  try{
    const cmd=src('summon').command(req,tmp);
    src('media').prepare({...req,share},tmp,cmd,[]);
    const cfg=JSON.parse(fs.readFileSync(path.join(tmp,'.agents','mcp_config.json')));
    const server=cfg.mcpServers.room;
    assert.deepEqual(JSON.parse(fs.readFileSync(cmd.settings)).permissions.allow,['mcp(room/generate_one)']);
    assert.ok(!JSON.stringify(server).includes('private-synthetic'));
    assert.equal(await invoke(server,{count:2}),'denied');
    assert.deepEqual(lines(),[]);
    const answers=await Promise.all([invoke(server),invoke(server)]);
    assert.ok(answers.every(a=>a.operation_id===op.operation_id&&['submitted','unconfirmed'].includes(a.state)));
    assert.equal((await invoke(server)).state,'submitted');
    assert.deepEqual(lines(),[op.operation_id]);
  }finally{src('temporary').clean(tmp);}
  db.finish(token,{state:'returned',output:'model claims success'},true);
  const close={...q,adopted:[q.id],conclusion:'checked'};
  await assert.rejects(bg.run('close',close),/not verified/);
  await assert.rejects(bg.run('refresh',{...q,operation_id:'other'}));
  const checked=await bg.run('refresh',{...q,operation_id:op.operation_id});
  assert.equal(checked.state,'completed');assert.equal(checked.count,1);
  await bg.run('close',close);
  const trace=await bg.run('trace',q);
  assert.equal(trace.generation.operation_id,op.operation_id);
  assert.equal(trace.generation.state,'completed');
  assert.deepEqual(lines(),[op.operation_id]);
  const bytes=fs.readFileSync(path.join(root,'room.sqlite'));
  for(const s of ['private-synthetic','private-link','model claims success'])assert.ok(!bytes.includes(s));
});
test('revocation, takeover and uncertain submit never create a replacement',async()=>{
  const before=lines().length;
  for(const kind of ['revoke','takeover','uncertain']){
    const q=await request(kind),op=await approve(q),ticket=db.grant(send(q,op),true);
    db.claim(ticket,true);
    if(kind==='revoke')await bg.run('revoke',{...q,operation_id:op.operation_id});
    if(kind==='takeover')src('work').control({...auth,action:'takeover',id:q.room,expected:0});
    if(kind!=='uncertain'){
      assert.throws(()=>gen.consume(ticket));assert.equal(lines().length,before);
    }else{
      fs.writeFileSync(path.join(root,'offline'),'');
      assert.equal(gen.consume(ticket).state,'unconfirmed');
      assert.equal(gen.consume(ticket).state,'unconfirmed');
      assert.equal(lines().length,before+1);
      const late=await bg.run('revoke',{...q,operation_id:op.operation_id});
      assert.ok(late.revoked_at&&late.state==='unconfirmed');
      await assert.rejects(approve(await request('replacement')),/pending node/);
      const lookup={...q,operation_id:op.operation_id,reconcile:true};
      const bad=await bg.run('refresh',{...lookup,verify_task_id:'unrelated'});
      assert.ok(bad.state==='unconfirmed'&&!bad.task_id);
      const resolved=await bg.run('refresh',{...lookup,verify_task_id:'linked'});
      assert.ok(resolved.state==='completed'&&resolved.revoked_at);
      assert.equal(lines().length,before+1);
    }
    db.finish(ticket,{state:'returned',output:'not evidence'},true);
    await bg.run('close',q);
  }
});
test.after(()=>{
  for(const file of ['log','offline','room.sqlite'])fs.rmSync(path.join(root,file),{force:true});
  fs.rmdirSync(root);
});
