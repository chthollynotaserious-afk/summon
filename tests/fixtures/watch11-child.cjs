'use strict';
// A separate Windows process per phase. The parent supplies a fresh test-only ledger.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const [home,mode]=process.argv.slice(2);
assert(/^watch11-/.test(path.basename(home))&&fs.existsSync(path.join(home,'child.fixture')));
process.env.SUMMON_ROOM_HOME=path.join(home,'child');
const {setup,desktop}=require('./pi-rework.cjs'),W=require('../../src/pi/watch-run.cjs');
const r=setup('windows11',{work:'received once',delay:mode==='detach'?250:0});
const log=event=>fs.appendFileSync(path.join(home,'child.log'),JSON.stringify({event,pid:process.pid,at:new Date().toISOString(),calls:W.latest(r)?.calls.length,status:W.latest(r)?.state})+'\n');
if(mode!=='resume'){
 const d={source:'child',revision:'1',budget:2,until:new Date(Date.now()+60000).toISOString(),
  items:[{id:'item',sourceId:mode,author:'work',allowed:true,goal:'offline '+mode}]};
 W.commit(r,W.preview(r,'default',d));
}
if(mode==='interrupt'){
 W.advance(r,()=>{});
 setImmediate(()=>{
  assert.equal(r.sent.length,1);assert.equal(r.c.job(r.sent[0].id).state,'returned');
  log('exit after receipt before acceptance');
 });
}else{
 fs.watch=()=>{throw Error('injected watcher failure')};
 const w=desktop(r);w.win.detach();log('detached, watcher unavailable');
 if(mode==='detach'){
  assert(!w.win.idle());
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,400);
 }
 const timer=setInterval(()=>{
  if(!W.latest(r).end)return;
  clearInterval(timer);clearTimeout(limit);w.win.close();log('reconciled');
  assert.equal(W.latest(r).state,'completed');assert.equal(r.sent.length,mode==='resume'?0:1);
 },100);
 const limit=setTimeout(()=>{throw Error('reconciliation timeout')},14000);
}
