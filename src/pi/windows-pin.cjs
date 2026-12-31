const crypto=require('node:crypto'),path=require('node:path'),fs=require('node:fs'),os=require('node:os')
function digest(name){
 const h=crypto.createHash('sha256'),buf=Buffer.alloc(1024*1024),fd=fs.openSync(name,'r')
 try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null)))h.update(buf.subarray(0,n));return h.digest('hex')}finally{fs.closeSync(fd)}
}
function executable(target){
 if(target==='codex')return require('../paths.cjs').locate('codex_cli')
 if(['kimi','ds'].includes(target))return process.env.SUMMON_PI_OPENCODE
 if(!['claude','agy'].includes(target))throw Error('unknown provider')
 return path.join(os.homedir(),'.local','bin',target+'.exe')
}
function issue(target){
 let stage='policy';
 try{
  const pin=process.env.SUMMON_PI_PIN_FILE
  if(!pin)return stage
  const proof=JSON.parse(fs.readFileSync(pin,'utf8'))
  stage='account'
  const config=require('../paths.cjs').locate('local_config')
  if(!config||digest(config)!==proof.settings)return stage
  const prefs=JSON.parse(fs.readFileSync(config,'utf8'))
  if(Object.keys(prefs).join()!=='claude'||Object.keys(prefs.claude).join()!=='config_dir'||!path.isAbsolute(prefs.claude.config_dir)||!fs.statSync(prefs.claude.config_dir).isDirectory())return stage
  stage='path'
  const file=executable(target)
  if(!file||proof[target]?.file!==file)return stage
  return proof[target].sha256===digest(file)?'':'fingerprint'
 }catch{return stage}
}
function approved(target){return !issue(target)}
// Opt-in at the user's local desktop launcher only. Quota reads, workers,
// batch recovery, tests and model selection never grant a new fingerprint.
function signedPair(before,after,signer){
 if(process.platform!=='win32')return false;
 const root=process.env.SystemRoot;
 const cmd=path.join(root,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const test=[
  "$ErrorActionPreference='Stop'",
  "$b=Get-AuthenticodeSignature -LiteralPath $env:SUMMON_NEW_EXE",
  "if($b.Status -ne 'Valid' -or $b.SignerCertificate.GetNameInfo('SimpleName',$false) -cne 'Google LLC'){exit 1}",
  "if($env:SUMMON_OLD_EXE){",
  " $a=Get-AuthenticodeSignature -LiteralPath $env:SUMMON_OLD_EXE",
  " if($a.Status -ne 'Valid' -or $a.SignerCertificate.Thumbprint -cne $b.SignerCertificate.Thumbprint){exit 1}",
  "}elseif(!$env:SUMMON_SIGNER){exit 1}",
  "if($env:SUMMON_SIGNER){",
  " $sha=[Security.Cryptography.SHA256]::Create()",
  " $cert=([BitConverter]::ToString($sha.ComputeHash($b.SignerCertificate.RawData))).Replace('-','').ToLowerInvariant()",
  " if($cert -cne $env:SUMMON_SIGNER){exit 1}",
  "}",
  "exit 0"
 ].join('\n');
 const result=require('node:child_process').spawnSync(cmd,['-NoProfile','-NonInteractive','-Command',test],{
  cwd:root,env:{SystemRoot:root,WINDIR:root,TEMP:os.tmpdir(),TMP:os.tmpdir(),SUMMON_OLD_EXE:before||'',SUMMON_NEW_EXE:after,SUMMON_SIGNER:signer||''},
  windowsHide:true,timeout:18000,stdio:'ignore',shell:false});
 return result.status===0&&!result.error;
}
function regular(file,limit){
 const s=fs.lstatSync(file);
 return s.isFile()&&!s.isSymbolicLink()&&s.nlink===1&&s.size>0&&s.size<=limit&&
   fs.realpathSync.native(file).toLowerCase()===file.toLowerCase();
}
function renewAgy(expected,trustedDir,anchor){
 try{
  if(process.platform!=='win32')return 'unsupported';
  const problem=issue('agy');
  if(!problem)return 'current';
  if(problem!=='fingerprint')return problem;
  const named=executable('agy'),pin=process.env.SUMMON_PI_PIN_FILE,dir=trustedDir||path.dirname(named),limit=768*1024*1024;
  const file=path.join(dir,'agy.exe');
  // A registered parent directory may be a user-owned junction. Its real
  // destination must be pinned separately by the launcher and remain fixed.
  if(!path.isAbsolute(dir)||fs.realpathSync.native(named).toLowerCase()!==file.toLowerCase())return 'path';
  if(!regular(pin,65536)||!regular(file,limit))return 'path';
  const original=fs.readFileSync(pin,'utf8'),proof=require('../strict-json.cjs').parseStrictJson(original);
  const old=proof.agy?.sha256;
  if(proof.agy?.file!==named||!/^[0-9a-f]{64}$/.test(old)||original.split(old).length!==2)return 'policy';
  const next=digest(file);
  if(expected&&expected!==next)return 'changed';
  // AGY can remove its previous executable on first use. A launcher can
  // retain the verified starting binary and signer. A later transition
  // must extend that registration and pass Authenticode again.
  if(anchor&&![anchor.binary,anchor.signer].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))return 'policy';
  const receipt=version=>crypto.createHash('sha256').update(JSON.stringify([named,file,version,anchor.signer])).digest('hex');
  const recorded=anchor&&(anchor.binary===old||proof.agy.signedUpdate===receipt(old));
  const previous=recorded?null:fs.readdirSync(dir).filter(f=>/^agy\.exe\.\d+\.old$/.test(f)).sort().reverse().slice(0,4)
   .map(f=>path.join(dir,f)).find(f=>regular(f,limit)&&digest(f)===old);
  if(!previous&&!recorded)return 'prior';
  if(!signedPair(previous,file,anchor?.signer))return 'signer';
  const updated={...proof,agy:{...proof.agy,sha256:next,...(anchor?{signedUpdate:receipt(next)}:{})}};
  const replacement=anchor?JSON.stringify(updated,null,2)+'\n':original.replace(old,next);
  if(JSON.stringify(JSON.parse(replacement))!==JSON.stringify(updated))return 'policy';
  const tmp=pin+'.'+crypto.randomUUID()+'.tmp';
  fs.writeFileSync(tmp,replacement,{mode:0o600,flag:'wx',flush:true});
  try{
   if(fs.realpathSync.native(named).toLowerCase()!==file.toLowerCase()||!regular(file,limit)||digest(file)!==next||previous&&digest(previous)!==old||fs.readFileSync(pin,'utf8')!==original||
    issue('agy')!=='fingerprint')return 'changed';
   fs.renameSync(tmp,pin);
  }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
  return approved('agy')?'renewed':'changed';
 }catch{return 'unavailable'}
}
module.exports={approved,digest,executable,issue,renewAgy}
