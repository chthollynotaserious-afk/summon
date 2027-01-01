'use strict';
// The user's own setting decides the calls of one order, 8 by default. It can
// never go above this.
const CEILING=12;
// Desk asks for a real order. One consent then covers exactly the materials,
// addresses, seats, call limit and delivery place that the card lists.
const fs=require('node:fs'),path=require('node:path');
const {hash,check,root,tx}=require('../../store.cjs');
const S=require('./space.cjs'),A=require('./ability.cjs'),E=require('./engine.cjs');
const M=require('../compute/members.cjs'),D=require('../desk-drive.cjs'),policy=require('../desk-policy.cjs');
const term=4*60*60*1000;
function attach(runtime,schedule,opt={}){
  const {config,c}=runtime;
  if(config.demo||config.libraryOnly||!config.triage)return;
  // The titles that the window shows now, so that details use the same names.
  let names=new Map();
  const named=seat=>names.get(seat);
  const index='desk:work:'+hash(config.project),key=id=>index+':'+id;
  const runs=new Map(),stops=new Map();
  let closed=false,opening=false;
  for(const id of tx(get=>get(index)||[],true)){
    const r=tx(get=>get(key(id)),true);
    if(r)runs.set(id,r);
  }
  const live=()=>[...runs.values()].filter(r=>r.phase==='running');
  const save=r=>tx((get,put)=>{
    const old=get(key(r.id));
    check(!old||old.seq===r.seq,'原单记录已变更');
    r.seq=(r.seq||0)+1;put(key(r.id),r);
    if(!old)put(index,[...(get(index)||[]),r.id]);
  });
  const offered=()=>M.inventory(runtime,{routes:config.routes.map(x=>x.id)}).filter(p=>p.grant);
  function current(r){
    const b=c.board(),g=r.g;
    return !closed&&!b.paused&&!b.halted&&b.generation===r.generation&&b.groups.some(x=>x.id===r.room&&!x.deleted&&!x.archived)&&
      g.project===config.project&&g.ledger===hash(path.resolve(root))&&g.expires-g.issued===term&&Date.now()<g.expires&&g.budget<=Math.min(config.budget??8,CEILING);
  }
  function tick(){
    for(const r of live()){
      if(closed||stops.has(r.id))continue;
      const stop=new AbortController();stops.set(r.id,stop);
      const g=r.g,keep=()=>save(r),guard=()=>check(current(r)&&!r.cancelled,'授权已变化或已停止');
      const io=opt.io?.(r)||M.bridge(runtime,g,r,keep,()=>current(r)&&!r.cancelled);
      const settings=()=>{const s=D.settings(config,'');check(s&&D.destination(s)===g.drive?.destination,'Drive 授权或目录发生变化');return s};
      void E.runOrder(g,r,{recover:io.invoke,save:keep,notify:schedule,current:()=>current(r),signal:stop.signal,route:name=>c.memberRoute(name),
        details:()=>c.board().jobs.filter(j=>j.task===r.task).map(j=>c.job(j.number)),
        async materials(ws,run,log){
          S.importAll(r.base,g.materials);
          run.notes=g.materials.filter(x=>x.skipped).map(x=>x.name+' 有 '+x.skipped+' 项隐藏、链接、依赖或过大的内容未带入');
          if(g.materials.length===1&&g.materials[0].folder)run.notes.push('工作区根目录就是用户给的文件夹 '+g.materials[0].name+'，用户写的相对路径从这里算。程序里的路径也从这里算，用户会放回原文件夹使用');
          if(g.links.length){log('读取 Drive 材料');run.notes.push(...await require('./drive.cjs').pull(settings(),guard,g.links,ws))}
        },
        archive:(run,out,report)=>require('./drive.cjs').push(settings(),guard,run,keep,out,report,g.drive.folder),
        ...io}).catch(e=>{r.phase='decision';r.reason='本地记录需要复核 '+String(e.message).slice(0,200);try{keep()}catch{}})
        .finally(()=>{stops.delete(r.id);schedule()});
    }
  }
  const visible=room=>[...runs.values()].filter(r=>r.room===room);
  const V=()=>require('./view.cjs');
  return {
    tick,pending:()=>opening||live().length>0,visible:room=>visible(room).length>0,
    stop(){for(const r of live()){r.cancelled=true;stops.get(r.id)?.abort();try{save(r)}catch{}}},
    close(){closed=true;for(const s of stops.values())s.abort()},
    project(state,room,jobs){
      const all=jobs||c.board().jobs;
      for(const r of visible(room)){
        names=new Map(state.members.map(x=>[x.key,x.title]));V().project(r,state,all);
        if(r.phase==='running'&&!state.running)state.running++;
        if(r.phase==='decision'&&!state.unresolved)state.unresolved++;
      }
    },
    receipt(room,j){const r=j&&visible(room).find(x=>x.task===j.task);return r&&V().receipt(r,j,named)},
    detail(room,id){const r=visible(room).find(x=>'work-'+x.id===id);return r&&V().report(r,named)},
    progress(room,query,jobs){
      const r=visible(room).at(-1);
      if(!r||query.number||query.role)return;
      const latest=jobs.filter(j=>j.group===room).sort((a,b)=>b.number-a.number)[0];
      if(r.phase!=='running'&&latest?.task!==r.task)return;
      return V().card(r,named).body;
    },
    // The accepted files stay as they are. Only the upload runs again.
    retry(room,number){
      const r=visible(room).find(x=>x.retry&&x.phase==='decision'&&(x.rootNumber===number||x.jobs.some(j=>j.number===number)));
      if(!r)return;
      check(!live().length,'请等进行中的工单结束');
      check(current(r)&&!r.cancelled,'这张工单的授权已到期或已停止，不能继续归档');
      r.phase='running';r.label='归档到 Drive';delete r.reason;delete r.ended;save(r);schedule();
      return '只重试核对和归档，不再调用模型。';
    },
    // Called with Desk's own settled ticket. Its words select no file, seat
    // or permission. The materials come only from what the user typed.
    async intake({room,line,root:ticket,spent,drive,confirm,valid}){
      check(!closed&&!opening&&!live().length,'已有进行中的工单，请等它结束或停止后再开始');
      opening=true;
      try{
        const m=S.mentions(line),budget=Math.min(config.budget??8,CEILING),b=c.board(),host=A.host();
        check(budget-spent>=2,'剩余调用次数不足');
        check(E.sendable(line)&&!policy.denied.test(line),'原话含疑似敏感内容，或不允许读取和操作，未开始');
        const materials=S.survey(m.paths);
        for(const u of m.urls)await require('./browser.cjs').publicUrl(u);
        const s=m.drive.length||drive?D.settings(config,line):undefined;
        check(!m.drive.length&&!drive||s,'未配置私人 Drive 交换区，或本单要求仅限本地');
        for(const u of m.drive)require('./drive.cjs').target(u);
        const places=m.drive.filter(u=>u.includes('/folders/'));
        check(!drive||places.length<=1,'归档位置不唯一，请只给一个 Drive 文件夹');
        const pins=offered(),seats=pins.map(p=>[p.name,p.stamp]);
        check(pins.some(p=>p.name==='triage'),'Desk 未授权');
        const can=p=>{const x=A.seat(c.memberRoute(p.name),p.stamp);return [p.name,p.model,'文字',x.files&&'改文件',x.images&&'看图片'].filter(Boolean).join(' · ')};
        const size=n=>n<1024*1024?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
        const same=()=>{
          valid();
          const now=c.board();
          check(!closed&&!now.paused&&!now.halted&&now.generation===b.generation&&JSON.stringify(offered().map(p=>[p.name,p.stamp]))===JSON.stringify(seats),'成员或授权已变化，未开始');
        };
        check(await confirm('允许 Desk 执行这张工单？\n'+[
          materials.length?'复制到独立工作区　'+materials.map(x=>x.name+'（'+x.files.length+' 份，'+size(x.bytes)+'）').join('、'):'不读取本机文件',
          m.urls.length&&'读取网页　'+m.urls.join('、'),m.drive.length&&'读取 Drive　'+m.drive.length+' 个链接',
          '本机工具　'+[...host.run.map(x=>x+' 沙箱'),host.browser&&'浏览器'].filter(Boolean).join('、')+'。程序不能联网，也不能访问工作区外的文件。',
          '最多再用 '+(budget-spent)+' 次订阅调用，4 小时内有效，不额外计费。',
          drive?'完成后归档到私人 Drive，不覆盖，不改共享。':'成果只留在本机。'].filter(Boolean).join('\n'),
          ['可选成员由 Desk 决定',...pins.map(can),'原件不会被修改。工作区内容会按分工发给被选中的成员。',...materials.map(x=>x.from+(x.skipped?'　跳过 '+x.skipped+' 项隐藏、依赖或链接':'')),...m.drive].join('\n'))===true,'未授权，未读取材料');
        same();
        const now=S.survey(m.paths);
        check(JSON.stringify(now)===JSON.stringify(materials),'材料已变化，请重新提交');
        const issued=Date.now();
        const g={project:config.project,ledger:hash(path.resolve(root)),room,routes:[...new Set(pins.map(p=>p.route))],budget,spent,issued,expires:issued+term,
          materials,urls:m.urls,links:m.drive,
          ...(s?{drive:{destination:D.destination(s),...(drive&&places.length?{folder:places[0]}:{})}}:{}),archive:!!drive,subscriptionOnly:true};
        const r=E.create(g,{room,goal:line,root:ticket});
        Object.assign(r,{g,generation:b.generation,seats:Object.fromEntries(seats),base:S.create(r.id)});
        save(r);runs.set(r.id,r);
      }finally{opening=false}
      schedule();
    }
  };
}
// The desktop knows one controller for orders. Keep both kinds behind it.
function combine(files,work){
  if(!files||!work)return work?{handles:()=>false,...work,intake(){throw Error('请重新提交任务')},work:work.intake}:files;
  const pick=name=>(...a)=>{for(const x of [files,work]){const v=x[name](...a);if(v)return v}};
  const both=name=>(...a)=>{for(const x of [files,work])x[name](...a)};
  return {handles:line=>files.handles(line),pending:()=>files.pending()||work.pending(),visible:pick('visible'),receipt:pick('receipt'),detail:pick('detail'),
    progress:pick('progress'),project:both('project'),tick:both('tick'),stop:both('stop'),close:both('close'),
    intake:(...a)=>files.intake(...a),retry:(...a)=>work.retry(...a),work(order){
      check(!files.pending(),'请等进行中的文件任务结束后再开始');return work.intake(order);
    }};
}
module.exports={attach,combine};
