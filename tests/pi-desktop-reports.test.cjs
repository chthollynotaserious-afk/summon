'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),os=require('node:os'),path=require('node:path'),fs=require('node:fs');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-report-'));
delete process.env.SUMMON_PI_PIN_FILE;
const R=require('../src/pi/desktop-reports.cjs'),C=require('../src/pi/commands.cjs'),V=require('../src/pi/chat-view.cjs');
const {hash,tx}=require('../src/store.cjs');
const revision=hash('fixture v2'),id='sum',d={digest:revision,pass:true,coverage:[id],note:'Only the requested field changed.'};
const job={state:'returned',number:24,version:1,id:'job-24',watch:'run',watchItem:id,group:'trial',position:'triage',
  target:'kimi',model:'test',effort:'high',output:JSON.stringify(d),started:1700000000000,finished:1700000006800};
job.digest=hash(job.output);
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
test('typed watch verdict reaches chat and the task record, without parsing it as a routing instruction',()=>{
 const a=V.assistant(job,job);
 assert.match(a.body,/判定通过/);assert.match(a.body,/requested field/);assert.ok(a.generated);
 assert.doesNotMatch(C.show(job,true),/没能读懂/);
 assert.equal(R.details(job).fields[0].body,'建议通过');
 const state={room:'trial',calls:[22,23,24].map(number=>({item:id,job:'job-'+number,number})),
  items:[{id,state:'accepted',evidence:{number:22,review:23,accept:24,digest:revision},
   product:{applied:false},history:[{number:22,stage:'author'},{number:23,stage:'review'},{number:24,stage:'accept'},
    {number:90,stage:'author'}].map(a=>({...a,state:'returned'}))}]};
 tx((get,put)=>put('pi:watch11:run',state));
 const {fields,technical,trail}=R.details(job);
 assert.deepEqual(trail.map(x=>[x.key,x.enabled]),[['22',true],['23',true],['24',false]]);
 assert.equal(fields[0].body,'验收通过');assert.equal(fields[0].stamp,'6.8 s');
 assert.equal(fields[1].body,d.note);assert.ok(fields.some(x=>/#22.*#23.*#24/.test(x.body)));
 assert.ok(fields.some(x=>x.body.includes('未写回项目')));assert.ok(technical.some(x=>x.body===revision));
 for(const j of [{...job,digest:'different'},{...job,group:'other'},{...job,id:'foreign'}])assert.notEqual(R.details(j).fields[0].body,'验收通过');
 const reject={...job,output:JSON.stringify({...d,pass:false})};
 assert.equal(R.details(reject).fields[0].body,'未通过');
 assert.match(V.chatReply(reject),/未通过/);
 assert.equal(R.parsed({...job,output:JSON.stringify({...d,coverage:['other']})}),undefined);
 assert.equal(R.parsed({...job,watch:undefined}),undefined);
 assert.match(C.show({...job,watch:undefined},true),/没能读懂/);
});
test('an abandoned watch ticket remains unresolved in the overview',()=>{
 const j={...job,state:'cancelled',output:undefined,reason:'abandoned'};
 tx((get,put)=>{const x=get('pi:watch11:run');x.items[0].state='unknown';put('pi:watch11:run',x)});
 assert.equal(R.details(j).fields[0].body,'结果待核实');assert.match(R.details(j).fields[1].body,/勿重复/);
 assert.equal(R.details({...j,state:'running'}).fields[0].body,'处理中');
 assert.equal(R.details({...job,position:'work',output:'**PARTIAL**'}).fields[0].body,'交付不完整');
});
test('quota cards group shared pools, preserve uncaptured readings and label stale or changed clients',()=>{
 const at=Date.now(),resetAt=+new Date(2027,0,6,1,48,0);
 const q=(id,remaining)=>({id,remaining,resetAt});
 const s={weeklyFloor:10,agyQuota:{at,fresh:false,windows:[q('gemini-5h',0.99),q('gemini-weekly',.887)]},
  codexQuota:{at,fresh:true,windows:[q('weekly',.09999)]},goQuota:{at,fresh:true,windows:[q('monthly',.73),q('weekly',.98)]},
  claudeQuota:{at,fresh:false,retainedWeeklyStop:true,windows:[]}};
 const r={c:{status:()=>s,settings:()=>({five:10})},config:{routes:[{target:'agy',clientIssue:'fingerprint'},{target:'ds'},{target:'kimi'}]}};
 const cards=R.pools(r);
 assert.equal(cards.length,4);
 assert.deepEqual(cards.map(x=>x.state),['held','changed','held','fresh']);
 assert.equal(cards[0].meters[0].tag,'<10%');assert.equal(cards[0].meters[0].subtitle,'01-06 01:48');
 assert.equal(cards[1].meters[0].title,'gemini-weekly');
 assert.ok(cards[1].meters.every(w=>!w.fresh));assert.equal(cards[2].meters[0].remaining,undefined);
 assert.equal(cards[3].meters.length,2);assert.equal(cards[3].meters[0].title,'weekly');
 delete r.config.routes[0].clientIssue;
 assert.equal(R.pools(r)[1].state,'stale');
 assert.equal(R.pools(r,['agy 暂不可用，保留上次限制'])[1].state,'unavailable');
 assert.equal(R.pools(r,['go 暂不可用，保留上次限制'])[3].meters[0].fresh,false);
});
test('no prior registration, no automatic executable enrollment',()=>{
 const pins=require('../src/pi/windows-pin.cjs');
 assert.equal(pins.renewAgy(),process.platform==='win32'?'policy':'unsupported');
 assert(!process.env.SUMMON_PI_PIN_FILE);
});
