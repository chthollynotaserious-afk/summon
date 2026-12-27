import {Text,visibleWidth} from '@earendil-works/pi-tui';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
const load=createRequire(import.meta.url);
export default function summon(pi){
  if(process.env.SUMMON_PI_PROBE){
    pi.registerCommand('summon-probe',{description:'Fixed local Neon diagnostic',handler:async(args,ctx)=>{
      const probe=load('./probe.cjs');
      const r=await (args==='start'?probe.start():probe.read());
      ctx.ui.notify('SUMMON_PROBE '+JSON.stringify(r),'info');
    }});
    return;
  }
  const {readConfig}=load('./config.cjs'),{runtime}=load('./runtime.cjs');
  const {ask,command,widget,footer,labels,text}=load('./commands.cjs');
  const usage=load('./usage.cjs'),{root}=load('../store.cjs'),fs=load('node:fs');
  let web,instance,ctx,watcher,timer,refreshTimer,stamp,alive=false;
  const known=new Map(),display=new Map();
  const tty=Boolean(process.stdin.isTTY&&process.stdout.isTTY);
  // Pi status notifications replace each other. Use TUI-only entries keyed to
  // this process. No text goes to model context or Pi's persisted session.
  pi.registerEntryRenderer('summon-row',(entry,opts,theme)=>{
    const body=display.get(entry.data.id);
    if(!body)return;
    return new Text(theme.fg('accent','› ')+body,1,0);
  });
  function notify(msg,kind='info'){
    if(!alive||!ctx?.hasUI)return;
    if(!tty||kind!=='info'){ctx.ui.notify(text(msg),kind);return}
    const id=randomUUID();
    display.set(id,text(msg));
    if(display.size>200)display.delete(display.keys().next().value);
    pi.appendEntry('summon-row',{id});
  }
  function error(e){
    const message=e.constructor===Error&&/^[a-z0-9 ,.:_/-]{1,180}$/i.test(e.message)?
      e.message:'配置、命令或账本不可用，请核对 SUMMON_PI_CONFIG';
    notify(message,'error');
  }
  function refresh(initial=false){
    if(!alive||!instance)return;
    const s=instance.c.status();
    const rows=[...new Map([...s.pending,...s.recent].map(j=>[j.id,j])).values()];
    const signature=JSON.stringify(s);
    if(signature===stamp)return;
    stamp=signature;
    for(const j of rows){
      const old=known.get(j.id);known.set(j.id,j.state);
      if(initial||old===j.state||['reserved','running'].includes(j.state))continue;
      if(j.state==='returned'&&!j.background){
        const job=instance.c.job(j.id);
        notify('['+job.target+' #'+j.number+'] '+load('../wish.cjs').render(job));
      }else{
        const compact=tty&&process.stdout.columns<=38;
        notify(compact?'#'+j.number+' '+j.target+' '+(j.state==='returned'?'待阅':labels[j.state]||j.state):
          [j.target,labels[j.state]||j.state,'#'+j.number,j.background?'待阅':j.reason].filter(Boolean).join(' · '));
      }
    }
    if(!ctx.hasUI)return;
    if(tty)ctx.ui.setWidget('summon',()=>({render:width=>widget(instance,width,s),invalidate(){}}));
    else ctx.ui.setWidget('summon',widget(instance,process.stdout.columns||64,s));
    const target=s.focus==='auto'?s.last||'auto':s.focus;
    let f={context:'UNKNOWN',input:'UNKNOWN',output:'UNKNOWN',hit:'UNKNOWN'};
    try{f=usage.footer({project:s.project,session:s.session,target,model:s.model,location:s.location,window:s.window})}catch{}
    if(tty)ctx.ui.setFooter(()=>({render:width=>footer(target,f,width),invalidate(){}}));
    else ctx.ui.setStatus('summon',footer(target,f,100).join(' '));
    if(initial){
      notify((instance.config.demo?'离线演示 · ':'')+'直接输入或 @codex 点名 · /summon 看待阅 · /summon help'+
        (s.recent.length?' · /summon status 查看原单':''));
    }
  }
  function repaint(){
    try{refresh()}catch(e){error(e)}
  }
  let stopQuota;
  function close(){
    stopQuota?.();stopQuota=undefined;
    web?.then(s=>s.close(),()=>{});web=undefined;
    alive=false;watcher?.close();clearInterval(timer);clearTimeout(refreshTimer);
    known.clear();display.clear();stamp=undefined;instance=undefined;
  }
  pi.on('session_start',(_,context)=>{
    close();alive=true;ctx=context;
    try{
      instance=runtime(readConfig());refresh(true);
      stopQuota=load('./autofresh.cjs').start(instance.config);
      instance.recover().then(repaint).catch(error);
      watcher=fs.watch(root,{persistent:false},(_,name)=>{
        if(!name||name.startsWith('room.sqlite')){
          clearTimeout(refreshTimer);refreshTimer=setTimeout(repaint,100);refreshTimer.unref();
        }
      });
      watcher.on('error',()=>watcher.close());
    }catch(e){error(e)}
    // Local recovery for missed filesystem events. Never asks a provider or wakes a model.
    timer=setInterval(repaint,5000);timer.unref();
  });
  pi.on('session_compact',()=>{instance?.c.resetWindow();repaint()});
  pi.on('model_select',()=>{instance?.c.resetWindow();repaint()});
  pi.on('session_shutdown',close);
  const {approve}=load('./preview.cjs');
  const confirm=async message=>{
    if(!tty||!ctx.hasUI||!alive)return false;
    const caller=ctx;
    return approve(message,process.stdout,visibleWidth,async(title,body)=>
      alive&&ctx===caller&&await caller.ui.confirm(title,body)&&alive&&ctx===caller);
  };
  async function run(fn,args,context){
    ctx=context;
    try{
      if(!instance)throw Error('set absolute SUMMON_PI_CONFIG and reload');
      if(fn===command&&args.trim()==='ui'){
        if(!tty||!ctx.hasUI||!alive)throw Error('interactive Pi required');
        const current=instance;
        web??=load('./ui.cjs').listen(instance);
        const server=await web;
        if(!alive||current!==instance){server.close();return}
        notify('浏览器打开 · 60 秒内一次有效 · 勿分享\n'+server.link());
        return;
      }
      const result=await fn(instance,args,confirm);
      if(tty&&(fn===ask||/^(?:(?:work|discuss|ask|submit|ds|final) |revise #)/.test(args))){
        let content=result;
        try{
          const rows=[JSON.parse(result)].flat();
          if(rows.every(j=>j?.id&&!j.manual||j.state==='blocked'))content=rows.map(j=>
            j.target+' · '+(labels[j.state]||j.state)+' · '+(j.number?'#'+j.number:j.reason||j.id)).join('\n');
        }catch{}
        notify(content);
      }else notify(result);
      if(/^counts\s/.test(args))stamp=undefined;
      if(!/^usage(?:\s|$)/.test(args))repaint();
    }catch(e){error(e)}
  }
  pi.registerCommand('summon',{description:'Summon · 点名、后台、接管、用量与记忆',handler:(args,c)=>run(command,args,c)});
  for(const [mode,description] of [['chat','只讨论假设和证据'],['work','按目标交付可验收产物'],['mixed','先验证再按授权交付']])
    pi.registerCommand(mode,{description,handler:(args,c)=>run(command,'lead '+mode+' '+args,c)});
  pi.registerCommand('usage',{description:'本机 Token 汇总',handler:(args,c)=>run(command,'usage '+args,c)});
  pi.on('input',async(event,c)=>{
    if(event.images?.length||event.source==='extension')notify('仅接受用户明确输入的文本','warning');
    else await run(ask,event.text,c);
    return {action:'handled'};
  });
}
