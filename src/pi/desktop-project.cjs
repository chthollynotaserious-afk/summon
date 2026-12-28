'use strict';
// The GUI can opt into a NEW project window. Its parent stays in demo or
// library mode. Ignore inherited routes, catalog, subscriptions and suites.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto');
const win=process.platform==='win32';
const normalize=x=>win?x.toLowerCase():x;
function within(dir,file){
  const rel=path.relative(dir,file);
  return !rel||!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);
}
// Called before loading store.cjs so its immutable ledger root is correct.
function locate(folder){
  const fail=()=>{throw Error('请使用真实项目目录的绝对路径，避开用户主目录、安装和配置目录。')};
  try{
    if(typeof folder!=='string'||!path.isAbsolute(folder)||folder===path.parse(folder).root||
        folder.length>1000||/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(folder)||!folder.isWellFormed()||
        (win&&!/^[a-z]:[\\/]/i.test(folder)))return fail();
    const real=fs.realpathSync.native(folder);
    if(normalize(real)!==normalize(path.normalize(folder))||fs.lstatSync(folder).isSymbolicLink())return fail();
    const info=fs.statSync(real,{bigint:true});
    const home=path.join(os.homedir(),'.summon');
    if(!info.isDirectory()||within(real,home)||within(home,real)||within(path.resolve(__dirname,'../..'),real))return fail();
    const id=createHash('sha256').update(JSON.stringify([normalize(real),String(info.dev),String(info.ino)])).digest('hex');
    const dir=path.join(home,'desktop-workspaces',id);
    return {root:real,project:'local-'+id.slice(0,20),dir,file:path.join(dir,'clients.json'),ledger:path.join(dir,'ledger')};
  }catch{return fail()}
}
function prepare(scope){
  const {privateDir}=require('./update-install.cjs');
  const {external}=require('./clients.cjs');
  const base=path.dirname(scope.dir);
  for(const dir of [path.dirname(base),base,scope.dir])privateDir(dir);
  external(scope.dir,'directory');
  privateDir(scope.ledger);
}
function initialize(config,scope){
  const {inspect,trust,snapshot,external}=require('./clients.cjs');
  const {regular}=require('./read-text.cjs');
  const {parseStrictJson}=require('../strict-json.cjs');
  const {file,project}=scope;
  if(locate(scope.root).dir!==scope.dir)throw Error('项目位置已更改');
  // An empty inventory registers no programs, paths, billing declaration or
  // grants. Only the controller holding this project's lock initializes it.
  if(!fs.lstatSync(file,{throwIfNoEntry:false})&&!fs.lstatSync(file+'.trusted',{throwIfNoEntry:false})){
    fs.writeFileSync(file,JSON.stringify({version:1,project,clients:[]}),{mode:0o600,flag:'wx'});
    const empty=inspect(file);
    if(empty.project!==project||empty.entries.length)throw Error('初始清单已变化');
    trust(file,empty.proof);
  }
  config.clientsEnabled=true;
  config.triage=true;
  config.managed=scope;
  process.env.SUMMON_PI_CLIENTS=file;
  delete process.env.SUMMON_PI_SUBSCRIPTION;
  try{
    external(file+'.trusted','approval');
    const grant=parseStrictJson(regular(file+'.trusted',65536).raw);
    const env=grant.desktop===project&&grant.subscription==='no-overage'?{...process.env,SUMMON_PI_SUBSCRIPTION:'no-overage'}:process.env;
    const catalog=snapshot(project,env,scope);
    if(catalog.error||catalog.routes.length&&(env===process.env||!catalog.routes.every(r=>r.online)))
      throw Error('清单未经本项目确认');
    if(catalog.routes.length)process.env.SUMMON_PI_SUBSCRIPTION=env.SUMMON_PI_SUBSCRIPTION;
    config.routes.push(...catalog.routes);
    config.clientRevision=catalog.revision;
  }catch{config.clientError='client_manifest_unavailable_or_changed'}
}
module.exports={locate,prepare,initialize,within};
