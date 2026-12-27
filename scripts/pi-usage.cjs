#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const mode=process.argv[2]||'example';
async function main(){
  if(mode==='probe'){
    if(!process.env.SUMMON_ROOM_HOME)throw Error('set isolated diagnostic home');
    const r=await require('../src/pi/probe.cjs').meter();
    console.log('AGY receipt',r.state);
    const u=require('../src/pi/usage.cjs');
    console.log(u.format(u.query({project:'diagnostic',task:'probe',scope:'task'})));
    return;
  }
  if(mode==='matrix')return matrix();
  if(mode!=='example')throw Error('choose example, matrix or probe');
  process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-usage-example-'));
  const u=require('../src/pi/usage.cjs'),f=require('../usage.example.json');
  for(const e of f.events)u.record(e);
  for(const scope of ['task','overhead']){
    console.log('/usage '+scope+' review   (synthetic)');
    console.log(u.format(u.query({...f.query,scope})));
  }
}
main().catch(e=>{console.error(mode==='matrix'?e:'usage data unavailable');process.exitCode=1});

// Cross-check the ordinary CLI and the installed Pi RPC UI against explicit
// hand sums, not the formatter or the example's own expected-results object.
async function matrix(){
  const assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
  const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-usage-rpc-'));
  const file=path.join(home,'routes.json'),project='meter',other='across';
  const cfg={project,workspace:[project,other],timezone:new Date().getUTCHours()===23?'Asia/Shanghai':'UTC',routes:[]};
  fs.writeFileSync(file,JSON.stringify(cfg));
  const env={...require('../src/summon.cjs').systemEnv(),HOME:home,USERPROFILE:home,TEMP:home,TMP:home,TMPDIR:home,
    PI_OFFLINE:'1',PI_CODING_AGENT_DIR:path.join(home,'pi'),SUMMON_ROOM_HOME:home,SUMMON_PI_CONFIG:file};
  const u=require('../src/pi/usage.cjs'),{controller}=require('../src/pi/control.cjs');
  const c=controller(cfg),session=c.preferences().session,at=Date.now();
  const events=require('../usage.example.json').events;
  const log=e=>u.record({...e,at,project,session:e.background?'side':session});
  for(const e of events)log(e);
  u.record({...events[0],at,project:other,tokens:{total_tokens:17}});
  const pi=require('./pi-lead.cjs').client(env);
  const base={task:'review',phase:'execute',target:'agy',model:'sample',source:'native',state:'returned'};
  const observation=(localId,tokens,extra={})=>log({...base,localId,tokens,...extra});
  try{
    for(const pass of ['complete','disputed','corrected']){
      if(pass==='disputed'){
        for(const parent of ['review','outside'])observation('two-parents',{total:20},{task:'unassigned',parent});
        for(const n of [0,12,12])observation('two-totals',{total:n});
        observation('omitted',{});
      }else if(pass==='corrected'){
        observation('two-parents',{total:20},{task:'unassigned',parent:'review',revision:1});
        observation('two-totals',{total:7},{revision:1});
        observation('omitted',{total:0},{revision:1});
      }
      for(const scope of ['default','session','task','today','overhead']){
        const args=scope==='default'?[]:scope==='task'||scope==='overhead'?[scope,'review']:[scope];
        const p=spawnSync(process.execPath,[path.resolve(__dirname,'../src/pi/cli.cjs'),'usage',...args,'--json'],
          {env,cwd:home,windowsHide:true,timeout:15000,encoding:'utf8'});
        assert.equal(p.status,0,p.stderr);
        const j=JSON.parse(p.stdout),ui=await pi.say(['/usage',...args].join(' '),new RegExp('^用量 '+scope+' '));
        const extra=Number(scope==='today'),front=scope==='session',disputed=pass==='disputed',fixed=pass==='corrected';
        const known=(front?1200:2600)+17*extra+(fixed?27:0);
        const calls=(front?1:4)+extra+(fixed?3:Number(disputed));
        const pending=disputed?2:0,covered=calls-Number(disputed);
        // A disputed parent or terminal value makes the full denominator
        // unknowable, even when a subset of attributable calls is countable.
        const denominator=disputed?'UNKNOWN':calls;
        assert.equal(j.scope,scope);assert.equal(j.calls,calls);assert.equal(j.pending,pending);
        assert.equal(j.metrics.total.covered,covered);assert.equal(j.metrics.total.expected,denominator);
        assert.equal(j.metrics.total.known,known);assert.equal(j.metrics.total.full,disputed?'UNKNOWN':known);
        assert.equal(j.allocationPending,Number(disputed));assert.equal(j.countDisputes,Number(disputed));
        assert.equal(j.inFlight,0);assert.equal(j.metrics.input.known,front?1000:2100);
        assert.equal(j.metrics.output.known,front?200:400);assert.equal(j.hit.percent,front?80:76.19);
        if(disputed&&j.ledger){
          assert.equal(j.ledger.total.known,known+20);assert.equal(j.unallocated.total.known,20);
          assert.equal(j.ledger.total.full,'UNKNOWN');
        }
        assert.ok(ui.includes('已结束 '+calls)&&ui.includes('待核 '+pending));
        assert.ok(ui.includes('Total '+known+' ['+covered+'/'+denominator+']'));
        assert.equal(ui.includes('归属待核 1'),disputed);
        assert.equal(ui.includes('用量待核 1'),disputed);
        if(scope==='overhead'){
          assert.equal(j.coordination.metrics.total.known,1200);
          for(const [label,n] of [['协调合计',1200],['执行',fixed?1327:1300],['独立复核',30],['返工',70]])
            assert.ok(new RegExp(label+' · \\d+ 次 · Token '+n).test(ui),label);
        }
        assert.doesNotMatch(p.stdout+ui,/two-parents|two-totals|omitted|unassigned|demo-\d|example-window|[A-Z]:\\/i);
        console.log(JSON.stringify({pass,scope,expected:{calls,covered,known,pending,denominator},ui,json:j}));
      }
    }
    assert.equal(c.status().recent.length,0);
  }finally{await pi.stop()}
}
