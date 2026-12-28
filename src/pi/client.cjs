'use strict';
// Resolve the executable exactly as the isolated worker does. This check
// never starts a provider or reads an authentication profile.
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {locate}=require('../paths.cjs');
function clientState(r){
  const {clientRoute,windowsRoute}=require('./clients.cjs');
  if(clientRoute(r)||windowsRoute(r))return r.online?'approved':'unchecked';
  if(process.env.SUMMON_PI_PIN_FILE&&r.location==='local'){
    try{return require('./windows-pin.cjs').approved(r.target)?'found':'missing'}catch{return 'missing'}
  }
  if(r.manual)return 'manual';
  const win=process.platform==='win32',go=['ds','kimi'].includes(r.target);
  let name;
  if(go){
    name=process.env.SUMMON_PI_OPENCODE;
    if(name&&!path.isAbsolute(name))return 'missing';
    if(!name&&!win)name='opencode';
  }else if(r.target==='codex')name=locate('codex_cli')||(!win?'codex':undefined);
  else{
    // An explicitly configured Summon installation may supply a custom
    // client. Do not guess, read its private file, or silently use another.
    if(locate('local_config')||fs.existsSync(path.resolve(__dirname,'../../config/local.json')))return 'unknown';
    name=win?path.join(os.homedir(),'.local','bin',r.target+'.exe'):r.target;
  }
  if(!name||win&&!/\.exe$/i.test(name))return 'missing';
  const paths=path.isAbsolute(name)?[name]:(process.env.PATH||'').split(path.delimiter)
    .filter(d=>path.isAbsolute(d)).map(d=>path.join(d,name));
  for(const p of paths){
    try{if(fs.statSync(p).isFile()){fs.accessSync(p,fs.constants.X_OK);return 'found'}}catch{}
  }
  return 'missing';
}
module.exports={clientState};
