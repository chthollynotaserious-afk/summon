'use strict';
// A later Codex refill in the quota suite must not affect this independent clock.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cp=require('node:child_process'),{promisify}=require('node:util');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-rc3-status-'));
const {base,now,req,make,read,cap,clock,roundTrip,file,restart}=require('./fixtures/pi-quota-clock.cjs');

test('settled status reads the committed snapshot while another connection reserves a write',async t=>{
  const tick=clock(t);tick(100);
  const pool='status-reader',reading=cap(10,3),c=make(pool,reading);
  roundTrip(c);
  const r={c,config:{project:pool,routes:[{...base,id:'cloud-'+pool,pool,...reading}]}};
  const {command}=require('../src/pi/commands.cjs'),{DatabaseSync}=require('node:sqlite');
  const baseline=c.status(),before=await command(r,'status');
  assert.equal(baseline.recent.length,1);
  const db=new DatabaseSync(path.join(process.env.SUMMON_ROOM_HOME,'room.sqlite'));
  try{
    db.exec('BEGIN IMMEDIATE');
    db.prepare('INSERT INTO records VALUES(?,?)').run('fixture:pending-writer','1');
    assert.deepEqual(c.status({readOnly:true}),baseline);
    assert.equal(await command(r,'status'),before);
    assert.deepEqual(make(pool,reading).status(),baseline);
    assert.equal(db.isTransaction,true);
    db.exec('COMMIT');
  }finally{db.close()}
  assert.deepEqual(c.status(),baseline);
  roundTrip(c);assert.equal(c.status().recent.length,2);
});
test('settled status does not reserve a writer, but new observations and elapsed windows still persist',async t=>{
  const tick=clock(t);tick(1000);
  const {DatabaseSync}=require('node:sqlite'),{exec}=DatabaseSync.prototype;
  let writers=0;
  t.mock.method(DatabaseSync.prototype,'exec',function(sql,...args){
    if(/BEGIN IMMEDIATE/.test(sql))writers++;
    return Reflect.apply(exec,this,[sql,...args]);
  });
  const pool='status-stable',c=make(pool,cap(950,2));
  assert.equal(read(c).state,'idle');assert.ok(writers>0);
  writers=0;
  for(let n=0;n<6;n++)assert.equal(read(c).quota.available,2);
  assert.equal(writers,0);
  const changed=make(pool,cap(980,0));
  assert.equal(changed.status({readOnly:true}).routes[0].state,'exhausted');
  assert.equal(writers,0);assert.equal(read(c).state,'idle');
  assert.equal(read(changed).state,'exhausted');assert.ok(writers>0);
  assert.equal((await restart(pool,cap(950,2),1000)).state,'exhausted');
  tick(1200);const newer=make(pool,cap(1100,3));
  assert.equal(read(newer).state,'idle');
  writers=0;tick(6200);assert.notEqual(read(newer).state,'idle');assert.ok(writers>0);
  tick(1300);assert.notEqual((await restart(pool,cap(1100,3),1300)).state,'idle');
  roundTrip(make(pool,cap(1290,3)));
});

test('a settled status view cannot grant dispatch after an in-flight pool restriction commits',async t=>{
  const tick=clock(t);tick(4000);
  const {tx}=require('../src/store.cjs'),quota=require('../src/pi/quota.cjs');
  const pool='status-commit',c=make(pool,cap(200,3));
  assert.equal(read(c).state,'idle');
  const j=c.reserve(req);assert.ok(c.claim(j.id));
  tx((get,put)=>{
    quota.policies(get,[{...base,pool,...cap(3300,0)}],now+4000,now+4000,put);
    // Readers see the last COMMITTED row. Reading cannot authorize the call.
    assert.notEqual(read(c).state,'exhausted');
    assert.equal(c.status().pending[0].id,j.id);
  });
  assert.equal(c.permit(j.id),false);
  assert.ok(!c.job(j.id).dispatched);
  // As in runtime, a denied permit is followed by a no-send receipt.
  c.receive(j.id,{state:'blocked',reason:'not_permitted'});
  assert.equal(c.job(j.id).state,'blocked');assert.ok(!c.job(j.id).dispatched);
  assert.equal(read(c).state,'exhausted');
  assert.equal((await restart(pool,cap(200,3),4100)).state,'exhausted');
  tick(4300);roundTrip(make(pool,cap(4200,3)));
});
test('settled status preserves first use, empty SQLite and previous unrelated tables without masking read failures',async()=>{
  const run=`const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
    const {DatabaseSync}=require('node:sqlite'),{controller}=require(process.argv[1]);
    const mode=process.argv[2],file=path.join(process.env.SUMMON_ROOM_HOME,'room.sqlite');
    if(mode==='other'){
      const db=new DatabaseSync(file);db.exec("CREATE TABLE history(v TEXT);INSERT INTO history VALUES('before')");db.close();
    }else if(mode==='blank')fs.writeFileSync(file,'');
    else if(mode==='invalid')fs.writeFileSync(file,'invalid synthetic file');
    const c=controller({project:'init',routes:[]});
    if(mode==='invalid'){
      assert.throws(()=>c.status());assert.equal(fs.readFileSync(file,'utf8'),'invalid synthetic file');
    }else{
      assert.equal(c.status().project,'init');
      const db=new DatabaseSync(file,{readOnly:true});
      if(mode==='other')assert.equal(db.prepare('SELECT v FROM history').get().v,'before');
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM records').get().n,0);db.close();
    }`;
  for(const mode of ['new','blank','other','invalid']){
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'status-init-'));
    await promisify(cp.execFile)(process.execPath,['-e',run,file,mode],{windowsHide:true,timeout:30000,
      env:{...process.env,SUMMON_ROOM_HOME:home}});
  }
});
