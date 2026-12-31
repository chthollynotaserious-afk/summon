'use strict';
const {randomUUID}=require('node:crypto');
const {check,hash}=require('../store.cjs');
const C=require('./model-catalog.cjs');
const {clientRoute,sessionRoute}=require('./clients.cjs');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function menu(config,r,pin,found=[],english=false,task=false){
  const t=(z,e)=>english?e:z,go=C.go(r),custom=clientRoute(r);
  const variants=custom?config.routes.filter(v=>v.cli?.seal===r.cli.seal&&v.cli.identity===r.cli.identity&&v.online&&v.authorized&&!v.cli.legacyPreset&&
    (!task||v.noExtraCost&&!v.meter&&v.target===r.target&&(r.cli.kind!=='opencode'||v.model.split('/')[0]===r.model.split('/')[0]))):[];
  const fixed=sessionRoute(r)||r.windowsText||r.remote||r.manual||!custom&&r.location!=='local';
  const extend=!task&&custom&&!fixed&&!r.meter&&r.noExtraCost&&(r.cli.protocol==='json-v1'||
    r.cli.protocol==='text'&&['codex','claude','opencode'].includes(r.cli.kind));
  const eligible=model=>extend&&(r.cli.kind!=='opencode'||model.split('/')[0]===r.model.split('/')[0]);
  const manual=!!(!task&&!fixed&&(!custom&&r.pinnedReview||extend)&&!found.some(x=>!x.cache&&!x.global));
  const family=C.family(r),live=found.some(x=>!x.cache&&!x.global);
  const data=new Map(found.map(x=>[x.model,{...x,levels:[...x.levels]}]));
  for(const v of variants){
    const x=data.get(v.model)||{model:v.model,levels:[],known:false,required:true,configured:true,removed:live};
    if(!x.configured&&!x.approved&&eligible(v.model)&&!x.global){
      x.available=[...x.levels];x.approved=true;
    }
    if(!x.configured&&!x.approved){
      x.available=x.levels;x.levels=[];x.required=true;x.approved=true;
    }
    if(!x.global&&x.known&&!x.configured&&v.effort!=='default'&&!x.available.includes(v.effort))continue;
    if(v.effort==='default'||eligible(v.model))x.required=false;
    else if(task&&!variants.some(y=>y.model===v.model&&y.effort==='default'))x.required=true;
    if(v.effort!=='default'&&!eligible(v.model)&&!x.levels.includes(v.effort))x.levels.push(v.effort);
    data.set(x.model,x);
  }
  const active=data.get(family)||data.get(r.model);
  if(!active)data.set(family,{model:family,configured:true,required:family!==r.model,levels:[],removed:live});
  const items=[];
  for(const x of data.values()){
    const current=x.model===(active?.model||family);
    const saved=current?r.effort:pin.history?.[hash(JSON.stringify([C.context(r),x.model]))];
    let reason='',source=x.configured?t('手动配置','Configured'):x.cache?t('缓存','Cached'):x.global?t('全局目录','Global catalog'):t('客户端列出','CLI reported');
    const provider=x.provider|| (go||custom&&x.model.includes('/')?x.model.split('/')[0]:r.target==='claude'?'Anthropic':r.target==='codex'?'OpenAI':r.target==='agy'?'AGY':r.cli?.label||r.target);
    const billing=go&&provider!=='opencode-go'||custom&&!x.configured&&!x.approved&&!eligible(x.model)?t('未授权','Not authorized'):r.meter?t('按量付费','Metered'):t('订阅','Subscription');
    if(fixed)reason=t('固定授权或原生会话，请重新确认','Fixed grant or native session. Reconfirm first.');
    else if(custom&&!x.configured&&!x.approved&&(!eligible(x.model)||x.global&&r.cli.kind!=='opencode'))reason=t('此供应商或参数预设须单独授权','Separate provider or preset approval required');
    else if(x.removed)reason=t('当前目录已无此模型，请重选','Model no longer listed. Select again.');
    else if(x.restricted)reason=t('当前配置不可用','Unavailable in this profile');
    else if(r.target==='agy'&&!r.agyCatalog&&x.model!=='gemini-4-neon'&&!current)reason=t('原授权仅限 Neon','Neon-only grant');
    else if(go){
      try{require('./go.cjs').validate({...r,model:x.model})}catch{reason=t('不在此 Go 岗位的授权范围','Outside this Go seat’s grant')}
      if(!reason&&(x.global||x.configured||x.goListed&&!x.known)){
        x.levels=C.levels(config.levels?.[x.model]);x.known=x.levels.length>0;
        if(x.known)source=t('手动配置 · variant 未由 CLI 核实','Configured · variant unverified by CLI');
        else if(x.goListed)source=t('Go CLI 列出 · variant 未核实','Go CLI listed · variant unverified');
        if(x.global&&!current&&!x.known)reason=t('仅全局列出，尚未核实','Global catalog only');
      }
    }
    if(!reason&&x.configured&&!custom&&!go&&r.target!=='agy')x.levels=C.levels(config.levels?.[x.model]);
    if(!reason&&r.target==='agy'&&!r.agyCatalog&&x.model==='gemini-4-neon'){
      x.required=true;x.levels=x.levels.filter(e=>x.ids?.[e]==='gemini-4-neon-'+e);
    }
    if(!reason&&r.target==='agy'&&x.configured)reason=t('须先读取 AGY 目录，核实完整 ID 或默认值','Verify AGY ID encoding or default in its live catalog first');
    if(x.configured&&!x.known&&!x.levels.length)source+=t(' · 未核实',' · Unverified');
    if(current&&r.cli?.legacyPreset)source+=t(' · 旧参数须重新确认',' · Old preset needs approval');
    if(!reason&&eligible(x.model))source+=t(' · 新参数须确认',' · New presets need approval');
    const item={model:x.model,levels:x.levels,known:!!x.known||!!x.levels.length,required:!!x.required,
      recommend:x.levels.includes(x.recommend)?x.recommend:'',alias:!!x.alias,variant:go||r.cli?.kind==='opencode'||!!x.variant,current,
      provider,billing,source,reason,saved:saved&&saved!=='default'?saved:''};
    if(current&&item.saved&&!item.levels.includes(item.saved))item.source+=t(' · 历史档位未核实，请重选或重置',' · Previous level unverified. Select or reset.');
    items.push(item);
  }
  function choose(model,effort){
    let item=items.find(i=>i.model===model);
    if(!item&&manual&&C.valid(model)&&!effort)item={model,levels:[],manual:true};
    check(item&&!item.reason,item?.reason||t('模型或权限已变化，请刷新','Model or permissions changed. Refresh.'));
    check(effort?item.levels.includes(effort):!item.required,t('请显式选择可用档位','Choose an available level explicitly'));
    const id=data.get(model)?.ids?.[effort],value=effort||'default';
    const v=variants.find(v=>v.model===model&&v.effort===value);
    check(!custom||v||eligible(model),t('请先确认该参数预设','Approve this preset first'));
    return {family:model,model:id||model,effort:value,effortMode:id?'encoded':go?'variant':'flag',route:v?.id,extend:!!custom&&!v,manual:!!item.manual};
  }
  const current=items.find(x=>x.current);
  // Only positive evidence of removal invalidates a binding. An offline CLI,
  // a global directory and a stale cache are not proof that an ID disappeared.
  const issue=live&&!fixed&&(current?.reason||current?.known&&current.saved&&!current.levels.includes(current.saved)&&
    t('原档位已下架，请重选或重置','Level no longer listed. Reselect or reset.'))||'';
  return {manual,items,choose,issue,live:live&&!fixed};
}
function editor({config,c},emit,idle,refresh,discover=C.discover,reviewVariant,task){
  let serial=0,open;
  return async d=>{
    const {id,request,english}=d,t=(z,e)=>english?e:z;
    const route=name=>task?task.route(d,name):c.memberRoute(name);
    const at=++serial,reply=data=>{if(at===serial)emit({kind:'models',id,request,...data})};
    try{
      if(d.op==='open'||d.op==='refresh'){
        open=null;
        const snapshot=c.modelSnapshot(),pin=snapshot.pins[id],base=config.routes.find(x=>x.id===pin?.route);
        check(base,t('请先绑定成员','Bind a member first'));
        let r;
        try{r=route(id)}catch(e){
          if(task)throw e;
          if(e.message==='profile or program changed')throw Error(t('账号配置或程序已变化，请重新确认','Profile or program changed. Reconfirm.'));
          throw Error(C.issues[base.clientIssue]||(base.blocker==='client_missing'?t('程序路径或指纹已变化，请先核对程序授权','Executable path or fingerprint changed. Reconfirm it first.'):
            base.blocker||t('原绑定失效，请核对账号、模型、档位及授权','Check the original account, model, level and grant')));
        }
        const ctx=C.context(r);
        reply({busy:true,items:menu(config,r,pin,[],english,!!task).items,info:t('正在读取客户端清单…','Reading client catalog…')});
        const list=await discover(r,config);
        if(at!==serial)return;
        check(same(snapshot,c.modelSnapshot())&&ctx===C.context(r),t('配置已变，请刷新','Profile changed. Refresh.'));
        const view=menu(config,r,pin,list,english,!!task),token=randomUUID();
        if(!task&&view.live)c.reportModel?.(snapshot,id,view.issue);
        open={id,token,snapshot,view,ctx,at:Date.now(),group:d.group,teamId:d.teamId};
        const info=list.length?t('清单不证明额度或订阅。默认由 CLI 决定。','Catalog does not prove quota or subscription. Defaults are set by the CLI.'):
          t('未读到清单，仅显示配置。新增参数须确认。','No catalog. Configured entries only. New arguments need approval.');
        reply({token,items:view.items,manual:view.manual,info:view.issue||info});
        return;
      }
      const all=d.op==='reset'&&id==='*';
      check(!(all&&task)&&['apply','reset'].includes(d.op)&&open&&open.teamId===d.teamId&&open.token===d.token&&(all||open.id===id)&&open.group===d.group&&
        Date.now()-open.at<120000,t('选择已过期，请刷新','Selection expired. Refresh.'));
      check(idle(),t('请先完成待决授权','Resolve pending approvals first'));
      const {snapshot}=open;
      const changes=[];
      // Verify the approved binary/profile off the UI thread again before
      // committing. Never mix responses from two editors or two profiles.
      const names=all?Object.keys(snapshot.pins):[id],others=new Map();
      await Promise.all(names.map(async name=>{
        const r=route(name);
        if(d.op==='reset'&&r.effort==='default')return;
        // An encoded AGY model may require a level. Reset all must also
        // verify it when the editor was opened on a different member.
        if(all&&name!==open.id&&r.target==='agy'){
          const context=C.context(r),found=await discover(r,config);
          check(C.context(r)===context,t('账号已变化','Profile changed'));
          others.set(name,found);
        }else if(discover===C.discover)await C.discover(r,config,true);
      }));
      if(at!==serial)return;
      check(idle()&&Date.now()-open.at<120000,t('选择已过期或仍有未决授权','Expired or pending approval'));
      for(const name of names){
        const r=route(name);
        if(d.op==='reset'&&r.effort==='default')continue;
        const view=name===open.id?open.view:menu(config,r,snapshot.pins[name],others.get(name)||[],english);
        if(name===open.id)check(C.context(r)===open.ctx,t('账号已变化','Profile changed'));
        const current=view.items.find(x=>x.current);
        if(d.op==='reset'&&r.target==='agy'&&(!view.live||current?.required))
          throw Error(t('AGY 未声明可省略档位，请明确选择','AGY needs an explicit level or a verified default'));
        const choice=d.op==='reset'?view.choose(current?.model,''):view.choose(d.model,d.effort);
        check(d.op!=='reset'||choice.model===C.family(r),t('重置不能更换模型','Reset cannot change models'));
        changes.push({name,choice});
      }
      if(task){
        check(same(snapshot,c.modelSnapshot()),t('成员或授权已变化，请刷新','Refresh the binding first.'));
        if(changes.length)task.save(d,changes[0].choice);
      }else if(changes.some(x=>x.choice.extend)){
        check(!all&&changes.length===1&&reviewVariant,t('请先单独核对该成员的默认参数','Confirm this member’s default preset separately first'));
        reviewVariant(c.memberRoute(id),changes[0].choice,id,snapshot);
      }else if(changes.length)c.changeModels(snapshot,changes);
      open=null;refresh();reply({done:true});
    }catch(e){
      reply({info:e.message==='discovery_timeout'?t('读取超时，保留原绑定，请重试','Reading timed out. Original binding retained. Retry.'):e.message==='client_changed'?t('程序或配置指纹变化，请重新确认','Program or settings changed. Reconfirm.'):e.message,
        ...(open?{items:open.view.items,token:open.token,manual:open.view.manual}:{})});
    }
  };
}
module.exports={menu,editor};
