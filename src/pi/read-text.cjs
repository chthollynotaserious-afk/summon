'use strict';
const fs=require('node:fs'),path=require('node:path');
const {check}=require('../store.cjs');
// Shared, bounded read of a selected UTF-8 file. No symlinks, hard links,
// named pipes or changes between stat, open and the final byte.
function bytes(file,max){
  check(path.isAbsolute(file)&&!file.startsWith('//')&&!file.startsWith('\\\\')&&fs.realpathSync.native(file)===file);
  const st=fs.lstatSync(file);
  check(st.isFile()&&st.nlink===1&&st.size>0&&st.size<=max);
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
  try{
    const verify=()=>{
      const s=fs.fstatSync(fd);
      check(s.dev===st.dev&&s.ino===st.ino&&s.size===st.size&&s.mtimeMs===st.mtimeMs&&s.nlink===1);
    };
    verify();
    const buf=Buffer.alloc(st.size);
    for(let off=0;off<buf.length;){
      const n=fs.readSync(fd,buf,off,buf.length-off,null);
      check(n);off+=n;
    }
    verify();check(fs.realpathSync.native(file)===file);
    return {buf,updated:new Date(st.mtimeMs).toISOString()};
  }finally{fs.closeSync(fd)}
}
function regular(file,max){
  const {buf,updated}=bytes(file,max);
  return {raw:new TextDecoder('utf8',{fatal:true}).decode(buf),updated};
}
module.exports={regular,bytes};
