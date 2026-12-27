#!/usr/bin/env node
'use strict';
// Optional terminal regression. All keystrokes land in private, synthetic Pi
// demo processes. No global configuration, real account or IDE is involved.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {spawn}=require('@lydell/node-pty'),{Terminal}=require('@xterm/headless');
const {systemEnv}=require('../src/summon.cjs');
async function run(cols,product=false,repair=false){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'summon-tty-')),rows=product?48:28;
  const terminal=new Terminal({cols,rows,allowProposedApi:true,scrollback:500});
  const processArgs=[path.resolve(__dirname,'pi-start.cjs')];
  const env=product?require('./pi-lead.cjs').fixture(home):
    {...systemEnv(),HOME:home,USERPROFILE:home,TEMP:home,TMP:home,TMPDIR:home};
  if(product){
    const suite=path.resolve(__dirname,'../tests/fixtures/pi-lead-accept.cjs');
    Object.assign(env,{SUMMON_PI_SUITE:suite,SUMMON_PI_SUITE_PROFILE:'currency',
      SUMMON_PI_SUITE_SHA256:require('node:crypto').createHash('sha256').update(fs.readFileSync(suite)).digest('hex')});
    require('./pi-lead.cjs').wire(home,require('../tests/fixtures/pi-lead-samples.cjs').sample(repair?'broken':'currency').output);
  }else processArgs.push('--demo');
  const child=spawn(process.execPath,processArgs,{cwd:home,cols,rows,useConpty:true,env:{...env,TERM:'xterm-256color'}});
  let done=false;
  child.onExit(()=>{done=true});
  child.onData(data=>terminal.write(data));
  terminal.onData(data=>{if(!done)child.write(data)});
  const dump=()=>{
    const b=terminal.buffer.active;
    return Array.from({length:b.length},(_,i)=>b.getLine(i).translateToString(true)).join('\n');
  };
  const screen=()=>dump().split('\n').slice(-rows).join('\n');
  const wait=async check=>{
    for(let i=0;i<180&&!done;i++){if(check(dump()))return;await delay(80)}
    throw Error('terminal condition not met at '+cols+' columns: '+check.toString());
  };
  const type=async s=>{child.write(s);await delay(300);child.write('\r');await delay(350)};
  try{
    if(product){
      const x=require('../tests/fixtures/pi-lead-matrix.json').cases.find(x=>x.scenario==='currency');
      await wait(s=>s.includes('sample')&&s.includes('ctx UNKNOWN'));
      await type('/work @ds '+x.input);
      await wait(s=>s.includes('候选未验收')&&s.includes(repair?'bad!!':'GBP'));
      if(repair){
        await type('/summon verify 1');
        await wait(()=>screen().includes('人工确认')&&screen().includes('预先审核'));
        child.write('\r');await wait(s=>s.includes('product tests failed'));
        const {wire}=require('./pi-lead.cjs');
        wire(home,require('../tests/fixtures/pi-lead-samples.cjs').sample('broken',true).output);
        const note='currency -- invalid value',revise='/summon revise #1 '+x.input+' -- '+note;
        const sent=()=>fs.readdirSync(home).filter(s=>s.endsWith('.lead-input'));
        await type(revise);await wait(()=>screen().includes('同单返工一次')&&screen().includes(note));
        child.write('\x1b');await wait(()=>!screen().includes('人工确认'));
        assert.equal(sent().length,1);
        await type(revise);await wait(()=>screen().includes('同单返工一次')&&screen().includes(note));
        child.write('\r');await wait(s=>s.includes('[ds #2]')&&s.includes('GBP'));
        assert.equal(sent().length,2);
        const packets=sent().map(file=>fs.readFileSync(path.join(home,file),'utf8'));
        assert.ok(packets.every(s=>s.endsWith(x.input)));
        assert.equal(packets.filter(s=>s.includes(note)).length,1);
        await type('/summon verify 2');
        await wait(()=>screen().includes('人工确认')&&screen().includes('预先审核'));
        child.write('\r');await wait(s=>s.includes('"state": "verified"'));
        await type('/summon review 2');await wait(()=>screen().includes('人工确认')&&screen().includes('必测项'));
        child.write('\r');await wait(s=>s.includes('"accepted": true'));
        await type('/summon show 1');await wait(s=>s.includes('旧版 · 未验收'));
        await type('/summon show 2');await wait(s=>s.includes('证据支持 · 已验收'));
        assert.equal(sent().length,2);
        console.log('PASS '+cols+'x'+rows+': reject broken, cancel then revise #1 once with evidence, accept #2, stale #1, zero external requests');
        return;
      }
      await type('/summon verify 1');
      await wait(()=>screen().includes('人工确认')&&screen().includes('预先审核'));
      child.write('\r');await wait(s=>s.includes('"state": "verified"'));
      await type('/summon review 1');
      await wait(()=>screen().includes('人工确认')&&screen().includes('必测项'));
      child.write('\r');await wait(s=>s.includes('"accepted": true'));
      await type('/summon show 1');await wait(s=>s.includes('已验收'));
      assert.equal(fs.readdirSync(home).filter(s=>s.endsWith('.lead-input')).length,1);
      assert.equal(fs.readdirSync(path.join(home,'pi-candidates')).length,1);
      console.log('PASS '+cols+'x'+rows+': /work @ds -> /summon verify 1 -> review 1 -> show 1, one synthetic worker, zero external requests');
      return;
    }
    await wait(s=>s.includes('offline-demo')&&s.includes('ctx UNKNOWN'));
    if(cols===54){
      await type('/summon take claude');await wait(s=>s.includes('人工确认'));
      child.write('\r');await wait(s=>s.includes('claude 人工'));
      await type('/summon release claude 1');await wait(s=>s.includes('人工确认'));
      child.write('\r');await wait(s=>s.includes('"manual": false'));
      const record={action:'add',kind:'decision',source:'pi',topic:'sample',
        text:'START-001'+'合成样例'.repeat(117)+'END-999',evidence:['proof'],visibility:['agy']};
      await type('/summon memory '+JSON.stringify(record));
      await wait(()=>screen().includes('人工确认 1/2')&&screen().includes('START-001'));
      child.write('\r');
      await wait(()=>screen().includes('人工确认 2/2')&&screen().includes('END-999')&&screen().includes('["agy"]'));
      child.write('\x1b');
      await wait(()=>!screen().includes('人工确认 2/2'));
      const read=require('node:child_process').spawnSync(process.execPath,[path.resolve(__dirname,'../src/pi/cli.cjs'),'memory'],
        {cwd:home,env:{...systemEnv(),HOME:home,USERPROFILE:home,TEMP:home,TMP:home,TMPDIR:home,
          SUMMON_ROOM_HOME:path.join(home,'.summon','pi-demo'),SUMMON_PI_CONFIG:path.resolve(__dirname,'../config/pi.demo.example.json')},
          windowsHide:true,encoding:'utf8'});
      assert.equal(read.status,0);assert.deepEqual(JSON.parse(read.stdout).events,[]);
    }
    await type('/summon lock agy');await wait(s=>s.includes('锁定 agy'));
    await type('/summon ask hello-world');
    // Synchronize two submissions on a visible ticket, not the speed of
    // ConPTY. A delayed Return must never cause an automatic resubmission.
    await wait(s=>s.includes('[agy #1]')||/agy · [^\n]+ · #1/.test(s));
    await type('/summon work codex,claude synthetic');
    await wait(s=>s.includes('待阅2')&&s.includes('hello-world'));
    const result=dump();
    assert.ok(result.includes('[agy #1]'));
    assert.ok(result.includes('缓存UNKNOWN'));
    assert.ok(result.includes('IDE 仅手动接管'));
    assert.ok(!result.includes('待\n 阅'));
    assert.ok(!result.includes('[DEMO codex]'));
    await type('/summon show 2');
    await wait(s=>s.includes('待阅1')&&s.includes('[DEMO codex]'));
    console.log('PASS '+cols+'x28: focus, foreground, two receipts, short-ID open, footer'+
      (cols===54?', take/release epochs 1/2, preview pages 1/2 + 2/2, cancel without write':''));
  }finally{
    if(!done){child.write('\x03');await delay(220);child.write('\x03');await delay(900)}
    if(!done)child.kill();
    terminal.dispose();
  }
}
(async()=>{
  if(process.argv[2]!=='--work')for(const cols of [30,54,110])await run(cols);
  if(process.platform==='win32'){await run(110,true);await run(96,true,true)}
})().catch(e=>{console.error(e);process.exitCode=1});
