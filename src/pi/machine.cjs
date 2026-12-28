'use strict';
// General, read-only facts about this computer: system, processor, memory,
// display adapters of any vendor and free disk space. Fixed system calls
// only. No shell, directory listing, serial numbers, accounts or software.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFile}=require('node:child_process');
const soon=(promise,ms)=>{
  let timer;
  return Promise.race([promise.catch(()=>undefined),new Promise(ok=>{timer=setTimeout(ok,ms)})]).finally(()=>clearTimeout(timer));
};
const gb=n=>(n/2**30).toFixed(0)+' GB';
const displayClass='HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';
function adapters(raw=''){
  const found=[];
  for(const block of raw.split(/\r?\n(?=HKEY_)/)){
    if(!/^HKEY_[^\r\n]*\\\d{4}\s*(?:\r?\n|$)/.test(block))continue;
    const value=name=>new RegExp('^\\s+'+name.replace('.','\\.')+'\\s+REG_\\w+\\s+(.+?)\\s*$','m').exec(block)?.[1];
    const name=value('DriverDesc'),size=Number(value('HardwareInformation.qwMemorySize'));
    if(name&&!/Basic (?:Display|Render)|Remote|Virtual|Indirect/i.test(name))
      found.push('显卡 '+name.slice(0,80)+(size>=2**28?'，专用显存 '+gb(size):'，显存大小未知')+
        (value('DriverVersion')?'，驱动 '+value('DriverVersion').slice(0,30):''));
  }
  return [...new Set(found)].slice(0,4);
}
async function facts({memory=()=>({total:os.totalmem(),free:os.freemem()}),run=execFile,platform=process.platform}={}){
  const windows=platform==='win32',m=memory();
  const lines=['系统 '+os.type()+' '+os.release(),'处理器 '+(os.cpus()[0]?.model.trim()||'未知'),
    '内存 '+gb(m.total)+'（空闲 '+gb(m.free)+'）'];
  const raw=windows?await soon(new Promise((ok,fail)=>run(path.join(process.env.SystemRoot||'C:\\Windows','System32','reg.exe'),
    ['query',displayClass,'/s'],{timeout:4000,windowsHide:true,maxBuffer:4*2**20},(e,out)=>out?ok(String(out)):fail(e||Error('empty')))),4500):'';
  const cards=adapters(raw);
  lines.push(...(cards.length?cards:['显卡信息没有读到']));
  const roots=windows?['C','D','E','F'].map(x=>x+':\\'):['/'];
  const free=(await Promise.all(roots.map(async root=>{
    const s=await soon(fs.promises.statfs(root),1500);
    return s?root.replace('\\','')+' '+gb(s.bavail*s.bsize):'';
  }))).filter(Boolean);
  if(free.length)lines.push('磁盘余量 '+free.join('、'));
  return lines.join('；');
}
module.exports={facts,adapters};