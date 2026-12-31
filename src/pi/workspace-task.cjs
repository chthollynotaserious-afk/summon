'use strict';
// workspace-task.cjs: 只解析不执行。Node24 / Windows。脚本以普通用户权限运行，授权前须人工复核 signature
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {findTool}=require('./workspace.cjs');
const H=(a,b)=>crypto.createHash(a).update(b).digest('hex');
const NPM=['test','build','start','package','lint','check'];
const low=s=>s.toLowerCase();
const rootOf=r=>fs.realpathSync.native(path.resolve(r));

function safe(R,rel){
  if(typeof rel!=='string'||!rel||rel.includes('\0')||path.isAbsolute(rel)||/^[\\/]|[<>:"|?*]/.test(rel))
    throw new Error('不安全路径: '+rel);
  const p=path.resolve(R,rel),r=path.relative(R,p);
  if(r==='..'||r.startsWith('..'+path.sep)||path.isAbsolute(r))throw new Error('路径穿越: '+rel);
  let cur=R;
  for(const s of r.split(path.sep).filter(Boolean)){
    cur=path.join(cur,s);let st;
    try{st=fs.lstatSync(cur)}catch{return p}
    if(st.isSymbolicLink())throw new Error('拒绝链接/联接点: '+cur);
  }
  if(fs.existsSync(p)&&low(fs.realpathSync.native(p))!==low(p))throw new Error('拒绝重解析点: '+rel);
  return p;
}
function rd(R,rel){const p=safe(R,rel);try{return fs.lstatSync(p).isFile()&&fs.lstatSync(p).nlink===1&&fs.statSync(p).size<=2**21?fs.readFileSync(p):null}catch{return null}}
const fd=(R,rels)=>Object.fromEntries(rels.map(r=>{const b=rd(R,r);return[r.replace(/\\/g,'/'),b?H('sha256',b):null]}));
function task(id,source,exe,args,cwd,bind,missing,env){
  const signature='sha256:'+H('sha256',JSON.stringify({id,exe,args,cwd,bind,env:env||{}}));
  return{id,source,exe,args,cwd,signature,missing:missing||'',env:env||{},review:'普通用户权限执行，需人工复核'};
}

function discover(root,sub='.'){
  const R=rootOf(root),cwd=safe(R,sub||'.'),J=f=>path.join(sub||'.',f),out=[];
  if(!fs.lstatSync(cwd).isDirectory())throw new Error('子目录不存在: '+sub);
  // Cargo：有锁文件就沿用 --locked。无锁时仅允许零依赖工程离线生成锁，任何情况下都不下载。
  if(rd(R,J('Cargo.toml'))){
    const files=fd(R,[J('Cargo.toml'),J('Cargo.lock')]),miss=[];
    const bin=process.env.SUMMON_RUST_BIN;let exe=null;
    if(!bin||!path.isAbsolute(bin))miss.push('SUMMON_RUST_BIN 未设置或非绝对路径');
    else{const c=/\.exe$/i.test(bin)?bin:path.join(bin,'cargo.exe');fs.existsSync(c)?exe=c:miss.push('缺少 '+c)}
    const locked=!!files[J('Cargo.lock').replace(/\\/g,'/')];
    if(!locked&&/^\s*\[(?:[\w.'"()=, -]*\.)?(?:dev-|build-)?dependencies\b/m.test(String(rd(R,J('Cargo.toml')))))miss.push('有依赖但缺少 Cargo.lock，离线无法解析');
    for(const v of['build','test','run','package'])
      // 打包指可直接运行的发布版程序，不是上传用的源码包。
      out.push(task('cargo:'+v,'Cargo.toml',miss.length?null:exe,
        [...(v==='package'?['build','--release']:[v]),'--manifest-path',path.join(cwd,'Cargo.toml'),...(locked?['--locked']:[]),'--offline'],cwd,{files},miss.join('; '),
        {CARGO_NET_OFFLINE:'true'}));
  }
  // npm：仅现有 scripts；--ignore-scripts 禁止 pre/post，但仍运行指定脚本
  const pj=rd(R,J('package.json'));
  if(pj){
    let s;try{s=JSON.parse(pj).scripts||{}}catch{s=null}
    const npm=findTool('npm.cmd',process.env.SUMMON_NODE_HOME&&path.join(process.env.SUMMON_NODE_HOME,'npm.cmd'));
    const cli=npm?path.join(path.dirname(npm),'node_modules','npm','bin','npm-cli.js'):'';
    const has=!!npm&&fs.existsSync(cli);
    const files=fd(R,[J('package.json'),J('package-lock.json'),J('npm-shrinkwrap.json')]);
    if(!s)out.push(task('npm:invalid','package.json',null,[],cwd,{files},'package.json 无法解析'));
    else for(const n of NPM)if(typeof s[n]==='string')
      out.push(task('npm:'+n,'package.json',has?process.execPath:null,
        [cli,'run',n,'--offline','--ignore-scripts'],cwd,{files,script:s[n]},
        has?'':'本机未找到 npm'));
  }
  // 显式 summon.tasks.json
  const st=rd(R,J('summon.tasks.json'));
  if(st){
    let list;try{list=JSON.parse(st)}catch{list=null}
    if(!Array.isArray(list))throw new Error('summon.tasks.json 必须是数组');
    const seen=new Set(out.map(t=>t.id));
    for(const t of list){
      if(!t||typeof t.id!=='string'||!/^[\w.:-]{1,64}$/.test(t.id)||seen.has(t.id))throw new Error('非法或重复 id: '+(t&&t.id));
      if(t.exe!=='node')throw new Error(t.id+': exe 仅允许 node');
      if(!Array.isArray(t.args)||!t.args.length||!t.args.every(a=>typeof a==='string'))throw new Error(t.id+': args 非法');
      seen.add(t.id);
      const tc=safe(R,path.join(sub||'.',t.cwd||'.')),relc=path.relative(R,tc)||'.';
      const script=path.join(relc,t.args[0]);safe(R,script);
      const files=fd(R,[J('summon.tasks.json'),script]),miss=files[script.replace(/\\/g,'/')]?'':'脚本不存在: '+script;
      out.push(task(t.id,'summon.tasks.json',miss?null:process.execPath,
        [safe(R,script),...t.args.slice(1)],tc,{files},miss));
    }
  }
  return out;
}
// 执行器在运行前调用：重新解析并比对指纹，任何脚本/锁变化即失效
function verify(root,sub,id,signature){const t=discover(root,sub).find(x=>x.id===id);return!!t&&!t.missing&&t.signature===signature}


// Status only. Repository settings can name programs (content filters, or an
// include that adds one), and opening a project must never start them.
function git(root){
 const exe=findTool('git.exe',process.env.SUMMON_GIT);if(!exe||!fs.lstatSync(path.join(root,'.git'),{throwIfNoEntry:false})?.isDirectory())return 'Git UNKNOWN';
 for(const f of ['config','config.worktree']){
  let text='';try{text=fs.readFileSync(path.join(root,'.git',f),'utf8')}catch(e){if(e.code!=='ENOENT')return 'Git UNKNOWN'}
  if(/\[\s*(?:filter|include)/i.test(text))return 'Git UNKNOWN';
 }
 const r=require('child_process').spawnSync(exe,['--no-optional-locks','-c','core.fsmonitor=false','-c','core.hooksPath=NUL','-c','core.untrackedCache=false','status','--porcelain=v1','--ignored','--ignore-submodules=all','-z'],{cwd:root,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'NUL',GIT_TERMINAL_PROMPT:'0'},timeout:5000,windowsHide:true});
 return r.error||r.status!==0?'Git UNKNOWN':r.stdout.split('\0').filter(Boolean).slice(0,100);
}
module.exports={discover,verify,git,safe};
