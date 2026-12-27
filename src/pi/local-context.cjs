'use strict';
// Only a human-selected manifest can name files. Never discover profiles,
// invoke providers, follow includes or add these records to Summon memory.
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {hash,check}=require('../store.cjs');
const {parseStrictJson:parse}=require('../strict-json.cjs');
const {safe}=require('./memory.cjs');
const providers=['codex','claude','agy'],kinds=['work','memory'];
const turnEvents=new Map([['task_started','回合开始'],['turn_started','回合开始'],
  ['task_complete','回合结束'],['turn_complete','回合结束'],['turn_aborted','已中断']]);
const unavailable='来源不可用，请核对项目、文件格式和授权';
const rules={
  codex:['AGENTS.md','AGENTS.override.md'],
  claude:['CLAUDE.md','.claude/CLAUDE.md'],
  agy:['GEMINI.md','AGENTS.md']
};
function regular(file,max){
  check(path.isAbsolute(file)&&!file.startsWith('//')&&!file.startsWith('\\\\')&&fs.realpathSync.native(file)===file);
  const st=fs.lstatSync(file);
  check(st.isFile()&&st.nlink===1&&st.size>0&&st.size<=max);
  const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0));
  try{
    const verify=()=>{
      const s=fs.fstatSync(fd);
      check(s.dev===st.dev&&s.ino===st.ino&&s.size===st.size&&s.mtimeMs===st.mtimeMs&&s.nlink===1);
    };
    verify();
    const buf=Buffer.alloc(st.size);
    for(let off=0;off<buf.length;){
      const n=fs.readSync(fd,buf,off,buf.length-off,null);
      check(n);off+=n;
    }
    verify();check(fs.realpathSync.native(file)===file);
    return {raw:new TextDecoder('utf8',{fatal:true}).decode(buf),updated:new Date(st.mtimeMs).toISOString()};
  }finally{fs.closeSync(fd)}
}
function describe(root,provider,kind,input){
  check(providers.includes(provider)&&kinds.includes(kind)&&typeof input==='string');
  const file=path.resolve(root,input),relative=path.relative(root,file).split(path.sep).join('/');
  if(kind==='memory'){
    const rule=rules[provider].includes(relative)||
      provider==='agy'&&/^\.agents\/rules\/[\w-]+\.md$/.test(relative);
    // Explicit project-local notes are supported without claiming that
    // a global vendor memory store belongs to this workspace.
    check(rule||relative==='.'+({agy:'agents',codex:'codex',claude:'claude'})[provider]+'/memory/MEMORY.md');
    return {file,label:relative};
  }
  if(provider==='agy'){
    check(relative==='task.md'||relative==='.agents/task.md');
    return {file,label:relative};
  }
  const name=path.basename(file);
  check(provider==='codex'?/^rollout-[\w-]+\.jsonl$/.test(name):/^[a-f0-9-]{36}\.jsonl$/i.test(name));
  return {file,label:name};
}

// Project provenance is checked on every read. A moved conversation or
// mixed session cannot contribute even a partial progress report.
function progress(provider,root,file,raw){
  if(provider==='agy'){
    const rows=[...raw.matchAll(/^\s*[-*] +\[([ xX\/])\] +.+$/gm)];
    check(rows.length);
    return {format:'task.md',total:rows.length,done:rows.filter(x=>/x/i.test(x[1])).length,
      active:rows.filter(x=>x[1]==='/').length};
  }
  let bound=false,activity,events=0;
  const id=path.basename(file,'.jsonl');
  for(const line of raw.split('\n')){
    if(!line.trim())continue;
    const row=parse(line);
    check(row&&typeof row.type==='string');
    if(provider==='codex'){
      const p=row.payload;
      if(row.type==='session_meta'){
        check(!bound&&p.cwd===root&&typeof p.id==='string'&&p.id.length>0&&id.endsWith('-'+p.id));
        bound=true;
      }
      if(p?.cwd!==undefined)check(p.cwd===root);
      if(row.type!=='event_msg')continue;
      const label=turnEvents.get(p.type);
      if(label){check(bound);activity=label;events++}
    }else{
      check(row.type!=='relocated'&&row.relocatedCwd===undefined);
      if(row.cwd!==undefined){check(row.cwd===root);bound=true}
      if(row.sessionId!==undefined)check(row.sessionId===id);
      if(row.isSidechain||!['user','assistant'].includes(row.type))continue;
      check(row.sessionId===id&&row.cwd===root);
      events++;
      activity=row.type==='user'?'收到输入':row.message?.stop_reason==='end_turn'?'回合结束':'助手有更新';
    }
  }
  check(bound&&activity);
  return {format:provider==='codex'?'Codex rollout':'Claude Code JSONL',activity,events};
}

