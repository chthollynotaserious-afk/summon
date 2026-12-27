#!/usr/bin/env node
'use strict';
// Deliberately absent from Pi commands, HTTP actions, MCP and provider tools.
const {inspect,trust}=require('../src/pi/clients.cjs');
const [op,file,proof,...extra]=process.argv.slice(2);
try{
  if(op==='review'&&file&&!proof){
    const view=inspect(file);
    for(const {route:r} of view.entries)console.log(r.id,r.cli.profile,r.cli.protocol,r.model,r.effort,r.cli.roles.join(','));
    console.log('SHA256',view.proof);
  }else if(op==='trust'&&proof&&!extra.length){
    trust(file,proof);
    console.log('已记录本机批准。请在 Summon 刷新 CLI 清单。');
  }else throw Error('usage');
}catch(e){
  const safe=/^(?:invalid client|unsafe client|client |shell clients|duplicate client|use |private profile|absolute client|review the|keep clients)/;
  console.error(safe.test(e.message)?e.message:'check private paths, permissions and syntax: review FILE | trust FILE SHA256');
  process.exitCode=2;
}
