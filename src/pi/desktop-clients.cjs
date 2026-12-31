'use strict';
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {check}=require('../store.cjs');
const {locate}=require('./desktop-project.cjs');
const {current,details,programs,proposal,commit}=require('./desktop-inventory.cjs');
const changed='目标已变化，请刷新后重新操作。';
const invalid='请核对外部路径、权限、文件类型和清单。不能使用链接或仓库中的程序。';
function reason(e){
  if(/^[\u4e00-\u9fff]/.test(e.message))return e.message;
  if(/unsafe client|shell clients|fixed external script|flags are fixed/.test(e.message))
    return '已拦截启动参数或解释器。只可使用固定脚本和简单参数，不可使用 shell 或密钥。';
  if(/invalid client identity|invalid client variant/.test(e.message))
    return '请核对名称和模型。profile 和档位用小写字母开头，只用小写字母、数字、短横线或下划线。';
  if(/private client/.test(e.message))return '请使用本人专用目录和清单。Linux 目录权限 700，文件权限 600。';
  return invalid;
}
const denied='当前清单、程序或账号目录异常。外部派单已拦截，恢复原配置后请刷新。';
const scopes={text:'标准输入 / 文本','json-v1':'JSON v1','codex-proxy':'已有服务 · 同轮核验',
  'codex-stdio':'独立进程 · 空闲交接','claude-resume':'空闲续聊','agy-acp':'仅发现'};
