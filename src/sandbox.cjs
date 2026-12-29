'use strict';
// Local Lead only. No interpreter, test script or model runs inside this tree.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {root,hash,check}=require('./store.cjs');
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false});
const fold=s=>s.normalize('NFKC').toLowerCase();
const limit=64000;
function directory(dir){
  check(path.isAbsolute(dir)&&!/^[/\\]{2}/.test(dir)&&stat(dir)?.isDirectory(),'invalid directory');
  const real=fs.realpathSync.native(dir);
  check(path.relative(real,path.resolve(dir))==='','linked directory');
  return real;
}
function parts(name){
  check(typeof name==='string'&&name.length<=220&&name===name.normalize('NFKC'),'invalid path');
  const names=name.split('/');
  for(const s of names)check(/^[\p{L}\p{N}_-][\p{L}\p{N} _.-]*$/u.test(s)&&
    !/[ .]$/.test(s)&&!/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s),'unsafe path');
  return names;
}
function bytes(file){
  const info=stat(file);
  check(info?.isFile()&&info.nlink===1&&info.size<=limit,'linked or oversized file');
  return fs.readFileSync(file);
}
function baseline(source,file){
  let dir=source;
  const names=parts(file.path);
  for(const [i,s] of names.entries()){
    const same=fs.readdirSync(dir).filter(n=>fold(n)===fold(s));
    dir=path.join(dir,s);
    if(!same.length){
      check(file.base===null&&!stat(dir),'missing or aliased file');
      return;
    }
    check(same.length===1&&same[0]===s,'path alias');
    if(i+1<names.length)check(stat(dir)?.isDirectory(),'linked or invalid parent');
  }
  check(file.base!==null&&hash(bytes(dir))===file.base,'baseline changed');
}
function git(source,empty,...args){
  const env={GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(empty,'none'),GIT_NO_LAZY_FETCH:'1',
    GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:'',GIT_NO_REPLACE_OBJECTS:'1'};
  for(const k of ['PATH','SYSTEMROOT','WINDIR','TEMP','TMP','HOME','USERPROFILE'])if(process.env[k])env[k]=process.env[k];
  return execFileSync('git',['--no-pager','-c','core.hooksPath='+empty,'-c','core.fsmonitor=false',
    '-c','gc.auto=0',...args],{cwd:source,env,windowsHide:true,timeout:30000,encoding:'utf8',
      stdio:['ignore','pipe','pipe']}).trim();
}
const receipt=id=>path.join(root,'stage-'+id+'.json');
function validate(record,snapshot){
  const {dir,files,kind}=record;
  directory(path.dirname(dir));directory(dir);
  const known=new Map(files.map(f=>[f.path,f.sha256]));
  if(kind==='git')known.set('.git',record.marker);
  const folders=[];
  function visit(current,prefix){
    for(const name of fs.readdirSync(current)){
      const rel=prefix+name,file=path.join(current,name);
      if(stat(file)?.isDirectory()){
        check(files.some(f=>f.path.startsWith(rel+'/')),'unexpected folder');
        visit(file,rel+'/');folders.push(file);
      }else{
        check(known.has(rel),'candidate changed');
        const content=bytes(file);
        check(hash(content)===known.get(rel),'candidate changed');
        if(snapshot&&rel!=='.git')snapshot.set(rel,content);
        known.delete(rel);
      }
    }
  }
  visit(dir,'');check(!known.size,'missing candidate file');
  return folders;
}
function stage({source,edits},id=randomUUID()){
  check(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id),'invalid candidate id');
  source=directory(source);
  check(Array.isArray(edits)&&edits.length&&edits.length<=24,'invalid file count');
  const names=new Map();
  let total=0;
  const files=edits.map(({path:name,text,base})=>{
    let prefix='';
    for(const s of parts(name)){
      prefix=prefix?prefix+'/'+s:s;
      const prev=names.get(fold(prefix)),leaf=prefix===name;
      check(!prev||(!leaf&&!prev.leaf&&prev.prefix===prefix),'conflicting path');
      names.set(fold(prefix),{prefix,leaf});
    }
    check(base===null||typeof base==='string'&&/^[a-f0-9]{64}$/.test(base),'invalid baseline');
    check(typeof text==='string'&&text.isWellFormed()&&!text.includes('\0')&&Buffer.byteLength(text)<=limit&&
      (total+=Buffer.byteLength(text))<=524288,'invalid text or size');
    baseline(source,{path:name,base});
    return {path:name,base,sha256:hash(text),bytes:Buffer.byteLength(text)};
  });
  const marker=stat(path.join(source,'.git'));
  check(!marker||marker.isDirectory()||marker.isFile(),'invalid git metadata');
  const kind=marker?'git':'copy';
  let parent=directory(os.tmpdir());
  if(marker){
    const home=process.env.CODEX_HOME||(process.platform!=='win32'&&path.join(os.homedir(),'.codex'));
    check(home&&path.isAbsolute(home),'missing Codex home');
    parent=directory(path.join(home,'worktrees'));
  }
  const bucket=path.join(parent,'summon-'+id),dir=path.join(bucket,marker?path.basename(source):'candidate');
  const relative=path.relative(source,dir);
  check(relative.startsWith('..'+path.sep)||path.isAbsolute(relative),'destination inside source');
  const record={id,dir,kind,files};
  fs.mkdirSync(root,{recursive:true,mode:0o700});directory(root);
  fs.mkdirSync(bucket,{mode:0o700});
  const empty=path.join(bucket,'hooks');
  const made=[];
  try{
    if(marker){
      fs.mkdirSync(empty,{mode:0o700});
      record.head=git(source,empty,'rev-parse','--verify','HEAD');
      check(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(record.head),'invalid git revision');
      git(source,empty,'worktree','add','--detach','--no-checkout',dir,record.head);
      directory(dir);
      record.marker=hash(bytes(path.join(dir,'.git')));
    }else fs.mkdirSync(dir,{mode:0o700});
    for(const [i,f] of files.entries()){
      const file=path.join(dir,f.path);
      fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
      directory(path.dirname(file));
      fs.writeFileSync(file,edits[i].text,{flag:'wx',mode:0o600});
      made.push(f);
    }
    verifyFiles(record,source);
    fs.writeFileSync(receipt(id),JSON.stringify({source,record,digest:hash(JSON.stringify(record))}),{flag:'wx',mode:0o600});
    return record;
  }catch(e){
    // Remove only proven writes. An interrupted git add or a changed candidate
    // may need inspection; never recursively delete an unrecognized tree.
    try{
      if(stat(dir)){
        for(const f of files.slice(made.length)){
          let parent=path.dirname(path.join(dir,f.path));
          while(parent!==dir&&stat(parent)?.isDirectory()&&!fs.readdirSync(parent).length){
            directory(parent);fs.rmdirSync(parent);parent=path.dirname(parent);
          }
        }
        remove({...record,files:made},source);
      }else{
        if(stat(empty))fs.rmdirSync(empty);
        fs.rmdirSync(bucket);
      }
    }catch{throw Error('candidate retained for inspection '+id);}
    throw e;
  }
}
function owner(record){
  check(typeof record?.id==='string'&&/^[a-f0-9-]{36}$/.test(record.id),'invalid candidate id');
  const file=receipt(record.id),{source,digest}=JSON.parse(bytes(file));
  check(digest===hash(JSON.stringify(record)),'candidate receipt mismatch');
  return source;
}
function verifyFiles(record,source,cleaning=false,snapshot){
  const {dir,kind,files}=record,empty=path.join(path.dirname(dir),'hooks');
  const folders=validate(record,snapshot);
  if(!cleaning){
    directory(source);
    for(const file of files)baseline(source,file);
  }
  if(kind==='git'){
    directory(source);directory(empty);
    check(!fs.readdirSync(empty).length&&git(dir,empty,'rev-parse','--verify','HEAD')===record.head,'modified worktree');
    if(!cleaning)check(git(source,empty,'rev-parse','--verify','HEAD')===record.head,'source HEAD moved');
    const admin=directory(git(dir,empty,'rev-parse','--absolute-git-dir'));
    check(bytes(path.join(admin,'HEAD')).toString().trim()===record.head,'worktree not detached');
    check(!stat(path.join(admin,'index'))&&!stat(path.join(admin,'locked')),'worktree in use');
  }
  return folders;
}
function verify(record){
  verifyFiles(record,owner(record));
  return {verified:true,id:record.id};
}
// Keep the exact bytes that passed verification. Never pass a path or the
// worktree's administrative marker to the offline validator.
function snapshot(record){
  const source=owner(record),contents=new Map();
  verifyFiles(record,source,false,contents);
  return {project:hash(source),files:record.files.map(file=>contents.get(file.path))};
}
function remove(record,source){
  const {dir,kind,files}=record,bucket=path.dirname(dir),empty=path.join(bucket,'hooks');
  const folders=verifyFiles(record,source,true);
  if(kind==='git'){
    git(source,empty,'worktree','remove','--force',dir);
    fs.rmdirSync(empty);
  }else{
    for(const f of files)fs.unlinkSync(path.join(dir,f.path));
    for(const folder of folders)fs.rmdirSync(folder);
    fs.rmdirSync(dir);
  }
  fs.rmdirSync(bucket);
}
function dispose(record){
  remove(record,owner(record));fs.unlinkSync(receipt(record.id));
  return {disposed:true,id:record.id};
}
function recover(id){
  check(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id),'invalid candidate id');
  if(!stat(receipt(id)))return null;
  const {record}=JSON.parse(bytes(receipt(id)));
  check(record?.id===id,'unexpected candidate');
  verify(record);
  return record;
}
module.exports={stage,verify,dispose,recover,snapshot};
