import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {once} from 'node:events';
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'monitor-test-'));
const {serve}=await import('./monitor.mjs');
const {default:store}=await import('../src/store.cjs');
const {default:monitor}=await import('../src/monitor.cjs');
test('loopback, no cross-origin or mutations; no session, body or filenames',async t=>{
 const server=serve(0);t.after(()=>server.close());await once(server,'listening');
 assert.equal(server.address().address,'127.0.0.1');
 const url='http://127.0.0.1:'+server.address().port;
 const headers={'x-summon-read':'1'};
 const get=async opts=>fetch(url+'/snapshot',opts);
 assert.equal((await get({})).status,404);
 assert.equal((await get({headers:{...headers,Origin:'https://other.example'}})).status,403);
 assert.equal((await get({method:'POST',headers})).status,403);
 assert.equal((await (await get({headers})).json()).rows.length,0);
 store.tx((_,put)=>put('cloud:test',{id:'demo',delivery:'unknown',created:'2000-01-01T00:00:00Z',session:'hidden_data',prompt:'hidden_data',files:[{path:'hidden_data'}]}));
 const res=await get({headers});
 assert.equal(res.headers.get('cache-control'),'no-store');
 const text=await res.text();assert.ok(!text.includes('hidden_data'));assert.equal(JSON.parse(text).rows[0].stale,true);
 assert.ok((await (await fetch(url)).text()).includes('Summon'));
});
test('local updates and terminal observations stay separate from delivery',()=>{
 store.tx((_,put)=>{
   monitor.mark(put,{id:'local',target:'codex',prompt:'private'},'running');
   put('cloud:final',{id:'closed',delivery:'unknown',closed:true,observed:{at:new Date().toISOString(),source:'web',state:'final'}});
 });
 const data=monitor.snapshot();
 assert.equal(data.rows.find(x=>x.id==='local').route,'local');
 const x=data.rows.find(x=>x.id==='closed');assert.equal(x.state,'final');assert.equal(x.delivery,'unknown');
 assert.equal(data.used,1);
});
test('goal and team are independent of job names, request and liveness',()=>{
 const id='GOAL-05',at=Date.now()-400000;
 store.tx((_,put)=>monitor.mark(put,{id,target:'agy',model:'gemini-4-neon-high',effort:'high'},'running'));
 const row=()=>monitor.snapshot().rows.find(r=>r.id===id);
 assert.equal(row().profile,undefined);
 const q={id,at,target:'agy',route:'local',verified:true,source:'cli',goal:'active',team:'swarm',members:3,effort:'medium',context:0};
 monitor.observe(q);
 assert.equal(row().profile.members,3);assert.equal(row().profile.stale,true);assert.equal(row().stale,false);
 assert.equal(row().effort,'high');assert.equal(row().profile.effort,'medium');
 for(const patch of [{},{at:Date.now(),team:'agent_teams'},{prompt:'hidden'},{at:Date.now(),target:'claude',team:'agent_teams'},{at:Date.now(),context:101}])assert.throws(()=>monitor.observe({...q,...patch}));
 monitor.observe({...q,at:Date.now(),goal:'completed',team:undefined,members:undefined});
 assert.equal(row().profile.team,undefined);assert.equal(row().closed,false);
});
test('browser hints are temporary, scoped and separate from ledger',async t=>{
 const {views}=await import('./monitor.mjs');
 const s=serve(0);t.after(()=>s.close());await once(s,'listening');
 const url='http://127.0.0.1:'+s.address().port+'/cloud-view';
 const key=store.hash('hidden_data'),payload={provider:'claude',rows:[{key,state:'running',model:'Opus 5.6',goal:true}]};
 const headers={'content-type':'application/json','X-Summon-View':'1',Origin:'chrome-extension://kkepnoedmdgoakpppgibdhceifhdmbam'};
 const send=(body,h=headers)=>fetch(url,{method:'POST',headers:h,body:JSON.stringify(body)});
 assert.equal((await send(payload,{...headers,Origin:'https://claude.ai'})).status,403);
 assert.equal((await send({...payload,prompt:'secret'})).status,400);
 assert.equal((await send(payload)).status,204);
 const feed=views(),now=Date.now();
 feed.receive(payload,now);
 const row=()=>feed.snapshot(now).rows.find(x=>x.id==='demo');
 assert.equal(row().live.state,'running');assert.equal(row().state,'unknown');
 assert.ok(!JSON.stringify(feed.snapshot(now)).includes(key));
 assert.equal(feed.snapshot(now+91000).sync.claude,'expired');
 assert.equal(row().live,undefined);
 store.tx((_,put)=>put('dispatch:demo',{id:'remote',target:'agy',route:'agy_remote',watchKey:key,state:'sending',started:now}));
 feed.receive({provider:'agy',rows:[{key,team:'Swarm',state:'waiting'}]},now);
 assert.equal(feed.snapshot(now).rows.find(x=>x.id==='remote').live.team,'Swarm');
 assert.equal(row().live,undefined);
});
test('quota cache: preserve zero, hide expired values and never disclose account data',async ()=>{
 const {quotas}=await import('./monitor.mjs');
 const now=Date.now(),dir=process.env.SUMMON_ROOM_HOME;
 const write=(k,v)=>fs.writeFileSync(path.join(dir,k+'.json'),JSON.stringify(v));
 assert.deepEqual(quotas(now,dir),[]);
 write('fetch-state',{claude:now,antigravity:now-1200001});
 const bars=[{label:'本周',used:0,group:'Gemini Models'},{label:'5 小时',used:0.5,reset:new Date(now-1).toISOString()},{label:'本周',used:null}];
 write('quota',{generated_at_utc:new Date(now).toISOString(),providers:['claude','antigravity','private'].map(id=>({id,status:'ok',sub:'private',bars}))});
 const q=quotas(now,dir);
 assert.equal(q[0].bars.length,2);assert.equal(q[0].bars[0].used,0);
 assert.equal(q[0].bars[0].stale,false);assert.equal(q[0].bars[1].stale,true);
 assert.equal(q[1].bars[0].stale,true);assert.ok(!JSON.stringify(q).includes('private'));
});
test('newest event first, closed tasks disappear, waiting retained, no slot widget',()=>{
 const html=fs.readFileSync(new URL('./monitor.html',import.meta.url),'utf8');
 const js=html.split('<script>')[1].split('</script>')[0];new Function(js);
 const list=new Function(js.slice(js.indexOf('function activeRows'),js.indexOf('function draw(){'))+';return activeRows')();
 const d={rows:[{state:'unknown',at:1},{state:'waiting',closed:true,at:4},{state:'running',at:2},{state:'final',closed:true,at:5}],thread:{state:'started',at:3,checked:9}};
 assert.deepEqual(list(d).map(x=>x.at),[4,3,2,1]);
 d.thread.state='turn_end';d.rows[2].closed=true;
 assert.deepEqual(list(d).map(x=>x.at),[4,1]);
 assert.doesNotMatch(html,/Claude 占位|id="slots"|id="usage"/);
});
test('remote watch rejects other hosts, reads metadata at most once per minute',async()=>{
 const {remoteWatch}=await import('./monitor.mjs');
 let calls=0;const fake=(cmd,args,opts,cb)=>{calls++;cb(null,JSON.stringify({model:'test',effort:'persistent',at:1,state:'started'}));return {stdin:{on(){},end(){}}}};
 const cfg={host:'summon-monitor',id:'d2aaf6d5-be00-4e44-b99a-d385accf890e',title:'Test'};
 assert.equal(remoteWatch({...cfg,host:'other'},fake)(),undefined);
 const check=remoteWatch(cfg,fake);check(1);check(5001);assert.equal(calls,1);
 assert.equal(check(61001).effort,'persistent');assert.equal(calls,2);
});

