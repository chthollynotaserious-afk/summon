'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
// Windows runners may expose an 8.3 alias. Use a canonical temp root for the fixture and its drafts.
if(process.platform==='win32')process.env.TEMP=process.env.TMP=fs.realpathSync.native(os.tmpdir());
const home=fs.mkdtempSync(path.join(os.tmpdir(),'summon-workspace-test-'));
const source=path.join(home,'repo'),baseDir=path.resolve(process.env.CANDIDATE||path.join(__dirname,'..'));
process.env.SUMMON_ROOM_HOME=path.join(home,'ledger');
process.env.CODEX_HOME=path.join(home,'codex');
const trees=path.join(process.env.CODEX_HOME,'worktrees');
fs.mkdirSync(trees,{recursive:true});fs.mkdirSync(source);
const {hash}=require(path.join(baseDir,'src/store.cjs'));
const original=path.join(source,'a.txt');
fs.writeFileSync(original,'old');
const item={path:'a.txt',base:hash('old'),text:'new'};
const input={source,edits:[item,{path:'b/new.md',text:'hello',base:null}]};
const calls=[];
const cp=require('node:child_process'),old=cp.execFileSync;
cp.execFileSync=(exe,args,opts)=>{
  assert.equal(exe,'git');assert.ok(opts.windowsHide&&!opts.shell);
  assert.ok(args.some(s=>s.startsWith('core.hooksPath=')));
  assert.ok(args.includes('core.fsmonitor=false'));
  const a=args.slice(7);calls.push(a);
  if(a[0]==='rev-parse')return a[1]==='--absolute-git-dir'?path.join(source,'.git'):'a'.repeat(40);
  const dest=a[1]==='add'?a[4]:a[3];
  assert.equal(path.relative(trees,dest).split(path.sep).length,2);
  assert.equal(path.relative(trees,path.dirname(path.dirname(dest))),'');
  if(a[1]==='add'){
    assert.deepEqual(a.slice(0,4),['worktree','add','--detach','--no-checkout']);
    fs.mkdirSync(dest);fs.writeFileSync(path.join(dest,'.git'),'synthetic');
  }else{
    assert.deepEqual(a.slice(0,3),['worktree','remove','--force']);
    for(const name of ['a.txt','b/new.md','.git'])fs.unlinkSync(path.join(dest,name));
    fs.rmdirSync(path.join(dest,'b'));fs.rmdirSync(dest);
  }
  return '';
};
const {stage,dispose,verify}=require(path.join(baseDir,'src/sandbox.cjs'));
cp.execFileSync=old;
test('isolated selected text only; reject stale base, links, alias, escape and modified cleanup',()=>{
  for(const edits of [[{...item,base:hash('other')}],[item,{...item,path:'A.txt'}],
    [{...item,text:'x'.repeat(64001)}],...['../x','.git/config','C:/x','a.txt:ads','x/../z','a.txt','con.md'].map(name=>[{...item,path:name,base:null}])])
    assert.throws(()=>stage({source,edits}));
  const realStat=fs.lstatSync;
  fs.lstatSync=(file,...args)=>{const st=realStat(file,...args);if(path.relative(file,original)==='')st.nlink=2;return st;};
  try{assert.throws(()=>stage(input),/linked/);}finally{fs.lstatSync=realStat;}
  const r=stage(input);
  assert.deepEqual(verify(r),{verified:true,id:r.id});
  fs.writeFileSync(original,'drift');
  assert.throws(()=>verify(r),/baseline/);
  fs.writeFileSync(original,'old');
  assert.equal(r.kind,'copy');assert.equal(r.files[0].sha256,hash('new'));
  assert.equal(fs.readFileSync(original,'utf8'),'old');
  assert.ok(!fs.existsSync(path.join(source,'b')));
  const candidate=path.join(r.dir,'a.txt');
  assert.equal(fs.readFileSync(candidate,'utf8'),'new');
  assert.throws(()=>dispose({...r,dir:source}));
  fs.writeFileSync(candidate,'user edit');
  assert.throws(()=>verify(r));
  assert.throws(()=>dispose(r));
  assert.equal(fs.readFileSync(candidate,'utf8'),'user edit');
  fs.writeFileSync(candidate,'new');
  assert.equal(dispose(JSON.parse(JSON.stringify(r))).disposed,true);
  assert.throws(()=>dispose(r));
});
test('simulated git invocation uses an empty detached worktree with no checkout',()=>{
  const marker=path.join(source,'.git');fs.mkdirSync(marker);
  const head=path.join(marker,'HEAD');
  fs.writeFileSync(head,'a'.repeat(40));
  const r=stage(input);
  assert.equal(r.kind,'git');assert.equal(r.head,'a'.repeat(40));
  assert.deepEqual(verify(r),{verified:true,id:r.id});
  fs.appendFileSync(path.join(r.dir,'.git'),'changed');
  assert.throws(()=>dispose(r));
  fs.writeFileSync(path.join(r.dir,'.git'),'synthetic');
  dispose(r);assert.equal(calls.filter(a=>a[1]==='add').length,1);
  fs.unlinkSync(head);fs.rmdirSync(marker);
});
test('failed candidate write leaves no partial tree',()=>{
  const write=fs.writeFileSync;
  let parent;
  fs.writeFileSync=(filename,...args)=>{
    if(path.basename(filename)==='new.md'){
      parent=path.resolve(filename,'../../..');
      throw Error('synthetic interruption');
    }
    return write(filename,...args);
  };
  try{assert.throws(()=>stage(input),/synthetic interruption/);}finally{fs.writeFileSync=write;}
  assert.ok(parent&&!fs.existsSync(parent));
});
test.after(()=>{
  fs.unlinkSync(original);
  for(const dir of [source,trees,process.env.CODEX_HOME,process.env.SUMMON_ROOM_HOME,home])fs.rmdirSync(dir);
});