function catalog(runtime,emit,launch,welcome){
  const {c,config,clients}=runtime;
  const root=config.projectRoot||'';
  const editable=!!config.clientsEnabled&&!config.demo&&!config.libraryOnly;
  let epoch=0,selected,visible=new Map(),rev;
  function frame(stage,info='',items=[],body='',id=''){
    emit({kind:'catalog',stage,info,items,body,id,project:config.project,folder:root,editable});
  }
  function clear(){
    selected=null;epoch++;visible.clear();picks=[];
  }
  function close(){clear();frame('clear')}
  function page(info=''){
    clear();
    if(!editable){
      frame('project',info||(config.demo?'离线演示不使用真实 CLI。':config.libraryOnly?'当前项目仅可读取记忆。':'此窗口未接入项目外清单。'));
      return;
    }
    const pins=c.positions(),list=clients.list(),states=c.status().routes;
    rev=config.clientRevision;
    const items=[];
    for(const x of list.items){
      const route=states.find(r=>r.id===x.route);
      const users=pins.filter(p=>p.route===x.route);
      const status=route?.state;
      const busy=users.find(p=>p.number)||['running','waiting','manual'].includes(status);
      const tag=list.error?'异常':busy?'忙碌':x.state==='disabled'?'未授权':
        x.state!=='approved'?'权限待核对':status==='idle'?'可用':'受限';
      const key=randomUUID();
      visible.set(key,x.id);
      items.push({key,title:x.label+'  /  '+x.profile,tag,busy:!!busy,
        subtitle:x.model+'  ·  '+x.effort+'  /  授权层级 '+x.tier,
        body:(scopes[x.protocol]||x.protocol)+'    ·    '+x.roles.join(' / '),
        origin:x.route,enabled:!list.error,stamp:(x.state==='approved'?'已授权':'待核验')+'  ·  额度未知',
        route:users.length?users.map(p=>'@'+p.name+(p.number?' #'+p.number:'')).join('  '):'暂无绑定'});
    }
    frame('list',info||(list.error?denied:'只读和订阅由用户声明，账号登录与额度请在原 CLI 核对。'),items);
  }
  function checkIdle(){
    const open=c.positions().find(x=>x.number&&config.routes.find(r=>r.id===x.route)?.cli);
    check(!open,'请先处理 @'+open?.name+' 的工单 #'+open?.number+'，再更改 CLI。');
  }
  function show(key){
    const id=visible.get(key);
    check(id&&rev===config.clientRevision,changed);
    const {input,inspect}=current(config);
    const target=input.clients.find(x=>x.id===id);
    const item=inspect.entries.find(x=>x.route.cli.id===id);
    check(target&&item,changed);
    const pins=c.positions().filter(p=>inspect.entries.some(x=>x.route.cli.id===id&&p.route===x.route.id));
    const note=pins.length?'已绑定 '+pins.map(p=>'@'+p.name+(p.number?' #'+p.number:'')).join('、')+'，移除前请先解绑。':
      '本次检查已比对文件和清单，未运行程序。移除会撤销该 profile 的所有档位。';
    frame('detail',note,[],details(target,item),item.route.meter?'pay-'+key:pins.length?'':key);
  }
  function prepare(form){
    checkIdle();
    const p=proposal(config,{op:'add',form});
    const pins=c.positions().filter(x=>x.route.startsWith(p.id+'.'));
    check(!pins.length||p.append&&pins.every(x=>x.state==='idle'),'请先结束相关任务 / Finish pending tasks');
    selected={p,id:randomUUID(),generation:c.board().generation,expires:Date.now()+300000};
    frame('review','已发现 · 尚未授权。程序会以你的本机权限运行，可能向服务商发送任务。',[],p.body,selected.id);
  }
  function reviewVariant(r,choice,name,snapshot){
    check(editable&&c.board().generation===snapshot.generation,changed);
    checkIdle();
    const p=require('./desktop-inventory.cjs').variant(config,r,choice,name,snapshot);
    clear();
    selected={p,id:randomUUID(),generation:snapshot.generation,expires:Date.now()+60000};
    frame('review','核对新参数，确认后仅切换 @'+name+' / Review the new preset. Only @'+name+' will switch.',[],p.body,selected.id);
  }
  let picks=[],first=false;
  function providerOf(x){
    const s=(x.name||'').toLowerCase();
    if(s==='codex'||s.includes('codex'))return 'codex';
    if(s==='claude'||s.includes('claude'))return 'claude';
    if(s==='kimi'||s.includes('kimi'))return 'kimi';
    if(s==='agy'||s==='gemini'||s.includes('gemini')||s.includes('antigravity'))return 'agy';
    if(s==='ds'||s==='deepseek'||s.includes('deepseek'))return 'ds';
    return '';
  }
  function selection(){
    const ordered=[...picks.filter(x=>x.variants.length),...picks.filter(x=>!x.variants.length)];
    frame(first?'choose':'invite','',ordered.map(x=>{
      const v=x.variants[x.index];
      const effort=v&&v.effort==='default'?'默认档位':v?.effort;
      return {key:x.key,title:x.name,provider:providerOf(x),subtitle:x.location,enabled:!!v,busy:!!x.checked,
        local:x.variants.length>1,
        tag:!v?'不可用':x.route?'已登记':'已找到',
        body:v?[v.model,effort,x.meter?'按量付费':''].filter(Boolean).join(' · '):x.name==='kimi'?'暂不支持 · 非交互只读未确认':'需要手动设置'};
    }));
  }
  function discover(){
    if(!editable)return page();
    clear();first=!c.positions().some(x=>x.name==='triage'&&x.target);
    const used=new Set(c.positions().map(x=>x.route));
    const {inspect}=current(config);
    rev=config.clientRevision;
    picks=require('./discover.cjs').choices(config,inspect.entries,first).filter(x=>!used.has(x.route));
    selection();
  }
  function act({op,id,folder,form,readOnly,noOverage,metered,amount}){
    if(op==='dismiss'){close();return}
    // Opening a card may detect drift but must never adopt a replacement
    // profile. Only the explicit refresh action can switch catalogs.
    if(op==='open'||op==='check'&&editable){
      try{
        if(editable)clients.verify();
        if(op==='check')show(id);else page();
      }catch(e){page(clients.list().error?denied:reason(e))}
      return;
    }
    if(op==='refresh'){
      if(editable)clients.refresh();
      page(clients.list().error?denied:'已重新核验清单和程序。未启动 CLI。');return;
    }
    if(op==='project'){
      check(launch,'此环境不能打开项目。');
      const dest=locate(folder);
      const gen=epoch;
      return async confirm=>{
        const active=c.board().jobs.filter(x=>['reserved','running','waiting','unknown'].includes(x.state));
        if(!await confirm('在这个窗口里打开项目？\n'+dest.root+
          '\n原项目在途或待核实 '+active.length+' 单 '+active.map(x=>'#'+x.number).join('、')+'，结果仍回到原项目。\n原项目的任务在后台继续。配置和账本保存在项目外，已有项目沿用其授权。不会添加或运行新程序。'))return;
        check(gen===epoch&&locate(folder).dir===dest.dir,changed);
        await launch(dest.root);
        if(gen===epoch)page('项目已打开。请在新项目里检查 CLI。');
      };
    }
    if(op==='unbind'){
      const prior=c.positions().find(x=>x.name===id);
      check(prior&&!prior.number&&!prior.grant,'当前岗位不可解绑，请先核对岗位和任务。');
      const generation=c.board().generation;
      const client=clients.list().items.find(x=>x.route===prior.route);
      const label=client&&prior.state!=='unavailable'?client.label+' / '+client.profile+' · '+client.model+' / '+client.effort:prior.route;
      return async confirm=>{
        if(!await confirm('解除 @'+id+' 的岗位绑定？\n'+label+'\n保留 CLI 授权、账号及历史工单。'))return;
        check(c.board().generation===generation,changed);
        c.positions(id,'-');
      };
    }
    check(editable,'此窗口不能管理本机 CLI。');
    if(op==='discover')return discover();
    if(['pick','variant','join'].includes(op)){
      check(rev===config.clientRevision&&picks.length,changed);
      if(op!=='join'){
        const x=picks.find(x=>x.key===id);check(x?.variants.length,changed);
        if(op==='variant')x.index=(x.index+1)%x.variants.length;
        else{
          if(first)for(const y of picks)y.checked=false;
          x.checked=!x.checked;
        }
        return selection();
      }
      const chosen=picks.filter(x=>x.checked);
      check(chosen.length&&(first?chosen.length===1:chosen.length<=12),'请先选好程序。');
      checkIdle();
      const generation=c.board().generation,plan=require('./desktop-inventory.cjs').batch(config,chosen,first,c.positions().some(p=>p.name==='review'));
      const gen=epoch;
      return async confirm=>{
        if(!await confirm('确认只读权限和计费并加入？先核对服务商条款是否允许非交互调用及自动化。新程序仅按套餐无额外扣费或本机离线登记，按量付费请先到设置单独添加。已登记程序沿用原授权。未运行任何程序。\n'+plan.body))return selection();
        check(gen===epoch&&generation===c.board().generation,changed);
        if(chosen.some(x=>!x.route))commit(runtime,plan,generation);
        else clients.verify();
        c.bindBatch(plan.pins);
        picks=[];close();
        welcome(first);
        if(first)discover();
      };
    }
    if(op==='balance'){
      check(rev===config.clientRevision&&id.startsWith('pay-')&&visible.has(id.slice(4)),changed);
      const m=config.routes.find(x=>x.target===visible.get(id.slice(4)))?.meter;
      check(m,changed);
      const funds=require('./metered.cjs'),since=Date.now();
      if(m.source==='manual')funds.money(amount);
      return async confirm=>{
        if(!await confirm(funds.label(m)+'\n'+(m.source==='manual'?'将账户余额校正为 '+m.currency+' '+amount+'，仍扣除在途预留。':'运行已核对指纹的 DeepSeek 余额查询脚本？')))return;
        clients.verify();check(rev===config.clientRevision,changed);
        if(m.source==='manual')funds.update(m,{balance:amount,currency:m.currency,at:Date.now()},since);
        else await funds.refresh(m);
        page(funds.label(m));
      };
    }
    if(op==='remove'&&id.startsWith('pay-'))id=id.slice(4);
    if(op==='scan'){
      try{
        const list=programs(config,folder);
        frame('scan',list.length?'已发现 · 未授权。选择只会填入路径，未运行任何程序。':'此目录没有可选程序。也可手动填写规范绝对路径。',
          list.map(file=>({title:path.basename(file),subtitle:file,key:file,tag:'未授权'})));
      }catch(e){frame('scan',reason(e))}
      return;
    }
    if(op==='prepare'){
      selected=null;
      try{prepare(form)}catch(e){frame('form',reason(e))}
      return;
    }
    let pending;
    try{
      if(op==='remove'){
        checkIdle();
        check(visible.has(id)&&rev===config.clientRevision,changed);
        const p=proposal(config,{op,id:visible.get(id)});
        check(!c.positions().some(x=>x.route.startsWith(p.id+'.')),'请先解绑岗位。');
        pending={p,generation:c.board().generation};
      }else{
        check(op==='approve'&&selected&&selected.id===id&&Date.now()<selected.expires,changed);
        check(readOnly===true&&(selected.p.paid?metered===true&&noOverage!==true:noOverage===true&&!metered),'请分别核实只读权限与费用。');
        pending=selected;selected=null;
      }
    }catch(e){page(reason(e));return}
    const gen=epoch;
    return async confirm=>{
      const {p,generation}=pending;
      try{
        check(gen===epoch&&generation===c.board().generation,changed);
        const title=p.paid&&p.add?'保存本机授权？按量付费，仅允许只读。估算不能保证最终账单金额。':p.add?'保存本机授权？\n请核对服务商是否允许非交互调用及自动化。已声明只读且订阅无额外计费。授权持续到撤销或程序变更。仍需另行绑定和确认派单。':
          '移除此 CLI 和该 profile 下的全部档位？\n只撤销本项目中的授权，保留外部程序、账号和原单。';
        if(!await confirm(title+'\n项目 '+(root||config.project)+'\n'+p.body)){
          if(gen===epoch)page('已取消，原配置未变。');
          return;
        }
        check(gen===epoch,changed);
        commit(runtime,p,generation);
        page(p.intent?'已确认参数并切换 / Approved and switched @'+p.intent.name:p.add?'已授权。点空闲成员选择 CLI、profile、模型和档位。':'已移除。未删除程序或原生登录。');
      }catch(e){
        if(gen===epoch)page(reason(e));
      }
    };
  }
  return {act,close,clear,discover,reviewVariant};
}
module.exports={catalog};
