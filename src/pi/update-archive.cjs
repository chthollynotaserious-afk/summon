'use strict';
// Narrow reader for the deterministic ZIPs emitted by desktop/package.py.
// No shell tools, archive comments, padding, ZIP64, links, data descriptors,
// alternative names or platform-dependent path rewriting.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {parseStrictJson}=require('../strict-json.cjs');
const MAX_DOWNLOAD=96*1024*1024,MAX_EXPANDED=280*1024*1024;
const packages=['Summon-windows-x64-portable.zip','Summon-windows-x64.zip','Summon-linux-x64.zip'];
const digest=data=>crypto.createHash('sha256').update(data).digest('hex');
const ensure=ok=>{if(!ok)throw Error('更新包验证失败')};
function safe(name){
  const parts=name.split('/');
  return parts.length<=12&&name.length<=200&&parts.every(x=>
    /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(x)&&!x.endsWith('.')&&!/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(x));
}
function manifest(data){
  const text=data.toString('utf8'),files=new Map();
  ensure(text.endsWith('\n')&&data.length<=256*1024);
  for(const line of text.slice(0,-1).split('\n')){
    const m=/^([a-f0-9]{64})  ([a-zA-Z0-9._/-]+)$/.exec(line);
    ensure(m&&safe(m[2])&&!files.has(m[2])&&m[2]!=='MANIFEST.sha256');
    files.set(m[2],m[1]);
  }
  return files;
}
function identity(data,version,name){
  const doc=parseStrictJson(data.toString('utf8'));
  ensure(doc.schema===1&&doc.version===version&&doc.package===name&&packages.includes(name));
}
function unpack(buffer,asset,dir){
  ensure(Buffer.isBuffer(buffer)&&buffer.length===asset.size&&buffer.length<=MAX_DOWNLOAD&&
    digest(buffer)===asset.sha256&&packages.includes(asset.name));
  const win=asset.name!==packages[2],portable=asset.name===packages[0];
  const binary=win?'Summon.exe':'Summon';
  const end=buffer.length-22,u16=i=>buffer.readUInt16LE(i),u32=i=>buffer.readUInt32LE(i);
  ensure(end>0&&u32(end)===0x06054b50&&u32(end+4)===0&&u16(end+20)===0);
  const count=u16(end+10),offset=u32(end+16);
  ensure(count===u16(end+8)&&count>0&&count<=768&&offset+u32(end+12)===end);
  const entries=[],names=new Set();
  let pos=offset,local=0,total=0;
  for(let i=0;i<count;i++){
    ensure(pos+46<=end&&u32(pos)===0x02014b50&&u16(pos+8)===0&&u16(pos+10)===8&&
      u16(pos+30)===0&&u16(pos+32)===0&&u16(pos+34)===0&&u32(pos+42)===local);
    const len=u16(pos+28),packed=u32(pos+20),size=u32(pos+24);
    total+=size;
    ensure(size>0&&size<=160*1024*1024&&total<=MAX_EXPANDED&&packed>0&&len<=208&&pos+46+len<=end);
    const raw=buffer.subarray(pos+46,pos+46+len),full=raw.toString('latin1'),name=full.slice(7);
    ensure(full.startsWith('Summon/')&&safe(name)&&!names.has(name.toLowerCase()));
    names.add(name.toLowerCase());
    const executable=name===binary||portable&&name==='runtime/node.exe';
    ensure((u32(pos+38)>>>16)===(executable?0o100755:0o100644));
    const start=local+30+len;
    ensure(start+packed<=offset&&u32(local)===0x04034b50&&u16(local+28)===0&&
      buffer.subarray(pos+6,pos+30).equals(buffer.subarray(local+4,local+28))&&
      raw.equals(buffer.subarray(local+30,start)));
    entries.push({name,executable,size,start,packed,crc:u32(pos+16)});
    pos+=46+len;local=start+packed;
  }
  ensure(pos===end&&local===offset);
  // The caller supplies a new directory in a private sibling of the install.
  // Never merge an archive into an existing folder or follow an existing link.
  fs.mkdirSync(dir,{mode:0o700});
  const sums=new Map();
  let expected;
  for(const {name,executable,size,start,packed,crc} of entries){
    const data=zlib.inflateRawSync(buffer.subarray(start,start+packed),{maxOutputLength:size});
    ensure(data.length===size&&zlib.crc32(data)===crc);
    if(name==='MANIFEST.sha256')expected=manifest(data);
    else sums.set(name,digest(data));
    if(name==='UPDATE.json')identity(data,asset.version,asset.name);
    const file=path.join(dir,...name.split('/'));
    fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    ensure(fs.realpathSync.native(path.dirname(file))===path.dirname(file));
    fs.writeFileSync(file,data,{flag:'wx',mode:executable?0o755:0o644});
  }
  ensure(expected&&expected.size===sums.size&&[...expected].every(([n,h])=>sums.get(n)===h));
  for(const f of [binary,'UPDATE.json','scripts/desktop.cjs','src/pi/desktop.cjs','LICENSE'])ensure(sums.has(f));
  ensure(!sums.has(win?'Summon':'Summon.exe')&&sums.has('runtime/node.exe')===portable&&
    sums.has('runtime/LICENSE.txt')===portable);
  return expected;
}
module.exports={packages,digest,ensure,manifest,identity,unpack,MAX_DOWNLOAD};
