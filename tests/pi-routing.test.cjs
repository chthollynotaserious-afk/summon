'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {choose, describe} = require('../src/pi/routing.cjs');

const now = Date.UTC(2026, 11, 25);
const cloud = (target, fields = {}) => ({
  target, id:target, model:target==='kimi'?'opencode-go/kimi-k3.2-flash':'example', effort:'low', location:'cloud', tools:['read'],
  authorized:true, billing:'subscription', online:true, ...fields
});
const quota = (remaining, fields = {}) => ({
  remaining, limit:10, source:'synthetic', observedAt:now-1000, resetAt:now+3600000, ...fields
});
const use = (route, state, at = now) => ({
  route:route.id, target:route.target, pool:route.pool, state, at
});
const pick = (routes, request = {}, usage = []) => choose(routes, request, usage, now);
const inspect = (routes, usage = []) => describe(routes, usage, now);

test('cloud only unless explicitly local, no unauthorized change of target, model or tools', () => {
  const linux = cloud('codex',{id:'machine',location:'linux'});
  const remote = cloud('agy');
  const routes = [linux, remote];
  assert.equal(pick(routes), remote);
  assert.equal(pick(routes,{location:'linux'}), linux);
  for (const req of [{target:'codex'},{target:'agy',location:'linux'},{tools:['write']},
    {model:'different'},{effort:'max'},{allow:[]},{allow:['machine']},{location:'desktop'}]) {
    assert.throws(() => pick(routes,req));
  }
  for (const fields of [{online:false},{billing:'metered'},{authorized:false},{online:undefined}]) {
    assert.throws(() => pick([linux,{...remote,...fields}]));
  }
});

test('automatic routing respects all gates, focused session wins, no named fallback', () => {
  const good = cloud('claude');
  const others = [cloud('codex',{billing:undefined}),cloud('agy',{authorized:false})];
  assert.equal(pick([...others,good],{previous:'codex'}),good);
  assert.throws(() => pick([...others,good],{target:'codex'}),/codex.*billing/);
  assert.throws(() => pick([...others,good],{target:'agy'}),/agy.*authori/);
  const abundant = cloud('codex',{quota:quota(10)});
  const ongoing = cloud('agy',{quota:quota(2)});
  assert.equal(pick([abundant,ongoing],{previous:'agy'}),ongoing);
  assert.equal(pick([abundant,ongoing],{target:'codex',previous:'agy'}),abundant);
  assert.equal(pick([abundant,ongoing],{previous:'agy',allow:['codex']}),abundant);
  const offline = [good,abundant,ongoing].map(r=>({...r,online:false}));
  assert.deepEqual(inspect(offline).map(r=>r.state),['offline','offline','offline']);
  assert.throws(() => pick(offline), /offline/);
});

test('Go acceptance and general execution share the final slot, across both orderings and expiry', () => {
  const ds = cloud('ds',{pool:'go',quota:quota(1)});
  const kimi = cloud('kimi',{pool:'go'});
  const agy = cloud('agy');
  const routes = [ds,kimi,agy];
  const ask = {target:'kimi',acceptance:true};
  const work = {general:true};
  assert.equal(pick(routes),agy);
  assert.equal(pick(routes,work),ds);
  assert.equal(pick(routes,ask),kimi);
  assert.throws(()=>pick(routes,{target:'kimi',general:true}));
  assert.throws(()=>pick(routes,{target:'ds'}));
  assert.throws(()=>pick(routes,{target:'agy',acceptance:true}));
  for (const state of ['running','waiting','unknown','done']) {
    const held = [use(kimi,state)];
    assert.equal(pick(routes,work,held),agy);
    assert.throws(()=>pick(routes,{...work,target:'ds'},held),/exhausted/);
    assert.throws(()=>pick(routes,ask,[use(ds,state)]),/exhausted/);
    const {quota:q} = inspect(routes,held)[0];
    assert.equal(q.reserved,1);
    assert.equal(q.available,0);
  }
  const expired = [{...ds,expiresAt:now},kimi,agy];
  assert.equal(pick(expired,work),agy);
  assert.throws(()=>pick(expired,ask),/expired/);
  assert.deepEqual(inspect(expired).map(r=>r.state),['exhausted','exhausted','idle']);
});

test('Kimi and DS absent together leaves every authorized primary reachable', () => {
  const routes = ['codex','claude','agy'].map(t=>cloud(t));
  for (const r of routes) assert.equal(pick(routes,{target:r.target}),r);
  assert.equal(pick(routes,{general:true}),routes[0]);
  assert.throws(()=>pick(routes,{target:'ds',general:true}));
  assert.throws(()=>pick(routes,{target:'kimi',acceptance:true}));
});

