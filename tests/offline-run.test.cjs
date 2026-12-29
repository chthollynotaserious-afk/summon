'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-offline-'));
const {root,tx}=require('../src/store.cjs');
const work=require('../src/work.cjs');
const {run,view,assertSettled}=require('../src/offline-run.cjs');

// The gate controls receipt delivery without sleeping or running any process.
function fixture(fields={}){
  const checkId=randomUUID(),key='offline:'+checkId;
  const binding=work.original(checkId);
  const files=[Buffer.from('fixture 41001')];
  const gate=Promise.withResolvers();
  const observed={starts:0,exits:0};
  const backend={
    policy:{wallMs:5000},
    probe:()=>({available:true,backend:'mock'}),
    async execute(input){
      observed.starts++;
      observed.signal=input.signal;
      observed.allowed=input.allowed;
      assert.deepEqual(input.files,files);
      const state=await gate.promise;
      observed.exits++;
      return {state,evidence:{kind:'simulated',backend:'mock'}};
    }
  };
  const approval={state:'approved',checkId,expiresAt:Date.now()+60000,...fields};
  tx((get,put)=>put(key,approval));
  const request={key,checkId,read:()=>({binding,files})};
  return {request,backend,observed,gate,approval,
    start:()=>run(request,backend),
    status:()=>work.control({id:checkId}),
    saved:()=>tx(get=>get(key),true),
    change:fields=>tx((get,put)=>put(key,{...get(key),...fields}))};
}

test('offline mock: missing, unknown and unsupported capabilities never start a check',async()=>{
  for(const reason of ['backend_missing','capability_unknown','not_supported']){
    const f=fixture();
    f.backend.probe=()=>({available:reason==='capability_unknown'?null:false,reason});
    assert.equal((await f.start()).state,'unavailable');
    assert.equal(f.saved().reason,reason);
    assert.equal(f.observed.starts,0);
    assert.equal(f.status().pending,0);
    await assert.rejects(f.start(),/already used/);
  }
});

test('offline mock: wrong task leaves the grant intact, drift or expiry invalidates it permanently',async t=>{
  const f=fixture();
  f.request.precheck=()=>{throw Error('wrong task')};
  await assert.rejects(f.start(),/wrong task/);
  assert.equal(f.saved().state,'approved');
  delete f.request.precheck;
  const read=f.request.read;
  f.request.read=()=>{throw Error('stale candidate')};
  await assert.rejects(f.start(),/approval required/);
  assert.equal(f.saved().state,'stale');
  f.request.read=read;
  await assert.rejects(f.start(),/already used/);
  assert.equal(f.observed.starts,0);
  const g=fixture();
  const clock=t.mock.method(Date,'now',()=>g.approval.expiresAt);
  await assert.rejects(g.start(),/approval required/);
  clock.mock.restore();
  assert.equal(g.saved().state,'expired');
  await assert.rejects(g.start(),/already used/);
  assert.equal(g.observed.starts,0);
  const revoked=fixture({revoked:true});
  await assert.rejects(revoked.start(),/approval required/);
  assert.equal(revoked.observed.starts,0);
});

test('offline mock: a reservation survives restart and rejects replay and a late receipt',async()=>{
  const f=fixture();
  const running=f.start();
  const record=f.saved();
  assert.equal(record.state,'running');
  assert.equal(f.status().running,1);
  await assert.rejects(f.start(),/already used/);
  const lost=view(record,record.deadline);
  assert.equal(lost.state,'unknown');
  assert.equal(lost.checkId,f.request.checkId);
  assert.throws(()=>assertSettled(lost),/unconfirmed/);
  // Simulate operator reconciliation while the old receipt is still in transit.
  tx((get,put)=>{
    work.end(get,put,record.binding,record.checkId,'stopped','verified_idle');
    put(f.request.key,{...record,state:'stopped',reason:'verified_idle'});
  });
  f.gate.resolve('passed');
  await assert.rejects(running,/superseded/);
  assert.equal(f.saved().reason,'verified_idle');
  assert.equal(f.observed.starts,1);
  assert.equal(f.observed.exits,1);
  assert.equal(f.status().pending,0);
});

test('offline mock: receipt loss keeps the check pending even after revoke or expiry',async()=>{
  const f=fixture();
  const running=f.start();
  f.gate.reject(Error('private diagnostic'));
  assert.equal((await running).state,'unknown');
  f.change({revoked:true,expiresAt:0});
  assert.equal(view(f.saved()).state,'unknown');
  assert.equal(f.status().unconfirmed,1);
  await assert.rejects(f.start(),/already used/);
  assert.equal(f.observed.starts,1);
  assert.equal(f.observed.exits,0);
  assert.ok(!JSON.stringify(f.saved()).includes('private'));
});

test('offline mock: stop, takeover, revocation and drift override late success',async t=>{
  t.mock.timers.enable({apis:['setInterval']});
  for(const state of ['stopped','revoked','stale','takeover']){
    const f=fixture();
    const controller=new AbortController();
    f.request.signal=controller.signal;
    const read=f.request.read;
    let changed=false;
    f.request.read=()=>{
      if(changed)throw Error('candidate changed');
      return read();
    };
    const running=f.start();
    if(state==='stopped'){
      controller.abort();
      assert.equal(f.observed.signal.aborted,true);
    }
    if(state==='revoked')f.change({revoked:true});
    if(state==='takeover')work.control({id:f.request.checkId,action:'takeover',expected:0,authorized:true});
    if(state==='revoked'||state==='takeover'){
      assert.equal(f.observed.allowed(),false);
      t.mock.timers.tick(600);
      assert.equal(f.observed.signal.aborted,true);
    }
    changed=state==='stale';
    f.gate.resolve('passed');
    assert.equal((await running).state,state==='takeover'?'stopped':state);
    assert.equal(f.status().pending,0);
  }
});

test('offline mock: late success reaches the deadline or expiry, never pass',async t=>{
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  for(const state of ['timeout','expired']){
    const f=fixture({expiresAt:now+(state==='timeout'?60000:1000)});
    const running=f.start();
    now=f.saved().deadline;
    f.gate.resolve('passed');
    assert.equal((await running).state,state);
    assert.equal(f.status().pending,0);
  }
});

test('offline mock: failure reasons survive, simulated success is never eligible',async()=>{
  for(const state of ['start_failed','timeout','output_limit','failed','passed']){
    const f=fixture();
    f.gate.resolve(state);
    const result=await f.start();
    assert.equal(result.state,state==='passed'?'failed':state);
    if(state==='passed')assert.equal(result.reason,'simulated_only');
    assert.equal(result.evidence.kind,'simulated');
    assert.equal(f.status().pending,0);
    assert.equal(f.observed.starts,1);
    assert.equal(f.observed.exits,1);
    assertSettled(f.saved());
    assert.ok(!JSON.stringify(result).includes('fixture 41001'));
  }
});

test.after(()=>{
  fs.unlinkSync(path.join(root,'room.sqlite'));
  fs.rmdirSync(root);
});
