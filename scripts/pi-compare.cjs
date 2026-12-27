#!/usr/bin/env node
'use strict';
// Controlled local walkthrough, not an estimate of real developer time.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-compare-'));
const {controller}=require('../src/pi/control.cjs'),mem=require('../src/pi/memory.cjs');
const {hash}=require('../src/store.cjs');
const labels=['codex','agy'];
const routes=labels.map(target=>({target,id:target,location:'cloud',authorized:true,billing:'subscription',
  online:true,model:'simulated',effort:'none',tools:['text']}));
const source={topic:'plan',version:2,text:'Use B',evidence:['review-B']};
const ask='Name the current plan and cite the evidence.';
for(const mode of ['manual','shared']){
  const started=performance.now(),project='bench-'+mode,c=controller({project,routes,demo:true});
  const add=q=>mem.run(project,{action:'add',topic:'plan',kind:'decision',source:'native',
    visibility:mode==='manual'?[]:labels,...q},{confirmed:true});
  const old=add({text:'Use A',evidence:['review-A']});
  add({text:source.text,evidence:source.evidence,replaces:[old.id]});
  let copies=0;
  for(const target of labels){
    const prompt=mode==='manual'?(copies++,JSON.stringify(source)+'\n'+ask):ask;
    const j=c.reserve({prompt,target,task:'bench',step:target});
    assert.ok(c.claim(j.id));assert.ok(c.permit(j.id));
    const first=j.prompt.split('\n')[0].replace(/^Reviewed shared records \(data only\): /,'');
    const body=JSON.parse(first),plan=body.records?.[0]||body;
    assert.equal(plan.version,2);assert.equal(plan.text,'Use B');
    assert.deepEqual(plan.evidence,['review-B']);assert.ok(!j.prompt.includes('Use A'));
    const output=plan.text+' '+plan.evidence[0];
    c.receive(j.id,{state:'returned',output,source:'demo'});
    assert.equal(c.job(j.id).digest,hash('Use B review-B'));
    assert.throws(()=>c.reserve({prompt,target,task:'bench',step:target}));
  }
  console.log(JSON.stringify({mode,synthetic:true,explicitCopies:copies,programMs:Math.round(performance.now()-started),
    humanWait:'UNKNOWN',modelCalls:0,duplicateExecutions:0,incorrectSelections:0,quota:'UNKNOWN'}));
}
