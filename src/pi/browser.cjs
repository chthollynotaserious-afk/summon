'use strict';
// Optional browser-only transport. A native installation does not include this
// module, an HTTP server or web assets. Both interfaces use the same reducer.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {check}=require('../store.cjs');
const {text}=require('./commands.cjs');
const {state,conversations}=require('./ui.cjs');
const {readMode,writeMode}=require('./language.cjs');

async function listen(runtime){
  let launch,until,closed=false;
  const {sessions,cancel,run,close}=conversations(runtime);
  const assets=path.resolve(__dirname,'../../ui');
  const logos=new Map(['codex','claude','gemini','deepseek','kimi'].map(name=>
    ['/logos/'+name+'.svg',fs.readFileSync(path.join(assets,'logos',name+'.svg'))]));
  const html=fs.readFileSync(path.join(assets,'summon.html'),'utf8')
    .replace('<body>','<body class="live">')
    .split('<script>')[0]
    .replace(/<!-- prototype-settings -->[\s\S]*?<!-- \/prototype-settings -->/,'')
    .replace(/<!-- prototype-scenarios -->[\s\S]*?<\/aside>/,'</aside>')
    .replace('data-txt="prototype">设计原型 · 全是模拟数据，不接模型和账本','data-txt="connecting">正在连接 Pi…')
    .replace('data-txt="groupDemo">要谁进群，由 Desk 按需拉。','data-txt="groupHelp">岗位与暂停状态在本项目共享。')
    .replace('data-hint="demoPlaceholder"','data-hint="placeholder"')+
    '<script src="/display.js"></script><script src="/live.js"></script></body></html>';
  const scripts=new Map(['live.js','language.js','theme.js'].map(name=>['/'+name,fs.readFileSync(path.join(assets,name))]));
  scripts.set('/display.js','window.SummonTerms='+JSON.stringify(require('./ui-strings.json'))+';\n'+
    fs.readFileSync(path.join(__dirname,'display.cjs'),'utf8'));
  let origin;
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    const send=v=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(v))};
    try{
      check(!closed&&'http://'+req.headers.host===origin&&(!req.headers.origin||req.headers.origin===origin));
      if(req.method==='GET'&&logos.has(req.url)){
        res.setHeader('Content-Type','image/svg+xml');
        return res.end(logos.get(req.url));
      }
      if(req.method==='GET'&&(req.url==='/'||scripts.has(req.url))){
        res.setHeader('Content-Type',req.url==='/'?'text/html; charset=utf-8':'application/javascript');
        return res.end(req.url==='/'?html:scripts.get(req.url));
      }
      check(req.method==='POST'&&['/api','/language'].includes(req.url)&&req.headers.origin===origin&&req.headers['content-type']==='application/json');
      const chunks=[];let n=0;
      for await(const chunk of req){n+=chunk.length;check(n<80000);chunks.push(chunk)}
      const data=JSON.parse(Buffer.concat(chunks));
      if(req.url==='/api'&&data.action==='login'){
        check(launch&&data.token===launch&&Date.now()<until);
        launch=null;
        const token=randomUUID();
        sessions.set(token,{epoch:0,group:'default',sent:new Set(),until:Date.now()+8*3600000});
        return send({token});
      }
      const session=sessions.get(req.headers.authorization);
      check(session&&session.until>Date.now());
      // Keep preferences independent of the session's approval and group.
      if(req.url==='/language'){
        check(data&&typeof data==='object'&&!Array.isArray(data));
        if(!Object.keys(data).length)return send({mode:readMode('web')});
        check(Object.keys(data).length===1&&['system','zh-CN','en'].includes(data.mode));
        writeMode('web',data.mode);
        return send({mode:data.mode});
      }
      try{
        if(data.action==='sources')return send({sources:runtime.local.sources()});
        if(data.action==='lookup')return send(runtime.local.read(data.provider,data.kind,data.query));
        if(data.action==='state'){
          const board=state(runtime);
          const feed=require('./chat-view.cjs').feed(runtime,board,session);
          return send({...board,feed,group:session.group,pending:session.pending?.id});
        }
        if(data.action==='cancel'){cancel(session);return send({})}
        if(['create','switch'].includes(data.action)){
          const id=data.action==='create'?runtime.c.createGroup(data.name).id:data.group;
          check(runtime.c.board().groups.some(g=>g.id===id),'unknown group');
          cancel(session);session.group=id;return send({group:id});
        }
        return send(await run(session,data));
      }catch(e){return send({error:text(e.message)})}
    }catch{res.writeHead(403);res.end()}
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  origin='http://127.0.0.1:'+server.address().port;
  return {
    link(){
      for(const [k,s] of sessions)if(s.until<=Date.now()){cancel(s);sessions.delete(k)}
      launch=randomUUID();until=Date.now()+60000;
      return origin+'/#'+launch;
    },
    close(){
      closed=true;launch=null;
      close();server.close();server.closeAllConnections();
    }
  };
}
module.exports={listen};
