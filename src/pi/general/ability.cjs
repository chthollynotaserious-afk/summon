'use strict';
// The one list of what each seat and the host can really do. Everything is
// derived from the bound route and the installed programs, never from a brand.
const {hash,tx}=require('../../store.cjs');
const key=(stamp,what)=>'desk:ability:'+hash(stamp+'\0'+what);
const proof=(stamp,what)=>tx(get=>get(key(stamp,what)),true)||{};
function note(stamp,what,ok,number){
  tx((get,put)=>{
    const old=get(key(stamp,what))||{ok:0,failed:0};
    put(key(stamp,what),{...old,[ok?'ok':'failed']:old[ok?'ok':'failed']+1,last:{ok,number,at:Date.now()}});
  });
}
function seat(route,stamp){
  const N=require('../workspace-native.cjs'),G=require('./grant.cjs');
  const files=!N.capability(route,'execute'),images=G.sees(route);
  const state=(open,what)=>{
    if(!open)return false;
    const p=proof(stamp,what);
    return p.ok?'已实测 '+p.ok+' 次'+(p.failed?'，失败 '+p.failed+' 次':''):p.failed?'已接入，失败 '+p.failed+' 次，未成功过':'已接入，未实测';
  };
  return {text:true,files:state(files,'files'),images:state(images,'images')};
}
function host(){
  const run=Object.keys(require('./run.cjs').available());
  return {run,browser:!!require('./browser.cjs').executable()};
}
module.exports={seat,host,note,proof};
