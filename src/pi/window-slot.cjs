'use strict';
// One Summon window per person, whichever project it shows. Every project
// keeps its own core and ledger; only the core that owns this slot has a
// window. The channel carries two fixed words and a window position.
const net=require('node:net'),path=require('node:path');
const {hash}=require('../store.cjs');
function slot(home){
  const win=process.platform==='win32',dir=path.resolve(home),name='summon-window-'+hash(win?dir.toLowerCase():dir).slice(0,32);
  const address=win?'\\\\.\\pipe\\'+name:process.platform==='linux'?'\0'+name:path.join(require('node:os').tmpdir(),name+'.sock');
  let server=null;
  // Resolves to null when nobody owns the window.
  function ask(word){
    return new Promise(resolve=>{
      const socket=net.connect(address);let text='';
      const end=v=>{socket.destroy();resolve(v)};
      socket.setTimeout(9000,()=>end(undefined));
      socket.on('connect',()=>socket.write(word+'\n'));
      socket.on('data',b=>{text+=b;if(text.length>4096)end(undefined)});
      socket.on('error',e=>end(['ENOENT','ECONNREFUSED'].includes(e.code)?null:undefined));
      socket.on('end',()=>{try{end(JSON.parse(text))}catch{end(undefined)}});
    });
  }
  function release(){const old=server;server=null;old?.close()}
  function listen(owner){
    return new Promise(resolve=>{
      const mine=net.createServer(socket=>{
        socket.on('error',()=>socket.destroy());socket.setTimeout(9000,()=>socket.destroy());
        let text='';
        socket.on('data',async b=>{
          text+=b;if(text.length>16)return socket.destroy();
          if(!text.includes('\n'))return;
          const word=text.trim();text='';let reply={ok:false};
          if(server!==mine)return socket.destroy();
          try{
            if(word==='show'){owner.show();reply={ok:true}}
            // The old window is gone before the next one may appear.
            if(word==='yield'){const place=await owner.yield();release();reply={ok:true,place}}
          }catch{}
          if(!socket.destroyed)socket.end(JSON.stringify(reply));
        });
      });
      mine.maxConnections=8;
      mine.once('error',()=>resolve(false));
      mine.listen(address,()=>{server=mine;resolve(true)});
    });
  }
  async function take(owner){
    let place;
    for(let n=0;n<20;n++){
      if(await listen(owner))return {place};
      const old=await ask('yield');
      if(old?.place)place=old.place;
      if(!old)await new Promise(f=>setTimeout(f,100));
    }
    throw Error('原来的 Summon 窗口没有让出');
  }
  return {ask,take,release,owns:()=>!!server};
}
module.exports={slot};
