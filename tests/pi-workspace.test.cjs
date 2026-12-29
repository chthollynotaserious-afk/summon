'use strict';
const fs=require('fs'),p=require('path'),os=require('os'),test=require('node:test'),assert=require('assert/strict');
const temp=()=>fs.realpathSync.native(fs.mkdtempSync(p.join(os.tmpdir(),'w06-')));
const home=process.env.SUMMON_ROOM_HOME=temp(),root=temp(),outside=temp();
const P=require('../src/pi/workspace.cjs'),E=require('../src/pi/workspace-edit.cjs'),T=require('../src/pi/workspace-task.cjs'),R=require('../src/pi/workspace-run.cjs'),X=require('../src/pi/workspace-group.cjs');
const rec=P.ident(root),can=()=>true,put=(f,s)=>fs.writeFileSync(p.join(root,f),s),rd=f=>fs.readFileSync(p.join(root,f),'utf8'),base=(...paths)=>E.capture(rec,home,paths);
test('W01/02 stale and forget retain disk',()=>{
 const d=temp();P.open(d,{home,session:'s'});fs.renameSync(d,d+'-old');fs.mkdirSync(d);
 const r=P.list(home,'s').recent[0];assert.ok(r.stale);P.forget(home,'s',r.id);assert.ok(fs.existsSync(d));assert.equal(P.list(home,'s').recent.length,0)
});
test('W03 static only and path containment',()=>{
 put('package.json','{"scripts":{"test":"echo sentinel > touched"}}');
 assert.equal(T.discover(root)[0].id,'npm:test');assert.ok(!fs.existsSync(p.join(root,'touched')));
 fs.symlinkSync(outside,p.join(root,'link'),'junction');put('a.js','a');fs.linkSync(p.join(root,'a.js'),p.join(root,'alias.js'));
 for(const s of ['../x.js','link/x.js','NUL.txt','x:abc.js','a.js','.git/x.js','.env.js','password.json'])assert.throws(()=>base(s));
 assert.throws(()=>T.discover(root,'link'));
});
test('W05/06 create delete partial undo BOM CRLF append and later conflict', {skip: process.platform !== 'win32' && 'requires Windows ProjectBroker'},()=>{
 put('m.rs','\ufeffa\r\nb');put('d.js','delete');
 const tx=E.apply(base('m.rs','d.js','n.js'),[{path:'m.rs',old:'a\nb',new:'x\ny'},{path:'n.js',old:null,new:'n'},{path:'d.js',old:'delete',new:null}],can);
 assert.equal(rd('m.rs'),'\ufeffx\r\ny');put('m.rs',rd('m.rs')+'z');E.undo(tx,['m.rs'],can);
 assert.equal(rd('m.rs'),'\ufeffa\r\nbz');put('n.js','edit');assert.throws(()=>E.undo(tx,null,can));assert.equal(rd('n.js'),'edit');assert.equal(rd('d.js'),'delete');
});
test('W06 interrupted writer and failure after first file', {skip: process.platform !== 'win32' && 'requires Windows ProjectBroker'},()=>{
 let i=0;const b=base('c.js','e.js'),ed=['c.js','e.js'].map(path=>({path,old:null,new:'v'}));
 assert.throws(()=>E.apply(b,ed,()=>++i<3));assert.ok(!fs.existsSync(p.join(root,'c.js')));
 const tx=E.apply(b,ed,can),f=p.join(tx,'m.json'),m=JSON.parse(fs.readFileSync(f));m.state='writing';P.atomic(f,m);
 assert.throws(()=>E.apply(b,ed,can));assert.equal(E.recover(tx,can).state,'rolledback');assert.ok(!fs.existsSync(p.join(root,'e.js')));
});
test('W07 conflicting candidates serialized', {skip: process.platform !== 'win32' && 'requires Windows ProjectBroker'},()=>{
 put('x.rs','a');const a=base('x.rs'),b=base('x.rs'),edit=[{path:'x.rs',old:'a',new:'b'}];
 E.apply(a,edit,can);assert.throws(()=>E.apply(b,edit,can));assert.equal(rd('x.rs'),'b');
});
test('W04 command signature stop and retry', {skip: process.platform !== 'win32' && 'requires Windows ProjectBroker'},async()=>{
 put('t.cjs','setTimeout(()=>{},60000)');put('summon.tasks.json',JSON.stringify([{id:'task',exe:'node',args:['t.cjs']}]));
 const t=T.discover(root).at(-1);const job=R.run('w4',root,'.',t,home,can);setTimeout(()=>R.cancel('w4'),600);const end=await job;assert.notEqual(end.code,0);assert.equal(end.why,'stopped');
 put('t.cjs','process.exit(0)');assert.throws(()=>R.run('w4',root,'.',t,home,can));
 assert.equal((await R.run('w4',root,'.',T.discover(root).at(-1),home,can)).code,0);
});
test('W03 decline patch',async()=>{
 const r=require('./fixtures/pi-rework.cjs').setup('deny06');r.config.projectRoot=root;
 const api=require('../src/pi/group-run.cjs').launch(r,()=>false,()=>{}),line='Work 做文案，Lead 盲审';
 await assert.rejects(api.start(line,'default',async()=>false,()=>{},{patch:true,line,files:'x.rs',sub:'.',tasks:'-'}),/未授权/);
 assert.equal(api.all().length,0)
});

test('the release list ships every local module the desktop loads',()=>{
 const path=require('node:path'),fs=require('node:fs'),root=path.resolve(__dirname,'..'),src=path.join(root,'src','pi'),listed=fs.readFileSync(path.join(root,'desktop','package.py'),'utf8');
 const names=new Set(listed.match(/[\w-]+/g)),seen=new Set(['browser.cjs']),todo=['desktop.cjs']; // the web surface is left out on purpose
 while(todo.length){
  const f=todo.pop();if(seen.has(f))continue;seen.add(f);
  for(const m of fs.readFileSync(path.join(src,f),'utf8').matchAll(/require\('\.\/([\w-]+\.cjs)'\)/g))todo.push(m[1]);
 }
 const missing=[...seen].filter(f=>f!=='browser.cjs'&&!names.has(f.slice(0,-4)));
 assert.deepEqual(missing,[]);assert.ok(listed.includes('ProjectBroker.exe')&&fs.existsSync(path.join(root,'desktop','ProjectBroker.cs'))&&!listed.includes('BuildBroker'));
});
