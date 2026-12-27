#!/usr/bin/env node
'use strict';
// Local command bridge for a human at a native terminal. No registered model tools.
const {readConfig}=require('./config.cjs');
const {runtime}=require('./runtime.cjs');
const {command,usageQuery,text}=require('./commands.cjs');
const {check}=require('../store.cjs');
const fs=require('node:fs');
async function confirm(message){
  if(!process.stdin.isTTY||!process.stderr.isTTY)return false;
  const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stderr});
  try{return await rl.question(message+'\n确认请输入 YES > ')==='YES'}finally{rl.close()}
}
async function main(){
  const r=runtime(readConfig()),args=process.argv.slice(2);
  if(args[0]==='usage'&&args.at(-1)==='--json'){
    console.log(JSON.stringify(usageQuery(r,args.slice(1,-1).join(' '),true)));return;
  }
  if(args.length===2&&args[1].startsWith('--file=')){
    check(['memory','submit','observe','agy-receipt','review','counts','stage'].includes(args[0]),'invalid action');
    const file=args[1].slice(7);
    check(fs.statSync(file).size<=1024*1024,'too large');
    args[1]=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
  }
  console.log(text(await command(r,args.join(' '),confirm)));
}
main().catch(e=>{
  console.error(e.constructor===Error&&/^[a-z0-9 ,.:_/-]{1,180}$/i.test(e.message)?e.message:'invalid request or unavailable storage');
  process.exitCode=1;
});
