'use strict';
// One call, one seat. Lets an order carry its own workspace text and chosen
// pictures. Issued in this process only, so no JSON or model text can forge it.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {hash,check}=require('../../store.cjs');
const issued=new WeakSet();
const magic={'image/png':'89504e470d0a1a0a','image/jpeg':'ffd8ff'};
// Describes the transport which media.cjs already has for each client.
function sees(r){
  return !!(r?.authorized&&r.online&&r.location==='local'&&!r.cli&&!r.remote&&!r.meter&&r.noExtraCost&&r.billing==='subscription'&&
    (r.pinnedReview&&(r.target==='codex'||r.target==='claude'&&r.creditsOff)||r.localLead&&r.target==='agy'&&r.readOnlyVerified));
}
function issue(ws,paths,seat,route){
  const S=require('./space.cjs');
  check(!paths.length||sees(route),seat+' 没有已接入的图片通道');
  check(paths.length<=6&&new Set(paths).size===paths.length,'单次最多 6 张图片');
  const images=paths.map((p,i)=>{
    const f=S.locate(ws,p,true),b=fs.readFileSync(f.abs);
    const mime=Object.keys(magic).find(k=>b.subarray(0,8).toString('hex').startsWith(magic[k]));
    check(mime&&b.length<=3.5*1024*1024,'只支持 3.5 MB 以内的 PNG 或 JPEG '+p);
    return {name:'asset'+(i+1)+(mime==='image/png'?'.png':'.jpg'),path:f.rel,file:f.abs,sha:hash(b),bytes:b.length,mime};
  });
  const grant={id:randomUUID(),seat,binding:require('../control.cjs').routeKey(route),images,until:Date.now()+600000};
  issued.add(grant);return grant;
}
function verify(g,route,seat){
  check(issued.has(g)&&Date.now()<g.until&&g.seat===seat&&g.binding===require('../control.cjs').routeKey(route)&&
    (!g.images.length||sees(route)),'本单材料授权已变化');
}
// Called by the worker, after the ledger bound this exact list to its ticket.
function share(g){
  if(!g?.images.length)return;
  return {revision:g.id,ops:[],files:g.images.map(x=>{
    const s=fs.lstatSync(x.file);
    check(s.isFile()&&s.nlink===1&&s.size===x.bytes&&path.isAbsolute(x.file),'图片已变化');
    const b=fs.readFileSync(x.file);
    check(hash(b)===x.sha,'图片已变化');
    return {name:x.name,kind:'image',mime:x.mime,sha256:x.sha,data:b.toString('base64')};
  })};
}
module.exports={sees,issue,verify,share};