test('uncertain occupancy survives old heartbeats, manual control fences the whole target', () => {
  const a = cloud('codex');
  const b = cloud('codex',{id:'separate'});
  const c = cloud('claude');
  for (const state of ['running','waiting','unknown','manual']) {
    const occupied = [use(a,state,1)];
    const status = inspect([a,b],occupied);
    assert.equal(status[0].state,state);
    assert.equal(status[1].state,state==='manual'?'manual':'idle');
    assert.equal(pick([a,b,c],{previous:a.id},occupied),c);
    assert.throws(()=>pick([a],{target:a.target},occupied));
  }
  assert.equal(pick([a,b],{},[use(a,'done')]),a);
});

test('newest pool reading supersedes older claims, unfinished reservations survive refresh', () => {
  const ds = cloud('ds',{quota:quota(8)});
  const kimi = cloud('kimi',{quota:quota(1,{observedAt:now-1})});
  const req = {target:'ds',general:true};
  const routes = [ds,kimi];
  assert.equal(inspect(routes)[0].quota.remaining,1);
  assert.equal(pick(routes,req,[use(kimi,'done',now-2)]),ds);
  for (const event of [use(kimi,'running',now-2),use(kimi,'done',now-1),use(kimi,'done')]) {
    assert.throws(()=>pick(routes,req,[event]),/exhausted/);
  }
  const exhausted = cloud('agy',{quota:quota(0)});
  const other = cloud('claude');
  assert.equal(pick([exhausted,other],{previous:'agy'}),other);
  assert.throws(()=>pick([exhausted,other],{allow:['agy']}),/exhausted/);
});

test('quota source and age are visible, no token conversion or automatic refill', () => {
  const fresh = cloud('codex',{quota:quota(6)});
  const detail = inspect([fresh])[0].quota;
  assert.equal(detail.fresh,true);
  assert.equal(detail.source,'synthetic');
  assert.equal(detail.observedAt,now-1000);
  assert.equal(detail.resetAt,now+3600000);
  assert.equal(detail.available,6);
  for (const q of [undefined, quota(8,{unit:'tokens'}), quota(8,{source:undefined}),
    quota(8,{observedAt:now+1}), quota(8,{remaining:11}), quota(8,{maxAgeMs:999}),
    quota(8,{resetAt:now})]) {
    const r = cloud('agy',{quota:q});
    const status = inspect([r])[0];
    assert.equal(status.quota.fresh,false);
    for (const key of ['remaining','available','limit']) assert.equal(status.quota[key],'UNKNOWN');
    if (q) assert.throws(()=>pick([r]));
    else assert.equal(pick([r]),r);
  }
  const before = cloud('agy',{quota:quota(0,{resetAt:now})});
  assert.throws(()=>pick([before]));
  const after = cloud('agy',{quota:quota(10,{observedAt:now})});
  assert.equal(pick([after]),after);
});

test('automatic balancing favors usable headroom, sooner resets, and less load, without mutation', () => {
  const low = cloud('codex',{quota:quota(2)});
  const much = cloud('agy',{quota:quota(9)});
  const soon = cloud('claude',{quota:quota(9,{resetAt:now+500})});
  assert.equal(pick([low,much]),much);
  assert.equal(pick([much,soon]),soon);
  const routes = [soon,much];
  const usage = [{...use(soon,'running'),route:'other'}];
  const snapshot = structuredClone({routes,usage});
  for (let i=0;i<3;++i) assert.equal(pick(routes,{},usage),much);
  assert.deepEqual({routes,usage},snapshot);
});

test('input mistakes fail closed and errors omit arbitrary data', () => {
  const a = cloud('codex');
  const privateData = 'private-value';
  assert.throws(()=>pick([a,a]));
  for (const req of [{target:privateData},{tools:privateData},{allow:privateData}]) {
    assert.throws(()=>pick([a],req),e=>!e.message.includes(privateData));
  }
});

test('Go aliases cannot split the pool, ambiguous snapshots do not depend on route order', () => {
  const ds = cloud('ds',{pool:'Go',quota:quota(1)});
  const kimi = cloud('kimi');
  assert.throws(()=>pick([ds,kimi],{general:true},[use(kimi,'running')]),/exhausted/);
  assert.throws(()=>pick([ds,kimi],{target:'kimi',acceptance:true},[use(ds,'done')]),/exhausted/);
  for (const other of [quota(2),quota(1,{unit:'tokens'}),quota(1,{maxAgeMs:1})]) {
    const pair = [ds,{...kimi,quota:other}];
    assert.throws(()=>pick(pair,{general:true}),/quota/);
    assert.throws(()=>pick(pair.reverse(),{general:true}),/quota/);
  }
});

test('disabled or malformed adapters are isolated from available peers', () => {
  const good = cloud('agy');
  for (const fields of [{disabled:true},{model:[]},{effort:' '},{tools:'read'},
    {billing:'unknown'},{quota:quota(3,{source:'unknown'})}]) {
    const bad = cloud('codex',fields);
    assert.equal(pick([bad,good]),good);
    assert.throws(()=>pick([bad,good],{target:'codex'}));
  }
});
