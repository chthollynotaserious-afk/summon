'use strict';
const fs=require('node:fs'),path=require('node:path');
const {hash,check,root,tx}=require('../../store.cjs');
const {card,groupFeed,handoff,ticketReport,view}=require('./view.cjs');
const {create,runJob}=require('./workflow.cjs');
function configFor(config){
  const file=process.env.SUMMON_COMPUTE_GRANT;
  if(!file||config.demo||config.libraryOnly||!path.isAbsolute(file))return;
  const digest=process.env.SUMMON_COMPUTE_SHA256;
  const verify=()=>{try{return hash(fs.readFileSync(file))===digest}catch{return false}};
  const raw=fs.readFileSync(file);
  check(hash(raw)===digest,'计算授权已变化');
  const g=JSON.parse(raw.toString('utf8'));
  check(g.project===config.project&&g.ledger===path.resolve(root)&&g.subscriptionOnly===true&&g.access.browser===false&&
    config.triage&&Array.isArray(g.routes)&&g.routes.length&&g.routes.every(id=>config.routes.some(r=>r.id===id&&r.noExtraCost&&r.readOnlyVerified&&!r.meter))&&
    Number.isSafeInteger(g.budget)&&g.budget>=1&&g.budget<=Math.min(config.budget,9)&&
    Object.keys(g.inputs).length&&Object.values(g.inputs).every(x=>/^[a-f0-9]{64}$/.test(x.sha)&&/^[\w-]{15,100}$/.test(x.id))&&
    Object.keys(g.inputs).length<=12&&Object.keys(g.inputs).every(n=>/^[a-z][a-z0-9_-]{0,40}\.(csv|txt)$/.test(n))&&
    g.expires-g.issued<=86400000&&Date.now()>=g.issued&&g.folder!==g.parent&&g.drive.client===process.env.CODEX_CLI,'核对独立计算授权');
  return {g,verify};
}
function attach(runtime,schedule,opt=configFor(runtime.config)){
  if(!opt)return;
  const {g,verify}=opt;
  const key=opt.recordKey||'desk:compute:'+g.project;
  let run=tx(get=>get(key),!!opt.recordKey),busy=false,closed=false;
  const save=()=>tx((get,put)=>{
    const old=get(key);
    check(!old||old.id===run.id&&old.seq===run.seq,'计算原单已变更');
    if(!old)opt.register?.(get,put,run);
    run.seq=(run.seq||0)+1;put(key,run);
  });
  function current(){
    const b=runtime.c.board();
    return !closed&&verify()&&!b.paused&&!b.halted&&b.generation===run.generation&&b.groups.some(x=>x.id===run.room&&!x.deleted&&!x.archived);
  }
  function tick(){
    if(busy||closed||run?.phase!=='running')return;
    busy=true;
    const io=opt.io||require('./members.cjs').bridge(runtime,g,run,save,current);
    void runJob(g,run,{...io,recover:io.recover||(!opt.io?io.invoke:undefined),save,notify:schedule,current}).catch(()=>{
      run.phase='decision';run.reason='本地记录需要复核';
    }).finally(()=>{busy=false;schedule()});
  }
  const visible=room=>run?.room===room;
  const pending=()=>run?.phase==='running'||busy;
  return {tick,pending,visible,close:()=>{closed=true},
    stop(){if(pending()){run.cancelled=true;save()}},
    handles:line=>typeof line==='string'&&!/^(?:\/|[@＠])/.test(line)&&/https:\/\/drive\.google\.com\/drive\/folders\//i.test(line),
    async intake(room,line,desk,confirm){
      const permitted=()=>!run&&room!=='default'&&verify()&&g.expires>Date.now();
      check(permitted()&&g.routes.includes(desk.route),'需要已绑定 Desk 与未使用的授权及新群');
      const links=line.match(/https?:\/\/[^\s，。！？；、）)]+/ig)||[];
      const words=line.replace(links[0],'指定目录').replace(/\r\n/g,'\n');
      check(links.length===1&&links[0]==='https://drive.google.com/drive/folders/'+g.folder&&
        require('../desk-drive.cjs').safeBody(words)&&!require('../desk-policy.cjs').localOnly.test(words),'请核对本单范围和目录');
      // A typed instruction is only a one-shot authority check. Its content
      // does not select a provider, a graph, a prompt template or a result.
      if(g.intent)check(hash(line.trim().replace(/\r\n/g,'\n'))===g.intent,'不符合本次授权的原话');
      else check(await confirm('允许 Desk 在本次目录和预算内自主分工、执行隔离程序、新建和回读文件？',
        JSON.stringify({目录:g.title,材料:Object.keys(g.inputs),可用路线:g.routes,最多调用:g.budget,授权:g.access})), '本次未授权');
      const b=runtime.c.board();
      check(permitted()&&!b.paused&&!b.halted&&!b.jobs.some(x=>x.group===room)&&
        b.groups.some(x=>x.id===room&&!x.deleted&&!x.archived),'需要空白群聊');
      run=create(g,room,line);run.generation=b.generation;run.floor=Math.max(15,b.floor||0)/100;save();tick();
    },
    project(state,room,jobs){
      if(!opt.recordKey&&g.title)state.projectName='隔离 · '+g.title;
      if(!visible(room))return;
      const all=jobs||runtime.c.board().jobs;
      const numbers=all.filter(j=>j.group===room&&j.task===run.task).map(j=>j.number);
      const receipts=numbers.length?runtime.c.jobDetails(numbers,room):[];
      groupFeed(run,state,all,receipts);
      if(pending()&&!state.running)state.running++;
      if(run.phase==='decision'&&!state.unresolved)state.unresolved++;
    },
    progress(room,{number,role,percent},jobs){
      if(!visible(room))return;
      const matching=jobs.filter(t=>t.group===room&&(!number||t.number===number)&&
        (!role||t.position===role||t.position?.startsWith(role+'.'))).sort((a,b)=>b.number-a.number);
      const latest=matching[0];
      if((number||role||!pending()&&latest)&&latest?.task!==run.task)return;
      const counts=run.expected&&['running','delivered'].includes(run.phase)?' · 已核对 '+run.links.length+' / '+run.expected+' 件':'';
      const v=view(run);
      const text=card(run,v).body+counts;
      if(!percent)return text;
      if(v.links)return text+' · 100%';
      // A count of reached workflow stages is neither elapsed time nor
      // verified delivery. No percentage for an unverified terminal state.
      if(run.phase!=='running'||!Number.isSafeInteger(run.done)||!Number.isSafeInteger(run.total)||
        run.done<0||run.done>=run.total)return text;
      return text+'\n阶段进度 '+Math.floor(run.done*100/run.total)+'%（按已到达的阶段计算，不代表耗时）';
    },
    card(room){
      if(!visible(room))return;
      return card(run);
    },
    receipt(room,j){if(visible(room))return ticketReport(run,j)},
    detail(room,id){
      if(visible(room)&&id==='desk-'+run.id){
        return handoff(run);
      }
    }
  };
}
module.exports={attach,configFor};
