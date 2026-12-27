'use strict';
// Only inspect known native stores on a user's request. No client launch,
// settings/auth files, session history, links, imports or background indexing.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {hash,check}=require('../store.cjs');
const {absolute}=require('./clients.cjs');
const {regular}=require('./read-text.cjs');
const {guardDocument,readable}=require('./local-context.cjs');
const {parseStrictJson}=require('../strict-json.cjs');
const same=(a,b)=>process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;
const within=(root,file)=>{const rel=path.relative(root,file);return !rel||!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)};
const unavailable='位置缺失、无权访问或不是普通目录';
const denied='授权失效、文件已更新或来源不可用，请重新检查';
const unsupported='AGY CLI 1.6.4 未确认原生长期记忆读取方式。会话和规则不作记忆。';
const providers={codex:'Codex',claude:'Claude Code',agy:'Antigravity'};
const badges={project:'项目',mapped:'目录匹配 · 归属待确认',global:'全局或未归属',cli:'CLI 未确认'};
function directory(file){
  check(absolute(file)&&file!==path.parse(file).root&&file.isWellFormed());
  const st=fs.lstatSync(file,{bigint:true});
  check(st.isDirectory()&&!st.isSymbolicLink()&&same(file,fs.realpathSync.native(file)));
  return [String(st.dev),String(st.ino)];
}
// Anthropic SDK path convention. The transformation is lossy. A name
// match is a candidate requiring separate consent, never proof of ownership.
function slug(name){
  const normalized=name.replace(/[^a-zA-Z0-9]/g,'-');
  if(normalized.length<=200)return normalized;
  let h=0;
  for(let i=0;i<name.length;i++)h=(Math.imul(h,31)+name.charCodeAt(i))|0;
  return normalized.slice(0,200)+'-'+Math.abs(h).toString(36);
}
const rollout=/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-[A-Za-z0-9]{4}(?:-[a-z0-9_]{1,60})?\.md$/;
const allowed=name=>!name.startsWith('.')&&name.length<=128&&!/^(?:AGENTS|CLAUDE|GEMINI|README)(?:\.local)?\.md$/i.test(name)&&
  !/auth(?:[._-]|$)|credential|secret|api[-_ ]?key|token|password|cookie|private[-_ ]?key|login|settings\.json/i.test(name)&&(readable(name)||rollout.test(name));

