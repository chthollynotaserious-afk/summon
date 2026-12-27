'use strict';
// Only the installed native host owns this client. No repository config,
// command, environment override, model text or dropped file can set a URL.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const https=require('node:https');
const {randomUUID}=require('node:crypto');
const {parseStrictJson}=require('../strict-json.cjs');
const {packages,digest,ensure,identity,MAX_DOWNLOAD}=require('./update-archive.cjs');
const owner='chthollynotaserious-afk',repo=owner+'/summon',repositoryId=1490595891;
const api='https://api.github.com/repos/'+repo,download='https://github.com/'+repo+'/releases/download/';
const manifest='desktop-update.json',period=12*3600*1000;
const text=b=>new TextDecoder('utf-8',{fatal:true}).decode(b);
const publisher=u=>u?.id===227078309&&u.login===owner;
// The owner may attach the verified batch using the repository's manual
// workflow. The release and signed commit must still belong to the owner.
const uploader=u=>publisher(u)||u?.id===41898282&&u.login==='github-actions[bot]'&&u.type==='Bot';
const sha=s=>typeof s==='string'&&/^[0-9a-f]{40}$/.test(s);
function version(s){
  // Stable and rc.N are the only channels published by this repository.
  const part='(0|[1-9][0-9]{0,8})';
  const match=typeof s==='string'&&new RegExp('^'+part+'[.]'+part+'[.]'+part+'(?:-rc[.]'+part+')?$').exec(s);
  return match?[+match[1],+match[2],+match[3],match[4]===undefined?Infinity:+match[4]]:null;
}
function compare(a,b){
  for(let i=0;i<4;i++)if(a[i]!==b[i])return a[i]>b[i]?1:-1;
  return 0;
}
function newer(current,tag,pre){
  const a=version(current),b=version(tag);
  return !!(a&&b&&a[0]===b[0]&&(b[3]!==Infinity)===pre&&
    (a[3]!==Infinity||!pre)&&compare(b,a)>0);
}
function validAddress(value,redirect=false){
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&!url.hash&&
      (redirect?url.hostname==='release-assets.githubusercontent.com'&&
        url.pathname.startsWith('/github-production-release-asset/'+repositoryId+'/'):
        url.href===value&&(value.startsWith(api+'/')||value.startsWith(download)));
  }catch{return false}
}
async function fetchBytes(url,limit,signal,progress,redirect=false){
  ensure(validAddress(url,redirect));
  const res=await new Promise((resolve,reject)=>{
    const req=https.get(url,{signal,rejectUnauthorized:true,timeout:18000,
      headers:{'User-Agent':'Summon-Desktop-Updater','Accept':url.startsWith(api+'/')?'application/vnd.github+json':'application/octet-stream'}},resolve);
    req.once('timeout',()=>req.destroy(Error('timeout')));
    req.once('error',reject);
  });
  if([301,302,303,307,308].includes(res.statusCode)){
    res.destroy();
    ensure(url.startsWith(download)&&!redirect);
    return fetchBytes(res.headers.location,limit,signal,progress,true);
  }
  if(res.statusCode!==200||Number(res.headers['content-length']||0)>limit){
    res.destroy();throw Error('download unavailable');
  }
  const chunks=[];
  let bytes=0,last=-1;
  for await(const chunk of res){
    bytes+=chunk.length;
    ensure(bytes<=limit);
    chunks.push(chunk);
    const pct=Math.floor(bytes*100/limit);
    if(progress&&pct!==last)progress(last=pct);
  }
  ensure(res.complete);
  return Buffer.concat(chunks,bytes);
}
function assetOf(release,name){
  const matches=release.assets.filter(x=>x.name===name);
  const asset=matches[0],url=download+release.tag_name+'/'+name;
  ensure(matches.length===1&&asset.state==='uploaded'&&asset.browser_download_url===url&&
    Number.isSafeInteger(asset.size)&&asset.size>0&&asset.size<=MAX_DOWNLOAD&&uploader(asset.uploader));
  return {url,size:asset.size,digest:asset.digest};
}
function signedCommit(commit,fingerprint,tag){
  // Trust GitHub's online verification of its web-flow merge signature,
  // not a signed flag in a Release, a checksum asset, or the tag alone.
  const m=commit.commit,v=m?.verification;
  ensure(sha(commit.sha)&&publisher(commit.author)&&commit.committer?.login==='web-flow'&&
    m.committer?.name==='GitHub'&&commit.parents?.length===2&&commit.parents.every(x=>sha(x.sha))&&
    v?.verified===true&&v.reason==='valid'&&v.signature?.startsWith('-----BEGIN PGP SIGNATURE-----')&&
    v.payload?.startsWith('tree '+m.tree.sha+'\nparent '+commit.parents.map(p=>p.sha).join('\nparent ')+'\n')&&
    v.payload.slice(v.payload.indexOf('\n\n')+2).trimEnd()===m.message.trimEnd());
  const trailers=m.message.split('\n').filter(l=>l.startsWith('Summon-Desktop-'));
  ensure(trailers.length===2&&trailers[0]==='Summon-Desktop-Tag: '+tag&&
    trailers[1]==='Summon-Desktop-SHA256: '+fingerprint);
  return commit.sha;
}
async function discover(installed,signal,get=fetchBytes){
  ensure(packages.includes(installed.package)&&version(installed.version));
  const json=async suffix=>parseStrictJson(text(await get(api+suffix,4*1024*1024,signal)));
  const releases=await json('/releases?per_page=50');
  const found=releases.filter(r=>r.draft===false&&typeof r.tag_name==='string'&&r.tag_name.startsWith('v')&&
    newer(installed.version,r.tag_name.slice(1),r.prerelease));
  if(!found.length)return null;
  const release=found.sort((a,b)=>compare(version(b.tag_name.slice(1)),version(a.tag_name.slice(1))))[0];
  const tag=release.tag_name;
  ensure(publisher(release.author)&&release.html_url==='https://github.com/'+repo+'/releases/tag/'+tag);
  const index=assetOf(release,manifest),archive=assetOf(release,installed.package);
  ensure(index.size<=32768);
  const body=await get(index.url,index.size,signal);
  ensure(body.length===index.size);
  const proof=digest(body);
  const commit=signedCommit(await json('/commits/'+tag),proof,tag);
  const main=await json('/compare/'+commit+'...main?per_page=1');
  ensure(main.merge_base_commit?.sha===commit&&['identical','ahead'].includes(main.status));
  const checks=await json('/actions/workflows/test.yml/runs?event=push&head_sha='+commit+'&per_page=5');
  ensure(checks.workflow_runs.some(x=>x.head_sha===commit&&x.repository?.id===repositoryId&&
    x.event==='push'&&x.head_branch==='main'&&x.conclusion==='success'&&x.status==='completed'));
  const result=parseStrictJson(text(body));
  ensure(result.schema===1&&result.version===tag.slice(1)&&typeof result.notes==='string'&&
    result.notes.length>0&&result.notes.length<=2000&&!/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(result.notes));
  ensure(Array.isArray(result.files)&&result.files.length===packages.length&&packages.every(name=>
    result.files.filter(f=>f.name===name&&Number.isSafeInteger(f.size)&&f.size>0&&f.size<=MAX_DOWNLOAD&&
      typeof f.sha256==='string'&&/^[a-f0-9]{64}$/.test(f.sha256)).length===1));
  const asset=result.files.find(x=>x.name===installed.package);
  ensure(asset.size===archive.size&&(!archive.digest||archive.digest==='sha256:'+asset.sha256)&&
    (!index.digest||index.digest==='sha256:'+proof));
  return {version:result.version,name:asset.name,size:asset.size,sha256:asset.sha256,
    url:archive.url,notes:result.notes,commit};
}
function installedAt(root,platform=process.platform,arch=process.arch){
  ensure(arch==='x64'&&['win32','linux'].includes(platform));
  const win=platform==='win32';
  const name=!win?packages[2]:fs.existsSync(path.join(root,'runtime','node.exe'))?packages[0]:packages[1];
  const file=path.join(root,'UPDATE.json'),st=fs.lstatSync(file);
  ensure(st.isFile()&&st.nlink===1&&st.size<=1024&&fs.realpathSync.native(file)===file);
  const data=fs.readFileSync(file),doc=parseStrictJson(text(data));
  identity(data,doc.version,name);
  ensure(version(doc.version)&&fs.existsSync(path.join(root,win?'Summon.exe':'Summon'))&&
    fs.existsSync(path.join(root,'MANIFEST.sha256')));
  return {version:doc.version,package:name};
}

