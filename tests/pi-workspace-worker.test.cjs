'use strict';
// The host reserves a ticket, but a separate worker process claims it. The
// worker inherits only an explicit environment, so a project grant must not
// depend on host-only variables.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const home=process.env.SUMMON_ROOM_HOME=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'worker06-')));
const X=require('../src/pi/workspace-group.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));

test('a worker with a minimal environment still honours a valid project grant',{skip:process.platform!=='win32'},()=>{
 const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'workerproj-')));
 fs.writeFileSync(path.join(root,'a.js'),'abc');
 const q=X.grant(root,{files:'a.js',sub:'.',tasks:'-'});
 const code='const X=require('+JSON.stringify(require.resolve('../src/pi/workspace-group.cjs'))+');'+
  'const g=JSON.parse(require("fs").readFileSync(0,"utf8"));process.stdout.write(String(X.allowed(g)))';
 const out=g=>execFileSync(process.execPath,['-e',code],{input:JSON.stringify(g),encoding:'utf8',
  env:{SystemRoot:process.env.SystemRoot,SUMMON_ROOM_HOME:home}});
 assert.equal(out({meta:{patch:q}}),'true');
 assert.equal(out({meta:{patch:{...q,revoked:true}}}),'false');
 assert.equal(out({meta:{patch:{...q,until:Date.now()-1}}}),'false');
 fs.renameSync(root,root+'-old');fs.mkdirSync(root);
 assert.equal(out({meta:{patch:q}}),'false');
 fs.rmSync(root,{recursive:true,force:true});fs.rmSync(root+'-old',{recursive:true,force:true});
});