function collect(entry,root){
  const docs=[],warnings=new Set();
  let bytes=0,files=0,visited=0;
  const warn=why=>warnings.add(why);
  // A directory may contain arbitrarily many entries. Do not readdir an
  // unbounded list or follow references from the document being inspected.
  function walk(dir,visit){
    directory(dir);
    const handle=fs.opendirSync(dir),names=[];
    try{
      for(let f;(f=handle.readSync());){
        if(++visited>768){warn('目录过大，部分文件未检索');break}
        if(allowed(f.name)&&(f.isFile()||f.isDirectory()))names.push(f);
      }
    }finally{handle.closeSync()}
    for(const f of names.sort((a,b)=>a.name.localeCompare(b.name))){
      if(files>=128||bytes>=8*1024*1024){warn('已达本次读取上限');break}
      try{visit(f,path.join(dir,f.name))}
      catch{warn('已跳过不可用、损坏或含敏感标记的项目')}
    }
  }
  function read(file,limit=256*1024){
    check(++files<=128&&bytes<8*1024*1024);
    const doc=regular(file,limit);
    bytes+=Buffer.byteLength(doc.raw);
    check(bytes<=8*1024*1024);
    guardDocument(doc.raw);
    return {...doc,seal:hash(doc.raw)};
  }
  function add(file,doc,body=doc.raw,line=1,provenance=''){
    const label=path.relative(entry.dir,file).split(path.sep).join('/');
    const seal=hash(JSON.stringify([doc.seal,doc.updated,label,line,provenance]));
    docs.push({label,updated:doc.updated,body,line,seal});
  }
  function optional(name,parse){
    const file=path.join(entry.dir,name);
    if(!fs.existsSync(file))return;
    try{parse(file,read(file,2*1024*1024))}
    catch{warn('已跳过损坏、超限、链接或含敏感标记的文件')}
  }
  if(entry.provider==='codex'){
    if(entry.scope==='global')optional('memory_summary.md',(file,doc)=>{
      // V2 has a global index with machine pointers. Never resolve a linked
      // identifier or copy its path into a quotation.
      const body=doc.raw.split('\n').map(line=>line
        .replace(/^- rollout_summaries\/[^/\\\s]+\.md — /,'')
        .replace(/;\s*thread_id=[0-9a-f-]{36}\s*$/i,'')).join('\n');
      add(file,doc,body);
    });
    optional('MEMORY.md',(file,doc)=>{
      const groups=doc.raw.split(/(?=^# Task Group: )/m);
      let line=1;
      for(const group of groups){
        const dirs=[...group.matchAll(/^(?:applies_to: cwd=([^;\r\n]+);|- .*?\(cwd=(.+?), rollout_path=)/gm)]
          .map(m=>(m[1]||m[2]).trim());
        // A partial, mixed or malformed cwd declaration is never a match.
        const markers=group.match(/\bcwd\s*[:=]/gi)||[];
        if(!dirs.length&&!markers.length&&!/^applies_to:/m.test(group)){
          if(entry.scope==='global')add(file,doc,group,line);
        }else if(entry.scope==='project'&&group.startsWith('# Task Group: ')&&
          /^applies_to: cwd=.+?;/m.test(group)&&dirs.length===markers.length&&dirs.every(x=>same(x,root))){
          const clean=group.split('\n').map(v=>/^applies_to:|rollout_path=|thread_id=/.test(v)?'':v).join('\n');
          add(file,doc,clean,line);
        }
        line+=group.split('\n').length-1;
      }
    });
    if(entry.scope==='project')optional('raw_memories.md',(file,doc)=>{
      // Only expose the generated memory body of an exact-cwd stage-1
      // record. Discard the rollout link and never open the linked session.
      const parts=doc.raw.split(/(?=^## Thread )/m);
      let line=1;
      for(const section of parts){
        const m=/^## Thread [^\r\n]+\r?\nupdated_at: [^\r\n]+\r?\ncwd: ([^\r\n]+)\r?\nrollout_path: [^\r\n]+\r?\nrollout_summary_file: [^\r\n]+\r?\n\r?\n/.exec(section);
        if(m&&same(m[1],root)&&!/^cwd:/m.test(section.slice(m[0].length)))
          add(file,doc,section.slice(m[0].length),line+6);
        line+=section.split('\n').length-1;
      }
    });
    const summaries=path.join(entry.dir,'rollout_summaries');
    if(entry.scope==='project'&&fs.existsSync(summaries)){
      try{
        walk(summaries,(item,file)=>{
          if(!item.isFile()||!rollout.test(item.name))return;
          const doc=read(file);
          const head=/^thread_id: [a-f0-9-]{36}\r?\nupdated_at: [^\r\n]+\r?\nrollout_path: [^\r\n]+\r?\ncwd: ([^\r\n]+)\r?\n(?:git_branch: [^\r\n]*\r?\n)?\r?\n/i.exec(doc.raw);
          if(!head)return warn('已跳过无有效头部的归纳摘要');
          const body=doc.raw.slice(head[0].length);
          if(same(head[1],root)&&!/^cwd:/m.test(body))
            add(file,doc,body,head[0].split('\n').length);
        });
      }catch{warn('归纳摘要目录不可用')}
    }
  }else if(entry.provider==='claude'){
    walk(entry.dir,(f,file)=>{
      if(!f.isFile()||!f.name.endsWith('.md'))return;
      const doc=read(file);
      if(f.name==='MEMORY.md')add(file,doc);
      else{
        const front=/^---\r?\n([\s\S]{1,4096}?)\r?\n---\r?\n/.exec(doc.raw);
        if(front&&/^name: .+/m.test(front[1])&&/^type: (user|feedback|project|reference)\s*$/m.test(front[1]))
          add(file,doc,doc.raw.slice(front[0].length),front[0].split('\n').length);
      }
    });
  }else{
    check(entry.scope!=='cli');
    walk(entry.dir,(item,folder)=>{
      if(!item.isDirectory())return;
      const file=path.join(folder,'metadata.json'),doc=read(file,64*1024);
      const info=parseStrictJson(doc.raw),refs=info.references||[];
      check(typeof info.title==='string'&&typeof info.summary==='string'&&Array.isArray(refs));
      const dirs=refs.filter(x=>x.type==='workspace').map(x=>x.value);
      if(dirs.length?!dirs.every(d=>typeof d==='string'&&same(d,root))||entry.scope!=='project':entry.scope!=='global')return;
      add(file,doc,info.title+'\n'+info.summary);
      function artifacts(dir,depth){
        walk(dir,(f,child)=>{
          if(f.isDirectory()&&depth<3)artifacts(child,depth+1);
          if(f.isFile()&&f.name.endsWith('.md')){
            const body=read(child);
            add(child,body,body.raw,1,doc.seal);
          }
        });
      }
      const dir=path.join(folder,'artifacts');
      if(fs.existsSync(dir))artifacts(dir,0);
    });
  }
  return {docs,warnings:[...warnings]};
}

function library({project,root,env=process.env,home=os.homedir()}){
  const rootId=directory(root),entries=new Map(),grants=new Map(),pending=new Map(),codexHomes=new Map();
  check(typeof project==='string'&&project.length>0);
  function add(provider,base,profile='自定义',custom=false,version=1){
    check(Object.hasOwn(providers,provider)&&absolute(base)&&entries.size<48,'请使用本机配置目录的绝对路径');
    check(!custom||provider==='claude','仅 Claude 支持自选自动记忆目录');
    if(custom){
      const parts=base.split(path.sep);
      check(!parts.some(p=>/^(?:\.ssh|\.aws|\.gnupg|\.git|\.codex|\.gemini|sessions|conversations|credentials)$/i.test(p))
        &&!same(base,home)&&!within(base,home),'请选择 Claude 自动记忆的专用目录');
      const i=parts.findLastIndex(p=>p.toLowerCase()==='projects');
      if(i>=0&&parts.at(-1).toLowerCase()==='memory')
        check(parts.length===i+3&&same(parts[i+1],slug(root)),'该来源属于其他项目');
      directory(base);
    }
    if(provider==='codex'&&version===1)codexHomes.set(base,codexHomes.get(base)||profile);
    const dir=provider==='codex'?path.join(base,version===2?'memories_v2':'memories'):
      provider==='claude'?custom?base:path.join(base,'projects',slug(root),'memory'):
      path.join(base,'antigravity','knowledge');
    check(!within(root,dir)&&!within(dir,root),'请选择项目以外的原生目录');
    const scopes=provider==='claude'?['mapped']:['project','global'];
    if(provider==='agy'&&![...entries.values()].some(e=>e.scope==='cli'))scopes.push('cli');
    for(const scope of scopes){
      if([...entries.values()].some(e=>e.provider===provider&&e.scope===scope&&same(e.dir,dir)))continue;
      const key=randomUUID();
      entries.set(key,{key,dir,provider,scope,profile,custom,label:providers[provider]+' · '+profile+' · '+badges[scope]});
    }
  }
  for(const [p,base,tag] of [['codex',path.join(home,'.codex'),'默认'],['claude',path.join(home,'.claude'),'默认'],
    ['agy',path.join(home,'.gemini'),'默认'],['codex',env.CODEX_HOME,'CODEX_HOME'],['claude',env.CLAUDE_CONFIG_DIR,'CLAUDE_CONFIG_DIR']]){
    if(base)try{add(p,base,tag)}catch{} // An invalid override cannot replace another profile.
  }
  function stamp(e){
    check(e.scope!=='cli'&&JSON.stringify(directory(root))===JSON.stringify(rootId));
    return hash(JSON.stringify([project,root,e.dir,e.scope,directory(e.dir)]));
  }
  function revoke(key){
    grants.delete(key);pending.delete(key);
  }
  function clear(){grants.clear();pending.clear()}
  function sources(){
    // Existing v1 locations keep their IDs, even when a newer client creates
    // the sibling V2 store during this window's lifetime.
    for(const [base,label] of codexHomes){
      if(entries.size<=46&&fs.existsSync(path.join(base,'memories_v2')))
        try{add('codex',base,label+' V2',false,2)}catch{}
    }
    return [...entries.values()].map(e=>{
      let reason='';
      try{
        const stampNow=stamp(e);
        if(grants.has(e.key)&&grants.get(e.key).stamp!==stampNow)revoke(e.key);
      }catch{revoke(e.key);reason=e.scope==='cli'?unsupported:unavailable}
      return {...e,available:!reason,reason,enabled:grants.has(e.key)};
    });
  }
  async function enable(key,confirm){
    const e=entries.get(key);
    const attempt=randomUUID();
    try{
      const seal=stamp(e);
      pending.set(key,attempt);
      const caution=e.scope==='project'?'仅显示项目路径匹配的记忆。':
        e.scope==='mapped'?'单独授权。目录名可能重名，请先在 Claude 的 /memory 核对归属。':
        '单独授权。全局或未归属条目可能涉及其他项目，请核实后再打开。';
      check(await confirm('仅当前窗口和群 · 原地只读 · 不自动发送\n'+project+' · '+root+'\n'+
        e.provider+' · '+e.label+'\n'+e.dir+'\n'+caution)===true);
      check(pending.get(key)===attempt&&stamp(e)===seal);
      grants.set(key,{stamp:seal,nonce:randomUUID()});
    }catch{throw Error('未授权或来源已变化')}
    finally{if(pending.get(key)===attempt)pending.delete(key)}
  }
  function read(key,query='',page=0,id){
    try{
      const e=entries.get(key),g=grants.get(key);
      check(g&&g.stamp===stamp(e)&&typeof query==='string'&&query.length<=100&&Number.isSafeInteger(page)&&page>=0&&page<1000);
      const {docs,warnings}=collect(e,root);
      const items=[],needle=query.trim().toLowerCase();
      let total=0;
      for(const doc of docs){
        let number=doc.line;
        for(const line of doc.body.split(/\r?\n/)){
          const value=line.trim(),n=number++;
          if(!readable(value)||!value.toLowerCase().includes(needle))continue;
          const index=total++;
          if(!id&&Math.floor(index/20)!==page)continue;
          const tag=hash([g.nonce,doc.seal,n].join(':'));
          if(id&&tag!==id)continue;
          items.push({id:tag,number:n,value,label:doc.label,updated:doc.updated});
        }
      }
      check(g.stamp===stamp(e)&&(!id||items.length===1));
      return {items,total,page,warnings,label:e.label,scope:e.scope,provider:e.provider,project};
    }catch{revoke(key);throw Error(denied)}
  }
  function resolve(key,id){
    check(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id),denied);
    const {items,provider,scope}=read(key,'',0,id),[row]=items;
    return JSON.stringify({provider,scope,source:row.label,updated:row.updated,line:row.number,text:row.value});
  }
  return {sources,add,enable,revoke,clear,read,resolve};
}
module.exports={library,slug,directory};
