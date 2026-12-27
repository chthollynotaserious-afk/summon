'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {manager,discover,version,newer,installedAt,validAddress}=require('../src/pi/desktop-update.cjs');
const {lock,replace,intact}=require('../src/pi/update-install.cjs');
const {packages,digest,unpack}=require('../src/pi/update-archive.cjs');
const {catalog,write,contents,zip}=require('./fixtures/updates.cjs');
const dir=t=>{
  const temp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'Summon checks ')));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  return temp;
};
const current={version:'1.1.0-rc.2',package:packages[2]};

test('update selection uses numeric release order, channel, package, platform and major scope',async t=>{
  for(const bad of ['1.1.0-beta.9','1.1.0-rc.01','1.0.0-rc','01.0.0','1.0.0/../x','latest','v1.0.0'])assert.equal(version(bad),null);
  for(const [from,to,expected] of [['1.1.0','1.1.2',true],['1.1.0','1.3.0',true],['1.1.0','1.1.1-rc.1',false],
    ['1.1.0','1.1.0',false],['1.1.0-rc.2','1.1.0-rc.11',true],['1.2.0-rc.1','1.1.9',false],
    ['1.1.0-rc.2','1.1.0',true],['1.1.0-rc.2','1.1.0-rc.1',false],['1.1.0','2.0.0',false]]){
    assert.equal(newer(from,to,to.includes('-rc.')),expected);
  }
  assert(!newer('1.1.0','1.3.0-rc.1',false));
  for(const [i,name] of packages.entries()){
    const mock=catalog(undefined,name);
    mock.list.unshift(catalog('1.1.0-rc.9').release,{...catalog('3.0.0').release,draft:true});
    const found=await discover({...current,package:name},undefined,mock.get);
    assert.equal(found.name,name);assert.equal(found.version,'1.1.0-rc.10');
    const root=dir(t),platform=i===2?'linux':'win32';
    write(root,contents(current.version,name));
    assert.equal(installedAt(root,platform,'x64').package,name);
    assert.throws(()=>installedAt(root,platform,'arm64'));
    assert.throws(()=>installedAt(root,i===2?'win32':'linux','x64'));
  }
  const stable=catalog('1.1.0');
  for(const a of stable.release.assets)a.uploader={login:'github-actions[bot]',type:'Bot',id:41898282};
  stable.list.unshift(catalog('1.1.0-rc.30').release);
  assert.equal((await discover(current,undefined,stable.get)).version,'1.1.0');
  assert.equal(await discover({...current,version:'1.1.0'},undefined,stable.get),null);
});
test('no publisher, detached tag, false signature, wrong workflow, tampering or missing package cannot stage',async()=>{
  for(const edit of [
    m=>m.release.author.login='other',m=>m.release.assets.pop(),m=>m.release.assets[0].uploader.login='other',
    m=>m.release.assets[0].browser_download_url='https://example.org/',m=>m.release.assets.push(m.release.assets[0]),m=>m.release.assets.at(-1).state='new',
    m=>m.signature.verified=false,m=>m.signature.reason='unknown',m=>m.signature.payload+='changed',
    m=>m.git.committer.login='attacker',m=>m.git.author.id=0,m=>m.git.commit.message+='\nextra',
    m=>m.comparison.status='diverged',m=>m.comparison.merge_base_commit.sha='1'.repeat(40),
    m=>m.run.repository.id=1,m=>m.run.conclusion='failure',m=>m.run.event='pull_request',m=>m.doc[5]^=1,
    m=>m.release.assets.at(-1).digest='sha256:'+('0'.repeat(64))
  ]){
    const mock=catalog();edit(mock);
    await assert.rejects(discover(current,undefined,mock.get),undefined,String(edit));
    assert(!mock.calls.some(url=>url.endsWith('.zip')));
  }
  const asset='https://release-assets.githubusercontent.com/github-production-release-asset/1490595891/token';
  assert(validAddress(asset,true));
  for(const url of [asset.replace('1490595891','123'),asset.replace('https','http'),asset.replace('.com/','.com.evil/'),
    asset.replace('.com/','.com:4000/'),asset.replace('https://','https://u:p@'),'file:///etc/example','https://localhost/']){
    assert(!validAddress(url,true));assert(!validAddress(url));
  }
});
test('archive validates central and local headers, sizes, names, modes and every file',t=>{
  const home=dir(t),name=current.package,tag='1.1.0',old=contents(tag,name);
  let n=0;
  for(const change of [
    ()=>zip({...old,'../../outside':'x'}),()=>zip({...old,'C:/outside':'y'}),
    ()=>zip({...old,'src/PI/DESKTOP.cjs':'duplicate'}),()=>zip({...old,'src/CON.txt':'device'}),
    ()=>zip({...old,'src/..\\outside':'x'}),()=>zip({...old,LICENSE:'modified'}),()=>zip({...old,'a/b.':'w'}),
    ()=>zip(old,({central})=>central.writeUInt16LE(0o120777,40)),
    ()=>zip(old,({local})=>local.writeUInt16LE(9,6)),()=>zip(old,({central})=>central.writeUInt32LE(999,42)),
    ()=>zip(old,({local,central})=>{local.writeUInt32LE(0xfffffff0,22);central.writeUInt32LE(0xfffffff0,24)}),
    ()=>zip(old).subarray(0,-1),()=>zip(contents('1.0.0',name))
  ]){
    const b=change(),a={version:tag,name,sha256:digest(b),size:b.length};
    assert.throws(()=>unpack(b,a,path.join(home,'bad'+n++)));
  }
  const m=catalog(tag);
  assert.throws(()=>unpack(m.body,{...m.asset,sha256:'0'.repeat(64)},path.join(home,'digest')));
  assert(!fs.existsSync(path.join(home,'outside')));
  const target=path.join(home,'ok');
  const sums=unpack(m.body,m.asset,target);
  assert(sums.size>=5);
  assert.equal(fs.readFileSync(path.join(target,'Summon'),'utf8'),tag);
  assert.throws(()=>unpack(m.body,m.asset,target));
});
test('idle replacement restores old program on failed startup and preserves user data',async t=>{
  for(const failure of [false,'probe','launch']){
    const home=dir(t),root=path.join(home,'Application'),folder=path.join(home,'updates');
    const data=path.join(home,'settings');
    const sample={'profile':'a','bindings.json':'A','queue':'#23','ledger':'keep','memory':'approved','sessions':'turn-1'};
    write(root,contents(current.version,current.package));write(data,sample);
    const m=catalog();fs.mkdirSync(folder);
    const expected=unpack(m.body,m.asset,path.join(folder,'new'));
    const started=[];
    const r=await replace({root,folder,asset:m.asset,installed:current,args:[]},expected,()=>{
      if(failure==='probe')throw Error('fixture');
    },async (_,pkg)=>{
      started.push(pkg.version);
      return failure==='launch'&&pkg.version!==current.version?'failed':'ok';
    });
    assert.equal(r,failure?'restored':'updated');
    assert.equal(started.at(-1),failure?current.version:m.asset.version);
    const pkg={...current,version:started.at(-1)};
    intact(root,pkg);
    for(const [k,v] of Object.entries(sample))assert.equal(fs.readFileSync(path.join(data,k),'utf8'),v);
    fs.writeFileSync(path.join(root,'my-configuration'),'local');
    assert.throws(()=>intact(root,pkg));
  }
});
test('every project using this installation must be idle and unconfirmed restarts cannot cross windows',async t=>{
  const home=dir(t),root=path.join(home,'Program Files');
  const installed={...current,package:process.platform==='win32'?packages[1]:packages[2]};
  write(root,contents(installed.version,installed.package));
  const shared=lock(home),another=lock(home);
  assert.throws(()=>shared.exclusive(process.pid));
  another.release();
  shared.exclusive(process.pid)();shared.release();
  const m=catalog('1.1.0-rc.11',installed.package);
  let can=false,applied=0;
  const frames=[],options={home,root,args:[],get:m.get,install:async (app,cache,pkg,asset,args,guard,idle)=>{
    assert(idle());assert.equal(digest(fs.readFileSync(path.join(cache,asset.sha256+'.zip'))),asset.sha256);
    applied++;
  }};
  const manager1=manager(options);
  const connect=()=>manager1.attach(frame=>frames.push(frame),()=>can,()=>{});
  const w=connect();
  await w.request('check');
  assert(frames.some(f=>f.progress===57));assert.equal(frames.at(-1).stage,'ready');
  await w.request('ask');assert.equal(frames.at(-1).token,'');
  can=true;
  await w.request('ask');const old=frames.at(-1).token;
  w.close();const w2=connect();
  await w2.request('apply',old);assert.equal(applied,0);
  await w2.request('ask');can=false;
  await w2.request('apply',frames.at(-1).token);assert.equal(applied,0);
  can=true;await w2.request('ask');const id=frames.at(-1).token;
  await w2.request('apply',id);await w2.request('apply',id);
  assert.equal(applied,1);
  await w2.request('off');
  manager1.close();
  const next=manager(options);
  next.attach(frame=>frames.push(frame),()=>true,()=>{});
  assert.equal(frames.at(-1).enabled,false);
  next.close();
});
test('failed downloads, bit flips and missing assets leave installed files unchanged',async t=>{
  for(const issue of ['offline','flip','absent']){
    const home=dir(t),root=path.join(home,'program'),name=process.platform==='win32'?packages[1]:packages[2];
    const m=catalog('1.1.0',name);
    write(root,contents(current.version,name));
    if(issue==='offline')m.get=async()=>{throw Error('private URL not included')};
    if(issue==='flip')m.body[0]^=1;
    if(issue==='absent')m.release.assets=m.release.assets.filter(x=>x.name!==name);
    let frame;
    const ctl=manager({home,root,args:[],get:m.get});
    const view=ctl.attach(f=>frame=f,()=>true,()=>assert.fail());
    await view.request('check');
    assert.equal(frame.stage,'error');
    assert(!JSON.stringify(frame).includes('private'));
    assert.equal(installedAt(root).version,current.version);
    ctl.close();
  }
});
