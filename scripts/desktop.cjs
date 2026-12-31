#!/usr/bin/env node
'use strict';
// Optional standalone host. No listener, dependencies or lifecycle changes to
// Pi, MCP or headless Summon. The activation socket can only reveal a window.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),os=require('node:os');
const {spawn}=require('node:child_process');
const base=path.resolve(__dirname,'..'),win=process.platform==='win32';
const args=process.argv.slice(2),demo=args.includes('--demo');
const recovering=args[0]==='--recover';
const start=args[0]==='--serve'||recovering?args.slice(1):args;
const preview=fs.existsSync(path.join(base,'PREVIEW-VERSION'));
if(preview){
  for(const k of Object.keys(process.env))if(/^SUMMON_/i.test(k))delete process.env[k];
  process.env.SUMMON_DESKTOP_OFFLINE='1';
  if(!start.length)throw Error('请从测试版入口启动。');
}
function previewProject(){
  const folder=path.join(os.homedir(),'.summon-preview-desk');
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  return require('../src/pi/desktop-project.cjs').locate(folder);
}
const managed=preview&&start.length===1&&start[0]==='--preview'?previewProject():start.length===2&&start[0]==='--workspace'?require('../src/pi/desktop-project.cjs').locate(start[1]):null;
if(managed){
  for(const name of Object.keys(process.env))if(name.startsWith('SUMMON_')&&!['SUMMON_DESKTOP_BIN','SUMMON_DESKTOP_OFFLINE'].includes(name))delete process.env[name];
  process.env.SUMMON_ROOM_HOME=managed.ledger;
}
const local=start.length===2&&start[0]==='--project'&&path.isAbsolute(start[1]);
if(local){
  // A directory argument opens only a local reader. It never opts the user
  // into an inherited project, provider, CLI catalog or command execution.
  for(const name of Object.keys(process.env))if(name.startsWith('SUMMON_')&&!['SUMMON_DESKTOP_BIN','SUMMON_DESKTOP_OFFLINE'].includes(name))delete process.env[name];
  const id=require('node:crypto').createHash('sha256').update(win?start[1].toLowerCase():start[1]).digest('hex');
  process.env.SUMMON_ROOM_HOME=path.join(os.homedir(),'.summon','desktop-projects',id);
}
if(demo){
  for(const name of Object.keys(process.env))if(name.startsWith('SUMMON_')&&!['SUMMON_DESKTOP_BIN','SUMMON_DESKTOP_OFFLINE'].includes(name))delete process.env[name];
  process.env.SUMMON_ROOM_HOME=path.join(os.homedir(),'.summon',preview?'preview-demo':'desktop-demo');
  process.env.SUMMON_PI_CONFIG=path.join(base,'config','pi.demo.example.json');
}
const {check}=require('../src/store.cjs');
const {readConfig}=require('../src/pi/config.cjs');
function program(){
  const exe=win?'summon-desktop.exe':'summon-desktop';
  const files=[path.join(base,win?'Summon.exe':'Summon'),path.join(base,'desktop',exe),path.join(process.env.CARGO_TARGET_DIR||path.join(base,'desktop','target'),'release',exe)];
  const file=process.env.SUMMON_DESKTOP_BIN||files.find(f=>fs.existsSync(f));
  check(file&&path.isAbsolute(file)&&fs.statSync(file).isFile(),'请先构建 desktop/Cargo.toml 或使用试用包');
  return file;
}
function guiEnvironment(){
  const env=require('../src/summon.cjs').systemEnv();
  for(const k of ['LC_MESSAGES','LANGUAGE','DISPLAY','WAYLAND_DISPLAY','XAUTHORITY','XMODIFIERS','XDG_CURRENT_DESKTOP','XDG_RUNTIME_DIR',
    'XDG_DATA_DIRS','XDG_DATA_HOME','DBUS_SESSION_BUS_ADDRESS','SLINT_SCALE_FACTOR','WINIT_X11_SCALE_FACTOR']){
    if(process.env[k])env[k]=process.env[k];
  }
  if(process.env.SLINT_DEFAULT_FONT&&path.isAbsolute(process.env.SLINT_DEFAULT_FONT))env.SLINT_DEFAULT_FONT=process.env.SLINT_DEFAULT_FONT;
  return env;
}
function activate(addr,reply,retries=10){
  const socket=net.connect(addr);
  let text='',connected=false;
  socket.setTimeout(25000,()=>socket.destroy());
  socket.on('connect',()=>{connected=true});
  socket.on('data',b=>{text+=b;if(text.length>32)socket.destroy()});
  socket.on('error',()=>socket.destroy());
  socket.on('close',()=>{
    // Simultaneous starts can reach the lock just before listen().
    if(!connected&&retries)return setTimeout(()=>activate(addr,reply,retries-1),100);
    reply(['opened','restored'].includes(text.trim())?'restored':'无法唤起原窗口');
  });
}
function projectWindow(folder){
  // Fixed launcher and literal arguments only. The target process rechecks
  // the folder and resets the entire inherited Summon environment.
  return new Promise((resolve,reject)=>{
    // A deployment may supply its own launcher; it receives only the folder.
    const launcher=process.env.SUMMON_WORKSPACE_LAUNCHER;
    const child=spawn(process.execPath,launcher?[launcher,folder,require('../src/pi/workspace.cjs').ident(folder).id]:[__filename,'--workspace',folder],{cwd:base,
      env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''},windowsHide:true,shell:false,stdio:'ignore'});
    const failed=()=>reject(Error('未打开项目，请检查路径、权限及现有窗口。'));
    child.once('error',failed);
    child.once('close',code=>code===0?resolve():failed());
  });
}
function service(config,reply,recovery){
  const {attach,instance}=require('../src/pi/desktop.cjs');
  const {runtime}=require('../src/pi/runtime.cjs');
  const file=program(),{address:addr,release}=instance(config);
  if(!release)return recovery?reply('owned'):activate(addr,reply);
  let r,gui,updates,session,shutting=false,attached=false,opening=false;
  const seat=require('../src/pi/window-slot.cjs').slot(require('../src/pi/workspace.cjs').recentsHome());
  // Another project takes the window. This core keeps its tasks running and
  // leaves only when it has nothing left to do.
  async function yieldWindow(){
    const old=gui;if(!old)return;
    const gone=new Promise(f=>old.child.once('close',f));
    old.write({kind:'yield'});
    const slow=setTimeout(()=>old.child.kill(),4000);
    await gone;clearTimeout(slow);
    setTimeout(()=>{if(!gui&&!opening&&!shutting&&session?.idle())shutdown()},200).unref();
    return old.place;
  }
  const waiting=new Set();
  function done(status){
    for(const fn of waiting)fn(status);
    waiting.clear();
  }
  function shutdown(){
    if(shutting)return;
    shutting=true;
    done('closed');
    r?.nightGuard?.close();
    session?.close();
    // The place is free only once this window is really gone.
    if(gui&&gui.child.exitCode===null){
      const {child}=gui,slow=setTimeout(()=>child.kill(),4000);
      child.once('close',()=>{clearTimeout(slow);seat.release()});
      child.stdin.end(JSON.stringify({kind:'quit'})+'\n');
    }else seat.release();
    server.close();
  }
  function open(ready){
    if(shutting)return ready('closed');
    if(gui?.ready&&!gui.disconnected&&gui.child.exitCode===null&&!gui.child.stdin.destroyed){
      gui.write({kind:'show'});
      return ready('restored');
    }
    waiting.add(ready);
    if(gui||opening)return;
    opening=true;
    seat.take({show:()=>gui?.write({kind:'show'}),yield:yieldWindow}).then(({place})=>{opening=false;if(shutting)seat.release();else openWindow(place)},
      ()=>{opening=false;done('原来的窗口没有让出，请稍后再试');if(!attached)shutdown()});
  }
  function openWindow(place){
    const child=spawn(file,['--attached',...(place||[]).map(String)],{cwd:path.dirname(file),env:guiEnvironment(),shell:false,
      windowsHide:false,stdio:['pipe','pipe','ignore']});
    const write=event=>{
      if(!child.stdin.destroyed&&!child.stdin.writableEnded)child.stdin.write(JSON.stringify(event)+'\n');
    };
    if(session)session.connect(write);
    else session=attach(r,write,shutdown,updates,projectWindow);
    const connection=gui={child,write,session,ready:false};
    const timeout=setTimeout(()=>{if(!connection.ready)child.kill()},20000);
    function disconnect(){
      if(connection.disconnected)return;
      connection.disconnected=true;
      if(!shutting)session.detach();
    }
    function detach(){
      clearTimeout(timeout);
      disconnect();
      if(gui!==connection)return;
      gui=null;seat.release();
      if(!connection.ready){
        done('GUI 启动失败，请检查桌面会话、字体和运行库');
        if(!attached)shutdown();
      }else if(waiting.size&&!shutting)open(()=>{});
    }
    child.once('error',detach);
    child.once('close',detach);
    child.stdin.once('error',disconnect);
    child.stdout.once('end',disconnect);
    child.stdout.setEncoding('utf8');
    let buffer='';
    child.stdout.on('data',chunk=>{
      buffer+=chunk;
      if(buffer.length>256*1024)return child.kill();
      let i;
      while((i=buffer.indexOf('\n'))!==-1){
        const line=buffer.slice(0,i);
        buffer=buffer.slice(i+1);
        try{
          const request=JSON.parse(line);
          if(!connection.ready){
            check(request.action==='ready');
            session.refresh(true);
            session.intro();
            connection.ready=true;
            attached=true;
            clearTimeout(timeout);
            done('opened');
          }else if(request.action==='stash'){
            const p=request.place;
            if(Array.isArray(p)&&p.length===5&&p.every(Number.isSafeInteger))connection.place=p;
            session.stash(request);
          }else session.receive(request);
        }catch{child.kill();return}
      }
    });
  }
  const server=net.createServer(socket=>{
    // No commands, secrets, job state or application data on this channel.
    socket.on('error',()=>socket.destroy());
    socket.setTimeout(25000,()=>socket.destroy());
    open(msg=>{if(!socket.destroyed)socket.end(msg+'\n')});
  });
  server.maxConnections=16;
  server.once('close',()=>{updates?.close();release()});
  server.on('error',()=>reply('无法建立本地激活通道'));
  server.listen(addr,()=>{
    try{
      updates=require('../src/pi/desktop-update.cjs').manager({
        root:base,args:args.slice(1),offline:recovering||process.env.SUMMON_DESKTOP_OFFLINE==='1'
      });
      if(managed)require('../src/pi/desktop-project.cjs').initialize(config,managed);
      r=runtime(config);
      if(!config.demo&&!preview)r.refreshQuota=pool=>require('../src/pi/autofresh.cjs').refresh(config.project,[pool]);
      if(!config.demo&&!preview)require('../src/pi/autofresh.cjs').start(config);
      if(!config.libraryOnly)r.nightGuard=require('../src/pi/night-guard.cjs').supervisor(config,start,()=>{
        if(!shutting&&session)try{session.refresh()}catch{}
      },body=>{if(gui)gui.write({kind:'note',fields:[],title:'值守守护',body,panel:false})},recovery?.depth||0);
      if(demo&&!r.c.positions().length){
        r.c.positions('lead','demo-codex');
        r.c.positions('review','demo-claude');
      }
      if(recovery){
        require('../src/pi/night-guard.cjs').validate(recovery,config);
        session=attach(r,()=>{},shutdown,updates,projectWindow);
        session.refresh(true);
        attached=true;
        reply('recovered');
        const idleCheck=setInterval(()=>{
          if(gui||opening||shutting)return clearInterval(idleCheck);
          try{if(session.idle()){clearInterval(idleCheck);shutdown()}}catch{}
        },3000);
        idleCheck.unref();
      }else open(reply);
    }catch{reply('核心初始化失败，请检查项目和账本');shutdown()}
  });
}
async function main(){
  if(recovering&&start[0]==='--batch'){
    check(process.send&&start.length===2&&/^[a-f0-9-]{36}$/.test(start[1]),'无效群聊批次');
    const recovery=await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('值守恢复交接过期')),10000);
      process.once('message',message=>{clearTimeout(timeout);resolve(message)});
    });
    const config=readConfig();
    if(process.env.SUMMON_PROJECT_ROOT)config.projectRoot=process.env.SUMMON_PROJECT_ROOT;
    require('../src/pi/night-guard.cjs').validate(recovery,config,start[1]);
    const r=require('../src/pi/runtime.cjs').runtime(config);
    require('../src/pi/watch-host.cjs').serve(r,start[1],msg=>{
      if(process.connected)process.send(msg,()=>process.disconnect());
    },recovery.depth);
    return;
  }
  if(args[0]==='--health'&&args.length===2){
    const {installedAt}=require('../src/pi/desktop-update.cjs');
    check((preview?fs.readFileSync(path.join(base,'PREVIEW-VERSION'),'utf8').trim():installedAt(base).version)===args[1]);
    require('../src/pi/desktop.cjs');
    require('../src/pi/runtime.cjs');
    const probe=require('node:child_process').spawnSync(program(),['--health',args[1]],
      {cwd:base,windowsHide:true,stdio:'ignore',env:guiEnvironment(),timeout:20000,shell:false});
    check(!probe.error&&probe.status===0,'桌面组件启动检查失败');
    return;
  }
  check(local||managed||start.length===0||start.length===1&&demo,'node scripts/desktop.cjs [--demo | --project <absolute directory> | --workspace <absolute directory>]');
  check(!args.includes('--serve')&&!recovering||process.send,'请通过启动器打开桌面');
  // A plain double-click returns to the window that is already open.
  if(process.env.SUMMON_WINDOW_ANY==='1'&&!args.includes('--serve')&&!recovering){
    delete process.env.SUMMON_WINDOW_ANY;
    if((await require('../src/pi/window-slot.cjs').slot(require('../src/pi/workspace.cjs').recentsHome()).ask('show'))?.ok)return console.log('已唤起原窗口。');
  }
  if(managed)require('../src/pi/desktop-project.cjs').prepare(managed);
  const config=preview&&demo?require('../src/pi/config.cjs').configure({project:'offline-demo',demo:true},{}):managed?require('../src/pi/config.cjs').configure({project:managed.project,routes:[]},{}):local?require('../src/pi/config.cjs').configure({
    project:'local-'+path.basename(process.env.SUMMON_ROOM_HOME).slice(0,14),routes:[]
  },{}):readConfig();
  if(local)config.libraryOnly=true;
  if(managed)config.projectRoot=managed.root;
  if(local||!demo&&process.env.SUMMON_PROJECT_ROOT){
    config.projectRoot=local?start[1]:process.env.SUMMON_PROJECT_ROOT;
    require('../src/pi/native-memory.cjs').directory(config.projectRoot);
  }
  program();
  if(args.includes('--serve')||recovering){
    const recovery=recovering?await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('值守恢复交接过期')),10000);
      process.once('message',message=>{clearTimeout(timeout);resolve(message)});
    }):undefined;
    if(recovering)require('../src/pi/night-guard.cjs').validate(recovery,config);
    service(config,msg=>{if(process.connected)process.send(msg,()=>process.disconnect())},recovery);
    return;
  }
  const child=spawn(process.execPath,[__filename,'--serve',...args],{
    detached:true,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
  const result=await new Promise((resolve,reject)=>{
    child.once('message',resolve);
    child.once('error',reject);
    child.once('exit',()=>reject(Error('桌面核心启动失败')));
  });
  child.unref();
  check(['opened','restored'].includes(result),result);
  console.log(result==='opened'?'Summon 桌面已打开。':'已唤起原桌面核心，沿用原配置。');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
