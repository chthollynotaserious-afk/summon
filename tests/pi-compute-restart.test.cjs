'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
for(const fault of ['interrupt','disconnect','received','cross','single','normal']){
  test('desktop process restart / '+fault,t=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'desk-restart-'));
    t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
    const expires=String(Date.now()+120000);
    function child(stage){
      return require('node:child_process').spawnSync(process.execPath,[path.join(__dirname,'fixtures/compute-restart.cjs'),expires,stage,fault],
        {env:{...process.env,SUMMON_ROOM_HOME:root,SUMMON_WORKSPACE_HOME:path.join(root,'workspace')},encoding:'utf8',windowsHide:true,timeout:20000});
    }
    const first=child(['cross','single','normal'].includes(fault)?'interrupt':fault);
    assert.equal(first.status,fault==='disconnect'?44:fault==='received'?45:43,first.stderr+first.stdout);
    const second=child('recover');
    assert.equal(second.status,0,second.stderr);
    const result=JSON.parse(second.stdout);
    const events=fs.readFileSync(path.join(root,'events.txt'),'utf8').trim().split('\n');
    assert.equal(new Set(events).size,events.length);
    if(fault==='disconnect'){
      assert.equal(result.phase,'decision');assert.match(result.card,/需要你决策/);assert.equal(events.length,3);
    }else{
      assert.equal(result.phase,'delivered',JSON.stringify(result));
      const single=fault==='single';
      if(fault==='normal')assert.deepEqual(events.slice(0,2),['consent','manifest']);
      assert.deepEqual(result.steps.sort(),single?['main','summary','work']:fault==='cross'?['lead','main','summary','work']:['main','review','summary','work']);
      assert.match(result.card,/任务完成，已交付/);
      // All tickets survive. The Desk acceptance is shown just once, as
      // the verified handoff, while real member returns remain in the feed.
      assert.equal(result.total,single?4:5);
      assert.deepEqual(result.visible.map(x=>x.provider),single?['kimi','ds','kimi']:['kimi','ds','agy','kimi'],JSON.stringify(result));
      const [plan,work,review]=result.visible,final=result.visible.at(-1);
      assert.match(plan.body,/按材料完成 work/);
      assert.equal(work.subtitle,'Work · 实施');assert.match(work.body,/合成 7/);
      if(!single){assert.equal(review.subtitle,'Review · 独立复核');assert.match(review.body,/核对 7/)}
      assert.equal(final.handoff,true);assert.equal(final.body,result.card);
      assert.equal(events.filter(s=>s.startsWith('call')).length,single?3:4);
      assert.equal(events.filter(s=>s.startsWith('upload')).length,5);
    }
  });
}
