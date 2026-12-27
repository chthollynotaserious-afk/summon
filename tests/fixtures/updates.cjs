'use strict';
// Isolated release fixture. No network, GitHub credentials or test URL in
// production. The narrow ZIP subset is also cross-checked against package.py.
const zlib=require('node:zlib'),fs=require('node:fs'),path=require('node:path');
const {packages,digest}=require('../../src/pi/update-archive.cjs');
const data=value=>Buffer.from(typeof value==='string'?value:JSON.stringify(value));
const owner={login:'chthollynotaserious-afk',id:227078309},project='https://github.com/'+owner.login+'/summon';
const commit='f'.repeat(40),tree='c'.repeat(40),parents=['a'.repeat(40),'b'.repeat(40)];
function zip(files,modify=()=>{}){
  const entries=[],index=[];
  let start=0;
  for(const [name,raw] of Object.entries(files)){
    const text=Buffer.from('Summon/'+name);
    const local=Buffer.alloc(30),central=Buffer.alloc(46);
    const body=Buffer.from(raw),packed=zlib.deflateRawSync(body);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20,4);
    local.writeUInt16LE(8,8);
    local.writeUInt32LE(zlib.crc32(body),14);
    local.writeUInt32LE(packed.length,18);
    local.writeUInt32LE(body.length,22);
    local.writeUInt16LE(text.length,26);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(788,4);
    local.copy(central,6,4,28);
    central.writeUInt16LE(['Summon','Summon.exe','runtime/node.exe'].includes(name)?0o100755:0o100644,40);
    central.writeUInt32LE(start,42);
    modify({name,central,local,text});
    entries.push(local,text,packed);
    start+=local.length+text.length+packed.length;
    index.push(central,text);
  }
  const dir=Buffer.concat(index),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(index.length/2,8);
  end.writeUInt16LE(index.length/2,10);
  end.writeUInt32LE(dir.length,12);
  end.writeUInt32LE(start,16);
  return Buffer.concat([...entries,dir,end]);
}
function contents(version,name,more={}){
  const files={LICENSE:'MIT','UPDATE.json':data({version,schema:1,package:name}),
    'scripts/desktop.cjs':'offline host','src/pi/desktop.cjs':'fixture',
    [name===packages[2]?'Summon':'Summon.exe']:version,...more};
  if(name===packages[0])Object.assign(files,{'runtime/node.exe':'fixture','runtime/LICENSE.txt':'example'});
  files['MANIFEST.sha256']=Object.entries(files).map(([key,value])=>digest(value)+'  '+key+'\n').join('');
  return files;
}
function write(root,files){
  for(const [k,v] of Object.entries(files)){
    const file=path.join(root,k);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,v);
  }
}
function catalog(version='1.1.0-rc.10',name=packages[2],file){
  const tag='v'+version,url=project+'/releases/download/'+tag+'/';
  const body=file||zip(contents(version,name));
  const files=packages.map(n=>({name:n,size:body.length,sha256:digest(body)}));
  const doc=data({version,notes:'Offline verification',schema:1,files});
  const asset=(name,bytes)=>({name,state:'uploaded',size:bytes.length,browser_download_url:url+name,uploader:{...owner},digest:'sha256:'+digest(bytes)});
  const release={tag_name:tag,html_url:project+'/releases/tag/'+tag,draft:false,prerelease:tag.includes('-rc.'),author:{...owner},
    assets:[asset('desktop-update.json',doc),...packages.map(n=>asset(n,body))]};
  const message='Merge pull request #999\n\nSummon-Desktop-Tag: '+tag+'\nSummon-Desktop-SHA256: '+digest(doc);
  const signature={verified:true,reason:'valid',signature:'-----BEGIN PGP SIGNATURE-----\nsynthetic',
    payload:'tree '+tree+'\nparent '+parents.join('\nparent ')+'\nauthor example\ncommitter GitHub\n\n'+message};
  const git={sha:commit,author:{...owner},committer:{login:'web-flow'},parents:parents.map(sha=>({sha})),commit:{
    message,tree:{sha:tree},committer:{name:'GitHub'},verification:signature}};
  const comparison={status:'ahead',merge_base_commit:{sha:commit}};
  const run={head_sha:commit,repository:{id:1490595891},event:'push',head_branch:'main',status:'completed',conclusion:'success'};
  const list=[release],calls=[];
  const mock={body,doc,git,comparison,run,signature,release,list,calls,asset:{...files.find(x=>x.name===name),version}};
  mock.get=async (href,limit,signal,status)=>{
    calls.push(href);
    if(href.endsWith('/releases?per_page=50'))return data(list);
    if(href.endsWith('/commits/'+tag))return data(git);
    if(href.endsWith('/compare/'+commit+'...main?per_page=1'))return data(comparison);
    if(href.includes('/actions/workflows/test.yml/runs?'))return data({workflow_runs:[run]});
    if(href===url+'desktop-update.json')return mock.doc;
    if(href===url+name){status?.(57);return mock.body}
    throw Error('unexpected request');
  };
  return mock;
}
module.exports={catalog,contents,write,zip};
