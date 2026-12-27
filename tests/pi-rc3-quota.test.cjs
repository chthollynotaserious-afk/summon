'use strict';
// Deterministic subscription clocks. The worker probes share only this test's SQLite file.
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cp=require('node:child_process'),{promisify}=require('node:util');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-rc3-clock-'));
const {controller,base,now,req,make,read,subscription,cap,clock,roundTrip,file,worker,restart}=
  require('./fixtures/pi-quota-clock.cjs');
test('future subscription cannot mature during restart or by restoring the exact file',async t=>{
  const tick=clock(t),pool='future';
  const old=subscription(2000),future=subscription(90000,5000);
  const later=make(pool,future);
  read(make(pool,old));read(later);
  tick(3000);assert.notEqual(read(later).state,'idle');
  tick(6000);
  assert.notEqual((await restart(pool,future,6000)).state,'idle');
  assert.throws(()=>later.reserve(req));
  const valid=make(pool,subscription(85000,3500));
  roundTrip(valid);
  assert.equal(read(make(pool,old)).state,'exhausted');
  assert.equal(read(valid).state,'idle');
  tick(87000);assert.notEqual(read(make(pool,future)).state,'idle');
});
test('future observations are not proof when a controller is held open before its first dispatch',t=>{
  const tick=clock(t);
  const f=make('delayed',subscription(10000,4000));
  read(make('delayed',subscription(500)));
  tick(5000);
  assert.throws(()=>f.reserve(req));
  roundTrip(make('delayed',subscription(12000,4500)));
});
test('future and undated counters cannot clear exhaustion, verified later readings can',async t=>{
  const tick=clock(t);
  for(const [pool,at] of [['ahead',3000],['missing',undefined]]){
    read(make(pool,cap(-500,0)));
    const invalid=cap(at,2);read(make(pool,invalid));
    tick(3500);
    assert.notEqual((await restart(pool,invalid,3500)).state,'idle');
    assert.throws(()=>make(pool).reserve(req));
    roundTrip(make(pool,cap(3400,2)));
    read(make(pool,invalid));
    assert.equal(read(make(pool)).quota.available,1);
    tick(0);
  }
});
test('clock rollback cannot resurrect expired subscription or stale counters even on a bare route',async t=>{
  const tick=clock(t);
  for(const [pool,data] of [['elapsed',subscription(3000,-2)],['outdated',cap(-1)]]){
    assert.equal(read(make(pool,data)).state,'idle');
    tick(6000);
    assert.notEqual(read(make(pool)).state,'idle');
    tick(500);
    assert.notEqual((await restart(pool,data,500)).state,'idle');
    assert.throws(()=>make(pool).reserve(req));
    tick(7000);
    roundTrip(make(pool,pool==='elapsed'?subscription(16000,6200):cap(6200)));
    tick(0);
    assert.throws(()=>make(pool).reserve(req));
    tick(7000);
    assert.equal(read(make(pool)).state,pool==='elapsed'?'idle':'exhausted');
    tick(0);
  }
});
test('a same-pool older local cutoff never suppresses its renewed sibling or clears the manual pause',t=>{
  clock(t);
  for(const reversed of [false,true]){
    const pool='siblings'+Number(reversed);
    const old={...base,id:'old',pool,...subscription(-30)};
    const valid={...base,id:'renewed',pool,...subscription(800,-10)};
    const c=controller({project:pool,routes:reversed?[valid,old]:[old,valid]});
    c.pause(true);
    const rows=c.status().routes;
    assert.equal(rows.find(x=>x.id==='old').state,'exhausted');
    assert.equal(rows.find(x=>x.id==='renewed').state,'idle');
    assert.throws(()=>c.reserve(req),/paused/);
    c.pause(false);roundTrip(c);
  }
});
test('permutations of dated, undated and tied expiry preserve the same strict lower bound',t=>{
  clock(t);let seed=0x182501;
  for(let n=0;n<20;n++){
    const pool='order'+n;
    const data=[subscription(-30),subscription(500,-30),subscription(200,-100),subscription(900,-110),subscription(-10,-30)];
    for(let i=data.length-1;i>0;i--){seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const j=seed%(i+1);[data[i],data[j]]=[data[j],data[i]]}
    for(const d of data)read(make(pool,d));
    assert.equal(read(make(pool)).reason,'subscription_expired','seed 0x182501 case '+n);
    roundTrip(make(pool,subscription(999,-2)));
  }
});
test('concurrent SQLite observations converge across processes and isolated pools retain capacity',async t=>{
  clock(t);
  const pool='race';
  const writes=[subscription(1000,-500),subscription(-100,-200),cap(-50,0),cap(-150,3)];
  await Promise.all(writes.concat(writes.slice().reverse()).map(d=>restart(pool,d)));
  assert.equal(read(make(pool)).reason,'subscription_expired');
  assert.equal(read(make(pool,subscription(2000,-2))).reason,'quota_exhausted');
  roundTrip(make('independent',cap(-70,2),'separate'));
  await Promise.all([restart(pool,cap(-3,2)),restart(pool,cap(-50,0)),restart(pool,subscription(-100,-200))]);
  roundTrip(make(pool));
  assert.equal(read(make(pool)).quota.available,1);
  assert.equal(read(make('independent')).quota.available,1);
});
test('unknown zero reading cannot be forgotten on a project switch or replayed to poison a verified recovery',t=>{
  const tick=clock(t),pool='ambiguous';
  const old=cap(undefined,0);
  assert.notEqual(read(make(pool,old)).state,'idle');
  assert.notEqual(read(make(pool,{},'another')).state,'idle');
  tick(100);
  roundTrip(make(pool,cap(2,3)));
  read(make(pool,old));
  assert.equal(read(make(pool)).quota.available,2);
});
test('a rolled-back clock cannot reuse a later official refill and isolated profiles do not inherit it',async t=>{
  const tick=clock(t),q=require('../src/pi/quota.cjs'),project='rates';
  const limits=usedPercent=>async()=>({primary:{windowDurationMins:300,usedPercent,resetsAt:now/1000+3600}});
  const c=make('profileA',{},project);
  await q.updateCodex(project,limits(100));assert.equal(read(c).state,'exhausted');
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'pi-other-account-'));
  const other=await promisify(cp.execFile)(process.execPath,['-e',worker,file,JSON.stringify([base,now])],{
    env:{...process.env,HOME:home,USERPROFILE:home,SUMMON_ROOM_HOME:home},windowsHide:true});
  assert.equal(JSON.parse(other.stdout).state,'idle');
  tick(50);await q.updateCodex(project,limits(80));assert.equal(read(c).state,'idle');
  tick(10);assert.notEqual(read(c).state,'idle');
  tick(100);assert.equal(read(c).state,'idle');
});
test('an interrupted policy transaction cannot publish half a refill',async t=>{
  const tick=clock(t);tick(500);
  const pool='atomic',c=make(pool,cap(-10,0),pool);
  assert.equal(read(c).state,'exhausted');
  const probe=`const {hash,tx}=require(process.argv[1]);
    tx((get,put)=>{const k='pi:pool:'+hash('atomic');const p=get(k);
     p.quota.remaining=2;put(k,p);process.exit(55)});`;
  const r=cp.spawnSync(process.execPath,['-e',probe,require.resolve('../src/store.cjs')],{windowsHide:true,timeout:10000});
  assert.equal(r.status,55);
  assert.equal((await restart(pool,{},500)).state,'exhausted');
  roundTrip(make(pool,cap(150,2),pool));
});
test('an official response at reset, after reset or past freshness cannot erase a stop',async t=>{
  const tick=clock(t),quota=require('../src/pi/quota.cjs');
  for(const target of ['codex','agy']){
    const id='late-'+target,project='delay-'+target,c=make(id,{target},project);
    const update=(start,delay,remaining,window=60000)=>{
      tick(start);
      return quota[target==='codex'?'updateCodex':'update'](project,async()=>{
        tick(start+delay);
        const reset=now+start+window;
        return target==='codex'?{primary:{windowDurationMins:300,usedPercent:100*(1-remaining),resetsAt:reset/1000}}:
          JSON.stringify({command:{data:{groups:[{buckets:['gemini-5h','gemini-weekly'].map(id=>({
            id,remaining_fraction:remaining,reset_time:new Date(reset).toISOString()}))}]}}});
      });
    };
    await update(1000,0,0);assert.equal(read(c).state,'exhausted');
    for(const [start,delay,window] of [[2000,1000,1000],[4000,2000,1000],[7000,300000,600000]]){
      const ignored=await update(start,delay,.75,window);
      assert.equal(ignored.ignored,'expired');assert.equal(ignored.fresh,false);
      assert.equal(c.status()[target+'Quota'].at,now+1000);
      assert.equal(read(c).state,'exhausted');assert.throws(()=>c.reserve(req));
      const s=await restart(id,{target},start+delay);assert.equal(s.state,'exhausted');
    }
    // Recovery after all refusals must be possible under the same account.
    const fresh=await update(310000,100,.75);assert.equal(fresh.fresh,true);
    assert.equal(read(c).state,'idle');roundTrip(c);
    // Do not allow time reversal to pass the refill.
    tick(309999);assert.notEqual(read(c).state,'idle');
  }
});
test('a preview can remember a crossed enrolled boundary in-process without enrolling a new reading',async t=>{
  const tick=clock(t),db=path.join(process.env.SUMMON_ROOM_HOME,'room.sqlite');
  const limit=at=>({quota:{...cap(at,2).quota,resetAt:now+500000}});
  for(const [pool,data] of [['preview1',subscription(402000,399995)],['preview2',limit(399999)]]){
    tick(400000);
    const c=make(pool,data);assert.equal(read(c).state,'idle');
    const bytes=fs.readFileSync(db);tick(406000);
    assert.notEqual(c.status({readOnly:true}).routes[0].state,'idle');
    assert.deepEqual(fs.readFileSync(db),bytes);
    tick(400100);assert.throws(()=>make(pool).reserve(req));
    assert.notEqual((await restart(pool,data,400100)).state,'idle');
    tick(406500);
    roundTrip(make(pool,pool==='preview1'?subscription(420000,406400):limit(406400)));
  }
});
test('metadata hooks that update the ledger without returning a snapshot remain compatible',async t=>{
  const {runtime}=require('../src/pi/runtime.cjs'),{command}=require('../src/pi/commands.cjs');
  const q=require('../src/pi/quota.cjs'),cfg={project:'compat',routes:[]};
  let calls=0;
  t.mock.method(q,'update',async()=>{calls++});
  assert.match(await command(runtime(cfg),'quota agy'),/IDE/);
  await assert.rejects(command(runtime({...cfg,demo:true}),'quota agy'),/only AGY/);
  assert.equal(calls,1);
  t.mock.method(q,'updateCodex',async()=>({ignored:'expired'}));
  assert.match(await command(runtime(cfg),'quota codex'),/过期/);
});

