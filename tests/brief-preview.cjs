'use strict';
// Installation fixture only. No production project or provider access.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dest=path.resolve(__dirname,'../../ux-build/absorb-03'),out=path.join(dest,'evidence');
const b=require(path.join(dest,'Summon/src/pi/brief.cjs'));
function sample(file,p){
  const html=b.render(p);
  assert(!html.includes('<script'));
  fs.writeFileSync(path.join(out,file+'.html'),html);
}
const day=+new Date(2026,11,28);
function job(number,task,position,start,end,state='returned',extra={}){
  return {number,task,position,step:'main',state,started:day+start*3600000,finished:end===null?undefined:day+end*3600000,...extra};
}
const project='隔离演示 · 资料核对';
const jobs=[job(11,'one','归纳',-3,-2,'failed'),job(12,'one','归纳',0,1,'returned',{accepted:true}),
 job(13,'two','核对',2,3),job(14,'three','资料',4,null,'running'),
 job(15,'four','索引',5,5.5,'unknown'),job(16,'five','核对',9,10,'returned',{accepted:true}),
 job(17,'six','资料',10,10.5,'failed',{reason:'tool_request_unexecuted'}),job(18,'seven','评审',11,12,'returned',{verification:'failed'})];
for(const [kind,file,hour] of [['早报','morning',8],['晚报','evening',20]]){
  const p=b.build({kind,project,now:day+hour*3600000,jobs});
  assert.equal(p.metrics[0][1],file==='morning'?4:7);
  sample(file,p);
}
const members=[['Lead',19,0],['Review.b',17,2],['Work',1,0],['Review',0,0]];
const declared=b.declarations({members:members.map(([slot,declared,restricted])=>({slot,declared,restricted})),number:69,project,at:'2026-12-28 14:28'});
assert.deepEqual(declared.metrics.map(x=>x[1]),[4,1,0]);
assert.match(declared.rows[1].tools,/15 项常规声明，另 2 项受限/);
sample('task',declared);
fs.writeFileSync(path.join(out,'expanded.html'),b.render(declared).replace('<details>','<details open>'));
sample('empty',b.build({kind:'晚报',project,now:day,jobs:[]}));
console.log('PASS installed renderer · three scenarios and empty data');

