'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const home=process.env.SUMMON_WORKSPACE_HOME=require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'recents-'));process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'group04-'));
const {setup,desktop}=require('./fixtures/pi-rework.cjs'),G=require('../src/pi/group.cjs');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
function fixture(project,respond=x=>x){
 const r=setup(project),seen=[];
 r.submit=async q=>{
   const j=r.c.reserve({...q,viaPi:true});
   assert.ok(r.c.claim(j.id)&&r.c.permit(j.id));
   const data=JSON.parse(q.prompt.slice(q.prompt.lastIndexOf('{"goal":')));
   const phase=q.teamLease.phase;
   seen.push({phase,seat:j.position,data});
   const d=phase==='exception'?{note:'repair',item:'left',after:[]}:phase==='plan'?{summary:'接口交付',items:[{id:'api',ask:'实现接口',after:[]}]}:
     phase==='work'?{edits:[{path:'a.js',old:'abc',new:'xyz'}]}:
     {digest:data.digest,pass:true,note:phase==='review'?'独立复核':'逐项确认，未运行',coverage:data.items.map(x=>x.id)};
   return r.c.receive(j.id,{state:'returned',output:JSON.stringify(respond(d,phase,data)),source:'offline'});
 };
 const all=()=>G.list(JSON.stringify([project,false]));
 return {r,all,seen};
}
async function until(w,pred,all){
 for(let n=0;n<400;n++){w.win.refresh(true);if(pred())return;await new Promise(f=>setTimeout(f,12))}
 const g=all()[0];assert.fail([g?.phase,g?.reason,g?.spent,w.last('note')?.title].join(' '));
}

test('W08 Group full patch approval through desktop reboot undo redo', {skip: process.platform !== 'win32' && 'requires Windows ProjectBroker'},async t=>{
 const {r,all,seen}=fixture('e2e06');
 const root=r.config.projectRoot=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'project-')));
 const file=path.join(root,'a.js');fs.writeFileSync(file,'abc');
 fs.writeFileSync(path.join(root,'task.cjs'),'process.exit(0)');
 fs.writeFileSync(path.join(root,'summon.tasks.json'),JSON.stringify([{id:'test',exe:'node',args:['task.cjs']}]));
 let w=desktop(r);t.after(()=>w.win.close());
 await w.send('/group patch a.js | . | test | Work 做文案，Lead 盲审');
 await until(w,()=>all()[0]?.reason?.includes('核对后应用'),all);
 const id=all()[0].id;
 assert.equal(fs.readFileSync(file,'utf8'),'abc');
 await w.send('/group '+id+' apply');
 await until(w,()=>all()[0]?.phase==='published',all);
 assert.equal(fs.readFileSync(file,'utf8'),'xyz');
 assert.deepEqual(seen.map(s=>s.phase),['plan','work','review','accept']);
 assert.equal(seen[2].data.review,undefined);assert.equal(all()[0].results.length,1);
 w.win.close();w=desktop(r);w.win.refresh(true);
 await w.send('/group '+id+' undo');
 assert.equal(fs.readFileSync(file,'utf8'),'abc');
 await w.send('/group '+id+' redo');
 assert.equal(fs.readFileSync(file,'utf8'),'xyz');
});
