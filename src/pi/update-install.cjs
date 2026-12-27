'use strict';
// Short-lived installer. Runs outside the old and new application trees, so
// that Windows can release Summon.exe and the portable node.exe before rename.
const fs=require('node:fs'),path=require('node:path');
const {spawnSync,fork}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const {digest,unpack,manifest,identity,ensure,packages}=require('./update-archive.cjs');
const join=path.join;
function privateDir(dir){
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const st=fs.lstatSync(dir);
  ensure(st.isDirectory()&&fs.realpathSync.native(dir)===dir&&
    (process.platform==='win32'||(st.uid===process.getuid()&&(st.mode&0o022)===0)));
  return dir;
}
function regular(file,limit=160*1024*1024){
  const s=fs.lstatSync(file);
  ensure(s.isFile()&&s.nlink===1&&s.size<=limit&&fs.realpathSync.native(file)===file);
  return fs.readFileSync(file);
}
function intact(root,installed,reference){
  ensure(path.isAbsolute(root)&&root!==path.parse(root).root&&fs.realpathSync.native(root)===root);
  const actual=manifest(regular(join(root,'MANIFEST.sha256'),256*1024));
  ensure(actual.has('UPDATE.json')&&actual.has('scripts/desktop.cjs')&&
    (!reference||actual.size===reference.size&&[...reference].every(([k,v])=>v===actual.get(k))));
  identity(regular(join(root,'UPDATE.json'),1024),installed.version,installed.package);
  // Refuse to swap folders containing user files or modified configuration.
  // Inspect names before opening any bytes not listed by the package.
  const names=new Set(actual.keys());
  names.add('MANIFEST.sha256');
  function scan(dir){
    for(const f of fs.readdirSync(dir,{withFileTypes:true})){
      const file=join(dir,f.name),name=path.relative(root,file).split(path.sep).join('/');
      if(f.isDirectory()){
        ensure(fs.realpathSync.native(file)===file&&[...actual.keys()].some(k=>k.startsWith(name+'/')));
        scan(file);
      }else ensure(f.isFile()&&names.delete(name));
    }
  }
  scan(root);
  ensure(!names.size);
  for(const [name,sum] of actual)ensure(digest(regular(join(root,name)))===sum);
  return actual;
}
function running(pid){
  if(!Number.isSafeInteger(pid)||pid<=0)return false;
  try{
    process.kill(pid,0);
    if(process.platform==='linux'){
      // A supervisor may retain our already exited parent as a zombie.
      // kill(pid, 0) alone would wait forever in that case.
      try{
        const stat=fs.readFileSync('/proc/'+pid+'/stat','utf8');
        if(stat[stat.lastIndexOf(')')+2]==='Z')return false;
      }catch{} // No procfs: remain conservative until the process is reaped.
    }
    return true;
  }catch(e){return e.code!=='ESRCH'}
}
function lock(cache){
  // A shared read transaction per live desktop, across all projects of this
  // installation. The single writer must have every other core out of the way.
  const db=new (require('node:sqlite').DatabaseSync)(join(cache,'hosts.lock'));
  const shared=()=>db.exec('BEGIN; SELECT count(*) FROM sqlite_master');
  const flag=join(cache,'installing');
  try{
    shared();
    if(fs.existsSync(flag)){
      const pid=Number(regular(flag,32));
      if(!running(pid))fs.unlinkSync(flag);
      else ensure(pid===process.ppid&&process.send);
    }
  }catch(e){db.close();throw e}
  return {release:()=>db.close(),exclusive(pid){
    db.exec('ROLLBACK');
    try{
      db.exec('BEGIN EXCLUSIVE');
      fs.writeFileSync(flag,String(pid),{mode:0o600,flag:'wx'});
    }catch(e){
      if(db.isTransaction)db.exec('ROLLBACK');
      shared();throw e;
    }
    return ()=>{
      if(fs.existsSync(flag)&&Number(regular(flag,32))===pid)fs.unlinkSync(flag);
      db.exec('ROLLBACK');shared();
    };
  }};
}
function cleanEnv(base,env){
  const copy={...env};
  for(const key of Object.keys(copy))if(['NODE_OPTIONS','NODE_PATH','SUMMON_DESKTOP_BIN'].includes(key.toUpperCase()))delete copy[key];
  copy.SUMMON_DESKTOP_BIN=join(base,process.platform==='win32'?'Summon.exe':'Summon');
  return copy;
}
const engine=(base,portable)=>portable?join(base,'runtime','node.exe'):process.execPath;
function health(base,installed){
  const env=cleanEnv(base,process.env);
  const proc=spawnSync(engine(base,installed.package===packages[0]),[join(base,'scripts','desktop.cjs'),'--health',installed.version],
    {env,cwd:base,windowsHide:true,stdio:'ignore',timeout:30000,shell:false});
  ensure(!proc.error&&proc.status===0);
}
// Restore only after the failed new core has exited. A live core of uncertain
// status must never have its executable tree exchanged beneath it.
function launch(root,installed,args){
  return new Promise(resolve=>{
    const child=fork(join(root,'scripts','desktop.cjs'),['--serve',...args],{
      execPath:engine(root,installed.package===packages[0]),execArgv:[],cwd:root,env:cleanEnv(root,process.env),
      stdio:['ignore','ignore','ignore','ipc'],windowsHide:true,detached:true});
    const timer=setTimeout(()=>done('unknown'),45000);
    function done(status){clearTimeout(timer);child.unref();if(child.connected)child.disconnect();resolve(status)}
    child.once('error',()=>done('failed'));
    child.once('exit',()=>done('failed'));
    child.once('message',msg=>{if(msg==='opened')done('ok')});
  });
}
async function replace({root,folder,installed,asset,args},expected,probe=health,open=launch){
  const fresh=join(folder,'new'),backup=join(folder,'previous');
  const next={version:asset.version,package:asset.name};
  intact(root,installed);
  intact(fresh,next,expected);
  fs.renameSync(root,backup);
  let moved=false;
  try{
    fs.renameSync(fresh,root);moved=true;
    probe(root,next);
    const result=await open(root,next,args);
    if(result==='unknown')return result;
    ensure(result==='ok');
    return 'updated';
  }catch{
    if(moved)fs.renameSync(root,join(folder,'failed'));
    fs.renameSync(backup,root);
    return await open(root,installed,args)==='ok'?'restored':'recovered';
  }
}
async function install(info){
  const {root,folder,cache,installed,asset,parent,args}=info;
  ensure(process.ppid===parent&&process.cwd()===folder&&path.dirname(folder)===path.dirname(root));
  ensure(asset.name===installed.package&&packages.includes(asset.name));
  intact(root,installed);
  health(root,installed);
  const fresh=join(folder,'new');
  const expected=unpack(regular(join(cache,asset.sha256+'.zip'),asset.size),asset,fresh);
  health(fresh,{version:asset.version,package:asset.name});
  const go=await new Promise(resolve=>{
    const timer=setTimeout(()=>resolve(false),30000);
    process.once('disconnect',()=>{clearTimeout(timer);resolve(false)});
    process.once('message',command=>{clearTimeout(timer);resolve(command==='commit')});
    process.send('prepared');
  });
  if(!go)return;
  process.send('starting',()=>{if(process.connected)process.disconnect()});
  for(let i=0;i<150&&running(parent);i++)await delay(200);
  const flag=join(cache,'installing');
  ensure(Number(regular(flag,32))===process.pid);
  let result='deferred';
  try{
    if(running(parent))return;
    try{result=await replace(info,expected)}
    catch{
      // Failure before the first rename leaves the old folder intact.
      if(!fs.existsSync(join(folder,'previous'))&&fs.existsSync(root)){
        await launch(root,installed,args);
      }
    }
  }finally{
    fs.writeFileSync(join(folder,'result.txt'),result+'\n',{flag:'wx',mode:0o600});
    fs.unlinkSync(flag);
  }
}
function prepare(root,cache,installed,asset,args,guard,stillIdle,shutdown){
  const folder=fs.mkdtempSync(join(path.dirname(root),'.summon-update-'));
  privateDir(folder);
  privateDir(join(folder,'src','pi'));
  const script='src/pi/update-install.cjs';
  for(const name of [script,'src/pi/update-archive.cjs','src/strict-json.cjs']){
    fs.copyFileSync(join(root,name),join(folder,name),fs.constants.COPYFILE_EXCL);
  }
  const portable=installed.package===packages[0];
  if(portable)for(const f of ['node.exe','LICENSE.txt'])fs.copyFileSync(join(root,'runtime',f),join(folder,f),fs.constants.COPYFILE_EXCL);
  return new Promise((resolve,reject)=>{
    const child=fork(join(folder,script),[],{
      execPath:portable?join(folder,'node.exe'):process.execPath,execArgv:[],cwd:folder,
      env:cleanEnv(root,process.env),detached:true,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
    let undo,committed=false;
    let aborted=false;
    const fail=()=>{
      if(committed||aborted)return;
      aborted=true;
      if(child.connected)child.disconnect();
      if(undo){undo();undo=null}
      reject(Error('暂不能安装，请关闭其他项目并检查安装目录'));
    };
    child.once('exit',()=>{
      if(!committed){
        fail();
        // Before commit this is exclusively our temporary work directory.
        if(!fs.existsSync(join(folder,'previous')))fs.rm(folder,{recursive:true,force:true},()=>{});
      }
    });
    child.once('error',fail);
    child.on('message',msg=>{
      if(aborted||committed)return;
      try{
        if(msg==='prepared'&&!undo){
          ensure(stillIdle());
          undo=guard.exclusive(child.pid);
          ensure(stillIdle());
          child.send('commit');
        }else if(msg==='starting'&&undo){
          // Final synchronous check before allowing the host to exit.
          ensure(stillIdle());
          committed=true;
          child.unref();shutdown();resolve();
        }else fail();
      }catch{fail()}
    });
    child.send({root,folder,cache,installed,asset,args,parent:process.pid});
  });
}
if(require.main===module&&process.send)process.once('message',info=>install(info).catch(()=>{process.exitCode=1})
  .finally(()=>{if(process.connected)process.disconnect()}));
module.exports={privateDir,regular,intact,lock,replace,prepare,health};
