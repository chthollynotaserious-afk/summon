#!/usr/bin/env node
'use strict';
// Run only in an isolated room home with a verified AGY subscription.
// A second invocation reads the same original task even if "start" is repeated.
const path=require('node:path'),fs=require('node:fs'),{spawn}=require('node:child_process');
const readline=require('node:readline');
const {systemEnv}=require('../src/summon.cjs');
const {check}=require('../src/store.cjs');
const start=process.argv[2]==='start';
const home=process.env.SUMMON_ROOM_HOME;
check(home&&path.isAbsolute(home)&&process.env.PI_ENTRY,'set isolated SUMMON_ROOM_HOME and PI_ENTRY');
check(!start||process.env.SUMMON_PI_PROBE==='neon-low-subscription-only','verify subscription and authorize first');
const tmp=path.join(home,'tmp');
fs.mkdirSync(tmp,{recursive:true});
const ext=path.resolve(__dirname,'../src/pi/extension.mjs');
const env={...systemEnv(),SUMMON_ROOM_HOME:home,TMP:tmp,TEMP:tmp,TMPDIR:tmp,
  SUMMON_PI_PROBE:start?process.env.SUMMON_PI_PROBE:'read',
  PI_CODING_AGENT_DIR:path.join(home,'pi'),PI_OFFLINE:'1'};
const child=spawn(process.execPath,[path.resolve(process.env.PI_ENTRY),'--mode','rpc','--no-session',
  '--no-approve','--no-tools','--no-extensions','--no-context-files','--no-mcp','--no-skills','--no-prompt-templates','-e',ext],
  {cwd:home,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
let ok=false;
const stop=setTimeout(()=>{console.error('Pi timeout, inspect original');child.kill();},30000);
child.stderr.resume();
const send=o=>child.stdin.write(JSON.stringify(o)+'\n');
readline.createInterface({input:child.stdout}).on('line',line=>{
  let r;try{r=JSON.parse(line)}catch{return}
  if(r.command==='get_commands'){
    const names=r.data?.commands?.map(c=>c.name)||[];
    console.error('Native usage command:',names.includes('usage'));
    if(!names.includes('summon-probe')){console.error('probe not loaded');child.stdin.end();return}
    send({type:'prompt',message:'/summon-probe '+(start?'start':'read')});
  }
  if(r.method==='notify'&&r.message.startsWith('SUMMON_PROBE ')){
    console.log(r.message.slice(13));ok=true;child.stdin.end();
  }
  if(r.success===false){console.error('Pi rejected command');child.stdin.end()}
});
child.on('close',()=>{clearTimeout(stop);process.exitCode=ok?0:1});
send({type:'get_commands'});
