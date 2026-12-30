'use strict';
// Reads the entries of a small zip in memory. Nothing is ever written to disk.
const zlib=require('node:zlib');

const ENTRIES=64,TOTAL=400*1024;
// Names without the UTF-8 flag are often in the local code page; a garbled name would slip past the name checks.
function label(bytes,utf8){
  if(!utf8)try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{try{return new TextDecoder('gbk').decode(bytes)}catch{}}
  return bytes.toString('utf8');
}
function entries(data,fail){
  let end=-1;
  for(let i=data.length-22;i>=0&&i>=data.length-22-65535;i--)if(data.readUInt32LE(i)===0x06054b50){end=i;break}
  if(end<0)fail();
  const count=data.readUInt16LE(end+10);
  let at=data.readUInt32LE(end+16),total=0;
  if(count>ENTRIES*2)fail();
  const out=[];
  for(let i=0;i<count;i++){
    if(at+46>data.length||data.readUInt32LE(at)!==0x02014b50)fail();
    const flags=data.readUInt16LE(at+8),method=data.readUInt16LE(at+10),packed=data.readUInt32LE(at+20),size=data.readUInt32LE(at+24);
    const n=data.readUInt16LE(at+28),extra=data.readUInt16LE(at+30),comment=data.readUInt16LE(at+32),local=data.readUInt32LE(at+42);
    const name=label(data.subarray(at+46,at+46+n),flags&0x800).replaceAll('\\','/');
    at+=46+n+extra+comment;
    if(name.endsWith('/'))continue;
    total+=size;
    if(flags&1||![0,8].includes(method)||total>TOTAL||out.length>=ENTRIES)fail();
    if(local+30>data.length||data.readUInt32LE(local)!==0x04034b50)fail();
    const start=local+30+data.readUInt16LE(local+26)+data.readUInt16LE(local+28),raw=data.subarray(start,start+packed);
    let body;
    try{body=method?zlib.inflateRawSync(raw,{maxOutputLength:size||1}):raw}catch{fail()}
    if(body.length!==size)fail();
    out.push({name,body});
  }
  return out;
}
module.exports={entries};
