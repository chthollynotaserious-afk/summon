'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-probe-'));
const bg=require('../src/background.cjs');
const probe=require('../src/pi/probe.cjs');
test('probe: one synthetic text, restart by original id, no automatic retry',async()=>{
  let calls=0;
  const run=async(action,q)=>{
    if(action==='send'){
      calls++;
      assert.equal(q.target,'agy');
      assert.equal(q.model,'gemini-4-neon-low');
      assert.equal(q.prompt,probe.prompt);
      assert.ok(!q.files&&!q.include&&!q.retain);
      return {state:'queued'};
    }
    if(action==='status')return {turns:[{id:q.id,state:'returned'}]};
    if(action==='result')return {state:'returned',output:'PI_OK_42'};
    return bg.run(action,q);
  };
  await assert.rejects(probe.start(run));
  process.env.SUMMON_PI_PROBE='neon-low-subscription-only';
  const pending=await probe.start(run);
  assert.equal(pending.state,'queued');
  assert.equal((await probe.start(run)).id,pending.id);
  const final=await probe.read(run);
  assert.equal(final.id,pending.id);
  assert.equal(final.output,'PI_OK_42');
  assert.equal(calls,1);
});
