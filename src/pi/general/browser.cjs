'use strict';
// Drive the browser that is already installed, over a private pipe. A fresh
// profile per call, so no signed-in session, cookie or history is reachable.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),net=require('node:net'),dns=require('node:dns/promises');
const {spawn}=require('node:child_process');
const {check}=require('../../store.cjs');
const {systemEnv}=require('../../summon.cjs');
const S=require('./space.cjs');
const wait=ms=>new Promise(f=>setTimeout(f,ms));
function executable(){
  if(process.platform!=='win32')return;
  return [process.env.SUMMON_BROWSER,...['ProgramFiles(x86)','ProgramFiles'].flatMap(k=>process.env[k]?
    [path.join(process.env[k],'Microsoft/Edge/Application/msedge.exe'),path.join(process.env[k],'Google/Chrome/Application/chrome.exe')]:[])]
    .find(x=>x&&path.isAbsolute(x)&&fs.existsSync(x));
}
const blocked=new net.BlockList();
for(const [ip,n] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.168.0.0',16],['198.18.0.0',15],['224.0.0.0',3]])blocked.addSubnet(ip,n);
for(const [ip,n] of [['::',127],['fc00::',7],['fe80::',10],['ff00::',8],['64:ff9b::',96]])blocked.addSubnet(ip,n,'ipv6');
const known=new Map();
async function publicHost(name){
  const host=name.replace(/^\[|\]$/g,'');
  if(!known.has(host)){
    known.set(host,(async()=>{
      try{
        const rows=net.isIP(host)?[{address:host,family:net.isIP(host)}]:await dns.lookup(host,{all:true});
        return rows.length>0&&rows.every(x=>!blocked.check(x.address,x.family===6?'ipv6':'ipv4'));
      }catch{return false}
    })());
    if(known.size>500)known.delete(known.keys().next().value);
  }
  return known.get(host);
}
async function publicUrl(raw){
  const u=new URL(raw);
  check(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&(!u.port||['80','443'].includes(u.port))&&await publicHost(u.hostname),'只能读取公开网页');
  return u;
}
const types={html:'text/html; charset=utf-8',htm:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',
  json:'application/json; charset=utf-8',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',ico:'image/x-icon',
  woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',txt:'text/plain; charset=utf-8',csv:'text/csv; charset=utf-8',md:'text/plain; charset=utf-8'};
// Serves the workspace to this browser only. A random prefix is not needed:
// the page has no other origin to call and the port closes with the browser.
function serve(ws){
  return new Promise((resolve,reject)=>{
    const server=http.createServer((req,res)=>{
      try{
        check(req.method==='GET'||req.method==='HEAD');
        let rel=decodeURIComponent(new URL(req.url,'http://x').pathname).slice(1);
        if(!rel||rel.endsWith('/'))rel+='index.html';
        const f=S.locate(ws,rel,true);
        res.writeHead(200,{'content-type':types[path.extname(f.abs).slice(1).toLowerCase()]||'application/octet-stream','cache-control':'no-store'});
        res.end(fs.readFileSync(f.abs));
      }catch{res.writeHead(404);res.end()}
    });
    server.on('error',reject);
    server.listen(0,'127.0.0.1',()=>resolve({origin:'http://127.0.0.1:'+server.address().port,close:()=>{server.closeAllConnections?.();server.close()}}));
  });
}
async function session(temp,offline,fn){
  const exe=executable();
  check(exe,'本机没有可用的浏览器');
  const profile=fs.mkdtempSync(path.join(temp,'browser-'));
  const child=spawn(exe,['--headless=new','--remote-debugging-pipe','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check',
    '--disable-extensions','--disable-sync','--disable-background-networking','--disable-component-update','--disable-features=Translate,msSmartScreenProtection',
    '--mute-audio','--hide-scrollbars','--force-device-scale-factor=1','--webrtc-ip-handling-policy=disable_non_proxied_udp',
    ...(offline?['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1']:[]),'about:blank'],
    {env:systemEnv(),windowsHide:true,stdio:['ignore','ignore','ignore','pipe','pipe']});
  const exited=new Promise(f=>{child.once('exit',f);child.once('error',f)});
  const pending=new Map(),listeners=new Set();
  let id=0,text='',closed=false;
  const fail=()=>{closed=true;for(const p of pending.values())p.reject(Error('浏览器已退出'));pending.clear()};
  child.on('exit',fail);child.on('error',fail);child.stdio[3].on('error',fail);child.stdio[4].on('error',fail);
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data',part=>{
    text+=part;
    for(let i;(i=text.indexOf('\0'))>=0;text=text.slice(i+1)){
      let m;try{m=JSON.parse(text.slice(0,i))}catch{continue}
      if(m.id){
        const p=pending.get(m.id);pending.delete(m.id);
        if(p)m.error?p.reject(Error(m.error.message)):p.resolve(m.result);
      }else for(const f of listeners)f(m);
    }
  });
  function call(method,params={},sessionId){
    check(!closed,'浏览器已退出');
    return new Promise((resolve,reject)=>{
      const n=++id,timer=setTimeout(()=>{pending.delete(n);reject(Error('浏览器响应超时 '+method))},30000);
      const end=f=>v=>{clearTimeout(timer);f(v)};
      pending.set(n,{resolve:end(resolve),reject:end(reject)});
      child.stdio[3].write(JSON.stringify({id:n,method,params,...(sessionId?{sessionId}:{})})+'\0');
    });
  }
  try{
    const {targetId}=await call('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
    await call('Browser.setDownloadBehavior',{behavior:'deny'});
    return await fn({call:(m,p)=>call(m,p,sessionId),on:f=>listeners.add(m=>{if(m.sessionId===sessionId)f(m)})});
  }finally{
    if(!closed)await Promise.race([call('Browser.close').catch(()=>{}),wait(3000)]);
    await Promise.race([exited,wait(4000)]);
    if(child.exitCode===null&&child.signalCode===null)child.kill();
    for(let i=0;i<10;i++)try{fs.rmSync(profile,{recursive:true,force:true});break}catch{await wait(300)}
  }
}
const str=(x,n=300)=>typeof x==='string'&&x.length>0&&x.length<=n&&x.isWellFormed();
function actions(list=[]){
  check(Array.isArray(list)&&list.length<=40,'浏览器操作最多 40 步');
  return list.map(a=>{
    check(a&&typeof a==='object'&&Object.keys(a).length===1,'浏览器操作每步只含一项');
    const [[k,v]]=Object.entries(a);
    check(k==='click'||k==='check'?str(v):k==='type'?Array.isArray(v)&&v.length===2&&str(v[0])&&typeof v[1]==='string'&&v[1].length<=1000:
      k==='press'?['Enter','Tab','Escape','Space','ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(v):
      k==='wait'?Number.isSafeInteger(v)&&v>=0&&v<=5000:k==='size'?Array.isArray(v)&&v.length===2&&v.every(Number.isSafeInteger)&&v.every(n=>n>=240)&&v[0]<=2560&&v[1]<=5000:
      k==='shot'?str(v,120)&&/\.png$/i.test(v):false,'浏览器操作无效 '+k);
    return [k,v];
  });
}
// Visits one page. Returns what the browser observed, never an opinion.
async function visit({ws,temp,page,url,size=[1280,800],steps=[],shot,full=false}){
  const plan=actions(steps),server=url?undefined:await serve(ws);
  check(!!url!==!!page,'请指定一个页面');
  let target;
  try{
    target=url?(await publicUrl(url)).href:server.origin+'/'+S.locate(ws,page,true).rel.split('/').map(encodeURIComponent).join('/');
    return await session(temp,!url,async b=>{
      const problems=[],denied=[],shots=[],results=[];
      let loaded=false,status;
      const note=s=>{if(problems.length<20)problems.push(String(s).replace(/\s+/g,' ').slice(0,300))};
      const allowed=async raw=>{
        try{
          const u=new URL(raw);
          if(['data:','blob:','about:'].includes(u.protocol))return true;
          return url?['http:','https:'].includes(u.protocol)&&await publicHost(u.hostname):u.origin===server.origin;
        }catch{return false}
      };
      b.on(m=>{
        const p=m.params;
        if(m.method==='Page.loadEventFired')loaded=true;
        if(m.method==='Runtime.exceptionThrown')note(p.exceptionDetails.exception?.description||p.exceptionDetails.text);
        if(m.method==='Runtime.consoleAPICalled'&&p.type==='error')note(p.args.map(x=>x.value??x.description??'').join(' '));
        if(m.method==='Network.responseReceived'){
          if(p.type==='Document'&&status===undefined)status=p.response.status;
          if(!url&&p.response.status>=400&&!/favicon\.ico$/.test(p.response.url))note('资源缺失 '+new URL(p.response.url).pathname);
        }
        if(m.method==='Page.javascriptDialogOpening')b.call('Page.handleJavaScriptDialog',{accept:false}).catch(()=>{});
        if(m.method==='Fetch.requestPaused')void allowed(p.request.url).then(ok=>{
          if(!ok&&denied.length<20)denied.push(p.request.url.slice(0,160));
          return ok?b.call('Fetch.continueRequest',{requestId:p.requestId}):b.call('Fetch.failRequest',{requestId:p.requestId,errorReason:'AccessDenied'});
        }).catch(()=>{});
      });
      const resize=([width,height])=>b.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
      const evaluate=async(fn,...args)=>{
        const r=await b.call('Runtime.evaluate',{expression:'('+fn+')('+args.map(x=>JSON.stringify(x)).join(',')+')',returnByValue:true,awaitPromise:true});
        check(!r.exceptionDetails,'页面内检查失败 '+(r.exceptionDetails?.exception?.description||'').slice(0,160));
        return r.result.value;
      };
      async function capture(name,whole){
        const params={format:'png',captureBeyondViewport:whole};
        if(whole){
          const {cssContentSize:c}=await b.call('Page.getLayoutMetrics');
          params.clip={x:0,y:0,width:Math.min(2560,Math.ceil(c.width)),height:Math.min(6000,Math.ceil(c.height)),scale:1};
        }
        const {data}=await b.call('Page.captureScreenshot',params);
        shots.push(S.write(ws,name,Buffer.from(data,'base64')));
      }
      const find=selector=>evaluate(`s=>{const e=document.querySelector(s);if(!e)return {found:false};
        e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});const r=e.getBoundingClientRect(),c=getComputedStyle(e),x=r.x+r.width/2,y=r.y+r.height/2,t=document.elementFromPoint(x,y);
        return {found:true,count:document.querySelectorAll(s).length,visible:r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.display!=='none'&&+c.opacity>0,covered:!(t&&(e===t||e.contains(t))),
          x,y,width:Math.round(r.width),height:Math.round(r.height),color:c.color,background:c.backgroundColor,font:c.fontSize,text:(e.innerText??e.value??'').trim().slice(0,400),
          ...('value' in e?{value:String(e.value).slice(0,200)}:{}),...('checked' in e?{checked:e.checked}:{}),...('disabled' in e?{disabled:e.disabled}:{})}}`,selector);
      for(const domain of ['Page','Runtime','Network'])await b.call(domain+'.enable');
      await b.call('Fetch.enable',{patterns:[{urlPattern:'*'}]});
      await resize(size);
      const nav=await b.call('Page.navigate',{url:target});
      check(!nav.errorText,'页面未能打开 '+nav.errorText);
      for(let i=0;i<150&&!loaded;i++)await wait(100);
      if(!loaded)note('页面 15 秒内未完成加载');
      await wait(url?1500:300);
      for(const [k,v] of plan){
        const row={[k]:v};
        try{
          if(k==='wait')await wait(v);
          if(k==='size'){await resize(v);await wait(200)}
          if(k==='shot')await capture(v,false);
          if(k==='check')row.result=await find(v);
          if(k==='click'||k==='type'){
            const at=await find(k==='click'?v:v[0]);
            check(at.found&&at.visible,'元素不存在或不可见');
            check(!at.covered,'元素被遮挡');
            for(const type of ['mousePressed','mouseReleased'])await b.call('Input.dispatchMouseEvent',{type,x:at.x,y:at.y,button:'left',clickCount:1});
            if(k==='type'){
              await evaluate('()=>{const e=document.activeElement;if(e&&"select" in e)e.select()}');
              await b.call('Input.insertText',{text:v[1]});
            }
            await wait(200);row.result='ok';
          }
          if(k==='press'){
            const key=v==='Space'?' ':v,code={Enter:13,Tab:9,Escape:27,Space:32,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40,Home:36,End:35,PageUp:33,PageDown:34}[v];
            await b.call('Input.dispatchKeyEvent',{type:'keyDown',key,code:v,windowsVirtualKeyCode:code,...(v==='Enter'?{text:'\r'}:v==='Space'?{text:' '}:{})});
            await b.call('Input.dispatchKeyEvent',{type:'keyUp',key,code:v,windowsVirtualKeyCode:code});
            await wait(150);row.result='ok';
          }
        }catch(e){row.failed=String(e.message).slice(0,200)}
        results.push(row);
        if(row.failed)break;
      }
      const seen=await evaluate(`()=>({title:document.title,url:location.href,text:(document.body?.innerText||'').slice(0,300000),
        width:innerWidth,content:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,
        broken:[...document.images].filter(i=>i.complete&&!i.naturalWidth).length})`);
      if(shot)await capture(shot,full);
      return {title:seen.title,url:url?seen.url:page,status,text:seen.text,viewport:seen.width,contentWidth:seen.content,contentHeight:seen.height,overflow:seen.content>seen.width+1,
        brokenImages:seen.broken,problems,denied,actions:results,shots,ok:!results.some(x=>x.failed)&&(status===undefined||status<400)};
    });
  }finally{server?.close()}
}
// Plain download for non-HTML resources. Redirects stay on the named site.
async function download(raw,limit=16*1024*1024){
  let u=await publicUrl(raw);
  const site=u.hostname.replace(/^www\./,'');
  for(let i=0;i<5;i++){
    const res=await fetch(u,{redirect:'manual',signal:AbortSignal.timeout(30000),headers:{'user-agent':'Mozilla/5.0 (compatible; document reader)',accept:'text/html,*/*'}});
    if(res.status>=300&&res.status<400&&res.headers.get('location')){
      await res.body?.cancel();
      u=await publicUrl(new URL(res.headers.get('location'),u).href);
      check(u.hostname.replace(/^www\./,'')===site,'网页跳转到了其他网站，未继续读取 '+u.hostname);
      continue;
    }
    check(res.ok,'网页返回 '+res.status);
    const parts=[];let size=0;
    for await(const part of res.body){size+=part.length;check(size<=limit,'网页内容过大');parts.push(part)}
    return {url:u.href,type:(res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase(),body:Buffer.concat(parts)};
  }
  throw Error('网页跳转次数过多');
}
module.exports={executable,visit,download,actions,publicUrl};
