'use strict';
// A browser can reconnect to Pi on a different loopback port. Store only the
// preference for that surface, outside the project, tokens and ledger.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const modes=['system','zh-CN','en'];
function location(surface){
  const home=os.homedir();
  if(surface!=='web'||!path.isAbsolute(home))throw Error('invalid language preference');
  const dir=path.join(home,'.summon');
  return {dir,file:path.join(dir,'web-language-v1')};
}
function regular(file){
  const stat=fs.lstatSync(file,{throwIfNoEntry:false});
  if(stat&&(!stat.isFile()||stat.nlink!==1||stat.size>16))throw Error('invalid language preference');
  return !!stat;
}
function readMode(surface){
  try{
    const {dir,file}=location(surface);
    if(!fs.lstatSync(dir).isDirectory()||!regular(file))return 'system';
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    try{
      if(!fs.fstatSync(fd).isFile())return 'system';
      const bytes=Buffer.alloc(17);
      const mode=bytes.toString('utf8',0,fs.readSync(fd,bytes)).trim();
      if(modes.includes(mode))return mode;
    }finally{fs.closeSync(fd)}
  }catch{} // A missing, malformed or inaccessible file follows the system.
  return 'system';
}
function writeMode(surface,mode){
  if(!modes.includes(mode))throw Error('invalid language preference');
  const {dir,file}=location(surface);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(!fs.lstatSync(dir).isDirectory())throw Error('invalid language preference');
  regular(file);
  const temp=file+'.'+randomUUID();
  const fd=fs.openSync(temp,'wx',0o600);
  try{
    try{fs.writeFileSync(fd,mode+'\n')}finally{fs.closeSync(fd)}
    fs.renameSync(temp,file);
  }catch(e){try{fs.unlinkSync(temp)}catch{}throw e}
  return mode;
}
module.exports={readMode,writeMode};
