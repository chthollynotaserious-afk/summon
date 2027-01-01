'use strict';
// One short-lived official app-server connection, no model turn. Only the
// scoped Drive operations below are used. No tokens, shell, URLs or caller
// supplied commands pass through the model.
const fs=require('node:fs'),path=require('node:path'),rl=require('node:readline');
const {spawn}=require('node:child_process');
const {check,hash,root,tx}=require('../store.cjs');
const policy=require('./desk-policy.cjs');
const marker=project=>'desk-drive-v1:'+hash(project);
const destination=s=>hash(JSON.stringify(s));
// Local installation default, outside the project. Do not load an executable
// or a new destination from project files. Explicit workspace overrides win.
function shared(config){
  if(config.project!=='summon-desktop-opt-in'||!process.env.SUMMON_WORKSPACE_HOME)return;
  try{
    const f=path.join(process.env.SUMMON_WORKSPACE_HOME,'state','desk-drive.json');
    if(fs.lstatSync(f).isSymbolicLink()||fs.statSync(f).size>4096)return;
    const s=JSON.parse(fs.readFileSync(f,'utf8'));
    if(destination(s)==='f61f029aca64b71ca9fa665c73eaeccf540140d944865347d4611fa4bb006143')return s;
  }catch{}
}
function settings(config,goal){
  if(config.demo||!config.project||policy.localOnly.test(goal))return;
  const existing=tx(get=>get(marker(config.project)),true);
  const s=existing??shared(config);
  if(s?.enabled===true&&/^[\w-]{12,100}$/.test(s.parent)&&typeof s.title==='string'&&s.title.length<=100&&
     !/['\\\r\n]/.test(s.title)&&path.isAbsolute(s.client)&&path.basename(s.client)==='codex.exe'&&/^[a-f0-9]{64}$/.test(s.pin))return s;
}
async function connect(s,dir,fn,readOnly=false){
  check(hash(fs.readFileSync(s.client))===s.pin,'Drive 连接程序已变化');
  const child=spawn(s.client,['app-server'],{windowsHide:true,stdio:['pipe','pipe','ignore'],cwd:dir});
  const lines=rl.createInterface({input:child.stdout});
  let id=0,failed=false;
  const pending=new Map();
  function end(){
    failed=true;
    for(const p of pending.values())p.reject(Error('Drive connection closed'));
    pending.clear();
  }
  function send(obj){child.stdin.write(JSON.stringify({jsonrpc:'2.0',...obj})+'\n')}
  function request(method,params){
    check(!failed);
    return new Promise((resolve,reject)=>{pending.set(++id,{resolve,reject});send({method,id,params})});
  }
  child.on('error',end);child.on('exit',end);child.stdin.on('error',end);
  lines.on('line',line=>{
    try{
      const x=JSON.parse(line);
      if(x.method){
        if(x.id!==undefined)send({id:x.id,error:{code:-32601,message:'Interactive actions unavailable'}});
        return;
      }
      const p=pending.get(x.id);if(!p)return;
      pending.delete(x.id);
      if(x.error)p.reject(Error('Drive RPC failed'));else p.resolve(x.result);
    }catch{end()}
  });
  const timer=setTimeout(end,readOnly==='file-job'?180000:90000);
  try{
    await request('initialize',{clientInfo:{name:'summon_archive',version:'1.0.0'},capabilities:{experimentalApi:true}});
    send({method:'initialized'});
    const {thread}=await request('thread/start',{cwd:dir,ephemeral:true,sandbox:'read-only'});
    const threadId=thread.id;
    const list=await request('mcpServerStatus/list',{threadId,detail:'toolsAndAuthOnly'});
    const tools=list.data.find(x=>x.name==='codex_apps')?.tools;
    const allowed=readOnly==='file-list'?['list_folder_page','get_file_metadata']:readOnly==='file-job'?['list_folder_page','get_file_metadata','fetch','create_file','get_document','batch_update_document','create_folder','upload_file']:readOnly?['search','fetch']:['search','copy_file','get_document','batch_update_document'];
    for(const n of allowed)check(!!tools?.['google_drive.'+n]);
    return await fn(async(name,args)=>{
      check(allowed.includes(name));
      const retry=(readOnly==='file-job'||readOnly==='file-list')&&['list_folder_page','get_file_metadata','fetch','get_document'].includes(name);
      for(let n=0;;n++){
        const res=await request('mcpServer/tool/call',{threadId,server:'codex_apps',tool:'google_drive.'+name,arguments:args});
        if(!res.isError&&res.structuredContent)return res.structuredContent;
        if(!retry||n===2)throw Error('Drive RPC failed '+name);
        await new Promise(f=>setTimeout(f,700+1400*n));
      }
    });
  }finally{clearTimeout(timer);end();lines.close();child.stdin.end();if(child.exitCode===null)child.kill()}
}
function eligible(j,reply){
  return j?.position==='triage'&&j.state==='returned'&&!j.actionHold&&!j.stopRequested&&!j.privateContext&&!j.funds&&
    typeof j.output==='string'&&hash(j.output)===j.digest&&safeBody(reply);
}
function safeBody(reply){
  return typeof reply==='string'&&reply.trim()&&reply.length<=16000&&reply.isWellFormed()&&
    !/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]|(?:^|\s)\/(?:Users|home)\/|https?:\/\/[^\s/]+@|禁止上传|禁止归档|仅限本地|仅限本机/.test(reply)&&
    !/^(?:BLOCKED|FAILED|未完成|无法完成|已取消|需要补充材料)/i.test(reply.trim())&&
    !/(?:BEGIN [A-Z ]*PRIVATE KEY|Bearer\s+\S|(?:api[ _-]?key|authorization|password|passwd|secret|credential|token|cookie|session[ _-]?id|密钥|口令|密码|令牌|凭证)["']?\s*[:=]\s*\S{8,}|github_pat_|gh[pousr]_|sk-[\w-]{10}|AIza[\w-]{20}|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.|[A-Za-z]:[\\/]|file:\/\/|禁止外传|不得外传|严禁上传)/iu.test(reply.normalize('NFKC'));
}
function local(dir,file,body){
  fs.mkdirSync(dir,{recursive:true});
  check(!fs.lstatSync(dir).isSymbolicLink()&&path.resolve(fs.realpathSync.native(dir))===path.resolve(dir));
  const f=path.join(dir,file);
  if(!fs.existsSync(f))fs.writeFileSync(f,body,{flag:'wx',flush:true});
  const st=fs.lstatSync(f);
  check(st.isFile()&&!st.isSymbolicLink()&&st.nlink===1&&hash(fs.readFileSync(f))===hash(body));
  return f;
}
function textOf(doc){
  check(doc.tabs?.length===1&&doc.revisionId);
  return doc.tabs[0].body.content.filter(x=>x.paragraph).map(x=>x.paragraph.elements.map(e=>{
    check(typeof e.textRun?.content==='string');return e.textRun.content;
  }).join('')).join('');
}
// Only a fresh copy or its persisted, immutable copy receipt can be filled.
// A name lookup never confers permission to edit.
async function transfer(call,s,f,body,claim,live,journal){
  const name=path.basename(f,'.md');
  check(/^Summon-[0-9]{8}-Desk-[0-9]+-[a-f0-9]{16}(?:-Result|-Report)?$/.test(name));
  check(/^[\w-]{15,100}$/.test(s.template));
  const search=async filter=>{
    const a=await call('search',{special_filter_query_str:'trashed=false and '+filter,topn:10,best_effort_fetch:false});
    check(Array.isArray(a.results)&&!a.next_page_token);return a.results;
  };
  const parents=await search("name='"+s.title+"' and mimeType='application/vnd.google-apps.folder'");
  check(parents.some(x=>x.id===s.parent&&x.shared===false&&x.title===s.title),'folder');
  const find=()=>search("'"+s.parent+"' in parents and name='"+name+"'");
  const tpl=await search("'"+s.parent+"' in parents and name='Summon 成果归档模板'");
  const source=tpl.find(x=>x.id===s.template&&!x.shared&&x.mime_type==='application/vnd.google-apps.document');
  check(source&&source.url?.startsWith('https://docs.google.com/document/d/'+s.template+'/'));
  const read=id=>call('get_document',{document_id:id});
  const head='Summon 成果归档\n',placeholder='{{SUMMON_REPORT}}';
  check(textOf(await read(s.template))===head+placeholder+'\n');
  let rows=await find(),created;
  if(!rows.length){
    live();
    check(hash(fs.readFileSync(f))===hash(body));
    if(!journal?.id()&&claim()){
      try{
        const res=await call('copy_file',{url:source.url,new_title:name,parent_folder:s.parent});
        created=res.id;
      }catch{/* A missing copy id never authorizes editing the matching name. */}
      if(created&&journal)journal.pin(created);
      rows=await find();
    }
  }
  for(const ms of [500,1800,3500]){
    if(rows.length)break;
    await new Promise(resolve=>setTimeout(resolve,ms));rows=await find();
  }
  check(rows.length===1);
  const x=rows[0],url=x.url||x.display_url;
  check(x.title===name&&x.id&&x.id!==s.template&&(!created||x.id===created)&&x.parent_ids?.includes(s.parent)&&
    x.shared===false&&/^https:\/\/(?:drive|docs)\.google\.com\//.test(url)&&url.includes(x.id));
  if(journal)check(journal.id()===x.id&&/^[\w-]{15,100}$/.test(x.id)&&url.includes('/'+x.id+'/'),'副本标识不匹配');
  let doc=await read(x.id);
  const owned=created===x.id||journal?.id()===x.id;
  if(owned&&textOf(doc)===head+placeholder+'\n'){
    live();
    check(doc.documentId===x.id&&doc.title===name);
    journal?.writing(doc.revisionId);
    const tabId=doc.tabs[0].tabId,startIndex=head.length+1;
    const requests=[
      {deleteContentRange:{range:{tabId,startIndex,endIndex:startIndex+placeholder.length}}},
      {insertText:{location:{tabId,index:startIndex},text:body}}
    ];
    let offset=startIndex;
    for(const line of body.split('\n')){
      if(/^#{1,3} \S/.test(line)&&requests.length<120){
        const range={tabId,startIndex:offset,endIndex:offset+line.length};
        const sub=line.startsWith('### ');
        requests.push({updateParagraphStyle:{range,paragraphStyle:{namedStyleType:sub?'HEADING_2':'HEADING_1'},fields:'namedStyleType'}},
          {updateTextStyle:{range,textStyle:{fontSize:{magnitude:sub?16:18,unit:'PT'}},fields:'fontSize'}});
      }
      offset+=line.length+1;
    }
    try{await call('batch_update_document',{document_id:x.id,requests,write_control:{requiredRevisionId:doc.revisionId}})}
    catch{/* verify the actual document before reporting an uncertain write */}
    doc=await read(x.id);
  }
  check(doc.documentId===x.id&&textOf(doc)===head+body+'\n');
  if(journal){
    const after=await find(),a=after[0];
    check(after.length===1&&a.id===x.id&&a.shared===false&&a.title===name&&a.parent_ids?.includes(s.parent)&&doc.title===name);
    live();
  }
  return {url,id:x.id,parent:s.parent,sha256:hash(body),version:doc.revisionId};
}
async function archive(config,goal,j,reply,valid=()=>{}){
  let f;
  try{
    const s=settings(config,goal);
    if(!s)return '';
    if(!eligible(j,reply))return '未归档 · 回件未完成、受限或需隐私复核';
    const date=new Date(j.finished).toISOString().slice(0,10).replaceAll('-','');
    const file='Summon-'+date+'-Desk-'+j.number+'-'+j.digest.slice(0,16)+'.md';
    const dir=path.join(root,'desk-archive'),body=reply;
    valid();
    f=local(dir,file,body);
    const k=marker(config.project)+':'+j.number+':'+j.digest;
    const live=()=>{valid();check(JSON.stringify(settings(config,goal))===JSON.stringify(s))};
    const claim=()=>tx((get,put)=>{if(get(k)?.sha256||get(k+':docs'))return false;put(k+':docs',{pending:true,file,at:Date.now()});return true});
    const receipt=await connect(s,dir,call=>transfer(call,s,f,body,claim,live));
    tx((_,put,del)=>{put(k,{...receipt,file,at:Date.now()});del(k+':docs')});
    return 'Drive 已归档并核对 · '+receipt.url;
  }catch{
    return f?'Drive 未确认 · 已保留本地成稿 '+f:'归档未完成 · 请查看原单';
  }
}
function archiveLabel(ref){
  if(!ref)return '';
  const r=tx(get=>get(ref.key),true);
  if(!r){
    const row=tx(get=>get(ref.key+':delivery'),true);
    if(row?.state==='review')return 'Drive 未核验 · '+row.reason+'，请核对本地成稿';
    if(row?.state==='retry')return 'Drive 正在核对原件 · 成稿留在本机';
    if(row)return 'Drive 正在归档并核对正文';
    return 'Drive 尚未核验 · 请保留本地成稿';
  }
  if(!r.id||!/^[\w-]{15,100}$/.test(r.id)||r.parent!==ref.parent||r.sha256!==ref.sha256||
     !/^https:\/\/(?:docs|drive)\.google\.com\//.test(r.url)||!r.url.includes('/'+r.id+'/'))return 'Drive 回执不匹配 · 请核对原单';
  return 'Drive 已核验 · '+r.url;
}
module.exports={textOf,safeBody,archiveLabel,destination,marker,settings,archive,transfer,eligible,local,connect};
