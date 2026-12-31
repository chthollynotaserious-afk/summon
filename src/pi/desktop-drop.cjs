'use strict';
// Private native events only. A directory is a picker, not a bulk upload.
// The UI sees short-lived IDs and the preview; command strings cannot name files.
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {check,hash}=require('../store.cjs');
const {regular}=require('./read-text.cjs');
const {absolute}=require('./clients.cjs');
const {safe}=require('./memory.cjs');

const limit=8192;
const unavailable='只能预览普通小型 UTF-8 文本。请排除链接、隐藏路径、敏感内容或已变化的文件。';
function inspect(file,document=false){
  check(absolute(file)&&file!==path.parse(file).root&&file.isWellFormed());
  const parts=file.slice(path.parse(file).root.length).split(path.sep);
  check(parts.every(name=>name&&!/^(?:\.|node_modules$|Windows$|System Volume Information$)|[\p{C}\p{Zl}\p{Zp}]/iu.test(name)));
  const label=path.basename(file);
  check(label.length<=120&&safe(label)&&!/credential|password|keychain|\.env\b|secret|token|private[-_ ]?key|auth\.|密钥|口令|密码/i.test(label));
  check(fs.realpathSync.native(file)===file);
  const stat=fs.lstatSync(file);
  check(stat.isDirectory()||stat.isFile()&&stat.nlink===1&&stat.size>0&&(document||stat.size<=limit&&
    /\.(?:txt|md|csv|diff|patch|js|cjs|mjs|ts|rs|slint|py|css|html|json)$/i.test(label)));
  return {directory:stat.isDirectory(),label,size:stat.size,identity:[stat.dev,stat.ino,stat.mtimeMs,stat.size]};
}
function read(file){
  try{
    const {identity,label,size}=inspect(file);
    const {raw,updated}=regular(file,limit);
    check(raw.trim()&&safe(raw.replace(/\r\n?|\n|\t/g,' ')));
    const citation=JSON.stringify({name:label,text:raw});
    return {citation,body:raw,label,size,updated,seal:hash(JSON.stringify([identity,citation]))};
  }catch{throw Error(unavailable)}
}
function shelf(emit,desk=()=>false){
  const files=new Map();
  let preview,selected;
  function event(stage,fields={}){
    emit({kind:'local',stage,items:[],label:'',body:'',id:'',...fields});
  }
  function clear(){
    if(files.size||preview||selected)event('clear');
    files.clear();preview=null;selected=null;
  }
  function show(file){
    let info;
    try{info=read(file)}catch(e){
      if(!desk())throw e;
      inspect(file,true);
      const picked=require('./folder-reader.cjs').selection(file);
      check(picked.single,'请选择单份普通文档');
      const label=path.basename(file),size=fs.statSync(file).size;
      check(safe(label)&&label.length<=120,'文件名不可用');
      info={label,size,updated:'待本机提取',body:'选择后输入问题，确认本机提取。复杂工单可由 Desk 邀请协作。需要代读时写「请让 DS 代读」。每次发送前可查看全文并拒绝。输入「仅本地预览」只看提取结果。',picked};
    }
    const {label,size,body,updated,seal,picked}=info;
    preview={file,seal,label,picked,id:randomUUID()};
    files.clear();
    event('preview',{label,id:preview.id,body,items:[{title:size+' B  ·  '+updated}]});
  }
  function drop(file){
    clear();
    try{
      if(desk()&&absolute(file)&&fs.lstatSync(file).isFile())return show(file);
      const source=inspect(file);
      if(!source.directory)return show(file);
      const dir=fs.opendirSync(file),items=[];
      try{
        for(let i=0;i<128&&items.length<32;i++){
          const entry=dir.readSync();
          if(!entry)break;
          if(!entry.isFile())continue;
          const name=path.join(file,entry.name);
          try{
            const info=inspect(name),key=randomUUID();
            if(info.directory)continue;
            files.set(key,name);
            items.push({key,title:info.label,tag:info.size+' B'});
          }catch{} // Skip ineligible entries without reading a byte of content.
        }
      }finally{dir.closeSync()}
      check(items.length);
      event('browse',{label:source.label,items:items.sort((a,b)=>a.title.localeCompare(b.title))});
    }catch{clear();throw Error(desk()?'无法选择此文件。请选择 16 MiB 以内的普通文本、PDF、Word 或 Excel，避开隐藏路径、链接和敏感文件。':unavailable)}
  }
  function choose(id){
    const file=files.get(id);
    check(file,'请重新拖入目录');
    try{show(file)}catch(e){clear();throw e}
  }
  function use(id){
    check(preview&&preview.id===id,'请重新预览文件');
    selected=preview;preview=null;
    event('selected',{label:selected.label,id});
  }
  function take(id){
    check(selected&&selected.id===id,'本次引用不可用，请重新拖入并选择文件');
    const {file,seal,picked}=selected;
    clear();
    // Re-open before presenting the dispatch and again after confirmation.
    const direct=()=>{
      check(!picked,'这份文档需由 DS 代读，请去掉成员点名后发送给 Desk。');
      const fresh=read(file);
      check(fresh.seal===seal,'引用已变化，请重新预览');
      return fresh.citation;
    };
    if(desk())direct.document=()=>{
      if(!picked)direct();
      return {folder:file,picked:picked||require('./folder-reader.cjs').selection(file)};
    };
    return direct;
  }
  return {drop,choose,use,take,clear};
}
module.exports={shelf};
