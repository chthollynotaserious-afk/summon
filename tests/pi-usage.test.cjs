'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const home = process.env.SUMMON_ROOM_HOME = fs.mkdtempSync(path.join(os.tmpdir(),'pi-usage-'));
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
const {record,write,query,format,footer} = require('../src/pi/usage.cjs');
const {tx} = require('../src/store.cjs');
const fixture = require('../usage.example.json');
const now = Date.UTC(2026,11,25,21);
const common = {task:'task',session:'session',attempt:1,target:'codex',model:'example',
  location:'cloud',source:'pi',phase:'execute',at:now-6000};
const log = (project,localId,tokens,fields={}) => record({...common,project,localId,tokens,...fields});
const view = (project,extra={}) => query({project,scope:'project',timezone:'UTC',now,...extra});
const full = (project,extra) => view(project,extra).metrics.total.full;
const sums = (input,output,cache=0) => ({input_tokens:input,output_tokens:output,cached_input_tokens:cache});

test('empty read is local, read-only, and distinct from zero', () => {
  const report = view('empty');
  assert.equal(report.calls,0);
  assert.equal(report.metrics.input.known,'UNKNOWN');
  assert.equal(report.firstAt,'UNKNOWN');
  assert.equal(report.hit.percent,'UNKNOWN');
  assert.match(format(report),/UNKNOWN/);
  assert.equal(fs.existsSync(path.join(home,'room.sqlite')),false);
});

test('versioned JSON contract, all scopes use the same four hand-counted example calls', () => {
  for (const event of fixture.events) assert.equal(record(event).state,'recorded');
  const {expected} = fixture, report = query(fixture.query);
  assert.equal(report.version,1);
  assert.equal(report.scope,'task');
  assert.equal(report.calls,expected.calls);
  assert.deepEqual(report.metrics.total,expected.total);
  for (const [key,value] of Object.entries(expected.hit)) assert.equal(report.hit[key],value);
  assert.equal(report.coordination.metrics.total.full,expected.coordinationTotal);
  const cost = phase=>report.phases.find(row=>row.phase===phase).metrics.total.full;
  assert.equal(cost('execute'),expected.executionTotal);
  assert.equal(cost('review'),expected.reviewTotal);
  assert.equal(cost('rework'),expected.reworkTotal);
  assert.equal(report.phases.find(row=>row.phase==='execute').flagship.calls,0);
  assert.equal(report.phases.find(row=>row.phase==='plan').flagship.metrics.total.full,1200);
  assert.equal(report.phases.reduce((n,r)=>n+(r.metrics.total.known==='UNKNOWN'?0:r.metrics.total.known),0),2600);
  assert.equal(report.models.length,3);
  assert.equal(report.pools.length,3);
  assert.deepEqual(footer(fixture.footer),expected.footer);
  assert.equal(query({...fixture.query,scope:'session',session:'front'}).calls,1);
  const text = format(report);
  for (const label of ['Input','Output','Reasoning','Cache Read','Cache Write','Total','2600','2/4','76.19%']) {
    assert.ok(text.includes(label),label);
  }
  const overhead = format(query({...fixture.query,scope:'overhead'}));
  for (const word of ['协调','执行','复核','返工','旗舰','1200','1300','30','70']) assert.ok(overhead.includes(word),word);
  assert.deepEqual(JSON.parse(JSON.stringify(report)),report);
});

test('included and separate cache, included reasoning, true zero, unknown and inapplicable', () => {
  const [a,b] = fixture.events;
  record({...a,project:'included'});
  const first = view('included');
  assert.equal(first.metrics.input.full,1000);
  assert.equal(first.metrics.output.full,200);
  assert.equal(first.metrics.reasoning.full,60);
  assert.equal(first.metrics.cacheWrite.full,'N/A');
  assert.equal(first.metrics.total.full,1200);
  assert.equal(first.hit.percent,80);
  record({...b,project:'separate'});
  const next = view('separate');
  assert.equal(next.metrics.input.full,1100);
  assert.equal(next.metrics.total.full,1300);
  assert.equal(next.hit.percent,72.73);
  log('zero','a',sums(0,0));
  const zero = view('zero');
  assert.equal(zero.metrics.input.full,0);
  assert.equal(zero.metrics.total.full,0);
  assert.equal(zero.metrics.reasoning.known,'UNKNOWN');
  assert.equal(zero.hit.percent,'UNKNOWN');
  log('separate-reason','q',{input:100,output:40,reasoning:20,cacheRead:20},
    {target:'ds',semantics:{read:'included',write:'na',reasoning:'separate'}});
  assert.equal(full('separate-reason'),160);
  log('claude','c',{input_tokens:200,cache_read_input_tokens:800,cache_creation_input_tokens:100,output_tokens:200},
    {target:'claude'});
  assert.equal(full('claude'),1300);
  log('incomplete','n',{input_tokens:200,cache_read_input_tokens:800,output_tokens:200},{target:'claude'});
  assert.equal(full('incomplete'),'UNKNOWN');
});

