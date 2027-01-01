'use strict';
// Native chat only. A folder link alone never starts a job. Keep approval,
// source snapshot, and task in one ledger transaction. No launcher grant or
// connection configuration is saved with a normal order.
const path=require('node:path'),fs=require('node:fs');
const {hash,check,root,tx}=require('../../store.cjs');
const D=require('../desk-drive.cjs'),policy=require('../desk-policy.cjs');
const link='https://drive.google.com/drive/folders/';
const term=4*60*60*1000;
function handles(line){
  return typeof line==='string'&&!/^\s*[/@＠]/.test(line)&&line.includes(link)&&
    /(?:csv|对账|表格|账表)/i.test(line)&&/(?:读取|取出|从|汇总|统计|处理|分析|read|process)/i.test(line)&&
    /(?:交付|生成|制作|导出|deliver|export)/i.test(line)&&/(?:归档|存档|上传|archive|upload)/i.test(line);
}
function scope(line){
  const urls=line.match(/https?:\/\/[^\s，。！？；、）)]+/ig)||[],id=urls[0]?.slice(link.length);
  const goal=line.replace(urls[0],'指定目录').replace(/\r\n/g,'\n').trim();
  check(handles(line)&&urls.length===1&&urls[0]===link+id&&/^[\w-]{15,100}$/.test(id)&&D.safeBody(goal)&&
    policy.workProduct(goal)&&!policy.noTeam.test(goal)&&!/[＠@]/.test(goal)&&
    !/(?:不许|不准|禁止|不要|暂不|不允许|不可|无需|拒绝|先别).{0,10}(?:读取|访问|归档|外传|存档|执行|写入|生成|上传|分享|交付)|只(?:读|看)|\b(?:only discuss|read.only|do not (?:read|execute|write))\b/i.test(goal),
    '需单一私人目录及明确的读取、处理、归档要求，未访问 Drive');
  return {id,goal};
}
function attach(runtime,schedule){
  const {config,c}=runtime;
  if(config.demo||config.libraryOnly||!config.triage)return;
  const index='desk:file-orders:'+hash(config.project),key=room=>index+':'+hash(room);
  const rooms=tx(get=>get(index)||[],true);
  const cache=new Map();
  let opening=false,closed=false;
  function bind(room,g){
    const recordKey=key(room);
    // On restore the client must come from the same current installation
    // setting. Even a valid local ticket is not an executable path.
    const settings=()=>D.settings(config,'');
    Object.defineProperty(g,'drive',{get(){
      const s=settings();
      check(s&&D.destination(s)===g.destination,'Drive 授权或目录发生变化');
      return {client:s.client,pin:s.pin};
    },enumerable:false});
    const verify=()=>{
      try{
        const s=settings();
        return !closed&&s&&D.destination(s)===g.destination&&s.parent===g.base&&
          g.room===room&&g.project===config.project&&g.ledger===hash(path.resolve(root))&&
          g.budget<=Math.min(config.budget,9)&&g.expires-g.issued===term&&Date.now()>=g.issued&&
          Date.now()<g.expires&&g.subscriptionOnly===true&&
          g.seats.every(p=>require('../control.cjs').routeKey(c.memberRoute(p.name))===p.stamp);
      }catch{return false}
    };
    const register=(get,put,run)=>{
      const previous=get(index)||[];
      check(run.room===room&&!previous.includes(room)&&!get(recordKey+':consent')&&
        (!previous.length||get(key(previous.at(-1)))?.phase!=='running'),'已有文件任务或授权已使用，未重复派发');
      put(recordKey+':consent',g);put(index,[...previous,room]);
    };
    return require('./desktop.cjs').attach(runtime,schedule,{g,recordKey,verify,register});
  }
  function view(room){
    if(!rooms.includes(room))return;
    if(!cache.has(room)){
      const g=tx(get=>get(key(room)+':consent'),true);
      if(!g||g.room!==room)return;
      cache.set(room,bind(room,g));
    }
    return cache.get(room);
  }
  const active=()=>view(rooms.at(-1));
  const pending=()=>opening||!!active()?.pending();
  return {handles,pending,tick:()=>active()?.tick(),stop:()=>active()?.stop(),
    close(){closed=true;for(const a of cache.values())a.close()},
    visible:room=>!!view(room)?.visible(room),
    project:(state,room,jobs)=>view(room)?.project(state,room,jobs),
    receipt:(room,j)=>view(room)?.receipt(room,j),
    detail:(room,id)=>view(room)?.detail(room,id),
    card:room=>view(room)?.card(room),
    progress:(room,query,jobs)=>view(room)?.progress(room,query,jobs),
    async intake(room,line,desk,confirm,valid){
      const {id,goal}=scope(line);
      check(!closed&&!pending()&&room!=='default'&&!rooms.includes(room)&&typeof valid==='function',
        '请在空白新会话启动，当前项目同一时间只处理一张文件工单');
      opening=true;
      try{
        const start=c.board(),s=D.settings(config,goal),budget=Math.min(config.budget,9);
        check(s&&s.parent!==id,'请核对已配置的私人交换区及下属单独目录，未读取材料');
        check(Number.isSafeInteger(budget)&&budget>=3,'现有预算不足以规划、实施并验收');
        check(fs.existsSync(path.join(__dirname,'node_modules','quickjs-emscripten','package.json')),'此安装缺少隔离执行组件');
        const M=require('./members.cjs');
        const offered=()=>M.inventory(runtime,{routes:config.routes.map(r=>r.id)}).filter(p=>p.grant)
          .map(({name,route,model,effort,stamp})=>({name,route,model,effort,stamp}));
        const seats=offered();
        check(seats.some(x=>x.name==='triage'&&x.route===desk.route)&&seats.some(x=>x.name!=='triage'),'没有已授权的 Desk 或可选订阅成员');
        const same=()=>{
          valid();
          const b=c.board(),now=D.settings(config,goal);
          check(!closed&&!b.paused&&!b.halted&&b.generation===start.generation&&
            !b.jobs.some(j=>j.group===room)&&b.groups.some(g=>g.id===room&&!g.deleted&&!g.archived)&&
            now&&D.destination(now)===D.destination(s)&&JSON.stringify(offered())===JSON.stringify(seats),'群、席位或授权已改变，未派发');
        };
        same();
        const who=seats.map(p=>p.name+' '+p.model+(p.effort?' · '+p.effort:'')).join('、');
        check(await confirm('本单允许 Desk 自主处理指定私人目录？\n最多 '+budget+' 次订阅文本调用（含 Desk），4 小时内有效。候选为 '+who+
          '。\n核对目录归属，只读取该目录直属的 1 至 12 份 CSV/TXT。发送原话、表头及前三行、口径和验收摘要。'+
          '在本机隔离执行程序，在原目录下新建成果、报告与中转目录并回读，不覆盖、不改共享权限。',
          '仅限已配置的私人交换区下一级或两级文件夹。请确认目录只包含本次可处理并向上述成员提供样本的材料。'+
          '原件总量小于 1 MB，单件最多 800 KB。断点恢复沿用本次授权，期限、预算及成员不增加。')===true,'未授权，未访问 Drive');
        same();
        const issued=Date.now();
        const input=await D.connect(s,root,call=>require('./drive.cjs').manifest((name,args)=>{
          valid();check(!closed&&Date.now()<issued+term,'本次授权已失效');
          return call(name,args);
        },id,s.parent),'file-list');
        same();
        const g={project:config.project,ledger:hash(path.resolve(root)),room,...input,base:s.parent,destination:D.destination(s),
          subscriptionOnly:true,budget,seats,routes:seats.map(x=>x.route),issued,expires:issued+term,
          intent:hash(line.trim().replace(/\r\n/g,'\n')),
          access:{read:true,workspaceWrite:true,execute:true,browser:false,members:true,driveWrite:true}};
        const job=bind(room,g);
        await job.intake(room,line,desk,confirm);
        rooms.push(room);cache.set(room,job);
      }finally{opening=false}
    }
  };
}
module.exports={attach,handles,scope};
