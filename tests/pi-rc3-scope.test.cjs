'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const test=require('node:test'),assert=require('node:assert/strict');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-scope-'));
const {ask,command,show}=require('../src/pi/commands.cjs');
const {runtime}=require('../src/pi/runtime.cjs'),wish=require('../src/wish.cjs');
const routes=['codex','claude'].map(target=>({id:target,target,effort:'low',model:'m',location:'cloud',
  tools:['text'],authorized:true,online:true,billing:'subscription'}));
const yes=async()=>true;
function capture(project){
  // A deliberately unsettled job in a different case must not occupy
  // this synthetic endpoint. Restarts of this project keep the same IDs.
  const r=runtime({project,routes:routes.map(t=>({...t,id:project+'-'+t.id}))}),{c}=r,seen=[];
  return {...r,seen,submit:async q=>{
    const j=c.reserve(q);seen.push(j);
    assert.ok(c.claim(j.id)&&c.permit(j.id));
    return c.receive(j.id,{state:'returned',output:'plan only'});
  }};
}
test('a scoped request never executes its text as a control action',async()=>{
  const r=capture('reserved-words');
  for(const cmd of ['lead chat 暂停','lead mixed 用量','lead work 恢复']){
    await command(r,cmd,yes);
    assert.equal(r.c.preferences().paused,false);
    assert.ok(r.seen.at(-1)?.prompt.endsWith(cmd.split(' ').at(-1)));
  }
  assert.equal(r.seen.length,3);
  await ask(r,'暂停');assert.equal(r.c.preferences().paused,true);
});
test('named and background products retain a literal payload and cannot self-approve plans even through submit',async()=>{
  const r=capture('raw-work');
  for(const message of ['work codex,claude 交付新工具','ask @codex 交付新工具',
    'submit '+JSON.stringify({target:'codex',prompt:'交付新工具',product:false,phase:'execute'})]){
    const tickets=[JSON.parse(await command(r,message,yes))].flat();
    for(const ticket of tickets){
      const j=r.c.job(ticket.id);
      assert.equal(r.seen.find(z=>z.id===j.id).prompt,'交付新工具');
      const data={id:j.id,version:j.version,digest:j.digest,tests:{run:'pass'}};
      await assert.rejects(command(r,'review '+JSON.stringify(data),yes));
      assert.ok(r.c.stage(j.id,j).file);
      await assert.rejects(command(r,'review '+JSON.stringify(data),yes));
      assert.match(show(r.c.job(j.id)),/未验收/);
    }
  }
  assert.equal(r.seen.length,4);
});
test('wrong goal and target cannot be smuggled into a rework request',async()=>{
  const r=capture('no-downgrade');
  await command(r,'lead work @codex 给出一份工作配置',yes);
  const j=r.seen.at(-1);
  r.c.revise(j.task,1);
  for(const change of [{target:'claude'},{prompt:'换一个任务'},{lead:'chat'},{lead:undefined}]){
    const q={prompt:'给出一份工作配置',lead:'work',target:'codex',task:j.task,...change};
    await assert.rejects(command(r,'submit '+JSON.stringify(q),yes));
  }
  assert.equal(r.seen.length,1);
});
test('pausing one request in Pi preserves unrelated jobs and does not clear a separate project stop',async()=>{
  const r=capture('task-stop'),j=r.c.reserve({prompt:'one',target:'codex',task:'one'}),
    k=r.c.reserve({prompt:'two',target:'claude',task:'two',background:true});
  assert.ok(r.c.claim(j.id)&&r.c.claim(k.id));
  const v=JSON.parse(await command(r,'pause '+j.number,yes));
  assert.equal(v.scope,'task');assert.equal(v.task,'one');assert.equal(v.paused,true);
  assert.equal(r.c.status().paused,false);assert.equal(r.c.job(j.id).reason,'paused_before_send');
  assert.equal(r.c.permit(j.id),false);assert.ok(r.c.permit(k.id));
  r.c.receive(k.id,{state:'returned',output:'unrelated'});
  const again=capture('task-stop');
  assert.throws(()=>again.c.reserve({task:'one',step:'new',prompt:'still stopped'}),/paused/);
  assert.match(await command(again,'status',yes),/单独暂停.*#1/);
  await command(again,'pause',yes);
  await command(again,'resume 1',yes);assert.ok(again.c.status().paused);
  assert.throws(()=>again.c.reserve({task:'one',step:'new',prompt:'global stop'}),/paused/);
  await command(again,'resume',yes);
  const n=again.c.reserve({task:'one',step:'new',prompt:'resumed',target:'codex'});
  assert.ok(again.c.claim(n.id)&&again.c.permit(n.id));
  await command(again,'pause '+n.number,yes);
  const done=again.c.receive(n.id,{state:'returned',output:'allowed to return'});
  assert.equal(done.state,'returned');
  assert.throws(()=>again.c.stage(n.id,done),/paused/);
  assert.throws(()=>again.c.revise(n.task,n.version),/paused/);
  assert.ok(again.c.stage(k.id,again.c.job(k.id)).file);
  await command(again,'resume '+n.number,yes);
  assert.ok(again.c.stage(n.id,done).file);
  await assert.rejects(command(again,'pause bogus',yes));
  assert.equal(again.c.status().paused,false);
});
