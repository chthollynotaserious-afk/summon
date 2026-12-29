'use strict';
// Shared harness for thread tests. The caller sets a disposable ledger first.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {setup,desktop}=require('./pi-rework.cjs'),G=require('../../src/pi/group.cjs'),X=require('../../src/pi/workspace-group.cjs'),N=require('../../src/pi/review.cjs');
const temp=n=>fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),n)));
const wait=ms=>new Promise(f=>setTimeout(f,ms));
function start(t,name,files,answer,{hold=()=>false,desk}={}){
 const r=setup(name),seen=[],held=[],root=r.config.projectRoot=temp('thproj-');
 for(const [f,s] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});fs.writeFileSync(path.join(root,f),s)}
 r.submit=async q=>{
  const j=r.c.reserve({...q,viaPi:true});
  if(!r.c.claim(j.id)||!r.c.permit(j.id))return j;
  if(!q.teamLease)return r.c.receive(j.id,{state:'returned',output:JSON.stringify(desk(q)),source:'offline'});
  const data=JSON.parse(q.prompt.slice(q.prompt.lastIndexOf('{"goal":'))),phase=q.teamLease.phase;
  const nth=seen.filter(s=>s.phase===phase&&s.seat===j.position).length+1;
  seen.push({phase,seat:j.position,data});
  const reply=said=>{const d=phase==='plan'?{summary:'交接',items:[]}:phase==='work'?said??answer(j.position,data,nth):
   answer(phase,data,nth)?.digest?answer(phase,data,nth):{digest:data.digest,pass:true,note:'核对',coverage:data.items.map(x=>x.id)};
   return {state:'returned',output:JSON.stringify(d),source:'offline'}};
  if(hold(j.position,phase,nth)){held.push({seat:j.position,run:x=>r.c.receive(j.id,x?{...x,source:'offline'}:reply())});return {id:j.id,number:j.number,state:'running'}}
  const said=phase==='work'?answer(j.position,data,nth):undefined;
  if(said?.then){said.then(async d=>{await wait(8);if(h.over)return;r.c.receive(j.id,{state:'returned',output:JSON.stringify(d),source:'offline'});h.w?.win.refresh(true)});return {id:j.id,number:j.number,state:'running'}}
  return r.c.receive(j.id,reply(said));
 };
 r.c.positions('review','B');
 const all=()=>G.list(JSON.stringify([name,false]));
 // The controller's own thread operations, on the live host.
 const h={r,root,seen,all,G,X,N};
 const connect=()=>{h.w=desktop(r);h.T=h.w.win.threads};connect();
 h.reopen=()=>{h.w.win.close();connect()};
 h.read=f=>fs.readFileSync(path.join(root,f),'utf8');
 h.release=(seat,x)=>{for(const k of held.splice(0,Infinity)){if(!seat||k.seat===seat)k.run(x);else held.push(k)}h.w.win.refresh(true)};
 h.until=async pred=>{
  for(let n=0;n<300;n++){h.w.win.refresh(true);const v=pred(all()[0]);if(v)return v===true?all()[0]:v;await wait(12)}
  assert.fail(JSON.stringify([all().map(g=>[g.phase,g.version,g.reason,g.paused,g.spent,g.items.map(i=>[i.id,i.status,i.reason])]),h.w.last('note')?.title,h.w.last('note')?.body]));
 };
 h.ready=()=>h.until(g=>g?.reason?.includes('核对后应用'));
 h.idle=async()=>{for(let n=0;n<12;n++){h.w.win.refresh(true);await wait(12)}};
 h.act=(op,goal)=>h.w.act('workspace',{op,english:false,...(goal===undefined?{}:{goal})});
 h.page=()=>h.w.last('workspace');
 h.open=id=>h.act('thread:'+id);
 h.click=async(key,page,id)=>{if(page){await h.open(id);const b=h.page().buttons.find(b=>b.title==='逐行审查');await h.act(b.key)}await h.act(key)};
 h.type=async words=>h.act('submit',words);
 h.yes=async()=>{const q=h.w.last('question');assert.ok(q,'no question: '+h.w.last('note')?.body);await h.w.act('answer',{id:q.id,yes:true});h.w.win.refresh(true);return q};
 t.after(()=>{h.w.win.close();for(const g of all())for(const l of [g.stage,...g.items.map(x=>x.lease),...g.retired])if(l?.job&&r.c.job(l.job).state==='running')r.c.receive(l.job,{state:'failed',reason:'test over',source:'offline'});h.over=true;fs.rmSync(root,{recursive:true,force:true})});
 return h;
}
module.exports={start,G,X,N};
