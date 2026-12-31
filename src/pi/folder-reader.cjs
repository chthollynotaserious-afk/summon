'use strict';
// Only the desktop's human input path can create this one-shot snapshot.
// Names come from a local listing. A model never supplies file paths.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process');
const {hash,check,root}=require('../store.cjs');
const {bytes}=require('./read-text.cjs');
const {within}=require('./desktop-project.cjs');
const app=path.resolve(__dirname,'../..');
const limit=16*1024*1024;
const sensitive=/(?:credential|password|keychain|secret|token|private[-_ ]?key|auth\.|密钥|口令|密码|登录|账本|会话|日志|ledger|sessions?|^logs?$|\.env\b)/i;
const unsafe=/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const hidden=s=>/^[.~]|[. ]$/.test(s)||unsafe.test(s)||sensitive.test(s);
const supported=/\.(?:txt|md|csv|tsv|pdf|docx?|xlsx?)$/i;
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const changed='文件或目录已变化，未继续发送。请重新授权。';
function request(line){
  const starts=[...line.matchAll(/(?<![a-z0-9_])[a-z]:[\\/]|\\\\[^\\\s]+\\/ig)];
  if(!starts.length)return;
  check(starts.length===1&&!starts[0][0].startsWith('\\'),'一次只能授权一个本机目录，不支持网络路径。');
  const i=starts[0].index,quote={'\x60':'\x60','"':'"','“':'”',"'":"'"}[line[i-1]];
  const tail=line.slice(i);
  const end=quote?tail.indexOf(quote):tail.search(/[\n\r，。！？；、,;!?]|里面(?:的|有|那|这|所有|全部|[一二三四五六七八九十\d])|里(?:的|有|边)|下的|中的|内的|目录下|文件夹下|[ \t]+(?:请|帮|阅读|读取|总结|分析|比较|查看|找出)/);
  check(!quote||end>0,'请补全目录路径的引号。');
  const raw=tail.slice(0,end<0?undefined:end).trim();
  check(raw.length<=800&&!/[<>|"*?]|:/.test(raw.slice(2))&&!unsafe.test(raw)&&
    !raw.slice(3).split(/[\\/]/).some(s=>s&&hidden(s)),'请提供一个普通本机目录，避开隐藏或敏感路径。');
  const goal=(line.slice(0,i-(quote?1:0))+'【授权文件夹】'+(end<0?'':tail.slice(end+(quote?1:0)))).trim();
  return {folder:raw,goal:goal==='【授权文件夹】'?'逐份概述材料、给出结论和未核实项。':goal};
}
function identity(p){
  const s=fs.lstatSync(p,{bigint:true});
  check(!s.isSymbolicLink()&&same(fs.realpathSync.native(p),p),changed);
  return [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');
}
function directory(folder){
  const p=path.normalize(folder).replace(/[\\/]+$/,'');
  const base=path.parse(p).root;
  check(path.isAbsolute(p)&&p!==base&&(!process.platform.startsWith('win')||/^[a-z]:\\/i.test(p))&&
    !folder.split(/[\\/]/).some(s=>s&&hidden(s))&&!within(p,os.homedir())&&
    ![app,root,process.env.SystemRoot,path.join(os.homedir(),'.summon')].filter(Boolean).some(x=>within(x,p)||within(p,x)),
    '请选择具体的资料子目录，不能授权整盘、用户主目录、账本或安装目录。');
  try{
    let current=base;
    for(const part of p.slice(base.length).split(path.sep)){
      current=path.join(current,part);
      check(!fs.lstatSync(current).isSymbolicLink());
    }
    check(fs.lstatSync(p).isDirectory()&&same(fs.realpathSync.native(p),p));
    return fs.realpathSync.native(p);
  }catch{throw Error('目录不可用。请核对路径，含空格的目录可用双引号包住。不支持链接或目录联接。')}
}
const textFile=/^(?:txt|md|csv|tsv|diff|patch|js|cjs|mjs|ts|rs|slint|py|css|html|json)$/i;
function selection(folder){
  check(!folder.split(/[\\/]/).some(s=>s==='.'||s==='..'),changed);
  const st=fs.lstatSync(folder);
  if(st.isDirectory())return {path:directory(folder),single:false,stamp:identity(folder)};
  const parent=directory(path.dirname(folder)),name=path.basename(folder);
  check(st.isFile()&&st.nlink===1&&(supported.test(name)||textFile.test(path.extname(name).slice(1)))&&!hidden(name)&&st.size>0&&st.size<=limit,'请选择可读的普通文档。');
  const file=path.join(parent,name);
  return {path:file,single:true,stamp:identity(file)};
}
function inspect(folder,approved){
  if(approved){
    const now=selection(folder);
    check(approved.path===now.path&&approved.stamp===now.stamp&&approved.single===now.single,changed);
    if(now.single){
      const file=now.path;
      // Reusing an approved selection after extraction must detect even
      // same-size edits within the filesystem timestamp resolution.
      if(approved.digest)check(hash(bytes(file,limit).buf)===approved.digest,changed);
      return {approved,files:[{file,name:path.basename(file),size:fs.statSync(file).size,stamp:now.stamp}],skipped:0,verify(){
        check(selection(file).stamp===now.stamp,changed);
      }};
    }
  }
  const dir=directory(folder),stamp=identity(dir),files=[];
  let skipped=0,size=0,seen=0;
  const handle=fs.opendirSync(dir);
  try{
    for(let d;(d=handle.readSync());){
      check(++seen<=1024,'目录过大，请选择较小的子目录。');
      if(!d.isFile()||hidden(d.name)||!supported.test(d.name)||d.name.length>180){skipped++;continue}
      const file=path.join(dir,d.name),s=fs.lstatSync(file);
      if(!s.isFile()||s.nlink!==1||!s.size||s.size>limit){skipped++;continue}
      size+=s.size;
      check(files.length<32&&size<=64*1024*1024,'单次最多 32 份、合计 64 MiB。请分目录处理。');
      files.push({name:d.name,file,size:s.size,stamp:identity(file)});
    }
  }finally{handle.closeSync()}
  check(files.length,'没有可读取的文档。支持 PDF、Word、Excel、UTF-8 文本，每份最多 16 MiB，不递归子目录。');
  files.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
  function verify(){
    try{
      check(identity(dir)===stamp&&directory(dir)===dir);
      for(const x of files)check(identity(x.file)===x.stamp&&fs.lstatSync(x.file).nlink===1);
    }catch{throw Error(changed)}
  }
  return {files,skipped,verify,size};
}
function capabilities(){
  const runtime=path.join(app,'runtime');
  const formats=['UTF-8 文本','Markdown','CSV','TSV'];
  if(fs.existsSync(path.join(runtime,'python','python.exe'))&&fs.existsSync(path.join(app,'scripts','read-document.py'))){
    for(const [name,lib] of [['PDF 文字层','pypdf'],['DOCX','docx'],['XLSX','openpyxl'],['XLS','xlrd']])
      if(fs.existsSync(path.join(runtime,'documents',lib,'__init__.py')))formats.push(name);
  }
  if(fs.existsSync(path.join(runtime,'legacy','node_modules','word-extractor','lib','word.js'))&&
     fs.existsSync(path.join(app,'scripts','read-doc.cjs')))formats.push('DOC');
  return formats.join('、');
}
function decode(kind,buf){
  if(textFile.test(kind)){
    const body=new TextDecoder('utf8',{fatal:true}).decode(buf);
    check(body.length<=300000&&!body.includes('\0'),'过长或非文本');
    return {notes:[],rows:body.split(/\r?\n/).map((s,i)=>['行'+(i+1),s]).filter(x=>x[1].trim())};
  }
  const legacy=kind==='doc',runtime=path.join(app,'runtime');
  const py=path.join(runtime,'python','python.exe');
  const exe=legacy?process.execPath:py;
  const args=legacy?['--permission','--allow-fs-read='+path.join(runtime,'legacy'),'--no-addons',path.join(app,'scripts/read-doc.cjs')]:
    ['-I','-S','-B',path.join(app,'scripts/read-document.py'),kind];
  check(fs.existsSync(exe)&&fs.existsSync(path.join(runtime,legacy?'legacy':'documents')),'缺少本机解析组件');
  return new Promise((resolve,reject)=>{
    const child=execFile(exe,args,{cwd:runtime,windowsHide:true,timeout:25000,maxBuffer:3*1024*1024,
      env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR}},(err,out)=>{
        if(err)return reject(Error(err.code===3?'缺少本机解析组件':err.code===4?'文档超限':err.killed?'解析超时':'格式损坏、加密或无法解析'));
        try{resolve(JSON.parse(out))}catch{reject(Error('解析结果无效'))}
      });
    child.stdin.on('error',()=>{});child.stdin.end(buf);
  });
}
function clean(s){
  return s.replace(/[\p{Cf}\p{Zl}\p{Zp}]/gu,' ').replace(/\r\n?/g,'\n').trim();
}
async function extract(snapshot,valid){
  const docs=[],failures=[];
  let total=0;
  for(const [i,x] of snapshot.files.entries()){
    valid();snapshot.verify();
    const id=i+1;
    try{
      const {buf}=bytes(x.file,limit);
      const source=hash(buf);
      if(snapshot.approved)snapshot.approved.digest=source;
      const {rows,notes}=await module.exports.decode(path.extname(x.name).slice(1).toLowerCase(),buf);
      const lines=rows.map(([loc,s])=>[clean(loc),clean(s)]).filter(x=>x[1]);
      if(!lines.length){failures.push('F'+id+' 无可读文字，扫描件需 OCR');continue}
      const body=lines.map(([where,s])=>where+'  '+s).join('\n');
      // Do not partially release a document containing credential markers.
      if(/[\x00-\x08\x0b-\x1f\x7f-\x9f]|PRIVATE KEY|Bearer\s+\S|(?:api[ _-]?key|authorization|password|passwd|secret|credential|token|cookie|session[ _-]?id|密钥|口令|密码|令牌|凭证)["']?\s*[:=]|github_pat_|gh[pousr]_|sk-[\w-]{10}|AIza[\w-]{20}|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\./iu.test((x.name+'\n'+body).normalize('NFKC'))){
        failures.push('F'+id+' 疑似含敏感信息，整份排除');continue;
      }
      total+=body.length;
      const locations=[...new Set(lines.map(([loc])=>loc.split(/\s+[A-Z]+\d+$/)[0]))];
      const span=locations.length>6?locations.slice(0,3).join('、')+' … '+locations.at(-1)+'（共 '+locations.length+' 处）':locations.join('、');
      docs.push({id,name:x.name,body,notes,source,span:span.slice(0,120)});
    }catch(e){
      const why=/^(?:文档超限|解析超时|缺少本机解析组件|过长或非文本|格式损坏、加密或无法解析)$/.test(e.message)?e.message:'不可读或非 UTF-8';
      failures.push('F'+id+' '+why);
    }
    check(total<=300000,'总文本超过 30 万字符，请分目录处理。尚未发送。');
  }
  valid();snapshot.verify();
  const report=['本地提取 '+docs.length+'/'+snapshot.files.length+' 份，跳过其他条目 '+snapshot.skipped+' 项。',
    ...docs.map(x=>'F'+x.id+' '+x.name+' · '+x.body.length+' 字 '+x.notes.join('；')),...failures].join('\n');
  return {docs,report,failures,verify(){
    snapshot.verify();
    for(const x of docs){
      try{check(hash(bytes(snapshot.files[x.id-1].file,limit).buf)===x.source)}
      catch{throw Error(changed)}
    }
  }};
}
// Advisory coordination inside the existing ledger. Never conveys write authority.
// Release on completion, or after the original local holder is provably gone.
function reservePath(file,task,mode='read'){
  const {tx}=require('../store.cjs'),key='pi:material:holds:v1';
  check(['read','write'].includes(mode)&&typeof task==='string'&&task.length>0);
  const full=fs.realpathSync.native(file),info=fs.lstatSync(full);
  check(info.isDirectory()||info.isFile()&&info.nlink===1,'不能预约链接或特殊文件');
  const parents=[];
  for(let p=full;;p=path.dirname(p)){
    parents.push(hash(process.platform==='win32'?p.toLowerCase():p));
    if(p===path.dirname(p))break;
  }
  const id=require('node:crypto').randomUUID(),pid=process.pid;
  tx((get,put)=>{
    const held=(get(key)||[]).filter(x=>{
      if(x.pid===pid)return true;
      try{process.kill(x.pid,0);return true}catch(e){return e.code!=='ESRCH'}
    });
    check(!held.some(x=>(mode==='write'||x.mode==='write')&&
      (parents.includes(x.parents[0])||x.parents.includes(parents[0]))),'文件或目录正被占用，原操作结束后再试。');
    put(key,[...held,{id,pid,task,parents,mode,at:Date.now(),release:'complete-or-confirmed-exit'}]);
  });
  return ()=>tx((get,put)=>put(key,(get(key)||[]).filter(x=>x.id!==id||x.pid!==pid)));
}
module.exports={reservePath,selection,request,inspect,extract,decode,capabilities};