test('hit rate is weighted; a subset never becomes whole-session coverage', () => {
  log('weighted','a',sums(100,2,100));
  log('weighted','b',sums(900,1,0));
  assert.equal(view('weighted').hit.percent,10);
  log('weighted','c',{input_tokens:300,output_tokens:40,cache_read_tokens:100},{target:'agy'});
  const report = view('weighted');
  assert.equal(report.hit.percent,10);
  assert.equal(report.hit.covered,2);
  assert.equal(report.hit.expected,3);
  assert.equal(footer({...common,project:'weighted',now}).hit,'UNKNOWN');
  log('bad-cache','d',sums(50,2,70));
  assert.equal(view('bad-cache').hit.percent,'UNKNOWN');
});

test('redacted AGY field shape and official totals have precedence without guessing overlap', () => {
  const raw = {input_tokens:21116,output_tokens:239,thinking_tokens:219,cache_read_tokens:0,total_tokens:21355};
  log('agy','a',raw,{target:'agy',model:null});
  const result = view('agy',{details:true});
  assert.equal(result.metrics.input.known,21116);
  assert.equal(result.metrics.output.known,239);
  assert.equal(result.metrics.reasoning.known,219);
  assert.equal(result.metrics.cacheRead.known,0);
  assert.equal(result.metrics.total.full,21355);
  assert.equal(result.models[0].model,'UNKNOWN');
  assert.equal(result.hit.percent,'UNKNOWN');
  assert.equal(result.details[0].semantics.read,'unknown');
  assert.deepEqual(result.details[0].native[0].tokens,raw);
  log('delta','b',{...sums(40,30),total_tokens:78});
  const diff = view('delta',{details:true});
  assert.equal(diff.metrics.total.full,78);
  assert.equal(diff.details[0].totalDelta,8);
  assert.match(format(diff),/差异/);
});

test('native and local identities bridge end receipts; snapshots, replays and duplicate observers count once', () => {
  const native = {provider:'provider',account:'anonymous',callId:'native-call'};
  for (const [i,n] of [10,40,100].entries()) {
    log('dupe','local',{output_tokens:n},{state:'snapshot',sequence:i+1,eventId:'s'+i});
  }
  assert.equal(view('dupe').inFlight,1);
  assert.equal(view('dupe').calls,0);
  const end = {source:'summon',...native,eventId:'end',state:'returned'};
  log('dupe','local',{output_tokens:100},end);
  assert.equal(log('dupe','local',{output_tokens:100},end).state,'duplicate');
  log('dupe','another',{output_tokens:100},{...end,source:'native'});
  log('dupe',undefined,{output_tokens:100},{...end,source:'pi'});
  log('dupe','local',{output_tokens:10},{state:'snapshot',sequence:1,at:now-1000});
  const result = view('dupe',{details:true});
  assert.equal(result.inFlight,0);
  assert.equal(result.calls,1);
  assert.equal(result.metrics.output.full,100);
  assert.ok(result.details[0].native.length>=3);
  log('dupe','fresh',{output_tokens:50},{...native,account:'another'});
  assert.equal(view('dupe').metrics.output.full,150);
});

test('unlinked receipts and conflicting terminal counts remain pending until an explicit correction', () => {
  assert.equal(log('unlinked',undefined,{total_tokens:20},{callId:'no-anonymous-scope'}).state,'pending');
  log('unlinked','valid',{total_tokens:5});
  const pending = view('unlinked');
  assert.equal(pending.pending,1);
  assert.equal(pending.metrics.total.known,5);
  assert.equal(pending.metrics.total.expected,'UNKNOWN');
  assert.equal(pending.metrics.total.full,'UNKNOWN');
  log('conflict','key',{total_tokens:10},{eventId:'x'});
  log('conflict','key',{total_tokens:50},{eventId:'x'});
  assert.equal(view('conflict').pending,1);
  assert.equal(full('conflict'),'UNKNOWN');
  log('conflict','key',{total_tokens:60},{revision:1,eventId:'correction'});
  assert.equal(full('conflict'),60);
  assert.equal(view('conflict').pending,0);
  assert.ok(view('conflict',{details:true}).details[0].native.length>=3);
});

