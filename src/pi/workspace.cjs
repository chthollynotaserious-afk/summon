'use strict';
// One workspace model: identity, per-user recent list and tool lookup.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os');
const MAXF=65536,MAXE=200,KEEP=20,BASE='state';
// Recent projects are per user, never per project. A launcher may isolate it.
const recentsHome=()=>path.resolve(process.env.SUMMON_WORKSPACE_HOME||path.join(os.homedir(),'.summon','workspaces'));
// An explicit absolute override wins; otherwise search PATH. Never the project.
function findTool(name,override){
  const list=override?[override]:String(process.env.PATH||process.env.Path||'').split(path.delimiter).filter(d=>path.isAbsolute(d)).map(d=>path.join(d,name));
  return list.find(f=>{try{return path.isAbsolute(f)&&fs.statSync(f).isFile()}catch{return false}})||null;
}
function ident(dir){
  const real=fs.realpathSync.native(path.resolve(dir));
  if(process.platform==='win32'&&(!/^[a-z]:\\/i.test(dir)||real.toLowerCase()!==path.resolve(dir).toLowerCase()||real.length<4))throw Error('请选择本地普通目录');
  const st=fs.statSync(real,{bigint:true});
  if(!st.isDirectory())throw new Error('不是目录');
  const dev=String(st.dev),ino=String(st.ino);
  const born=String(st.birthtimeNs);const id=crypto.createHash('sha256').update(born+':'+dev+':'+ino+'\0'+real.toLowerCase()).digest('hex').slice(0,24);
  return{real,dev,ino,id};
}
function same(r){try{const n=ident(r.real);return n.id===r.id&&n.dev===r.dev&&n.ino===r.ino&&n.real===r.real}catch{return false}}
function stateDir(home,id){
  if(!/^[0-9a-f]{24}$/.test(id))throw new Error('bad id');
  const d=path.join(home,BASE,'projects',id);
  fs.mkdirSync(d,{recursive:true,mode:0o700});return d;
}
function atomic(f,o){
  fs.mkdirSync(path.dirname(f),{recursive:true,mode:0o700});
  const t=f+'.'+process.pid+'.'+crypto.randomBytes(4).toString('hex');
  fs.writeFileSync(t,JSON.stringify(o),{mode:0o600,flag:'wx'});
  fs.renameSync(t,f);
}
function small(p){try{const s=fs.lstatSync(p);return s.isFile()&&s.nlink===1&&s.size<=MAXF?fs.readFileSync(p,'utf8'):null}catch{return null}}
const sfile=(h,s)=>path.join(h,BASE,'sessions',(String(s).replace(/[^\w-]/g,'_').slice(0,64)||'default')+'.json');
function load(h,s){let v;try{v=JSON.parse(small(sfile(h,s))||'{}')}catch{v={}}
  return{recent:Array.isArray(v.recent)?v.recent:[],removed:Array.isArray(v.removed)?v.removed:[]}}
function move(h,s,id,from,to){const v=load(h,s),r=v[from].find(x=>x.id===id);if(!r)return null;
  v[from]=v[from].filter(x=>x.id!==id);v[to]=[{...r,at:Date.now()},...v[to].filter(x=>x.id!==id)].slice(0,KEEP);
  atomic(sfile(h,s),v);return r}
const forget=(h,s,id)=>move(h,s,id,'recent','removed');
const restore=(h,s,id)=>move(h,s,id,'removed','recent');
function touch(h,s,rec){const v=load(h,s);
  v.recent=[{...rec,at:Date.now()},...v.recent.filter(x=>x.id!==rec.id)].slice(0,KEEP);
  v.removed=v.removed.filter(x=>x.id!==rec.id);atomic(sfile(h,s),v)}
function list(h,s){const v=load(h,s);return{recent:v.recent.map(r=>({...r,stale:!same(r)})),removed:v.removed}}
function branch(root){try{let g=path.join(root,'.git');
  if(!fs.lstatSync(g).isDirectory())return null;
  const h=(small(path.join(g,'HEAD'))||'').trim(),m=/^ref: refs\/heads\/(.+)$/.exec(h);
  return m?m[1]:h?'detached '+h.slice(0,8):null}catch{return null}}
function manifests(root){const out=[],j=f=>{try{return JSON.parse(small(path.join(root,f))||'null')}catch{return null}};
  const pk=j('package.json');if(pk)out.push({kind:'npm',name:String(pk.name||''),scripts:Object.keys(pk.scripts||{}).slice(0,50)});
  for(const[f,k,re]of[['Cargo.toml','cargo',/^name\s*=\s*"([^"]+)"/m],['pyproject.toml','python',/^name\s*=\s*"([^"]+)"/m],['go.mod','go',/^module\s+(\S+)/m]]){
    const t=small(path.join(root,f));if(t!=null)out.push({kind:k,name:(re.exec(t)||[])[1]||''})}
  return out}
function preview(rec){if(!same(rec))return{stale:true};const entries=[],d=fs.opendirSync(rec.real);
  try{let e;while(entries.length<MAXE&&(e=d.readSync()))entries.push({name:e.name,dir:e.isDirectory(),link:e.isSymbolicLink()})}finally{d.closeSync()}
  return{empty:!entries.length,entries,manifests:manifests(rec.real),branch:branch(rec.real)}}
function open(dir,{home,session}){const rec=ident(dir);stateDir(home,rec.id);touch(home,session,rec);return{rec,pv:preview(rec)}}
// Native file and folder picker shared by every entry point.
const broker=path.join(__dirname,'ProjectBroker.exe');
const pick=file=>new Promise((ok,no)=>require('child_process').execFile(broker,file?['--file']:[],{windowsHide:true},(err,s)=>err?no(err):ok(s)));
module.exports={recentsHome,findTool,ident,same,stateDir,atomic,list,forget,restore,touch,preview,open,broker,pick};
