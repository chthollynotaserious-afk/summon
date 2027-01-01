'use strict';
const {hash,check,root}=require('../../store.cjs');
const D=require('../desk-drive.cjs');
const folder='application/vnd.google-apps.folder',doc='application/vnd.google-apps.document';
const id=x=>typeof x==='string'&&/^[\w-]{15,100}$/.test(x);
const types={csv:'text/csv',svg:'image/svg+xml',txt:'text/plain',cjs:'application/javascript',json:'application/json'};
function directory(call){
  const meta=async(fileId,parent,title)=>{
    check(id(fileId),'Drive ID');
    const m=await call('get_file_metadata',{fileId,fields:'id,name,parents,shared,trashed,mimeType,webViewLink,size,sha256Checksum'});
    check(m.id===fileId&&m.shared===false&&m.trashed!==true&&m.parent_ids?.length===1&&id(m.parent_ids[0])&&(!parent||m.parent_ids[0]===parent)&&(!title||m.title===title),'Drive 范围或共享状态变化');
    return m;
  };
  async function list(m){
    check(m.mime_type===folder&&m.url.startsWith('https://drive.google.com/drive/folders/'+m.id),'目录不符');
    const v=await call('list_folder_page',{url:m.url,page_size:100});
    check(!v.next_page_token&&!v.nextPageToken&&Array.isArray(v.files)&&v.files.length<100,'目录需要核对');
    return v.files;
  }
  const scoped=async(fileId,base,parent,title)=>{
    check(id(base)&&base!==fileId,'请使用授权区内的独立子目录');
    const h=await meta(fileId,parent,title);
    check(h.mime_type===folder,'只接受私人文件夹');
    if(h.parent_ids[0]!==base){
      const nested=await meta(h.parent_ids[0],base);
      check(nested.mime_type===folder&&nested.id!==h.id,'目录不在已配置的私人交换区');
    }
    return h;
  };
  return {meta,list,scoped};
}
// Called only after a single, bounded consent in the native chat. The preview
// connection has no raw download, creation, export or upload capability.
async function manifest(call,fileId,base){
  const {meta,list,scoped}=directory(call),h=await scoped(fileId,base);
  check(typeof h.title==='string'&&h.title.length<=120&&D.safeBody(h.title),'请核对目录名称');
  const files=await list(h),inputs={};
  check(files.length>0&&files.length<=12,'请选择只含本单 1 至 12 份 CSV/TXT 的新目录');
  const seen=new Set();
  let size=0;
  for(const f of files){
    const name=f.title;
    check(typeof name==='string'&&/^[a-z][a-z0-9_-]{0,40}\.(csv|txt)$/.test(name)&&!Object.hasOwn(inputs,name)&&!seen.has(f.id),
      '文件名重复或不支持，请使用小写英文字母开头的 CSV/TXT');
    const m=await meta(f.id,h.id,name);
    size+=Number(m.size);
    check([types[name.split('.').pop()],'text/plain','application/octet-stream'].includes(m.mime_type)&&
      Number.isSafeInteger(+m.size)&&+m.size>0&&+m.size<=800000&&size<1000000&&/^[a-f0-9]{64}$/.test(m.sha256_checksum),
      '材料超限、缺失原件校验值或文件类型不可用');
    inputs[name]={id:m.id,sha:m.sha256_checksum};seen.add(m.id);
  }
  check(Object.keys(inputs).some(x=>x.endsWith('.csv')),'需要至少一份 CSV');
  return {folder:h.id,parent:h.parent_ids[0],title:h.title,inputs};
}
function api(call,g,run,save,guard){
  const effects=run.effects??={};
  const {meta,list,scoped}=directory(call);
  const home=()=>g.base?scoped(g.folder,g.base,g.parent,g.title):meta(g.folder,g.parent,g.title);
  const write=async(fn)=>{
    if(g.base)await home();
    guard('driveWrite');return fn();
  };
  async function raw(m,expected){
    check(m.sha256_checksum===expected&&+m.size<=800000&&m.url.startsWith('https://drive.google.com/file/d/'+m.id+'/'),'原件版本不符 '+m.title);
    const x=await call('fetch',{url:m.url,download_raw_file:true,include_base64:true});
    const buf=Buffer.from(x.b64_string||'','base64');
    check(x.id===m.id&&buf.length===+m.size&&hash(buf)===expected,'回读字节不符 '+m.title);
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(buf);
    check(Buffer.from(text).equals(buf),'非 UTF-8');
    return text;
  }
  async function input(){
    guard('read');
    const h=await home(),rows=await list(h),data={};
    for(const [name,ref] of Object.entries(g.inputs)){
      const matches=rows.filter(x=>x.title===name);
      check(matches.length===1&&matches[0].id===ref.id,'缺少已准材料 '+name);
      const m=await meta(ref.id,h.id,name);
      guard('read');data[name]=await raw(m,ref.sha);
    }
    return data;
  }
  // Only an explicit creation receipt can authorize a later edit. An uncertain
  // final upload can be accepted by unique parent, name and exact file bytes.
  async function ensure(parent,name,type,digest,create){
    const k=parent.id+'/'+name;
    let rec=effects[k];
    const find=async()=> (await list(parent)).filter(x=>x.title===name);
    let items=await find();
    if(!rec){
      check(items.length===0,'拒绝覆盖 '+name);
      guard('driveWrite');
      rec=effects[k]={started:Date.now(),digest,type};save();
      try{
        const r=await write(create);
        rec.id=r.id||r.fileId;save();
      }catch{rec.uncertain=true;save()}
      items=await find();
    }
    check(rec.digest===digest&&rec.type===type,'归档内容已变化');
    for(const ms of [700,1700,3000]){
      if(items.length)break;
      await new Promise(f=>setTimeout(f,ms));items=await find();
    }
    check(items.length===1&&(rec.id?items[0].id===rec.id:!!digest&&type!==doc),'结果未知，核对原单 '+name);
    const m=await meta(items[0].id,parent.id,name);
    check(m.mime_type===type||digest&&type!==doc&&m.sha256_checksum===digest,'类型错误 '+name);
    if(!rec.id){rec.id=m.id;rec.reconciled=true}
    rec.confirmed=true;save();
    return m;
  }
  async function dirs(){
    const h=await home(),result={};
    for(const [key,title] of [['products','成果'],['reports','验收报告'],['transport','传输中转']]){
      const name=title+'-'+run.id;
      result[key]=await ensure(h,name,folder,null,()=>call('create_folder',{name,parent_folder:h.id}));
    }
    return result;
  }
  async function put(dirs,kind,name,body){
    check(['products','reports'].includes(kind)&&/^[a-z][a-z0-9_-]{0,40}\.(csv|svg|txt|cjs|json)$/.test(name),'拒绝写入路径');
    const sha=hash(body),type=types[name.split('.').pop()],p=dirs[kind];
    for(const d of [p,dirs.transport])await meta(d.id,g.folder,d.title);
    const key=p.id+'/'+name;
    let ref;
    if(!effects[key]){
      const title='stage-'+sha.slice(0,24);
      const m=await ensure(dirs.transport,title,doc,sha,()=>call('create_file',{title,mime_type:doc,parent_folder_id:dirs.transport.id}));
      const rec=effects[dirs.transport.id+'/'+title];
      const read=()=>call('get_document',{document_id:m.id});
      let source=await read();
      const text=body.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n')+'\n';
      check(source.documentId===m.id,'中转文档不符');
      if(D.textOf(source)==='\n'&&!rec.writing){
        guard('driveWrite');rec.writing=true;save();
        try{await write(()=>call('batch_update_document',{document_id:m.id,requests:[{insertText:{location:{index:1},text}}],
          write_control:{requiredRevisionId:source.revisionId}}))}catch{/* read original */}
        source=await read();
      }
      check(D.textOf(source)===text+'\n','中转文本不符 '+name);
      const out=await call('fetch',{url:m.url,download_raw_file:true,raw_export_mime_type:'text/plain',include_base64:true});
      check(out.id===m.id&&out.file_uri&&Buffer.from(out.b64_string||'','base64').equals(Buffer.from(body)),'导出字节不符 '+name);
      ref=out.file_uri; // opaque connector reference, never serialized or sent to a member
    }
    const m=await ensure(p,name,type,sha,()=>call('upload_file',{file_uri:ref,file_name:name,parent_folder_id:p.id,mime_type:type}));
    check(await raw(m,sha)===body,'回读内容不符');
    return {name,url:m.url,id:m.id,sha,bytes:Buffer.byteLength(body),kind,verified:true};
  }
  async function verify(dirs,links){
    await home();
    for(const kind of ['products','reports']){
      const p=dirs[kind],rows=await list(await meta(p.id,g.folder,p.title));
      const expected=links.filter(x=>x.kind===kind);
      check(rows.length===expected.length&&expected.every(x=>rows.filter(y=>y.id===x.id&&y.title===x.name&&y.shared===false).length===1),'归档数量或私有状态异常');
      for(const x of expected)await raw(await meta(x.id,p.id,x.name),x.sha);
    }
  }
  return {input,dirs,put,verify};
}
function drive(g,run,save,guard){
  const use=fn=>D.connect(g.drive,root,call=>fn(api(call,g,run,save,guard)),'file-job');
  return Object.fromEntries(['input','dirs','put','verify'].map(k=>[k,(...args)=>use(a=>a[k](...args))]));
}
module.exports={drive,api,manifest,directory};