// A sparse snapshot describes the reported windows, not omitted ones.
// The 5h window may also be absent on a weekly-only account.
const limitsAt=(short,weekly,flags={})=>{
  const window=(m,u)=>u==null?null:{windowDurationMins:m,usedPercent:u,resetsAt:now/1000+7200};
  const a=window(300,short),b=window(10080,weekly);
  return async()=>({primary:a||b,secondary:a?b:null,...flags});
};
test('an omitted depleted Codex window survives a project switch, restart and partial refill',async t=>{
  const tick=clock(t),q=require('../src/pi/quota.cjs'),p='sparse',c=make(p);
  const {widget}=require('../src/pi/commands.cjs');
  for(const [i,short,week] of [[0,18,100],[1,100,7],[2,100,100]]){
    const at=600000+i*100;
    tick(at);await q.updateCodex(i?p:'other',limitsAt(short,week));
    tick(at+1);
    const partial=await q.updateCodex(p,week===100?limitsAt(20,null):limitsAt(null,9));
    assert.equal(read(c).state,'exhausted');
    assert.equal(partial.fresh,false);assert.equal(partial.held,true);
    assert.match(widget({c,config:{}}).join(' '),/待核/);
    assert.equal((await restart(p,{},at+2)).state,'exhausted');
    assert.throws(()=>c.reserve(req));
    tick(at+3);await q.updateCodex(p,week===100?limitsAt(null,9):limitsAt(20,null));roundTrip(c);
  }
});
test('out-of-order sparse snapshots converge per window and a verified newer one reopens dispatch',async t=>{
  const tick=clock(t),q=require('../src/pi/quota.cjs'),p='window-order',c=make(p);
  tick(610040);
  const update=(n,a,b,project=p)=>q.updateCodex(project,limitsAt(a,b),now+610000+n);
  await update(10,20,null);
  await update(5,100,100,'late'); // superseded 5h, first weekly
  assert.equal(read(c).state,'exhausted');
  await update(5,null,30);assert.throws(()=>c.reserve(req));
  await update(8,null,15);roundTrip(c);
  await update(7,null,100);roundTrip(c);
  await update(16,10,12);
  await update(16,100,null,'tie');assert.throws(()=>c.reserve(req));
  await update(17,null,3);assert.throws(()=>c.reserve(req));
  await update(20,14,null);roundTrip(c);
  tick(610020);assert.notEqual(read(c).state,'idle');
  tick(610041);roundTrip(c);
});
test('legacy Codex gates resolve the depleted duration across projects without exposing other readings',async t=>{
  const tick=clock(t),q=require('../src/pi/quota.cjs'),{tx,hash}=require('../src/store.cjs'),p='legacy-reader';
  const old=[{id:'weekly',remaining:0,resetAt:now+7200000}],at=now+620000;
  tx((get,put)=>{
    put('pi:quota:codex:'+hash('other-legacy'),{source:'old',at,windows:old});
    put('pi:quota:codex:gate',{at,exhausted:true,digest:hash(JSON.stringify(old))});
  });
  tick(620005);const c=make(p);assert.equal(c.status().codexQuota,null);
  const r=await q.updateCodex(p,limitsAt(10,null));
  assert.equal(read(c).state,'exhausted');assert.deepEqual(r.windows.map(w=>w.id),['5h']);
  tick(620010);await q.updateCodex('third',limitsAt(null,20));roundTrip(c);
});
test('a changed Codex bucket, duplicate durations or absent spend state cannot confirm a refill',async t=>{
  const tick=clock(t),q=require('../src/pi/quota.cjs'),p='server-stop',c=make(p);
  tick(630000);
  await q.updateCodex(p,limitsAt(10,null,{spendControlReached:true,rateLimitReachedType:'workspace_member_usage_limit_reached'}));
  assert.equal(read(c).state,'exhausted');
  tick(630005);
  await assert.rejects(q.updateCodex(p,limitsAt(1,2,{limitId:'other'})),/bucket/);
  await assert.rejects(q.updateCodex(p,async()=>{const x=await limitsAt(3,5)();return {...x,secondary:x.primary}}),/duplicate/);
  await q.updateCodex(p,limitsAt(20,30,{spendControlReached:null,rateLimitReachedType:null}));
  assert.throws(()=>c.reserve(req));
  tick(630010);await q.updateCodex(p,limitsAt(20,null,{limitId:'codex',spendControlReached:false}));
  roundTrip(c);
  tick(630020);await q.updateCodex(p,limitsAt(null,null,{rateLimitReachedType:'rate_limit_reached'}));
  assert.throws(()=>c.reserve(req));
  tick(630030);await q.updateCodex(p,limitsAt(null,10));assert.throws(()=>c.reserve(req));
  tick(630040);await q.updateCodex(p,limitsAt(null,10,{rateLimitReachedType:null}));roundTrip(c);
});
test('app-server default stdio uses the Codex metered bucket and respects legacy snapshots',async t=>{
  const q=require('../src/pi/quota.cjs'),tick=clock(t),p='app-stdio',c=make(p);
  const {PassThrough}=require('node:stream'),{EventEmitter}=require('node:events');
  const positive=await limitsAt(2,10)(),empty=await limitsAt(3,100)();
  const results=[{rateLimits:positive,rateLimitsByLimitId:{codex:empty}},
    {rateLimits:positive,rateLimitsByLimitId:{alternate:positive}},{rateLimits:positive}];
  const calls=[];
  t.mock.method(require('../src/paths.cjs'),'locate',()=> 'synthetic-cli');
  t.mock.method(cp,'spawn',(exe,args)=>{
    const proc=new EventEmitter();
    calls.push({args,methods:[]});
    proc.stdout=new PassThrough();proc.stdin=new PassThrough();
    proc.stdin.on('data',chunk=>{
      const msg=JSON.parse(chunk);assert.ok(!Object.hasOwn(msg,'jsonrpc'));
      calls.at(-1).methods.push(msg.method);
      if(msg.id)queueMicrotask(()=>proc.stdout.write(JSON.stringify({id:msg.id,result:msg.id===1?{}:results.shift()})+'\n'));
    });
    proc.stdin.on('finish',()=>proc.emit('exit',0));
    return proc;
  });
  tick(640000);await q.updateCodex(p);assert.equal(read(c).state,'exhausted');
  tick(640010);await assert.rejects(q.updateCodex(p),/rate limits unavailable/);assert.throws(()=>c.reserve(req));
  tick(640020);await q.updateCodex(p);roundTrip(c);
  assert.deepEqual(calls,Array(3).fill({args:['app-server'],methods:['initialize','initialized','account/rateLimits/read']}));
});

