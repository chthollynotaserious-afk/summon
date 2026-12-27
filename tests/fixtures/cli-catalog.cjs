'use strict';
// A separate local operator. Communicates only over the test's private pipes.
// The host starts with an approved empty inventory and never imports this file.
const {fixture}=require('./pi-clients.cjs');
const f=fixture(true);
const send=x=>console.log(JSON.stringify(x));
async function main(){
  const {a,b,other,env}=f;
  send({env,root:f.root,a:a.id,b:b.id,other:other.id});
  for await(const action of require('node:readline').createInterface({input:process.stdin})){
    if(action==='quit')break;
    if(action==='counts')send([a,b,other].map(x=>f.calls(x).length));
    else if(['add','empty','rotate'].includes(action)){
      f.approve(action==='add'?[a,b,other]:action==='rotate'?[b,other]:[]);
      send(true);
    }else throw Error('unknown fixture action');
  }
}
main().finally(f.cleanup);
