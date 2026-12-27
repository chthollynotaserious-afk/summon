'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-policy-'));
const {controller}=require('../src/pi/control.cjs'),quota=require('../src/pi/quota.cjs');
const {widget}=require('../src/pi/commands.cjs');
const base={target:'codex',model:'sample',effort:'low',location:'cloud',online:true,authorized:true,
  billing:'subscription',tools:['text']};
const route=(pool,extra={})=>({...base,id:'route-'+pool,pool,...extra});
const open=(project,pool,extra)=>controller({project,routes:[route(pool,extra)]});
const fixed=Date.now()-10000;
const cap=(remaining,observedAt=fixed,extra={})=>({remaining,limit:5,source:'fixture',observedAt,
  resetAt:fixed+3600000,...extra});
const req={prompt:'test'};
const state=c=>c.status().routes[0];
const finish=(c,j)=>{assert.ok(c.claim(j.id));assert.ok(c.permit(j.id));c.receive(j.id,{state:'returned',output:'ok'})};
test('the same Go cap survives omitted readings, new projects, changed route ids and both client roles',()=>{
  const ds={target:'ds',location:'local',model:'opencode-go/deepseek-v4-pro'};
  const a=open('cap1','go',{...ds,quota:cap(1)}),q={...req,target:'ds',general:true,location:'local',reason:'local-cli'};
  finish(a,a.reserve(q));assert.equal(state(a).state,'exhausted');
  const b=open('cap2','go',ds),k=open('cap3','Go',{id:'new',target:'kimi',location:'local',model:'opencode-go/kimi-k3.2-flash'});
  assert.equal(state(b).state,'exhausted');assert.equal(state(k).state,'exhausted');
  assert.throws(()=>b.reserve(q),/quota_exhausted/);
  assert.equal(state(open('unrelated','independent')).state,'idle');
});
test('refused or stale readings stay binding until a newer trustworthy snapshot replaces them',()=>{
  const missing=open('other','cap');
  assert.throws(()=>open('denied','cap',{quota:cap(0)}).reserve(req));
  assert.throws(()=>missing.reserve(req),/quota_exhausted/);
  assert.throws(()=>open('past','cap',{quota:cap(4,fixed-100)}).reserve(req));
  assert.equal(state(open('tie','cap',{quota:cap(1)})).reason,'quota_conflict');
  assert.throws(()=>missing.reserve(req),/quota_conflict/);
  const renewed=open('new','cap',{quota:cap(1,fixed+100)});
  assert.equal(state(renewed).quota.available,1);
  finish(missing,missing.reserve(req));
  assert.throws(()=>renewed.reserve(req),/exhausted/);
  const stale=open('stale','old',{quota:cap(2,fixed,{maxAgeMs:20})});
  assert.throws(()=>stale.reserve(req),/quota_stale/);
  assert.throws(()=>open('stale2','old').reserve(req),/quota_stale/);
});
test('permit rechecks a pool exhausted after reserve even in a worker configured without readings',()=>{
  const c=open('pending','late'),j=c.reserve(req);assert.ok(c.claim(j.id));
  const update=open('update','late',{quota:cap(0)});
  assert.equal(state(update).quota.available,0);
  assert.equal(c.permit(j.id),false);
  c.receive(j.id,{state:'blocked'});
});
test('expiry cannot be erased or extended without a newer verified subscription observation',()=>{
  const expired=open('one','expired',{expiresAt:fixed,subscriptionObservedAt:fixed-2000});
  assert.equal(state(expired).state,'exhausted');
  const newer=fixed+3600000;
  for(const extra of [{},{expiresAt:newer},{expiresAt:newer,subscriptionObservedAt:fixed-3000}]){
    assert.throws(()=>open('two','expired',extra).reserve(req),/subscription_expired/);
  }
  const renew=open('renewed','expired',{expiresAt:newer,subscriptionObservedAt:fixed+100});
  finish(renew,renew.reserve(req));
  assert.equal(state(open('other','expired')).state,'idle');
});
test('project quota windows use conservative ties and mark superseded observations stale',async()=>{
  const t=Date.now()-1000;
  const c=open('A','agent',{target:'agy'});
  const fetch=n=>async()=>JSON.stringify({command:{data:{groups:[{buckets:['gemini-5h','gemini-weekly'].map(
    id=>({id,remaining_fraction:n,reset_time:new Date(t+60000).toISOString()}))}]}}});
  await quota.update('A',fetch(0),t);await quota.update('A',fetch(1),t);
  assert.equal(c.status().agyQuota.windows[0].remaining,0);assert.equal(state(c).state,'exhausted');
  assert.ok(!widget({c,config:{demo:false}}).join(' ').includes('100.0%'));
  await quota.update('B',fetch(.8),t+50);
  assert.equal(c.status().agyQuota.fresh,false);assert.equal(state(c).state,'exhausted'); // A still has a low weekly reading
  assert.ok(!widget({c,config:{demo:false}}).join(' ').includes('0.0%'));
  assert.equal(quota.snapshot('other'),null);
  await quota.update('A',fetch(.6),t+90);await quota.update('B',fetch(0),t+90);
  assert.equal(c.status().agyQuota.fresh,false);assert.equal(state(c).state,'exhausted');
  await quota.update('A',fetch(.7),t+120);assert.equal(state(c).state,'idle');
});
