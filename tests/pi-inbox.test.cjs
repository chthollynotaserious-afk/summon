'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-inbox-'));
const {runtime}=require('../src/pi/runtime.cjs'),{configure}=require('../src/pi/config.cjs');
const {command,widget,footer}=require('../src/pi/commands.cjs');
const config=configure({demo:true,project:'extra-long-project-trial-narrow-column'});
const r=runtime(config);
test('persistent short IDs and unread list, no background body until opened',async()=>{
  const c=r.c;
  c.focus('agy');
  const jobs=['codex','claude'].map(target=>c.reserve({target,prompt:'read',background:true}));
  jobs.forEach((j,i)=>{c.claim(j.id);c.permit(j.id);c.receive(j.id,{state:'returned',output:'private-'+i})});
  const fresh=runtime(config);
  assert.equal(fresh.c.status().unread.length,2);
  const inbox=await command(fresh,'');
  assert.match(inbox,/#1/);assert.match(inbox,/#2/);assert.doesNotMatch(inbox,/private-/);
  assert.match(await command(fresh,'show 1'),/private-0/);
  assert.match(await command(fresh,'show #1'),/private-0/);
  assert.equal(c.status().unread.length,1);assert.equal(c.status().focus,'agy');
  assert.match(await command(fresh,'show '+jobs[1].id),/private-1/);
  assert.equal(c.status().unread.length,0);
  const next=c.reserve({prompt:'more'});assert.equal(next.number,3);
});
test('30/54/110 column widget and footer never split UNKNOWN or clip the foreground',()=>{
  const width=s=>[...s].reduce((n,x)=>n+(x.codePointAt(0)>0x2fff?2:1),0);
  for(const n of [30,54,110]){
    const lines=widget(r,n);
    assert.ok(lines.every(s=>width(s)<n),lines.join('\n'));
    assert.ok(lines.length<=(n===30?6:n===54?4:2),lines.join('\n'));
    for(const token of ['agy','claude','codex','待阅','IDE','模拟'])assert.ok(lines.join('').includes(token));
    const f=footer('agy',{context:'UNKNOWN',input:'UNKNOWN',output:'UNKNOWN',hit:'UNKNOWN'},n);
    assert.ok(f.every(s=>width(s)<n));assert.equal(f.join('').match(/UNKNOWN/g).length,4);
    assert.ok(f.length<=(n===30?2:1));
  }
});
