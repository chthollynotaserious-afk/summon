'use strict';
const {randomUUID}=require('node:crypto');
const {check}=require('../store.cjs');
const {library}=require('./native-memory.cjs');

// Window-scoped capability. Only the native pipe can request discovery, pick
// a profile path or retain a row id. No new chat/terminal commands.
function memoryPanel(config,emit){
  const {project,demo}=config;
  let catalog,root=config.projectRoot,selected,focus,ids=new Set();
  function frame(stage,fields={}){
    emit({kind:'library',stage,label:project,info:'',id:'',items:[],...fields});
  }
  function release(){
    if(selected)emit({kind:'local',stage:'clear',id:'',body:'',label:'',items:[]});
    selected=null;ids.clear();focus=null;
  }
  function reset(){
    release();catalog?.clear();catalog=null;
    root=config.projectRoot;
    frame('clear');
  }
  function list(message=''){
    release();
    if(demo)return frame('help',{info:'演示不读取本机资料。用 --project 和项目目录打开纯本地模式，或在已配置的 --live 项目使用。'});
    if(!root)return frame('root',{info:'选择当前项目的真实目录。仅本次窗口使用，不写入配置。'});
    catalog??=library({project,root});
    const items=catalog.sources().map(e=>({key:e.key,title:e.label,subtitle:e.scope==='cli'?'':e.dir,
      body:e.reason,enabled:e.enabled,busy:!e.available,tag:e.enabled?'已授权':e.available?'未授权':'不可用'}));
    frame('sources',{items,label:project+' · '+root,info:message||'只读 · 按来源和范围单独授权 · 退出窗口或切群后失效'});
  }
  function show(key,query='',page=0){
    release();
    const data=catalog.read(key,query,page);
    const items=data.items.map(x=>({key:x.id,title:x.value,subtitle:x.label+'  #'+x.number,stamp:x.updated}));
    const note=data.warnings.join(' · ')||(!data.total?'无匹配的可读记忆。请核对项目范围和版本。':'选择一行预览，只有明确引用才会交给岗位。');
    ids=new Set(items.map(x=>x.key));focus={key,query,page,label:data.label};
    frame('results',{id:key,label:data.label,items,info:data.total+' 条 · 第 '+(page+1)+' 页 · '+note,
      more:(page+1)*20<data.total,previous:page>0,query});
  }
  function act({op,id,arg}){
    try{
      if(op==='open')return list();
      if(op==='dismiss'){release();return frame('clear')}
      check(!demo);
      if(op==='root'){
        check(!config.projectRoot);
        reset();
        catalog=library({project,root:arg});
        root=arg;
        return list();
      }
      check(catalog);
      if(op==='profile'){
        catalog.add(id==='custom'?'claude':id,arg,'自选',id==='custom');
        return list('已检查目录。请选择来源并单独授权。');
      }
      if(op==='revoke'){
        catalog.revoke(id);return list('已撤销，只读内容和引用已清除。');
      }
      if(op==='read')return show(id,arg);
      check(focus);
      const {key,query,page,label}=focus;
      if(op==='page')return show(key,query,page+(id==='next'?1:-1));
      check(ids.has(id));
      const item=JSON.parse(catalog.resolve(key,id));
      if(op==='preview'){
        ids=new Set([id]);
        return frame(config.libraryOnly?'local-preview':'preview',{label,id,info:item.source+'  #'+item.line+'  ·  '+item.updated,body:item.text,query,source:key});
      }
      check(op==='cite'&&!config.libraryOnly&&ids.size===1);
      selected={key,id,token:'memory-'+randomUUID(),expires:Date.now()+300000};
      ids.clear();focus=null;
      frame('clear');
      emit({kind:'local',stage:'selected',label:'记忆 · '+item.source+' #'+item.line,
        id:selected.token,items:[],body:''});
    }catch{
      release();
      if(!catalog)return frame('root',{info:'项目不可用。请选择绝对路径，排除链接、网络路径与磁盘根目录。'});
      list('未读取。请核对路径、文件更新、项目和来源授权。');
    }
  }
  function grant(id){
    check(catalog&&!demo,'请先选择本地项目');
    const current=catalog;
    return async confirm=>{
      await current.enable(id,confirm);
      check(catalog===current);
      return '只读授权已生效';
    };
  }
  function take(token){
    const row=selected,source=catalog;
    release();
    return ()=>{
      check(row?.token===token&&catalog===source&&row.expires>Date.now(),'引用已过期，请重新选择');
      return source.resolve(row.key,row.id);
    };
  }
  return {act,grant,take,release,reset,list};
}
module.exports={memoryPanel};
