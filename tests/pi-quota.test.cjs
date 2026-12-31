'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-quota-'));
const q=require('../src/pi/quota.cjs');
const now=Date.now();
const bucket=(id,n)=>({id,remaining_fraction:n,reset_time:new Date(now+3600000).toISOString()});
const raw=rows=>JSON.stringify({command:{data:{groups:[{buckets:rows}]}},response:'not retained'});
test('AGY stores two independent fractional windows, stale readings never refill or become call counts',async()=>{
  const a=await q.update('p',async()=>raw([bucket('gemini-5h',0),bucket('gemini-weekly',.75),bucket('3p-weekly',1)]),now);
  assert.equal(a.windows.length,2);
  assert.equal(q.snapshot('p',now).exhausted,true);
  assert.equal(q.snapshot('p',now+600000).fresh,false);
  assert.equal(q.snapshot('p',now+600000).exhausted,true);
  assert.equal(q.snapshot('other',now),null);
  await assert.rejects(q.update('p',async()=>raw([bucket('gemini-5h',2)]),now));
  assert.equal(q.snapshot('p',now).exhausted,true);
  assert.ok(!JSON.stringify(a).includes('not retained'));
  assert.ok(!Object.hasOwn(a,'available'));
});

test('exhaustion after claim fences last dispatch and other projects without sharing detailed readings',async()=>{
  const {controller}=require('../src/pi/control.cjs');
  const routes=[{id:'agy',target:'agy',location:'cloud',model:'sample',effort:'low',
    tools:['text'],online:true,authorized:true,billing:'subscription'}];
  await q.update('p',async()=>raw([bucket('gemini-5h',.1),bucket('gemini-weekly',.75)]),now+1);
  const c=controller({project:'p',routes}),j=c.reserve({prompt:'ready'});
  c.claim(j.id);
  await q.update('p',async()=>raw([bucket('gemini-5h',0),bucket('gemini-weekly',.75)]),now+2);
  assert.equal(c.permit(j.id),false);c.receive(j.id,{state:'blocked'});
  assert.equal(controller({project:'other',routes}).status().routes[0].state,'exhausted');
  assert.equal(q.snapshot('other'),null);
});

test('Codex app-server reports used percent, reset in seconds, never infers a count',async()=>{
  const result=await q.updateCodex('test',async()=>({primary:{windowDurationMins:10080,
    usedPercent:4,resetsAt:Math.floor(now/1000)+3000},secondary:null}),now);
  assert.equal(result.windows[0].remaining,.96);
  assert.equal(result.windows[0].resetAt,(Math.floor(now/1000)+3000)*1000);
  assert.equal(result.windows[0].id,'weekly');
  await assert.rejects(q.updateCodex('test',async()=>({primary:{usedPercent:-2}}),now+1));
  assert.equal(result.fresh,true);
});

test('a changed pin blocks even a read-only refresh before launching AGY or Codex',async t=>{
  const old=process.env.SUMMON_PI_PIN_FILE;
  process.env.SUMMON_PI_PIN_FILE=path.join(process.env.SUMMON_ROOM_HOME,'fixture.json');
  const seen=[];
  t.mock.method(require('../src/pi/windows-pin.cjs'),'approved',target=>{seen.push(target);return false});
  try{
    await assert.rejects(q.update('blocked'),/AGY client changed/);
    await assert.rejects(q.updateCodex('blocked'),/Codex client changed/);
    assert.deepEqual(seen,['agy','codex']);
  }finally{
    if(old==null)delete process.env.SUMMON_PI_PIN_FILE;
    else process.env.SUMMON_PI_PIN_FILE=old;
  }
});