test('an exhausted window uses the same reason on status, reservation and revision without claiming the subscription expired',async t=>{
  const tick=clock(t),q=require('../src/pi/quota.cjs'),p='window-reason';
  const {command}=require('../src/pi/commands.cjs');
  tick(660000);await q.updateCodex(p,limitsAt(25,10));
  const c=make(p),prompt='交付配置';
  const j=c.reserve({lead:'work',prompt});assert.ok(c.claim(j.id)&&c.permit(j.id));
  c.receive(j.id,{state:'returned',output:'not yet usable'});
  const r={c,submit:async(query,prior)=>c.reserve({...query,viaPi:true},prior)};
  const revise='revise #'+j.number+' '+prompt+' -- v2';
  await assert.rejects(command(r,revise,async()=>{
    tick(660010);await q.updateCodex(p,limitsAt(100,null));return true;
  }),/codex_quota_exhausted/);
  const gate='codex_quota_exhausted';
  assert.equal(read(c).reason,gate);assert.equal((await restart(p,{},660012)).reason,gate);
  tick(660020);await q.updateCodex(p,limitsAt(null,5));
  assert.equal(read(c).reason,gate);assert.throws(()=>c.reserve(req),/codex_quota_exhausted/);
  await assert.rejects(command(r,revise,async()=>true),/codex_quota_exhausted/);
  assert.equal(c.job(j.id).state,'returned');
  const expired=make('expired-window',subscription(1,0));
  assert.equal(read(expired).reason,'subscription_expired');
  assert.throws(()=>expired.reserve(req),/subscription_expired/);
  tick(660030);await q.updateCodex(p,limitsAt(2,5));
  const next=JSON.parse(await command(r,revise,async()=>true));
  assert.equal(next.version,2);assert.equal(next.task,j.task);assert.ok(c.claim(next.id)&&c.permit(next.id));
  c.receive(next.id,{state:'returned',output:'ok'});
  assert.equal(read(c).state,'idle');assert.equal(read(expired).reason,'subscription_expired');
});
