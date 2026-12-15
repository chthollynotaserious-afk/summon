'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const root=()=>path.join(os.tmpdir(),'summon-disposable-v1');
const pattern=/^job-([1-9]\d{0,9})-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
function clean(dir){
  if(path.dirname(dir)!==root()||!pattern.test(path.basename(dir))||
    !fs.lstatSync(root()).isDirectory()||!fs.lstatSync(dir).isDirectory())throw Error('unexpected temporary path');
  const errors=[];
  // Remove only a config that points at a bridge.cjs beside this file. A build
  // without room tools never writes one, but may find one left by another build.
  const agentDir=path.join(dir,'.agents');
  try{
    if(fs.lstatSync(agentDir).isDirectory()){
      const config=path.join(agentDir,'mcp_config.json');
      if(fs.existsSync(config)&&fs.lstatSync(config).isFile()&&fs.statSync(config).size<32768){
        const servers=JSON.parse(fs.readFileSync(config,'utf8')).mcpServers;
        if(servers&&Object.keys(servers).length===1&&servers.room?.command===process.execPath&&
          servers.room.args?.[0]===path.join(__dirname,'bridge.cjs')&&servers.room.env?.SUMMON_BRIDGE_GRANT)
          fs.unlinkSync(config);
      }
      fs.rmdirSync(agentDir);
    }
  }catch(e){if(e.code!=='ENOENT')errors.push(agentDir);}
  for(const f of [...fs.readdirSync(dir).filter(n=>/^asset\d+\.(png|jpe?g|wav|mp4)$/.test(n)).map(n=>path.join(dir,n)),dir+'.json']){
    try{fs.rmSync(f,{force:true})}catch{errors.push(f)}
  }
  try{fs.rmdirSync(dir)}catch{errors.push(dir)}
  if(errors.length)throw Error('temporary cleanup incomplete: '+errors.join(', '));
}
function create(){
  fs.mkdirSync(root(),{recursive:true,mode:0o700});
  if(!fs.lstatSync(root()).isDirectory())throw Error('invalid temporary parent');
  for(const name of fs.readdirSync(root())){
    const match=pattern.exec(name);
    if(!match)continue;
    const dir=path.join(root(),name);
    try{
      if(Date.now()-fs.lstatSync(dir).mtimeMs<600000)continue;
      try{process.kill(Number(match[1]),0);continue}catch(e){if(e.code!=='ESRCH')continue}
      clean(dir);
    }catch(e){if(e.code!=='ENOENT')console.error('Skipped stale temporary directory',dir)}
  }
  const dir=path.join(root(),'job-'+process.pid+'-'+randomUUID());
  fs.mkdirSync(dir,{mode:0o700});
  return dir;
}
module.exports={create,clean};
