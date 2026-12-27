#!/usr/bin/env node
'use strict';
// Run against an installed real Pi CLI. No host credentials, model or remote endpoint.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),readline=require('node:readline');
const {spawn,spawnSync}=require('node:child_process'),assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const root=path.resolve(__dirname,'..');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'pi-smoke-'));
process.env.SUMMON_ROOM_HOME=home;
const {systemEnv}=require('../src/summon.cjs');
const {controller}=require('../src/pi/control.cjs');
const ledger=controller({project:'smoke',routes:[],demo:true});
const host=process.env.PI_ENTRY||path.join(root,'pi-host/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js');
const file=path.join(home,'config.json');
fs.writeFileSync(file,JSON.stringify({project:'smoke',demo:true}));
const env={...systemEnv(),PI_OFFLINE:'1',PI_CODING_AGENT_DIR:path.join(home,'pi'),HOME:home,USERPROFILE:home,
  TEMP:home,TMP:home,TMPDIR:home,SUMMON_ROOM_HOME:home,SUMMON_PI_CONFIG:file};
const until=async f=>{for(let i=0;i<180;i++){const v=f();if(v)return v;await delay(75)}throw Error('timeout')};
function client(on){
  const args=[host,'--mode','rpc','--no-session','--no-approve','--no-tools','--no-extensions','--no-mcp',
    '--no-skills','--no-prompt-templates','--no-context-files',...(on?['-e',path.join(root,'src/pi/extension.mjs')]:[])];
  const p=spawn(process.execPath,args,{env,cwd:home,windowsHide:true,stdio:['pipe','pipe','pipe']});
  const lines=[];let seq=0;
  readline.createInterface({input:p.stdout}).on('line',line=>{try{lines.push(JSON.parse(line))}catch{}});
  p.stderr.on('data',b=>process.stderr.write(b));
  const call=async(type,message)=>{
    const id='s'+(++seq);
    p.stdin.write(JSON.stringify({type,id,message})+'\n');
    const v=await until(()=>lines.find(e=>e.type==='response'&&e.id===id));
    assert.ok(v.success,v.error);
    if(message)assert.equal(v.data.disposition,'handled','must not start host model');
    return v.data;
  };
  // Worker notifications may interleave even before the response to this
  // request. Match the actual command output and inspect its job separately.
  const say=async(m,match)=>{
    const n=lines.length;await call('prompt',m);
    return until(()=>lines.slice(n).find(e=>e.method==='notify'&&typeof e.message==='string'&&match.test(e.message))?.message);
  };
  const stop=async()=>{
    p.stdin.end();await until(()=>p.exitCode!==null);
    assert.ok(!lines.some(e=>e.type==='agent_start'));
  };
  return {say,stop,lines,commands:async()=>(await call('get_commands')).commands.map(c=>c.name)};
}
let active;
(async()=>{
  assert.ok(fs.existsSync(host),'install pi-host first');
  const a=active=client(true);
  assert.ok((await a.commands()).includes('summon'),'extension not registered');
  assert.ok((await a.commands()).includes('usage'));
  assert.match(await a.say('/summon lock agy',/^锁定 agy$/),/agy/);
  const work=JSON.parse(await a.say('/summon work codex,claude background',/^\[\s*\{\s*"id"/));
  const front=JSON.parse(await a.say('/summon ask foreground\nstill typing',/^\{\s*"id"/));
  assert.equal(front.target,'agy');
  assert.equal(work.length,2);
  assert.ok(a.lines.some(e=>e.method==='setWidget'));
  assert.ok(a.lines.some(e=>e.method==='setStatus'));
  await a.stop();
  const b=active=client(false);
  assert.ok(!(await b.commands()).includes('summon'));
  await b.stop();
  const cli=spawnSync(process.execPath,[path.join(root,'src/background.cjs'),'list'],{env,cwd:home,encoding:'utf8'});
  assert.equal(cli.status,0);assert.deepEqual(JSON.parse(cli.stdout),[]);
  const c=active=client(true);
  assert.ok((await c.commands()).includes('summon'));
  const status=await c.say('/summon status',/IDE 自动识别/);
  assert.match(status,/agy/);
  for(const j of [...work,front]){
    await until(()=>ledger.job(j.id).state==='returned');
    const result=await c.say('/summon show '+j.id,new RegExp('^'+j.target+' · returned · '+j.id+' '));
    assert.match(result,/returned/);assert.ok(result.includes('[DEMO '+j.target+']'));
    if(j===front)assert.ok(result.includes('foreground\nstill typing'));
  }
  assert.match(await c.say('/usage task '+work[0].task,/已结束 2/),/已结束 2/);
  assert.match(await c.say('/usage overhead '+work[0].task,/协调合计/),/协调合计/);
  assert.match(await c.say('/usage session',/已结束 1/),/已结束 1/);
  assert.match(await c.say('暂停',/"paused": true/),/true/);
  assert.match(await c.say('@codex not delivered',/^paused$/),/paused/);
  assert.match(await c.say('恢复',/"paused": false/),/false/);
  for(const mode of ['lock codex','auto']){
    await c.say('/summon '+mode,mode==='auto'?/^auto$/:/^锁定 codex$/);
    const turn=JSON.parse(await c.say('@claude：窄屏\n原文',/^\{\s*"id"/));
    assert.equal(turn.target,'claude');
    await until(()=>ledger.job(turn.id).state==='returned');
    assert.equal(ledger.job(turn.id).output,'[DEMO claude] 窄屏\n原文');
    assert.equal(ledger.preferences().focus,mode==='auto'?'auto':'codex');
    const n=ledger.preferences().lastNumber;
    for(const line of ['@Lead 和 @Claude 不要并行，按顺序处理','@codex 先查，失败才交给 @claude',
      '“@Codex 和 @Claude 各自检查”','/chat @codex and @claude do not work independently.',
      '/summon ask 只让 @Codex 看，不发给 @Claude','/summon work codex,claude 先后执行',
      '/summon work codex,claude 各自检查，Codex 先做，Claude 后做',
      '/summon discuss codex,claude independently review. Choose just one.']){
      await c.say(line,/未派发.*分步/);
      assert.equal(ledger.preferences().lastNumber,n);
    }
    // Without triage, unaddressed prose cannot create a ticket.
    // Require both notifications and prove neither created a job.
    await c.say('请 ds 不要转交',/^未开启 Kimi/);
    assert.equal(ledger.preferences().lastNumber,n);
    await c.say('@ds 只回答数字 7',/^ds unavailable/);
    assert.equal(ledger.preferences().lastNumber,n);
    await c.say('@kimi 禁止',/^unknown target/);
    assert.equal(ledger.preferences().lastNumber,n);
  }
  await c.stop();
  console.log('PASS Pi RPC: input + widget + footer + 2 workers + foreground + restart + disable + legacy CLI + usage + pause + named routing + ambiguous address guard + denial, host model turns 0');
})().catch(e=>{console.error(e);active?.stop().catch(()=>{});process.exitCode=1});
