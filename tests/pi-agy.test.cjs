'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {observe,diagnose,report}=require('../src/pi/agy-tools.cjs');
process.env.SUMMON_LOCAL_CONFIG=require('node:path').join(__dirname,'empty.json');
const table='NAME          TYPE   STATUS   COMMAND/URL\ngoogle-drive  stdio  enabled  fixture-secret\nother  http  disabled  https://fixture-secret';
let response;
require('node:child_process').execFile=(exe,args,opts,cb)=>{
  const child=Object.assign(new EventEmitter(),{stdout:new EventEmitter()});
  child.stdin={on(){},end(){
    if(args[0]==='mcp')return cb(null,table);
    if(args[0]==='plugin')return cb(null,'[{"name":"calendar","enabled":true,"env":"fixture-secret"}]');
    child.emit('spawn');
    const raw=response[1];
    child.stdout.emit('data',raw.slice(0,9));
    child.stdout.emit('data',raw.slice(9));
    cb(...response);
  }};
  return child;
};
const {relay,agyInventory}=require('../src/summon.cjs');
test('native lists omit arguments, do not assert a Drive connection',async()=>{
  const s=await agyInventory(false);
  assert.match(s,/google-drive（已启用）.*other（已停用）/);
  assert.match(s,/calendar（已启用）/);
  assert.match(s,/连接和文件权限未知/);
  assert.doesNotMatch(s,/fixture-secret/);
  assert.match(report('bad','bad',true),/MCP · 未知\n插件 · 未知/);
});
test('only structured events produce bounded live progress',()=>{
  const codes=[],child={stdout:new EventEmitter()};
  observe(child,x=>codes.push(x));
  for(const s of ['bad','x'.repeat(70000),'{"event":"message","content":"tool_call google-drive"}',
    '{"event":"permission_request"}','{"step_update":{"tool_name":"mcp_google_drive_list"}}',
    '{"step":{"tool_name":"other","status":"COMPLETED"}}','{"event":"tool_result","tool_result":{"is_error":true}}'])
    child.stdout.emit('data',s+'\n');
  assert.deepEqual(codes,['auth','drive','reply','failure']);
});
test('fixed diagnostic codes separate auth, timeout, permission, plugins and network',()=>{
  for(const [s,k] of [['authentication required','auth'],['deadline exceeded','timeout'],['PERMISSION_DENIED','permission'],['MCP server disabled','plugin'],['ECONNREFUSED','network']])
    assert.equal(diagnose({},s+' fixture-secret'),'agy_'+k);
});
test('disposable relay reports progress and classifies malformed or failed replies without raw output',async()=>{
  const codes=[],run=()=>relay({authorized:true,target:'agy',mode:'raw',model:'fixture',effort:'low',prompt:'hello',disposable:true},null,false,x=>codes.push(x));
  response=[null,'{"event":"init"}\n{"event":"result","result":{"status":"SUCCESS","response":"ok"}}\n'];
  assert.equal((await run()).state,'returned');
  assert.deepEqual(codes,['starting','ready','reading']);
  response=[{},'{"event":"result","result":{"status":"PERMISSION_DENIED"}}','fixture-secret'];
  const failed=await run();
  assert.equal(failed.error,'agy_permission');
  assert.doesNotMatch(JSON.stringify(failed),/fixture-secret/);
  response=[null,'broken'];
  assert.equal((await run()).error,'invalid_receipt');
  response=[{killed:true},''];
  assert.equal((await run()).error,'agy_timeout');
});