test('local lead uses only the selected thread and hides on end or archive',async()=>{
 const {leadWatch,withLead}=await import('./monitor.mjs');
 const q={id:'004fa313-2789-4143-8040-a098a8c209ad',title:'Lead'};
 let calls=0;
 const fake=(cmd,args,opts,cb)=>{
  assert.equal(cmd,'python');assert.deepEqual(args.slice(-3),['-',q.id,'local']);
  calls++;
  cb(null,JSON.stringify({model:'test',effort:'persistent',at:100,state:calls===1?'started':'turn_end'}));
  return {stdin:{on(){},end(){}}};
 };
 assert.equal(leadWatch({...q,host:'other'},fake)(),undefined);
 const check=leadWatch(q,fake);
 const old={rows:[{id:'x',at:10}]};
 const augmented=withLead(old,check(110));
 assert.equal(augmented.rows[0].id,'codex-lead');
 assert.equal(augmented.rows[0].profile.effort,'persistent');
 assert.equal(augmented.rows[0].state,'recent');
 assert.ok(!JSON.stringify(augmented).includes(q.id));
 check(200);assert.equal(calls,1);
 assert.strictEqual(withLead(old,check(10200)),old);
 for(const state of ['archived','stopped','turn_end'])assert.strictEqual(withLead(old,{state}),old);
 assert.equal(calls,2);
});
test('thread metadata rejects untrusted extra fields and displays a lost state',async()=>{
 const {leadWatch,withLead}=await import('./monitor.mjs');
 const check=leadWatch({id:'004fa313-2789-4143-8040-a098a8c209ad',title:'Lead'},
  (_cmd,_args,_opts,done)=>{
   done(null,JSON.stringify({model:'test',effort:'high',at:1,state:'started',body:'private'}));
   return {stdin:{on(){},end(){}}};
  });
 const result=withLead({rows:[]},check());
 assert.equal(result.rows[0].state,'lost');
 assert.ok(!JSON.stringify(result).includes('private'));
});