function manager({root,args,home=os.homedir(),offline=false,get=fetchBytes,install=require('./update-install.cjs').prepare}){
  const {privateDir,regular,lock}=require('./update-install.cjs');
  const packaged=fs.existsSync(path.join(root,'UPDATE.json'));
  const installed=packaged?installedAt(root):null;
  let guard,cache,disabled;
  if(installed){
    const key=digest(process.platform==='win32'?root.toLowerCase():root);
    cache=privateDir(path.join(home,'.summon','desktop-updates',key));
    guard=lock(cache);
    disabled=path.join(cache,'disabled');
  }
  let enabled=!!installed&&!offline&&!fs.existsSync(disabled);
  let emit,stage,question,active,epoch=0,busy=false,lastCheck=0,closed=false;
  let state={kind:'update',enabled,available:!!installed&&!offline,next:'',notes:'',progress:0,
    stage:'idle',token:'',label:installed?(offline?'本次启动已禁用网络检查':'自动检查间隔为 12 小时'):'源码运行 · 仅发行包支持自动更新'};
  function publish(fields={}){
    state={...state,enabled,...fields};
    emit?.(state);
  }
  function invalidate(){
    epoch++;
    question=null;
    if(state.token)publish({token:''});
  }
  function clear(){
    invalidate();stage=null;
    publish({next:'',notes:'',progress:0});
  }
  async function checkNow(manual=false){
    if(closed||!installed||offline||busy||active||!manual&&(!enabled||Date.now()-lastCheck<period))return;
    if(!manual&&fs.existsSync(disabled)){
      enabled=false;clear();return publish({stage:'idle',label:'自动检查已关闭'});
    }
    const ctl=new AbortController();
    active=ctl;
    lastCheck=Date.now();
    const timer=setTimeout(()=>ctl.abort(),180000);
    timer.unref();
    const current=()=>{ensure(active===ctl&&!closed&&!ctl.signal.aborted&&(manual||!fs.existsSync(disabled)))};
    try{
      clear();publish({stage:'checking',label:'正在核对仓库、签名与主线检查…'});
      const asset=await discover(installed,ctl.signal,get);
      current();
      if(!asset)return publish({stage:'idle',label:'当前通道没有适用的新版本'});
      publish({stage:'download',next:asset.version,notes:asset.notes,label:'正在暂存 '+asset.name});
      const destination=path.join(cache,asset.sha256+'.zip');
      let cached=false;
      if(fs.existsSync(destination))try{
        const data=regular(destination,asset.size);
        cached=data.length===asset.size&&digest(data)===asset.sha256;
      }catch{}
      if(!cached){
        const bytes=await get(asset.url,asset.size,ctl.signal,pct=>{
          if(active===ctl)publish({progress:pct});
        });
        current();
        ensure(bytes.length===asset.size&&digest(bytes)===asset.sha256);
        const tmp=path.join(cache,randomUUID()+'.part');
        try{
          await fs.promises.writeFile(tmp,bytes,{flag:'wx',mode:0o600});
          current();
          fs.renameSync(tmp,destination);
        }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
      }
      current();stage=asset;
      publish({stage:'ready',progress:100,label:'签名与包摘要已核验 · 等待确认重启'});
    }catch{
      if(active===ctl){
        clear();publish({stage:'error',label:'无法核验更新。请检查网络、发布包和权限，当前版本继续运行。'});
      }
    }finally{
      clearTimeout(timer);
      if(active===ctl)active=null;
    }
  }
  function attach(write,idle,shutdown){
    emit=write;
    invalidate();publish();
    const belongs=()=>!closed&&emit===write;
    async function request(op,token){
      if(!belongs()||busy)return;
      if(op==='cancel'){invalidate();return}
      if(!installed||offline)return publish();
      if(op==='check')return checkNow(true);
      if(op==='on'||op==='off'){
        invalidate();
        if(op==='on'){
          if(fs.existsSync(disabled))fs.unlinkSync(disabled);
          enabled=true;publish();return checkNow(true);
        }
        if(!fs.existsSync(disabled))fs.writeFileSync(disabled,'off\n',{mode:0o600,flag:'wx'});
        enabled=false;active?.abort();active=null;clear();
        return publish({stage:'idle',label:'自动检查已关闭。仍可手动检查。'});
      }
      if(op==='ask'&&stage){
        invalidate();
        if(!idle())return publish({label:'请先结束任务、处理待确认内容并关闭其他项目'});
        const id=randomUUID();
        question={id,stage,expires:Date.now()+60000};
        return publish({token:id});
      }
      const pending=question;
      invalidate();
      if(op!=='apply'||!pending||pending.id!==token||pending.stage!==stage||
          Date.now()>=pending.expires||!idle())return publish({label:'重启确认无效或任务未结束，未安装'});
      const approval=epoch;
      busy=true;
      publish({stage:'install',label:'正在检查安装目录和新程序，请稍候'});
      try{
        await install(root,cache,installed,stage,args,guard,()=>belongs()&&epoch===approval&&idle(),shutdown);
      }catch{
        publish({stage:'ready',label:'未安装。请确认已空闲、没有其他核心且解压目录完整可写。'});
      }finally{busy=false}
    }
    return {request,invalidate,close(){if(belongs()){emit=null;question=null}}};
  }
  const ticker=installed&&!offline?setInterval(()=>void checkNow(),period):null;
  ticker?.unref();
  if(enabled)setImmediate(()=>void checkNow());
  return {attach,checkNow,close(){
    closed=true;emit=null;question=null;active?.abort();active=null;
    clearInterval(ticker);guard?.release();
  }};
}
module.exports={manager,installedAt,discover,version,newer,validAddress,fetchBytes,signedCommit};