function contextReader(project,manifest){
  const grants=new Map(),pending=new Map();
  function manifestData(){
    const {raw}=regular(manifest,65536),cfg=parse(raw);
    check(cfg.project===project&&path.isAbsolute(cfg.root)&&!cfg.root.startsWith('//')&&!cfg.root.startsWith('\\\\')&&
      cfg.root===fs.realpathSync.native(cfg.root)&&
      cfg.root!==path.parse(cfg.root).root&&fs.statSync(cfg.root).isDirectory());
    return {...cfg,revision:hash(raw)};
  }
  function binding(provider,kind){
    check(providers.includes(provider)&&kinds.includes(kind));
    const cfg=manifestData(),slot=provider+'.'+kind;
    const source=describe(cfg.root,provider,kind,cfg.sources[provider][kind]);
    return {...source,slot,root:cfg.root,revision:cfg.revision};
  }
  function sources(){
    if(!manifest)return [];
    let cfg;
    try{cfg=manifestData()}catch{pending.clear();grants.clear();throw Error(unavailable)}
    const list=[];
    for(const provider of providers)for(const kind of kinds){
      const input=cfg.sources?.[provider]?.[kind];
      if(input===undefined)continue;
      const key=provider+'.'+kind;
      if(grants.get(key)?.revision!==cfg.revision)grants.delete(key);
      try{
        const {label}=describe(cfg.root,provider,kind,input);
        list.push({provider,kind,label,enabled:grants.has(key)});
      }catch{list.push({provider,kind,unavailable:true})}
    }
    return list;
  }
  async function enable(provider,kind,confirm){
    try{
      const b=binding(provider,kind),request=randomUUID();
      pending.set(b.slot,request);
      check(await confirm('项目 '+project+' · 仅本次 Pi 会话只读，不自动发送\n'+provider+' / '+kind+' · '+b.label)===true);
      check(pending.get(b.slot)===request&&binding(provider,kind).revision===b.revision);
      pending.delete(b.slot);
      grants.set(b.slot,{revision:b.revision,nonce:randomUUID()});
    }catch{throw Error('未授权或来源不可用')}
  }
  function revoke(provider,kind){
    check(providers.includes(provider)&&kinds.includes(kind));
    pending.delete(provider+'.'+kind);grants.delete(provider+'.'+kind);
  }
  function read(provider,kind,query='',reference){
    try{
      const b=binding(provider,kind),g=grants.get(b.slot);
      if(g?.revision!==b.revision){grants.delete(b.slot);throw Error()}
      check(typeof query==='string'&&query.length<=100);
      const {raw,updated}=regular(b.file,kind==='work'?8*1024*1024:256*1024);
      const meta={provider,kind,label:b.label,updated};
      if(kind==='work')return {...meta,...progress(provider,b.root,b.file,raw)};
      const needle=query.trim().toLowerCase(),items=[];
      const fingerprint=hash(JSON.stringify([project,provider,g.nonce,updated,hash(raw)]));
      // Reject an entire credential-bearing document rather than trying to
      // salvage adjacent lines of a multiline value.
      check(!/PRIVATE KEY|BEGIN [A-Z ]+ KEY|(?:password|secret|token|credential|api[_ -]?key|authorization|cookie|密钥|密码|口令)\s*["']?\s*[:=]|\b(?:sk-|gh[pousr]_|github_pat_|AKIA|AIza)[\w-]{8,}/i.test(raw.normalize('NFKC')));
      let number=0;
      for(const line of raw.split(/\r?\n/)){
        number++;
        const value=line.trim();
        if(!value||value.length>512||!safe(value)||/[A-Za-z0-9_+/=-]{36,}/.test(value))continue;
        const id=hash(fingerprint+':'+number);
        if(reference?reference!==id:!value.toLowerCase().includes(needle))continue;
        items.push({id,number,value});
        if(items.length===20)break;
      }
      if(reference)check(items.length===1);
      return {...meta,items};
    }catch{throw Error(unavailable)}
  }
  return {sources,enable,revoke,read};
}
module.exports={contextReader};