test('quota files publish independently, preserve prior time, never disclose private fields',async t=>{
 const {views,quotas}=await import('./monitor.mjs');
 const quotaDir=fs.mkdtempSync(path.join(process.env.SUMMON_ROOM_HOME,'q-'));
 const now=1_800_000_000_000,at=now-80_000;
 const write=(name,value)=>fs.writeFileSync(path.join(quotaDir,name+'.json'),'\uFEFF'+JSON.stringify(value));
 const publish=(time,used=43.2)=>write('quota',{generated_at_utc:new Date(time).toISOString(),providers:[
  {id:'claude',status:'ok',account:'ignore-me',bars:[
   {label:'5 小时',reset:new Date(now+45_000).toISOString(),used},
   {label:'本周',used:20,sub:'ignore-me'},
   {label:'本周',used:'0'},null,{label:'other',used:97}]},
  {id:'antigravity',status:'ok',bars:[
   {label:'5 小时',used:20,group:'Gemini Models',reset:'invalid'},
   {label:'本周',used:96,group:'Claude and GPT models'},
   {label:'本周',used:1,group:'ignore-me'}]}
 ]});
 const stamp=(claude,antigravity)=>write('fetch-state',{claude,antigravity});
 const read=views({quotaDir}).snapshot;
 publish(now-10_000);stamp(at,at);
 const first=read(now).quotas;
 assert.equal(first[0].bars.length,2);assert.equal(first[1].bars.length,2);
 assert.equal(first[1].bars[1].other,true);
 assert.doesNotMatch(JSON.stringify(first),/ignore-me|account|sub/);
 stamp(now+1,at);
 assert.equal(quotas(now+2,quotaDir)[0].at,null); // separate, cold reader
 const second=read(now+2).quotas;
 assert.equal(second[0].refreshing,true);assert.equal(second[0].at,at);
 assert.equal(second[1].refreshing,undefined);
 assert.ok(second[0].bars.every(b=>b.stale&&b.previousValid));
 stamp(now+1,now+21_000);
 const next=read(now+45_000).quotas;
 for(const p of next){
  assert.equal(p.at,at);assert.equal(p.refreshing,true);
  assert.deepEqual(p.bars.map(b=>[b.stale,b.previousValid]),[[true,false],[true,true]]);
 }
 publish(now+51_000,0);
 const done=read(now+52_000).quotas;
 assert.equal(done[0].at,now+1);assert.equal(done[0].refreshing,undefined);
 assert.equal(done[0].bars[0].used,0);assert.equal(done[0].bars[0].stale,true);
 assert.equal(done[1].bars[1].stale,false);
 fs.writeFileSync(path.join(quotaDir,'fetch-state.json'),'{');
 assert.deepEqual(read(now+55_000).quotas,[]);
 stamp(now+60_000,now+60_000);
 assert.ok(read(now+61_000).quotas.every(p=>p.at===null&&!p.refreshing));
});
test('no reuse after time reversal, provider failure, reset, timeout or changed payload',async()=>{
 const {createQuotaWindow}=await import('./monitor.mjs');
 const pub=1_800_000_000_000;
 const row=(at,used=5,status='ok')=>[{id:'claude',at:pub+at,status,bars:[{label:'本周',used,other:false,reset:null}]}];
 const init=()=>{const read=createQuotaWindow();read(pub,pub,row(-1000));return read};
 const r=init();
 assert.equal(r(pub+1001,pub,row(1001))[0].refreshing,true);
 assert.equal(r(pub+151001,pub,row(151001))[0].refreshing,true);
 assert.equal(r(pub+151002,pub,row(151002))[0].at,null); // repeated stamps cannot extend one wait
 for(const args of [[1999,0,row(1500)],[2001,0,row(1499)],[2001,-1,row(-1000)],
                     [2001,0,row(1500,0)],[2001,0,row(1500,50,'error')]]){
  const read=init();
  assert.equal(read(pub+2000,pub,row(1500))[0].refreshing,true);
  const frame=read(pub+args[0],pub+args[1],args[2])[0];
  assert.equal(frame.at,null);assert.equal(frame.refreshing,undefined);
  assert.ok(frame.bars.every(b=>b.stale&&!b.previousValid));
  assert.equal(read(pub+3000,pub,row(1500))[0].at,null);
 }
});


