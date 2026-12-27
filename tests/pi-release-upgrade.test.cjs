'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-upgrade-'));
const {runtime}=require('../src/pi/runtime.cjs'),{tx,hash}=require('../src/store.cjs');
const bg=require('../src/background.cjs'),usage=require('../src/pi/usage.cjs');
const {command}=require('../src/pi/commands.cjs');
const route={target:'codex',location:'cloud',billing:'subscription',online:true,authorized:true,model:'sample',
  effort:'low',tools:['text']};
const open=(project,extra={})=>runtime({project,budget:1,routes:[{...route,id:project,...extra}]});
const req={target:'codex',task:'one',prompt:'test'};
const query=project=>usage.query({project,scope:'project',details:true});
const permit=(c,j)=>{assert.ok(c.claim(j.id));assert.ok(c.permit(j.id))};
for(const how of ['preflight','not_sent','pause']){
  test('upgrade recovers a v1 budget exactly once for '+how,()=>{
    const project='old'+how,r=open(project),{c}=r;
    const j=c.reserve(req);
    if(how==='preflight'){c.claim(j.id);c.receive(j.id,{state:'blocked',reason:'login_unconfirmed'})}
    if(how==='pause'){c.pause(true);c.pause(false)}
    if(how==='not_sent'){
      permit(c,j);c.receive(j.id,{state:'unknown'});
      c.reconcile(j.id,{state:'not_sent',evidence:'checked',confirmed:true});
    }
    // RC1 charged a preflight block and verified post-permit non-delivery.
    tx((get,put)=>{
      const k='pi:root:'+hash(JSON.stringify([project,'one'])),t=get(k);
      delete t.accounting;t.used=how==='pause'?0:1;put(k,t);
    });
    const d=open(project).c,n=d.reserve({...req,retry:true});assert.equal(n.attempt,2);
    permit(d,n);d.receive(n.id,{state:'failed',tokens:{total_tokens:17}});
    assert.throws(()=>open(project).c.reserve({...req,step:'extra'}),/budget/);
    assert.equal(query(project).metrics.total.full,17);
  });
}
test('interrupted original worker retains reliable counters through reconciliation, no second send',async()=>{
  const r=open('linux',{location:'linux'}),{c}=r;
  const j=c.reserve({...req,location:'linux',reason:'device'});
  c.claim(j.id);c.bindRoom(j.id,{room:'fixture',revision:1});c.permit(j.id);
  const original=bg.run,actions=[];
  bg.run=async(action,x)=>{
    actions.push(action);assert.equal(x.room,'fixture');
    return {turns:[{id:j.id,state:'failed',local:'cli_closed',tokens:{total_tokens:21},
      provider:{model:'observed'},finished:new Date().toISOString()}]};
  };
  try{
    const result=await r.inspect(j.id);
    assert.equal(result.state,'unknown');assert.equal(result.tokens.total_tokens,21);
    assert.throws(()=>c.reconcile(j.id,{confirmed:true,state:'not_sent',evidence:'sample'}));
    c.reconcile(j.id,{confirmed:true,state:'failed',evidence:'sample'});
    assert.equal(query('linux').metrics.total.full,21);assert.equal(query('linux').models[0].model,'observed');
    assert.deepEqual(actions,['status']);
  }finally{bg.run=original}
});
test('a stale failure keeps its actual outcome when verified counts arrive',async()=>{
  const project='late',r=open(project),{c}=r;
  const j=c.reserve(req);permit(c,j);c.revise(j.task,1);
  assert.equal(c.receive(j.id,{state:'failed'}).state,'stale');
  const record=tokens=>command(r,'counts '+JSON.stringify({id:j.id,tokens}),async()=>true);
  await assert.rejects(record({unknown_field:200}));
  await record({total_tokens:8});
  const v=query(project);
  assert.equal(v.pending,0);assert.equal(v.details[0].state,'failed');
  assert.equal(v.metrics.total.full,8);assert.equal(c.job(j.id).state,'stale');
});
