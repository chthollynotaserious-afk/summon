'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const base=path.resolve(process.env.CANDIDATE||path.join(__dirname,'..'));
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-bg-fixture-'));
const at=n=>path.join(root,n);
const bg=require(path.join(base,'src/background.cjs'));
const db=require(path.join(base,'src/room.cjs'));
const work=require(path.join(base,'src/work.cjs'));
const env={...process.env,NODE_OPTIONS:'',HOME:root,USERPROFILE:root,TEMP:root,TMP:root,
  SUMMON_LOCAL_CONFIG:path.join(__dirname,'empty.json'),CODEX_HOME:root,CODEX_CLI:at('unavailable'),
  OPENAI_API_KEY:'fixture-for-removal-only'};
const auth={local_reason:'offline_only',no_extra_cost_confirmed:true,authorized:true};
const cli=(action,q)=>{
  const r=spawnSync(process.execPath,['--require',path.join(__dirname,'background-fixture.cjs'),
    path.join(base,'src/background.cjs'),action],{input:JSON.stringify(q),encoding:'utf8',
    env,windowsHide:true,timeout:5500});
  assert.equal(r.status,0,r.stderr||r.error?.message);
  assert.doesNotMatch(r.stdout,/private-|ticket|credential/);
  return JSON.parse(r.stdout);
};
function open(){
  const {room,revision}=cli('open',{...auth,files:[{file:path.join(__dirname,'fixtures','a.png')}]});
  return {room,revision};
}
const send=(s,id,target,extra={})=>cli('send',{...auth,...s,id,target,model:'fixture',effort:'low',
  credits_off_confirmed:true,mode:'raw',prompt:'private-question',...extra});
async function until(s,id,expected){
  for(let n=0;n<110;n++){
    const t=(await bg.run('status',s)).turns.find(t=>t.id===id);
    if(t.state===expected)return t;
    assert.ok(['queued','running','stopping'].includes(t.state),JSON.stringify(t));
    await delay(60);
  }
  assert.fail('no '+expected+' for '+id);
}
const calls=()=>fs.existsSync(at('calls'))?fs.readFileSync(at('calls'),'utf8').trim().split('\n'):[];
test('Hidden CLI survives its sender; only selected replies travel; close leaves one local decision',async()=>{
  const s=open(),request={include:['asset0.png']};
  assert.throws(()=>db.inspect(s));
  assert.throws(()=>db.read({...s,name:'asset0.png'}));
  assert.deepEqual(send(s,'a','codex',request),{id:'a',state:'queued'});
  await until(s,'a','running');
  await assert.rejects(bg.run('close',{...s,...auth}),/running/);
  assert.equal(send(s,'a','codex',request).state,'duplicate');
  assert.equal(send(s,'a','codex',{...request,prompt:'changed'}).state,'conflict');
  fs.writeFileSync(at('release'),'');
  const a=await until(s,'a','returned');
  assert.equal(a.evidence[0].transport,'cli_image');
  assert.equal(a.tokens.input_tokens,15);
  assert.equal(send(s,'other','codex',request).state,'duplicate');
  assert.equal(send(s,'b','claude',{prompt:'consult',feedback:['a']}).state,'queued');
  await until(s,'b','returned');
  assert.equal(send(s,'c','agy',{prompt:'consult',feedback:['b']}).state,'queued');
  const c=await until(s,'c','returned');
  assert.equal(c.cleanup,'clean_command_ok');
  assert.deepEqual(calls(),['codex','claude','agy']);
  assert.equal((await bg.run('result',{...s,...auth,id:'c'})).output,'private-agy-answer');
  const close={...s,...auth,conclusion:'Lead choice',basis:'verified fixture',adopted:['a','c']};
  assert.equal(cli('close',close).turns,3);
  assert.equal(cli('close',close).state,'closed');
  const trace=cli('trace',s);
  assert.equal(cli('list',{})[0].room,s.room);
  assert.deepEqual(trace.decision.adopted,['a','c']);
  assert.equal(trace.turns.length,3);
  assert.deepEqual(trace.turns[2].feedback,['b']);
  assert.equal((await bg.run('result',{...s,...auth,id:'c'})).state,'closed');
  const bytes=fs.readFileSync(at('room.sqlite'));
  assert.ok(!bytes.includes('private-')&&!bytes.includes(fs.readFileSync(path.join(__dirname,'fixtures','a.png'),'base64')));
});
test('Unverified subscription blocks Codex. Takeover interrupts a hidden worker without adopting a late answer',async()=>{
  const s=open();
  fs.writeFileSync(at('block'),'');
  const before=calls().length;
  send(s,'blocked','codex');
  assert.equal((await until(s,'blocked','blocked')).error,'chatgpt_login_unconfirmed');
  assert.equal(calls().length,before);
  fs.unlinkSync(at('block'));
  send(s,'hold','codex',{include:['asset0.png'],prompt:'private-question hold-forever'});
  await until(s,'hold','running');
  for(let i=0;i<60&&calls().length===before;i++)await delay(50);
  assert.equal(calls().length,before+1);
  work.control({id:s.room,action:'takeover',expected:0,...auth});
  await until(s,'hold','stale');
  assert.equal(work.control({id:s.room}).pending,0);
  await assert.rejects(bg.run('close',{...s,...auth,conclusion:'bad',adopted:['hold']}),/invalid turn/);
  assert.equal(cli('close',{...s,...auth}).state,'closed');
});
test.after(()=>{
  for(const f of ['room.sqlite','calls','release','block'])fs.rmSync(at(f),{force:true});
  try{fs.rmdirSync(at('summon-disposable-v1'));}catch(e){if(e.code!=='ENOENT')throw e;}
  fs.rmdirSync(root);
});