test('projection drops only confirmed older waits, preserving history and capacity',async()=>{
 const {views}=await import('./monitor.mjs');
 const at=Date.now()-2000,session='private_wait_projection';
 const add=(id,state,n)=>store.tx((_,put)=>put('cloud:'+id,{id,session,closed:state==='waiting',
  created:new Date(at+n).toISOString(),delivery:state}));
 add('first-wait','waiting',1);add('maybe-new','unknown',2);
 const screen=views({quotaDir:process.env.SUMMON_ROOM_HOME});
 const has=(d,id)=>d.rows.some(x=>x.id===id);
 assert.ok(has(screen.snapshot(),'first-wait'));
 add('new-queue','queued',3);
 const audit=monitor.snapshot(),shown=screen.snapshot();
 assert.ok(has(audit,'first-wait'));assert.ok(!has(shown,'first-wait'));
 assert.ok(has(shown,'maybe-new'));assert.ok(has(shown,'new-queue'));
 assert.equal(shown.total,audit.total);assert.equal(shown.used,audit.used);
 assert.ok(!JSON.stringify(shown).includes(session));
});
test('partial tab updates expire independently, reject rollbacks and isolate providers',async()=>{
 const {views}=await import('./monitor.mjs');
 const feed=views({quotaDir:process.env.SUMMON_ROOM_HOME}),key=store.hash('private_wait_projection');
 const at=Date.now()-500000;
 const send=(n,v)=>feed.receive({provider:'claude',rows:[{key,...v}]},at+n);
 const row=n=>feed.snapshot(at+n).rows.find(r=>r.id==='new-queue').live;
 send(0,{model:'Opus 5.6',context:88,effort:'高'});send(8000,{context:0,state:'running'});
 send(2000,{context:55,team:'Swarm'});send(8200,{});
 assert.deepEqual(row(90000),{at:at+8000,model:'Opus 5.6',effort:'高',context:0,state:'running'});
 assert.deepEqual(row(90001),{at:at+8000,context:0,state:'running'});
 assert.equal(row(98001),undefined);
 send(99000,{goal:true});assert.equal(row(98500),undefined);
 assert.equal(row(99001),undefined);
 assert.throws(()=>send(100000,{state:'final'}));
});
test('a pending wait survives a page full of newer closed jobs',async()=>{
 const {views}=await import('./monitor.mjs');
 const now=Date.now();
 store.tx((_,put)=>{
  put('cloud:lone',{id:'lone',closed:true,delivery:'waiting',created:new Date(now-500000).toISOString()});
  for(let i=0;i<105;i++)put('cloud:over'+i,{id:'over'+i,closed:true,delivery:'final',created:new Date(now-i).toISOString()});
 });
 const s=views({quotaDir:process.env.SUMMON_ROOM_HOME}).snapshot();
 assert.equal(s.rows.length,100);assert.ok(s.rows.find(x=>x.id==='lone'));
 assert.equal(monitor.snapshot().rows.some(x=>x.id==='lone'),false);
});
