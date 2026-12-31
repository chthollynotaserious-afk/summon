'use strict';
// This disposable owner deliberately exits while a journalled handoff is
// waiting to be published. There are no live routes and no user projects.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {tx,root}=require('../../src/store.cjs'),guard=require('../../src/pi/night-guard.cjs');
const {instance}=require('../../src/pi/desktop.cjs');
const mode=process.argv[2],config=require('../../src/pi/config.cjs').readConfig();
assert.equal(config.demo,true);assert.equal(config.project,'test-night-guard');
assert.match(root,/night-guard-[\w-]+[\\/]ledger$/);
const project=guard.projectId(config),pk='pi:desktop:'+project+':panels';
const hosted=mode==='hosted';
const lock=instance(config);assert.ok(lock.release);
const p={root:{task:require('node:crypto').randomUUID()},goal:'secret-fixture-prompt',continuous:true,group:'default',
  until:Date.now()+90000,got:[],parts:[],queue:[],missing:[],failed:[],at:0,round:1,spent:0,
  ending:{time:Date.now(),reason:'safe test ending',blocked:true,balances:'unavailable',tickets:[]}};
let watcher;
if(hosted){
  const W=require('../../src/pi/watch-run.cjs'),r=require('../../src/pi/runtime.cjs').runtime(config);
  const group=r.c.createGroup('独立群聊'),now=Date.now(),id=p.root.task,until=now+7500;
  // A dispatched unknown is intentionally still unresolved before the crash.
  // This is a disposable demo controller. No valid routes are involved.
  const run={runId:id,supervised:true,hosted:true,project:W.project(r),room:group.id,
    state:'running',directory:'',generation:r.c.board().generation,seq:1,budget:2,revision:'one',
    start:new Date(now).toISOString(),until,deadline:new Date(until).toISOString(),display:W.london(until),
    observation:{seconds:30,streams:['demo'],samples:1,gaps:0,slot:0,last:now,next:until,maxGapMs:0,probes:[]},
    items:[{id:'pending',goal:p.goal,state:'unknown',reason:'worker_missing'}],
    calls:[{number:1,item:'pending',state:'spent'}]};
  tx((get,put)=>{put(W.index(run.project,true),{id,seq:1});put('pi:watch11:'+id,run)});
  require('../../src/pi/watch-host.cjs').serve(r,id,msg=>assert.equal(msg,'recovered'));
}else{
  tx((get,put)=>put(pk,[p]));
  watcher=guard.supervisor(config,[],()=>{},m=>process.stderr.write(m),mode==='exhausted'?2:0);
  watcher.sync();
}
const dir=path.join(root,'night-logs'),start=Date.now();
let cycles=0;
const interval=setInterval(()=>{
  if(Date.now()-start>10000)process.exit(12);
  if(!fs.existsSync(dir)||!fs.readdirSync(dir).some(f=>fs.readFileSync(path.join(dir,f),'utf8').includes('"observing"')))return;
  if(mode==='cycles'){
    const journal=fs.readdirSync(dir).map(f=>fs.readFileSync(path.join(dir,f),'utf8')).join('');
    if((journal.match(/"observing"/g)||[]).length===cycles+1){
      tx((get,put,del)=>{del(pk);put('pi:desktop:'+project+':outcomes',[{task:p.root.task,handoff:true,blocked:true}])});
      watcher.sync();cycles++;
    }else if((journal.match(/"settled"/g)||[]).length===cycles&&tx(get=>!get(pk),true)){
      if(cycles===4){watcher.close();lock.release();process.exit(0)}
      p.root.task=require('node:crypto').randomUUID();
      tx((get,put)=>put(pk,[p]));
      watcher.sync();
    }
    return;
  }
  clearInterval(interval);
  if(mode==='clean'){watcher.close();lock.release();setTimeout(()=>process.exit(0),120);return}
  if(mode==='changed')fs.appendFileSync(process.env.SUMMON_PI_CONFIG,'\n');
  if(mode==='stop')tx((get,put,del)=>{
    del(pk);put('pi:desktop:'+project+':outcomes',[{task:p.root.task,handoff:true,blocked:true}]);
  });
  process.exit(47);
},60);