test('failed, cancelled and timed out calls counts survive; retries and recursive task membership', () => {
  log('retry','a',{total_tokens:30},{task:'root',state:'failed',room:'one',attempt:1});
  log('retry','b',{total_tokens:70},{task:'child',parent:'root',room:'two',attempt:2});
  log('retry','c',undefined,{task:'leaf',parent:'child',room:'three',state:'missing',attempt:3});
  log('retry','z',{total_tokens:100},{task:'root',mode:'aggregate'});
  log('retry','other',{total_tokens:400},{task:'elsewhere'});
  const report = view('retry',{scope:'task',task:'root'});
  assert.equal(report.calls,3);
  assert.equal(report.excludedAggregates,1);
  assert.deepEqual(report.metrics.total,{known:100,covered:2,expected:3,na:0,full:'UNKNOWN'});
  assert.match(format(report),/2\/3/);
  assert.match(format(report),/UNKNOWN/);
  log('retry','c',{total_tokens:8},{task:'leaf',parent:'child',state:'timeout',attempt:3});
  log('retry','d',{total_tokens:2},{task:'extra',root:'root',state:'cancelled',attempt:4});
  assert.equal(full('retry',{scope:'task',task:'root'}),110);
  assert.equal(full('retry',{scope:'overhead',task:'root'}),110);
});

test('cumulative streams are differenced by sequence across sessions; rollback needs a reset', () => {
  const add = (sequence,n,extra={})=>log('stream','id-'+sequence,{total_tokens:n},{
    stream:'meter',sequence,mode:'cumulative',session:'session-'+sequence,...extra
  });
  add(3,90);
  assert.equal(view('stream').pending,1);
  add(1,10);
  add(2,50);
  assert.equal(full('stream'),90);
  assert.equal(full('stream',{scope:'session',session:'session-3'}),40);
  add(4,5);
  assert.equal(view('stream').pending,1);
  assert.equal(view('stream').metrics.total.known,90);
  add(4,5,{revision:1,reset:true});
  add(5,15);
  assert.equal(full('stream'),105);
});

test('calendar boundaries use completion time, Monday and local DST; project isolation and workspace scope', () => {
  const when = iso=>Date.parse(iso);
  const sunday = when('2026-11-01T07:00:00Z');
  const add = (id,iso,n,fields={})=>log('dates',id,{total_tokens:n},{at:when(iso),...fields});
  add('sat','2026-11-01T03:59:59Z',100);
  add('cross','2026-11-01T03:59:59Z',10,{state:'running'});
  add('cross','2026-11-01T04:00:00Z',10);
  add('first','2026-11-01T05:30:00Z',20);
  add('second','2026-11-01T06:30:00Z',30);
  add('started','2026-11-01T06:59:00Z',10,{state:'running'});
  log('another','other',{total_tokens:2},{at:sunday});
  const opts = {now:sunday,timezone:'America/New_York',scope:'default',workspace:['dates','another']};
  const today = view('dates',opts);
  assert.equal(today.metrics.total.full,60);
  assert.equal(today.inFlight,1);
  assert.equal(today.from,'2026-11-01T04:00:00.000Z');
  assert.equal(full('dates',{...opts,scope:'today'}),62);
  assert.equal(full('dates',{...opts,scope:'week'}),162);
  assert.equal(full('dates',{...opts,scope:'project'}),160);
  add('mon','2026-11-02T05:00:00Z',4);
  const monday = view('dates',{...opts,scope:'week',now:when('2026-11-02T05:15:00Z')});
  assert.equal(monday.from,'2026-11-02T05:00:00.000Z');
  assert.equal(monday.metrics.total.full,4);
  const spring = view('dates',{...opts,now:when('2026-03-08T17:00:00Z')});
  assert.equal(spring.from,'2026-03-08T05:00:00.000Z');
  assert.equal(query({project:'dates'}).timezoneSource,'system');
  assert.throws(()=>view('dates',{timezone:'bad/time'}),/timezone/);
  assert.throws(()=>view('dates',{scope:'task'}));
  assert.throws(()=>view('dates',{scope:'session'}));
});

