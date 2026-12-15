'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const index=path.join(root,'runtime-paths.json');
// A local installation stores paths only. Never copy a provider's account data.
function locate(name){
  const valueFromEnv=name==='local_config'?localConfigEnv():process.env[name.toUpperCase()];
  if(valueFromEnv)return path.resolve(valueFromEnv);
  if(!fs.existsSync(index))return undefined;
  const value=JSON.parse(fs.readFileSync(index,'utf8').replace(/^\uFEFF/,' '))[name];
  if(value)return path.resolve(root,value);
}
// Older launchers still set this alias. Only forward the canonical name.
const legacyConfigKey='SIGNALBOX_LOCAL_CONFIG';
function localConfigEnv(env=process.env){
  return env.SUMMON_LOCAL_CONFIG || env[legacyConfigKey];
}
module.exports={locate,localConfigEnv,legacyConfigKey};
