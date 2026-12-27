'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const dir=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-commands-'));
const file=process.env.SUMMON_PI_CONFIG=path.join(dir,'config.json');
fs.writeFileSync(file,JSON.stringify({project:'trial',demo:true,timezone:'Europe/London'}));
const {readConfig}=require('../src/pi/config.cjs'),{runtime}=require('../src/pi/runtime.cjs');
const {command,ask,usageQuery,widget}=require('../src/pi/commands.cjs');
const usage=require('../src/pi/usage.cjs');
const r=runtime(readConfig());
const cli=(...args)=>spawnSync(process.execPath,[path.resolve(__dirname,'../src/pi/cli.cjs'),...args],{encoding:'utf8'});
test('read-only usage CLI, absent DB and every scope, no fallback to providers',()=>{
  const empty=cli('usage','project','--json');
  assert.equal(empty.status,0,empty.stderr);assert.equal(JSON.parse(empty.stdout).calls,0);
  assert.ok(!fs.existsSync(path.join(dir,'room.sqlite')));
  const j=r.c.reserve({prompt:'no leak',task:'demo',target:'codex'});
  r.c.claim(j.id);r.c.permit(j.id);
  r.c.receive(j.id,{state:'returned',output:'answer not shared',provider:{model:'actual'},
    tokens:{input_tokens:1000,output_tokens:200,cached_input_tokens:800,reasoning_output_tokens:60}});
  for(const scope of ['', 'session','today','week','task','task demo','overhead demo','project']){
    const result=cli('usage',...scope.split(' ').filter(Boolean),'--json');
    assert.equal(result.status,0,result.stderr);assert.doesNotMatch(result.stdout,/no leak|answer not shared/);
    const row=JSON.parse(result.stdout);assert.equal(row.metrics.total.full,1200);
    assert.equal(row.models[0].model,'actual');assert.equal(row.hit.percent,80);
    assert.equal(row.timezone,'Europe/London');
    assert.equal(usageQuery(r,scope).metrics.total.full,1200);
  }
  assert.match(cli('usage','task').stdout,/Total 1200/);
  assert.match(cli('usage','overhead').stdout,/协调合计/);
  assert.notEqual(cli('usage','project','other').status,0);
});
test('foreground status and control stay local, named raw multiline, Work and Discuss target only',async()=>{
  const calls=[],stub={...r,submit:async q=>{calls.push(q);return {id:'fake'}}};
  await command(stub,'lock agy');await ask(stub,'状态');
  assert.equal(calls.length,0);assert.equal(r.c.status().focus,'agy');
  await ask(stub,'@codex first\nsecond');assert.equal(calls[0].target,'codex');
  assert.equal(calls[0].prompt,'first\nsecond');
  await command(stub,'work codex,claude test');assert.equal(calls.length,3);
  assert.equal(calls[1].task,calls[2].task);
  assert.ok(calls[1].background&&calls[2].background);
  await command(stub,'discuss agy,claude use A or B?');
  assert.deepEqual(calls.slice(-2).map(q=>[q.phase,q.target]),[['discuss','agy'],['discuss','claude']]);
  await assert.rejects(command(stub,'work codex,kimi test'));
  await assert.rejects(ask(stub,'@kimi hi'));
  await assert.rejects(ask(stub,'@unknown hi'));
  assert.equal(calls.length,5);
  assert.equal(r.c.status().focus,'agy');
  await command(stub,'auto');assert.equal(r.c.status().focus,'auto');
  const w=widget(stub,32).join('\n');
  assert.match(w,/trial/);assert.match(w,/codex/);assert.match(w,/UNKNOWN/);
});
test('memory decisions require a fresh human gesture and changed decisions invalidate a reply',async()=>{
  const q={action:'add',kind:'decision',topic:'plan',source:'native',text:'latest',evidence:['ticket1'],visibility:['agy']};
  await assert.rejects(command(r,'memory '+JSON.stringify(q)));
  assert.notEqual(cli('memory',JSON.stringify(q)).status,0);
  await command(r,'memory '+JSON.stringify(q),async()=>true);
  assert.match(await command(r,'memory'),/latest/);
  assert.match(r.c.reserve({target:'agy',prompt:'hello',includeMemory:true}).prompt,/latest/);
});
test('probe counts can be re-imported without reading any provider history',()=>{
  usage.record({localId:'original',project:'sample',task:'probe',at:Date.now(),target:'agy',
    tokens:{input_tokens:21116,output_tokens:239,thinking_tokens:219,cache_read_tokens:0,total_tokens:21355}});
  assert.equal(usage.query({project:'sample',scope:'task',task:'probe'}).metrics.total.full,21355);
});