test('footer separates foreground session, focus, compaction and actual model from cumulative usage', () => {
  const context = {used:100,capacity:500,window:'window-a'};
  const q = {...common,project:'focus',window:context.window,now};
  log('focus','active',sums(1000,20),{context});
  log('focus','side',sums(800,800),{background:true,at:now-2000});
  assert.equal(footer(q).context,'20%');
  assert.equal(footer(q).input,1000);
  for (const extra of [{window:'other'},{target:'claude'},{model:'different'},{window:undefined}]) {
    assert.equal(footer({...q,...extra}).context,'UNKNOWN');
  }
  log('focus','new',sums(300,100),{at:now-1000,context:{...context,used:50,window:'b'}});
  assert.equal(footer(q).context,'UNKNOWN');
  assert.equal(footer({...q,window:'b'}).context,'10%');
  assert.equal(footer(q).input,1300);
  assert.equal(view('focus',{scope:'session',session:'session'}).calls,2);
});

test('Go pool once, multiple phases, unknown class blocks exact overhead percentage', () => {
  for (const [i,phase] of ['plan','handoff','discuss','execute','review','rework','unknown'].entries()) {
    log('overhead',String(i),{total_tokens:(i+1)*10},{
      pool:'go',target:i%2?'ds':'kimi',phase,flagship:false,bytes:100+i
    });
  }
  const report = view('overhead',{scope:'overhead',task:'task'});
  assert.equal(report.pools.length,1);
  assert.equal(report.pools[0].metrics.total.full,280);
  assert.equal(report.metrics.bytes.full,721);
  assert.equal(report.coordination.metrics.total.full,60);
  assert.equal(report.coordination.percent,'UNKNOWN');
  assert.equal(report.billing,'UNKNOWN');
  assert.equal(report.subscription,'UNKNOWN');
});

test('IDs and private payload never enter stored values, text, details or errors', () => {
  const marker = 'PRIVATE_fixture_0192';
  const secret = 'sk-secret_12345678901234567890';
  const event = {...common,project:marker,task:marker,localId:marker,session:marker,callId:marker,
    account:marker,provider:marker,model:secret,pool:'Bearer '+secret,eventId:marker,answer:marker,
    tokens:{...sums(10,20),secret:marker,prompt:secret,input_tokens_details:{comment:marker}},
    reasoning:secret,source:marker,context:{used:1,capacity:2,window:marker}};
  assert.equal(tx((get,put)=>write(get,put,event)).state,'recorded');
  const result = view(marker,{details:true});
  const storage = tx((_g,_p,_d,db)=>db.prepare('SELECT k,v FROM records').all(),true);
  const out = JSON.stringify({storage,result,text:format(result)});
  for (const value of [marker,secret]) assert.ok(!out.includes(value));
  assert.equal(result.metrics.total.full,30);
  assert.equal(record({...event,task:null}).state,'invalid');
  assert.equal(record({...event,at:-10}).state,'invalid');
  assert.equal(record({...event,project:null}).state,'invalid');
});

test('a verified non-delivery closes the reservation without charging usage or suppressing a real retry', () => {
  log('not-sent','first',undefined,{state:'running'});
  log('not-sent','first',undefined,{state:'unknown'});
  log('not-sent','first',undefined,{state:'not_sent'});
  log('not-sent','second',{total_tokens:42},{attempt:2});
  const result = view('not-sent');
  assert.equal(result.calls,1);
  assert.equal(result.inFlight,0);
  assert.equal(result.excludedNotSent,1);
  assert.equal(result.metrics.total.full,42);
  log('not-sent','first',{total_tokens:10});
  assert.equal(view('not-sent').pending,1);
  assert.equal(view('not-sent').metrics.total.known,42);
});

test('other raw aliases stay traceable; incompatible counters and incomplete input cannot appear exact', () => {
  const google = {promptTokenCount:120,candidatesTokenCount:50,thoughtsTokenCount:5,
    cachedContentTokenCount:40,totalTokenCount:175};
  log('google','first',google,{target:'agy'});
  const result = view('google',{details:true});
  assert.equal(result.metrics.total.full,175);
  assert.equal(result.metrics.input.known,120);
  assert.equal(result.metrics.input.full,'UNKNOWN');
  assert.equal(result.metrics.output.known,50);
  assert.equal(result.metrics.reasoning.known,5);
  assert.equal(result.hit.percent,'UNKNOWN');
  assert.deepEqual(result.details[0].native[0].tokens,google);
  log('chat','x',{prompt_tokens:13,completion_tokens:17,total_tokens:30});
  assert.equal(view('chat').metrics.input.known,13);
  assert.equal(view('chat').metrics.output.known,17);
  log('multi','dup',{input_tokens:100,prompt_tokens:200,output_tokens:50,total_tokens:250});
  assert.equal(view('multi').pending,1);
  assert.equal(full('multi'),'UNKNOWN');
  log('delta-neg','z',{...sums(200,10),total_tokens:200});
  assert.match(format(view('delta-neg')),/-10/);
});

