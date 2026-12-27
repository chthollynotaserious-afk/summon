'use strict';
// A separate local operator. Communicates only over the test's private pipes.
// The host starts with an approved empty inventory and never imports this file.
const {fixture}=require('./pi-clients.cjs');
const fs=require('node:fs');
const f=fixture(true);
// Wine inherits Unix pipes that cannot be opened as libuv overlapped
// sockets. This fixture has one short, synchronous request at a time.
const send=x=>fs.writeSync(1,JSON.stringify(x)+'\n');
function* actions(){
  const buf=Buffer.alloc(1);
  let line='';
  while(fs.readSync(0,buf,0,1)){
    if(buf[0]===10){yield line.trim();line=''}
    else line+=buf.toString('ascii');
  }
}
async function main(){
  const {a,b,other,env}=f;
  send({env,root:f.root,a:a.id,b:b.id,other:other.id});
  for(const action of actions()){
    if(action==='quit')break;
    if(action==='counts')send([a,b,other].map(x=>f.calls(x).length));
    else if(['add','empty','rotate'].includes(action)){
      f.approve(action==='add'?[a,b,other]:action==='rotate'?[b,other]:[]);
      send(true);
    }else throw Error('unknown fixture action');
  }
}
main().finally(f.cleanup);
