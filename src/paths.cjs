'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const index=path.join(root,'runtime-paths.json');
// A local installation stores paths only. Never copy a provider's account data.
function locate(name){
  const env=name==='local_config'?'SIGNALBOX_LOCAL_CONFIG':name.toUpperCase();
  if(process.env[env])return path.resolve(process.env[env]);
  if(!fs.existsSync(index))return undefined;
  const value=JSON.parse(fs.readFileSync(index,'utf8').replace(/^\uFEFF/,' '))[name];
  if(value)return path.resolve(root,value);
}
module.exports={locate};