test('starting metadata resists reclassification, late partial snapshots and corrections preserve audit evidence', () => {
  log('meta','q',undefined,{state:'running',at:now-8000,bytes:500,pool:'plan-a',phase:'handoff',flagship:true});
  log('meta','q',{total_tokens:55},{phase:'execute',flagship:false});
  const a=view('meta',{details:true});
  assert.equal(a.pools[0].pool,'plan-a');
  assert.equal(a.metrics.bytes.full,500);
  assert.equal(a.coordination.metrics.total.full,55);
  assert.equal(a.coordination.flagship.metrics.total.full,55);
  assert.equal(a.coordination.percent,100);
  assert.equal(a.details[0].phase,'handoff');
  log('meta','other',{total_tokens:20},{state:'failed',phase:'unknown'});
  assert.equal(view('meta').coordination.percent,'UNKNOWN');
  log('meta','q',sums(30,20),{state:'snapshot',at:now-10,sequence:2});
  assert.equal(full('meta'),75);
});

test('ambiguous official IDs remain distinct across accounts and detached events cannot poison valid zero counts', () => {
  const scope = {account:'one',provider:'example-p',callId:'shared'};
  log('native-id',undefined,{total_tokens:5},scope);
  log('native-id',undefined,{total_tokens:7},{...scope,account:'two'});
  log('native-id',undefined,{total_tokens:9},{...scope,provider:'another'});
  assert.equal(full('native-id'),21);
  log('native-id','x',{total_tokens:0},{eventId:'unexpected'});
  log('native-id','y',{total_tokens:50},{eventId:'unexpected'});
  assert.equal(view('native-id').pending,2);
  assert.equal(view('native-id').metrics.total.known,21);
});

test('placeholder identifiers never authorize account-level attribution or a reused context window', () => {
  for (const [i,x] of ['UNKNOWN','unknown','N/A','-'].entries()) {
    log('placeholder',x,{total_tokens:10+i},{account:x,callId:'same'});
  }
  assert.equal(view('placeholder').pending,4);
  assert.equal(view('placeholder').calls,0);
  log('window-sentinel','a',sums(10,20),{context:{window:'UNKNOWN',used:7,capacity:100}});
  assert.equal(footer({...common,project:'window-sentinel',window:'UNKNOWN',now}).context,'UNKNOWN');
});

test('an aggregate with no child details identifies a gap, without adding its claimed usage', () => {
  log('rollup','summary',{total_tokens:100},{task:'root',mode:'aggregate'});
  log('rollup','other',{total_tokens:25},{task:'elsewhere'});
  const before = view('rollup');
  assert.equal(before.metrics.total.known,25);
  assert.equal(before.metrics.total.expected,'UNKNOWN');
  assert.equal(before.unverifiedAggregates,1);
  log('rollup','a',{total_tokens:40},{task:'first',root:'root'});
  assert.equal(full('rollup'),'UNKNOWN');
  assert.equal(view('rollup').metrics.total.known,65);
  log('rollup','b',{total_tokens:60},{task:'second',parent:'first'});
  assert.equal(full('rollup'),125);
  assert.equal(view('rollup').unverifiedAggregates,0);
});

test('plain text breaks long summaries at metric boundaries for terminal display', () => {
  const text = format(query({...fixture.query,scope:'overhead'}));
  for (const line of text.split('\n')) assert.ok(line.replace(/[^\x00-\x7f]/g,'xx').length<=88,line);
});

test('malformed metadata cannot poison the project or hide a genuine conflict', () => {
  log('bad-meta','real',{total_tokens:20});
  for (const fields of [{revision:null},{revision:-1},{attempt:null},{attempt:0},
    {mode:null},{state:null},{state:'unexpected'},{at:NaN}]) {
    assert.equal(log('bad-meta','invalid',{total_tokens:90},fields).state,'invalid');
  }
  assert.equal(full('bad-meta'),20);
  log('bad-meta','ambiguous',{total_tokens:40},{mode:'aggregate'});
  log('bad-meta','ambiguous',{total_tokens:40},{mode:'call'});
  assert.equal(view('bad-meta').pending,1);
  assert.equal(view('bad-meta').metrics.total.known,20);
});
