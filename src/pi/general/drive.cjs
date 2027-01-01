'use strict';
// Private Drive materials and delivery for one approved order. The host owns
// the connection. Members and Desk never receive a file ID, link or token.
const fs=require('node:fs'),path=require('node:path');
const {hash,check,root}=require('../../store.cjs');
const D=require('../desk-drive.cjs'),{directory}=require('../compute/drive.cjs');
const S=require('./space.cjs');
const folder='application/vnd.google-apps.folder',document='application/vnd.google-apps.document';
const types={csv:'text/csv',svg:'image/svg+xml',txt:'text/plain',md:'text/markdown',html:'text/html',css:'text/css',js:'application/javascript',cjs:'application/javascript',mjs:'application/javascript',
  json:'application/json',py:'text/x-python',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',pdf:'application/pdf',zip:'application/zip',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
function target(link){
  const u=new URL(link),m=/^\/drive\/(?:u\/\d+\/)?folders\/([\w-]{15,100})\/?$/.exec(u.pathname)||/^\/file\/d\/([\w-]{15,100})(?:\/|$)/.exec(u.pathname);
  check(u.hostname==='drive.google.com'&&m,'只支持私人 Drive 文件夹或文件链接');
  return {id:m[1],folder:u.pathname.includes('/folders/')};
}
// The exchange area can hold more than one page of files.
const pages=call=>async m=>{
  check(m.mime_type===folder&&m.url.startsWith('https://drive.google.com/drive/folders/'+m.id),'目录不符');
  const rows=[];let token;
  for(let n=0;n<20;n++){
    const v=await call('list_folder_page',{url:m.url,page_size:200,...(token?{page_token:token}:{})});
    check(Array.isArray(v.files),'目录需要核对');rows.push(...v.files);
    token=v.next_page_token||v.nextPageToken;
    if(!token)return rows;
  }
  throw Error('目录超过 4000 项，请换一个归档目录');
};
const open=(s,guard,fn)=>D.connect(s,root,call=>{
  const checked=(name,args)=>{guard();return call(name,args)};
  return fn(checked,{...directory(checked),list:pages(checked)});
},'file-job');
// Same boundary as file orders: private, and inside the configured area.
async function within(d,m,base){
  let parent=m.parent_ids[0];
  for(let i=0;i<3;i++){
    if(parent===base)return;
    const next=await d.meta(parent);
    check(next.mime_type===folder,'目录不在已配置的私人交换区');parent=next.parent_ids[0];
  }
  throw Error('目录不在已配置的私人交换区');
}
async function pull(s,guard,links,ws){
  return open(s,guard,async(call,d)=>{
    const notes=[];
    for(const link of links){
      const t=target(link),m=await d.meta(t.id);
      await within(d,m,s.parent);
      const rows=m.mime_type===folder?(await d.list(m)).filter(x=>x.mime_type!==folder):[m];
      check(rows.length<=40,'Drive 目录超过 40 份文件，请缩小范围');
      for(const row of rows){
        const f=await d.meta(row.id,m.mime_type===folder?m.id:undefined);
        if(/^application\/vnd\.google-apps\./.test(f.mime_type)){
          check(f.mime_type==='application/vnd.google-apps.document','只支持 Google 文档和普通文件 '+f.title);
          const x=await call('fetch',{url:f.url,download_raw_file:true,raw_export_mime_type:'text/plain',include_base64:true});
          const saved=S.write(ws,'drive/'+f.title.replace(/[\\/:*?"<>|]/g,'-')+'.txt',Buffer.from(x.b64_string||'','base64'));
          notes.push(saved.path+' 来自 Google 文档');continue;
        }
        check(+f.size>0&&+f.size<=8*1024*1024,'Drive 单份材料需小于 8 MiB '+f.title);
        const x=await call('fetch',{url:f.url,download_raw_file:true,include_base64:true});
        const b=Buffer.from(x.b64_string||'','base64');
        check(x.id===f.id&&b.length===+f.size&&hash(b)===f.sha256_checksum,'Drive 材料校验不符 '+f.title);
        notes.push(S.write(ws,'drive/'+f.title,b).path+' 来自 Drive，校验一致');
      }
    }
    return notes;
  });
}
// The connector takes a file only as its own reference. The approved way to
// get one is a private document, exported as text. Such a copy has a BOM and
// CRLF line ends, so one page also carries every file with its exact bytes.
const plain=b=>{const s=b.toString('utf8');return require('node:buffer').isUtf8(b)&&!/[\0-\x08\x0b\x0c\x0e-\x1f\ufffc\ue000-\uf8ff]|\r(?!\n)/.test(s)?s.replace(/^\uFEFF/,'').replaceAll('\r\n','\n'):undefined};
const exported=s=>Buffer.from('\uFEFF'+s.replaceAll('\n','\r\n'));
const ceiling=980000;
function bundle(title,files){
  const safe=s=>JSON.stringify(s).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
  return ['<!doctype html>','<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>成果包</title>',
    '<style>body{font:16px/1.7 system-ui,sans-serif;max-width:900px;margin:32px auto;padding:0 16px;color:#222}li{margin:16px 0;overflow-wrap:anywhere}small{color:#555}img{display:block;max-width:100%;margin-top:8px;border:1px solid #ccc}</style></head><body>',
    '<h1 id="t"></h1><p>下载到本机后打开，点文件名保存原文件。每份都附 SHA-256。</p><ul id="l"></ul><script>','const title='+safe(title)+';','const files=[',
    ...files.map(f=>'{name:'+safe(f.name)+',type:'+safe(f.type)+',sha:"'+f.sha+'",data:`\n'+f.bytes.toString('base64').replace(/.{1,1000}/g,'$&\n')+'`},'),'];',
    'document.querySelector("#t").textContent=title;','for(const f of files){const li=document.createElement("li"),a=document.createElement("a"),s=document.createElement("small");',
    'a.href="data:"+f.type+";base64,"+f.data.replace(/\\s/g,"");a.download=f.name.split("/").pop();a.textContent=f.name;s.textContent=" SHA-256 "+f.sha;li.append(a,document.createElement("br"),s);',
    'if(f.type.startsWith("image/")&&f.type!=="image/svg+xml"){const i=new Image();i.src=a.href;i.alt=f.name;li.append(i)}document.querySelector("#l").append(li)}','</script></body></html>'].join('\n');
}
const unpack=page=>[...page.matchAll(/^\{name:("(?:[^"\\]|\\.)*"),type:"[^"]*",sha:"([a-f0-9]{64})",data:`\n([\w+/=\n]*)`\},$/gm)].map(m=>({name:JSON.parse(m[1]),sha:m[2],bytes:Buffer.from(m[3],'base64')}));
// A lost creation reply is settled by looking for the unique original. An
// existing file is never overwritten. One more attempt is made only when a
// later complete listing proves that the first one created nothing.
async function push(s,guard,r,save,out,report,parentLink){
  return open(s,guard,async(call,d)=>{
    let top=s.parent;
    if(parentLink){const m=await d.meta(target(parentLink).id);check(m.mime_type===folder,'归档位置需为文件夹');await within(d,m,s.parent);top=m.id}
    async function ensure(parent,name,make,same){
      const k=parent+'/'+name;
      const find=async()=>(await d.list(await d.meta(parent))).filter(x=>x.title===name);
      let rows=await find(),rec=r.effects[k];
      if(rec&&!rec.id&&!rows.length&&!rec.again&&Date.now()-rec.at>60000){rec.again=true;rec=undefined}
      if(!rec){
        check(!rows.length,'Drive 已有同名内容，未覆盖 '+name);
        r.effects[k]={at:Date.now(),...(r.effects[k]?.again?{again:true}:{})};save();guard();
        try{const x=await make();r.effects[k].id=x.id||x.fileId;save()}catch(e){r.effects[k].uncertain=String(e.message).slice(0,120);save()}
        rows=await find();
      }
      for(const ms of [800,2000,4000]){
        if(rows.length)break;
        await new Promise(f=>setTimeout(f,ms));rows=await find();
      }
      check(rows.length===1&&(!r.effects[k].id||rows[0].id===r.effects[k].id),'Drive 写入结果未知，请核对 '+name);
      const m=await d.meta(rows[0].id,parent,name);
      check(same(m),'Drive 内容与本地不一致 '+name);
      r.effects[k].id=m.id;save();return m;
    }
    const dir=(parent,name)=>ensure(parent,name,()=>call('create_folder',{name,parent_folder:parent}),m=>m.mime_type===folder);
    const home=await dir(top,'Summon-'+r.id),folders=new Map([['',home]]);
    const readBack=async m=>{
      const x=await call('fetch',{url:m.url,download_raw_file:true,include_base64:true});
      check(x.id===m.id,'Drive 回读对象不符');return Buffer.from(x.b64_string||'','base64');
    };
    // Fills a fresh private document and proves its text, letter for letter.
    async function page(parent,title,body){
      const m=await ensure(parent,title,()=>call('create_file',{title,mime_type:document,parent_folder_id:parent}),x=>x.mime_type===document);
      let source=await call('get_document',{document_id:m.id});
      if(D.textOf(source)==='\n'){
        guard();
        try{await call('batch_update_document',{document_id:m.id,requests:[{insertText:{location:{index:1},text:body+'\n'}}],write_control:{requiredRevisionId:source.revisionId}})}catch{}
        source=await call('get_document',{document_id:m.id});
      }
      check(D.textOf(source)===body+'\n\n','Drive 文档内容不一致 '+title);
      return m;
    }
    async function put(parent,name,body){
      check(body.length<=ceiling,'文件超过 Drive 中转上限（约 98 万字） '+name);
      const want=exported(body),sum=hash(want),k=parent+'/'+name,type=types[path.extname(name).slice(1).toLowerCase()]||'text/plain';
      const same=x=>x.sha256_checksum===sum&&+x.size===want.length;
      let ref;
      if(!r.effects[k]?.id){
        const stage=await dir(home.id,'传输中转'),title='stage-'+sum.slice(0,24);
        const m=await page(stage.id,title,body);
        const x=await call('fetch',{url:m.url,download_raw_file:true,raw_export_mime_type:'text/plain',include_base64:true});
        check(x.id===m.id&&x.file_uri&&Buffer.from(x.b64_string||'','base64').equals(want),'Drive 导出内容不一致 '+name);
        ref=x.file_uri;
      }
      const m=await ensure(parent,name,()=>call('upload_file',{file_uri:ref,file_name:name,parent_folder_id:parent,mime_type:type}),same);
      const back=await readBack(m);
      check(hash(back)===sum,'Drive 回读不一致 '+name);
      return {url:m.url,id:m.id,driveSha:sum,bytes:back.length,back};
    }
    const files=r.products.map(p=>{
      const bytes=fs.readFileSync(path.join(out,...p.path.split('/')));
      return {name:p.path,bytes,sha:hash(bytes),type:types[path.extname(p.path).slice(1).toLowerCase()]||'application/octet-stream'};
    });
    const all=await put(home.id,'成果包.html',bundle('Summon 工单 '+r.id+' 成果包',files));
    const inside=new Map(unpack(all.back.toString('utf8').replaceAll('\r\n','\n')).map(x=>[x.name,x]));
    for(const f of files){const x=inside.get(f.name);check(x&&x.sha===f.sha&&hash(x.bytes)===f.sha,'成果包回读不一致 '+f.name)}
    const links=[];
    let single=0;
    for(const f of files){
      const body=plain(f.bytes);
      if(body===undefined||!body.trim()||body.length>ceiling||single>=15){links.push({name:f.name,url:all.url,sha:f.sha,form:'bundle',verified:true});continue}
      const parts=f.name.split('/'),name=parts.pop();
      let at='';
      for(const part of parts){const next=at?at+'/'+part:part;if(!folders.has(next))folders.set(next,await dir(folders.get(at).id,part));at=next}
      single++;
      // The text export changes blank lines. Each text gets a readable document
      // instead, and its exact bytes stay in the verified page above.
      const m=await page(folders.get(at).id,name,body.replace(/\n$/,''));
      links.push({name:f.name,url:m.url,sha:f.sha,form:'document',verified:true});
    }
    const file=path.join(path.dirname(out),'report.json');
    check(hash(fs.readFileSync(file))===hash(report),'报告已变化');
    const x=await put(home.id,'summon-report.json',report);
    links.push({name:'report.json',report:true,url:x.url,sha:hash(report),driveSha:x.driveSha,verified:true});
    r.driveFolder=home.url;r.bundle=all.url;
    return links;
  });
}
module.exports={target,pull,push,bundle,unpack};
