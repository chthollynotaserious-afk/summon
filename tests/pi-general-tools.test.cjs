'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'general-tools-')));
process.env.SUMMON_ROOM_HOME??=path.join(temp,'ledger');
const S=require('../src/pi/general/space.cjs'),R=require('../src/pi/general/run.cjs'),B=require('../src/pi/general/browser.cjs');
test.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:5}));
const space=name=>{const ws=path.join(temp,name);fs.mkdirSync(ws);return ws};

test('only names typed by the user become materials',()=>{
  const m=S.mentions('读 E:\\Work\\报告.pdf，对照 "D:\\My Files\\site" 和 https://example.com/a?b=1。归档 https://drive.google.com/drive/folders/abc');
  assert.deepEqual(m.paths.sort(),['D:\\My Files\\site','E:\\Work\\报告.pdf'].sort());
  assert.deepEqual(m.urls,['https://example.com/a?b=1']);
  assert.equal(m.drive.length,1);
  assert.deepEqual(S.mentions('普通问题，没有路径').paths,[]);
});
test('workspace paths stay inside the workspace',()=>{
  const ws=space('paths');
  for(const p of ['../x.txt','a/../../x.txt','C:\\x.txt','/x.txt','a:b.txt','con.txt','a/','x. '])assert.throws(()=>S.locate(ws,p),p);
  S.write(ws,'src/a.py','print(1)');
  const before=S.list(ws);S.write(ws,'src/a.py','print(2)');S.write(ws,'b.txt','x');
  assert.deepEqual(S.changes(before,S.list(ws)),['+ b.txt','~ src/a.py']);
  const outside=space('outside');fs.writeFileSync(path.join(outside,'s.txt'),'secret');
  fs.symlinkSync(outside,path.join(ws,'link'),'junction');
  assert.throws(()=>S.locate(ws,'link/s.txt'));
  assert.ok(!S.list(ws).some(x=>x.path.startsWith('link')));
});
test('materials are copied without private or linked entries',()=>{
  const from=space('source');
  S.write(from,'index.html','<p>x</p>');S.write(from,'.env','TOKEN=1');S.write(from,'node_modules/a/i.js','1');
  const rows=S.survey([from]);
  assert.deepEqual(rows[0].files,['index.html']);assert.equal(rows[0].skipped,2);
  const base=space('copy');fs.mkdirSync(path.join(base,'ws'));S.importAll(base,rows);
  assert.deepEqual(S.list(path.join(base,'ws')).map(x=>x.path),['index.html']);
  const other=space('other');S.write(other,'index.html','2');fs.mkdirSync(path.join(base,'two/ws'),{recursive:true});
  S.importAll(path.join(base,'two'),S.survey([from,other]));
  assert.deepEqual(S.list(path.join(base,'two/ws')).map(x=>x.path).sort(),['other/index.html','source/index.html']);
  assert.throws(()=>S.survey([os.homedir()]));assert.throws(()=>S.survey([path.parse(temp).root]));
});
const sandbox=Object.keys(R.available()).length?false:'pinned sandbox client not configured';
test('programs run inside the sandbox only',{skip:sandbox},async()=>{
  const ws=space('run'),out=path.join(temp,'outside.txt');
  fs.writeFileSync(out,'private');
  S.write(ws,'t.cjs',"const fs=require('fs');fs.writeFileSync('made.txt','ok');let r=[];for(const f of [()=>fs.readFileSync("+JSON.stringify(out)+"),()=>fs.writeFileSync("+JSON.stringify(out+'2')+",'x')])try{f();r.push('leak')}catch{r.push('denied')}\nfetch('https://example.com').then(()=>r.push('net'),()=>r.push('offline')).then(()=>console.log(r.join()))");
  const r=await R.run(ws,'node',['t.cjs']);
  assert.equal(r.ok,true,r.err);assert.equal(r.out.trim(),'denied,denied,offline');
  assert.ok(fs.existsSync(path.join(ws,'made.txt'))&&!fs.existsSync(out+'2')&&!fs.existsSync(path.join(ws,'.tmp')));
  S.write(ws,'test_a.py','import unittest,tempfile,os\nclass T(unittest.TestCase):\n def test_a(self):\n  with tempfile.TemporaryDirectory() as d: open(os.path.join(d,"x"),"w").close()\n def test_b(self): self.assertEqual(1,2)\n');
  if(R.available().python){
    const p=await R.run(ws,'python',['-m','unittest','-v']);
    assert.equal(p.ok,false);assert.equal(p.code,1);assert.match(p.err,/FAILED \(failures=1\)/);
  }
  S.write(ws,'loop.cjs','setInterval(()=>{},1000)');
  const t=await R.run(ws,'node',['loop.cjs'],{timeout:3000});
  assert.equal(t.ok,false);assert.match(t.why,/超时/);
});
const browser=B.executable()?false:'no installed browser';
test('the browser shows real clicks, errors and layout',{skip:browser},async()=>{
  const ws=space('page');
  S.write(ws,'site/index.html',`<!doctype html><meta charset=utf-8><title>计数</title><link rel=stylesheet href=a.css><button id=b>加一</button><p id=n>0</p><input id=i><p id=e></p>
    <script>let n=0;b.onclick=()=>document.querySelector('#n').textContent=++n;i.oninput=()=>e.textContent=i.value;
    fetch('http://127.0.0.1:1/x').catch(()=>{});fetch('https://example.com').catch(()=>{});console.error('boom')</script>`);
  S.write(ws,'site/a.css','#n{width:2000px;color:rgb(1,2,3)}');
  const r=await B.visit({ws,temp,page:'site/index.html',steps:[{click:'#b'},{click:'#b'},{check:'#n'},{type:['#i','你好']},{check:'#e'},{shot:'shots/a.png'}],shot:'shots/b.png'});
  assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.title,'计数');
  assert.equal(r.actions[2].result.text,'2');assert.equal(r.actions[2].result.color,'rgb(1, 2, 3)');assert.equal(r.actions[4].result.text,'你好');
  assert.equal(r.overflow,true);assert.ok(r.problems.includes('boom'));assert.equal(r.denied.length,2);
  assert.equal(r.shots.length,2);assert.equal(fs.readFileSync(path.join(ws,'shots/a.png')).readUInt32BE(0),0x89504e47);
  const bad=await B.visit({ws,temp,page:'site/index.html',steps:[{click:'#missing'}]});
  assert.equal(bad.ok,false);
  assert.ok(!fs.readdirSync(temp).some(x=>x.startsWith('browser-')));
});
test('only public addresses can be fetched',async()=>{
  for(const u of ['http://127.0.0.1/','http://[::1]/','http://192.168.1.1/','file:///C:/x','http://localhost/','http://u:p@example.com/','http://[::ffff:127.0.0.1]/'])await assert.rejects(()=>B.publicUrl(u),u);
});

test('public addresses pass and every private form is refused',async()=>{
  const {publicUrl}=require('../src/pi/general/browser.cjs');
  for(const u of ['https://1.1.1.1/','https://104.18.20.81/a','https://[2606:4700::6812:1551]/'])assert.ok(await publicUrl(u));
  for(const u of ['http://127.0.0.1/','http://10.1.2.3/','http://192.168.1.1/','http://100.100.1.1/','http://[::1]/','http://[::ffff:127.0.0.1]/','http://[::ffff:10.0.0.1]/','http://[fd00::1]/','http://localhost/','https://1.1.1.1:8443/','https://a:b@1.1.1.1/','file:///c:/x'])
    await assert.rejects(publicUrl(u));
});