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
function approved(target){
 const pin=process.env.SUMMON_PI_PIN_FILE
 if(!pin)return false
 const file=executable(target),proof=JSON.parse(fs.readFileSync(pin,'utf8'))
 const config=require('../paths.cjs').locate('local_config')
 if(!file||!config||digest(config)!==proof.settings)return false
 const prefs=JSON.parse(fs.readFileSync(config,'utf8'))
 if(Object.keys(prefs).join()!=='claude'||Object.keys(prefs.claude).join()!=='config_dir'||!path.isAbsolute(prefs.claude.config_dir)||!fs.statSync(prefs.claude.config_dir).isDirectory())return false
 return proof[target]?.file===file&&proof[target].sha256===digest(file)
}
module.exports={approved,digest,executable}
