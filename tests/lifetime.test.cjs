const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.SUMMON_LOCAL_CONFIG=path.join(__dirname,'empty.json');
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'once-check-'));
const db=require('../src/room.cjs');
const files=['a.png','b.png'].map(n=>({file:path.join(__dirname,'fixtures',n)}));
const q={local_reason:'offline_only',no_extra_cost_confirmed:true,authorized:true,target:'agy',mode:'creative',model:'fixture',effort:'low',prompt:'hello'};
let runs=0,cleaned=0,cwd;
const id=require('node:crypto').randomUUID();
require('node:child_process').execFile=(exe,args,opts,cb)=>{
  if(args[0]==='conversations'){
    assert.deepEqual(args,['conversations','clean','--yes',id]);cleaned++;cb(null);return;
  }
  cwd=opts.cwd;
  return {stdin:{on(){},end(){
    assert.deepEqual(fs.readdirSync(cwd),['asset0.png']);
    runs++;
    cb(null,JSON.stringify({event:'init',init:{cwd},conversation_id:runs===1?id:'--all'})+'\n'+JSON.stringify({event:'result',result:{status:'SUCCESS',response:'ok'}}));
  }}};
};
test('once deduplicates without DB or checkpoint and cleans only exact session',async()=>{
  for(const expected of ['clean_command_ok','unknown_id']){
    const r=await db.once({...q,files:[files[0],files[0]]});
    assert.equal(r.localSession,expected);
    assert.equal(r.output,'ok');
    assert.ok(!fs.existsSync(cwd)&&!fs.existsSync(cwd+'.json'));
  }
  assert.equal(cleaned,1);
  await assert.rejects(db.once({...q,retain:true}));
  assert.deepEqual(fs.readdirSync(root),[]);
});
test('selection, feedback only, purge and replay',()=>{
  const s=db.publish({authorized:true,files});
  const a={...q,...s,id:'one',include:['asset1.png']};
  assert.throws(()=>db.grant({...a,include:['bad']}));
  const t=db.grant(a);
  assert.deepEqual(db.claim(t).files.map(f=>f.name),a.include);
  assert.throws(()=>db.claim(t));
  const b=db.grant({...a,id:'two',include:[]});
  assert.deepEqual(db.claim(b).files,[]);
  db.finish(b,{state:'returned'});
  assert.throws(()=>db.purge(a));
  db.revoke(s);
  assert.throws(()=>db.purge(a));
  db.finish(t,{state:'returned'});
  db.purge(a);
  assert.throws(()=>db.inspect(s));
  assert.throws(()=>db.claim(t));
  assert.throws(()=>db.grant({...a,...db.publish({authorized:true,files})}),/duplicate/);
});
test('cleanup reports unexpected files without deleting them',()=>{
  const tmp=require('../src/temporary.cjs'),d=tmp.create(),f=path.join(d,'other');
  fs.writeFileSync(f,'safe');
  assert.throws(()=>tmp.clean(d),/incomplete/);
  assert.equal(fs.readFileSync(f,'utf8'),'safe');
  const sub=path.join(d,'.agents'),settings=path.join(sub,'mcp_config.json');
  fs.mkdirSync(sub);fs.writeFileSync(settings,'{}');
  assert.throws(()=>tmp.clean(d),/incomplete/);
  assert.equal(fs.readFileSync(settings,'utf8'),'{}');
  fs.unlinkSync(settings);fs.rmdirSync(sub);
  fs.unlinkSync(f);tmp.clean(d);
});
test.after(()=>{fs.rmSync(path.join(root,'room.sqlite'),{force:true});fs.rmdirSync(root)});
test('next launch removes stale owned artifacts only after owner exit',()=>{
  const temp=require('../src/temporary.cjs');
  const child=require('node:child_process').spawnSync(process.execPath,['-e',"process.stdout.write(require('./src/temporary.cjs').create())"],{encoding:'utf8',cwd:path.join(__dirname,'..')});
  assert.equal(child.status,0);
  const dir=child.stdout;
  fs.writeFileSync(path.join(dir,'asset0.wav'),'fixture');
  fs.writeFileSync(dir+'.json','{}');
  fs.utimesSync(dir,new Date(0),new Date(0));
  const next=temp.create();
  assert.equal(fs.existsSync(dir),false);
  assert.equal(fs.existsSync(dir+'.json'),false);
  temp.clean(next);
});
