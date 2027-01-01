'use strict';
// A private workspace for one order. Materials are copied in after consent.
// The originals are never opened for writing and nothing is copied back.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {hash,check,root}=require('../../store.cjs');
const SKIP=/^(?:node_modules|target|dist|__pycache__|venv|env)$/i;
const PRIVATE=/^\.|^(?:id_[rde]\w*|auth\.json)$|\.(?:pem|key|pfx|p12|kdbx|sqlite|db)$|credential|password|secret|keychain|密钥|密码|口令|账本/i;
const TEXT=/\.(?:txt|md|csv|tsv|json|jsonl|ya?ml|toml|xml|html?|css|s[ac]ss|[cm]?js|jsx|[cm]?ts|tsx|vue|svg|py|rs|go|java|kt|c|h|cc|cpp|hpp|cs|rb|php|sql|ini|cfg|log|diff|patch)$/i;
const DOCUMENT=/\.(?:pdf|docx?|xlsx?)$/i;
const IMAGE=/\.(?:png|jpe?g)$/i;
const MAX={files:400,bytes:64*1024*1024,file:16*1024*1024};
const inside=(base,p)=>{const r=path.relative(base,p);return !r||!r.startsWith('..')&&!path.isAbsolute(r)};
// The workspace must not overlap the ledger, which members can never see.
function home(){
  const shared=process.env.SUMMON_WORKSPACE_HOME;
  return shared?path.join(path.resolve(shared),'orders',hash(path.resolve(root)).slice(0,12)):path.resolve(root)+'-orders';
}
function create(id){
  check(/^[a-f0-9-]{8,36}$/.test(id),'任务编号无效');
  const base=path.join(home(),id);
  fs.mkdirSync(path.join(base,'ws'),{recursive:true,mode:0o700});
  const real=fs.realpathSync.native(base);
  check(!fs.lstatSync(real).isSymbolicLink()&&!inside(path.resolve(root),real),'任务目录与账本重叠');
  return real;
}
function locate(ws,rel,exists=false){
  check(typeof rel==='string'&&rel&&rel.length<=200&&rel.isWellFormed()&&!/[\x00-\x1f\u202a-\u202e\u2066-\u2069:*?"<>|]/.test(rel)&&!path.isAbsolute(rel),'文件路径无效');
  const parts=rel.replaceAll('\\','/').replace(/^\.\//,'').split('/');
  check(parts.every(x=>x&&x!=='.'&&x!=='..'&&!/[. ]$/.test(x)&&!/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(x)),'文件路径越界 '+rel);
  let now=ws;
  for(const [i,part] of parts.entries()){
    now=path.join(now,part);
    let s;
    try{s=fs.lstatSync(now)}catch(e){if(e.code==='ENOENT')break;throw e}
    check(!s.isSymbolicLink()&&(i<parts.length-1?s.isDirectory():s.isFile()&&s.nlink===1),'文件类型无效 '+rel);
  }
  const abs=path.join(ws,...parts);
  if(exists)check(fs.existsSync(abs),'文件不存在 '+rel);
  return {abs,rel:parts.join('/')};
}
function list(ws){
  const out=[],queue=[''];
  let bytes=0;
  while(queue.length){
    const dir=queue.shift();
    for(const e of fs.readdirSync(path.join(ws,dir),{withFileTypes:true})){
      const rel=dir?dir+'/'+e.name:e.name;
      if(e.isSymbolicLink()||e.name.startsWith('.')||SKIP.test(e.name))continue;
      if(e.isDirectory()){queue.push(rel);continue}
      if(!e.isFile())continue;
      const body=fs.readFileSync(path.join(ws,rel));
      bytes+=body.length;
      check(out.length<2000&&bytes<=4*MAX.bytes,'工作区文件过多或过大');
      out.push({path:rel,bytes:body.length,sha:hash(body)});
    }
  }
  return out.sort((a,b)=>a.path<b.path?-1:1);
}
const index=rows=>Object.fromEntries(rows.map(x=>[x.path,x.sha]));
function changes(before,after){
  const a=index(before),b=index(after);
  return [...Object.keys(b).filter(p=>!a[p]).map(p=>'+ '+p),...Object.keys(b).filter(p=>a[p]&&a[p]!==b[p]).map(p=>'~ '+p),
    ...Object.keys(a).filter(p=>!b[p]).map(p=>'- '+p)];
}
function write(ws,rel,body){
  const f=locate(ws,rel);
  fs.mkdirSync(path.dirname(f.abs),{recursive:true});
  locate(ws,rel);
  const temp=path.join(path.dirname(f.abs),'.part-'+process.pid+'-'+Date.now());
  fs.writeFileSync(temp,body,{flag:'wx',mode:0o600});
  try{fs.renameSync(temp,f.abs)}catch(e){fs.rmSync(temp,{force:true});throw e}
  return {path:f.rel,bytes:Buffer.byteLength(body),sha:hash(body)};
}
// Only names which the user typed in this message can become materials.
// A relay, a document or a model can never add a path or an address later.
function mentions(line){
  const urls=[...new Set((line.match(/https?:\/\/[^\s<>"'`，。！？；、（）()「」『』【】《》]+/ig)||[]).map(x=>x.replace(/[.,;:!?]+$/,'')))];
  let rest=line;
  for(const u of urls)rest=rest.replaceAll(u,' ');
  const paths=[];
  rest=rest.replace(/(["“'‘`「])([a-z]:[\\/][^"”'’`」\r\n]+)(["”'’`」])/ig,(_,a,p)=>{paths.push(p.trim());return ' '});
  for(const m of rest.matchAll(/(?<![a-z0-9_])[a-z]:[\\/][^\s"“”'‘’`<>|*?，。！？；、（）()「」【】《》]+/ig))paths.push(m[0].replace(/[.,;:!?]+$/,''));
  const drive=urls.filter(u=>/^https:\/\/(?:drive|docs)\.google\.com\//i.test(u));
  return {urls:urls.filter(u=>!drive.includes(u)),drive,paths:[...new Set(paths)]};
}
// Names and sizes only, for the consent card. Nothing is read or sent yet.
function survey(paths){
  const rows=[];
  for(const given of paths){
    const p=path.normalize(given).replace(/[\\/]+$/,'');
    let st;
    try{st=fs.lstatSync(p)}catch{throw Error('找不到材料 '+given)}
    const real=fs.realpathSync.native(p),user=os.homedir();
    check(!st.isSymbolicLink()&&real.toLowerCase()===path.resolve(p).toLowerCase(),'不支持链接或目录联接 '+given);
    check(real!==path.parse(real).root&&!inside(real,user)&&
      ![root,home(),process.env.SystemRoot,process.env.CODEX_HOME].filter(Boolean).some(x=>inside(path.resolve(x),real)||inside(real,path.resolve(x))),
      '请选择具体的材料，不能使用整盘、用户主目录、系统、账本或账号目录');
    check(!real.split(/[\\/]/).slice(1).some(x=>PRIVATE.test(x)),'路径含隐藏或敏感名称 '+given);
    const row={from:real,name:path.basename(real),folder:st.isDirectory(),files:[],skipped:0,bytes:0};
    check(!rows.some(x=>x.name.toLowerCase()===row.name.toLowerCase()),'材料重名 '+row.name);
    if(st.isFile()){check(st.size<=MAX.file&&st.nlink===1,'单份材料超过 16 MiB');row.files.push('');row.bytes=st.size}
    else{
      const queue=[''];
      while(queue.length){
        const dir=queue.shift();
        for(const e of fs.readdirSync(path.join(real,dir),{withFileTypes:true})){
          const rel=dir?dir+'/'+e.name:e.name;
          if(PRIVATE.test(e.name)||SKIP.test(e.name)||e.isSymbolicLink()){row.skipped++;continue}
          if(e.isDirectory()){check(rel.split('/').length<=12,'目录层级过深');queue.push(rel);continue}
          const s=fs.lstatSync(path.join(real,rel));
          if(!s.isFile()||s.nlink!==1||s.size>MAX.file){row.skipped++;continue}
          row.files.push(rel);row.bytes+=s.size;
          check(row.files.length<=MAX.files&&row.bytes<=MAX.bytes,'材料超过 '+MAX.files+' 份或 64 MiB，请缩小范围');
        }
      }
      check(row.files.length,'材料目录为空 '+given);
    }
    rows.push(row);
  }
  check(rows.reduce((n,x)=>n+x.files.length,0)<=MAX.files&&rows.reduce((n,x)=>n+x.bytes,0)<=MAX.bytes,'材料合计过多，请缩小范围');
  return rows;
}
// Reading one folder of documents already has its own flow. Anything that
// needs a program, a picture, a page or a new file becomes an order.
function reading(line){
  const m=mentions(line);
  if(!m.paths.length)return true;
  if(m.paths.length!==1||m.urls.length||m.drive.length||
    /(?:生成|制作|写入|导出|保存|存[成为]|写[成个]|整理[成为]|做[成个]|编写)[^。；\n]{0,24}(?:文件|表格|图表|图片|网页|页面|程序|脚本|\.[a-z]{2,4}(?![a-z]))/i.test(line))return m.paths.length===1&&!m.urls.length&&!fs.existsSync(m.paths[0]);
  try{
    const [row]=survey(m.paths);
    const names=row.files.map(f=>f||row.name),documents=/\.(?:txt|md|csv|tsv|pdf|docx?|xlsx?)$/i;
    // The reader skips other kinds, as before. Code and pictures need tools.
    return names.some(f=>documents.test(f))&&names.every(f=>!f.includes('/')&&(documents.test(f)||!TEXT.test(f)&&!IMAGE.test(f)));
  }catch{return true}
}
// A single folder is the user's working folder. Its contents keep their own
// relative paths, so a delivered program also runs in the original place.
function importAll(base,rows){
  const ws=path.join(base,'ws'),flat=rows.length===1&&rows[0].folder;
  for(const row of rows)for(const rel of row.files){
    const source=rel?path.join(row.from,rel):row.from;
    const s=fs.lstatSync(source);
    check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size<=MAX.file&&inside(row.from,fs.realpathSync.native(source)),'材料已变化 '+row.name);
    write(ws,flat?rel:rel?row.name+'/'+rel:row.name,fs.readFileSync(source));
  }
}
module.exports={TEXT,DOCUMENT,IMAGE,home,create,locate,list,index,changes,write,mentions,survey,reading,importAll,inside};
