'use strict';
// Test-only parent and preload, outside both app directories. The start,
// verification logic, updater process, file swap, GUI and second boot are
// production. Only the GitHub responses are fixtures.
const fs=require('node:fs'),path=require('node:path');
const {fork}=require('node:child_process');
const {catalog}=require('./updates.cjs');
const {SUMMON_UPDATE_FIXTURE:archive,SUMMON_OLD_FIXTURE:root}=process.env;
if(require.main===module){
  const child=fork(path.join(root,'scripts/desktop.cjs'),['--serve','--demo'],{
    execArgv:['--require',__filename],detached:true,stdio:['ignore','ignore','inherit','ipc'],cwd:root
  });
  child.once('message',msg=>{
    console.log(msg);
    child.unref();
    if(msg!=='opened')process.exitCode=1;
  });
}else{
  const api=require(path.join(root,'src/pi/desktop-update.cjs'));
  const create=api.manager;
  const m=catalog(process.env.SUMMON_UPDATE_FIXTURE_VERSION||'1.1.0-rc.3','Summon-linux-x64.zip',fs.readFileSync(archive));
  api.manager=options=>create({...options,offline:false,get:m.get});
}
