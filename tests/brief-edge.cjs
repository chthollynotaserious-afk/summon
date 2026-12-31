'use strict';
// Isolated application test. The browser has a disposable profile, no extension
// or network requirement and no remote debug port. Click the real form on loopback.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const assert=require('node:assert/strict');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'brief-edge-'));
const b=require('../../ux-build/absorb-03/Summon/src/pi/brief.cjs');
const edge=path.join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe');
async function run(){
  const p=b.build({kind:'任务简报',project:'synthetic',number:7,jobs:[{number:7,task:'a',state:'unknown',started:Date.now()}]});
  const clicks=[];
  const view=await b.viewer(b.render(p),n=>clicks.push(n));
  const browser=cp.spawn(edge,['--headless=new','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--disable-extensions','--disable-gpu','--user-data-dir='+path.join(home,'profile'),'--remote-debugging-pipe','about:blank'],
    {windowsHide:true,stdio:['ignore','ignore','ignore','pipe','pipe']});
  const pending=new Map();
  let id=0,buffer='';
  browser.stdio[4].setEncoding('utf8').on('data',s=>{
    buffer+=s;
    while(buffer.includes('\0')){
      const cut=buffer.indexOf('\0'),m=JSON.parse(buffer.slice(0,cut));buffer=buffer.slice(cut+1);
      pending.get(m.id)?.(m);pending.delete(m.id);
    }
  });
  const call=(method,params={},sessionId)=>new Promise((ok,bad)=>{
    pending.set(++id,m=>m.error?bad(Error(method)):ok(m.result));
    browser.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
  });
  const timer=setTimeout(()=>{browser.kill();process.exitCode=2},20000);
  try{
    const {targetId}=await call('Target.createTarget',{url:view.url});
    const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
    for(let i=0;i<50;i++){
      await new Promise(f=>setTimeout(f,100));
      const {result}=await call('Runtime.evaluate',{expression:'!!document.querySelector("form button")'},sessionId);
      if(result.value)break;
    }
    await call('Runtime.evaluate',{expression:'document.querySelector("form button").click()'},sessionId);
    for(let i=0;i<50&&!clicks.length;i++)await new Promise(f=>setTimeout(f,80));
    assert.deepEqual(clicks,[7]);console.log('PASS Edge form activated a single verified receipt');
  }finally{
    view.close();await call('Browser.close').catch(()=>{});clearTimeout(timer);
  }
}
run().catch(e=>{console.error('FAIL Edge',e.name);process.exitCode=1});
