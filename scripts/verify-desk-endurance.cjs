'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),os=require('node:os');
for(const k of Object.keys(process.env))if(/^(?:SUMMON_|SLINT_|SIGNALBOX_|NODE_OPTIONS|NODE_PATH)/.test(k))delete process.env[k];
// Standalone isolated test. Never load the operator's runtime or routes.
assert(!process.argv[2]||['--real-time','--accelerated'].includes(process.argv[2]));
const real=process.argv[2]==='--real-time',profile='summonSoak';
assert(/^\w{1,25}$/.test(profile));
const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),profile+'-')));
process.env.SUMMON_ROOM_HOME=path.join(dir,'ledger');
process.env.NODE_TEST_CONTEXT='offline-only';
const base=path.resolve(__dirname,'..'),{setup,desktop}=require(path.join(base,'tests/fixtures/pi-rework.cjs'));
const {hash,tx}=require(path.join(base,'src/store.cjs')),pi=name=>require(path.join(base,'src/pi/'+name+'.cjs'));
const W=pi('watch-run'),O=pi('watch-observation'),D=pi('watch-delivery'),Q=pi('desk-quality');
const clock=Date.now,init=clock(),duration=26828000,project='soakonly'+init;
let now=init; if(!real)Date.now=()=>now;
const iso=stamp=>new Date(stamp).toISOString(),log=x=>{const row=JSON.stringify({time:iso(Date.now()),elapsedWall:clock()-init,...x});
 fs.appendFileSync(path.join(dir,'progress.jsonl'),row+'\n',{flush:true}); console.log(row)};
const {setTimeout:delay,setImmediate:turn}=require('node:timers/promises');
const r=setup(project),{c}=r;
for(const v of r.config.routes)if(v.location==='local')v.expiresAt=init+duration+3600000;
c.settings({night:80,kimi:64,finish:15});
const tag=hash(project);
const client={target:'orbit',id:'orbit.entry',model:'simulation',effort:'low',online:true,authorized:true,noExtraCost:true,pinnedOnly:true,
 readOnlyVerified:true,pool:'cli-'+tag.slice(0,24),location:'cli',tools:['text'],billing:'subscription',
 cli:{id:'orbit',profile:'local',label:'Orbit',roles:['work','lead','review'],tier:1,seal:tag,identity:tag,protocol:'json-v1',overnightConsent:true}};
r.config.clientsEnabled=true;c.installClients([client],'test-'+project);c.positions('review',client.id);
const sent=new Set(),reviews=new Set();
r.submit=async q=>{
 const j=c.reserve({...q,viaPi:true});
 assert(!sent.has(j.id));sent.add(j.id);
 assert(!j.funds&&!j.web&&!j.nativeGrant&&!j.sourceScope&&c.claim(j.id)&&c.permit(j.id));
 const phase=q.teamLease?.phase||'light';
 let output='离线清单 '+j.watchItem+' 已形成结论。';
 if(q.teamLease){
  const body=JSON.parse(q.prompt.slice(q.prompt.lastIndexOf('{"goal":')));
  if(phase==='review'){assert.equal(body.review,undefined);reviews.add(j.watchItem)}
  output=JSON.stringify(phase==='plan'?{summary:'离线核对',items:[]}:phase==='work'?{status:'done',text:'本机合成证据 '+j.watchItem}:
   {digest:body.digest,pass:true,verified:true,coverage:body.items.map(x=>x.id),note:'仅核对本轮合成材料'});
 }
 return c.receive(j.id,{state:'returned',source:'offline',output});
};
let win;
async function main(){
 const seal=Object.fromEntries(['desk-quality','watch-run','watch-delivery','watch-observation','desktop','group-run','control','desk-outbox'].map(n=>[n,hash(fs.readFileSync(path.join(base,'src/pi/'+n+'.cjs')))]));
 fs.writeFileSync(path.join(dir,'versions.json'),JSON.stringify(seal,null,2));
 const source='quality-soak',revision='f1',budget=135,items=[];
 for(let i=0;i<45;i++)items.push({id:'t'+(i+1),sourceId:'r'+(i+1),goal:'离线质量核对第 '+(i+1)+' 份，不上传',author:'work',allowed:true,
  ...(i%3===2?{audit:true}:{reviewer:'review'}),notBefore:iso(init+i*595000)});
 const d={source,revision,items,until:iso(init+duration),budget,observe:{seconds:30,streams:['receipts','products']},parallel:1};
 win=desktop(r);
 const approve=await W.command(r,'default','/watch '+JSON.stringify(d),async msg=>msg.includes('不外发')&&msg.includes('135'),{subscriptions:[true,true,true]});
 assert(approve.includes('批次已登记'));
 let v=W.latest(r),id=v.runId,done=0,reopens=0;
 assert(!v.drive&&!v.destination);
 assert(v.items.every(x=>x.until>init+duration-1&&x.state==='waiting'),JSON.stringify(v.items.map(x=>[x.id,x.until,x.reason])));
 log({mode:real?'elapsed':'virtual',dir,duration,run:id});
 while(!v.end){
  if(win.frames.length>36)win.frames.splice(0,win.frames.length-24);
  win.win.refresh(true);await turn();
  v=W.latest(r);
  const bad=v.items.filter(x=>!['accepted','waiting','running'].includes(x.state));
  if(bad.length)throw Error(JSON.stringify(bad.map(x=>[x.id,x.state,x.reason])));
  const accepted=v.items.filter(x=>x.state==='accepted');
  if(accepted.length>done){
   done=accepted.length;
   const row=tx(g=>g('pi:watch11:out:'+id),true);
   const products=accepted.map(x=>{
    const p=row.products.find(a=>a.name===id+'-'+x.id+'.json');
    assert(p);assert.equal(hash(fs.readFileSync(path.join(D.folder(v),p.name))),p.sha256);return p.sha256;
   });
   const digests=Q.details(c,v.calls.map(a=>a.job)).map(j=>{assert(j.state==='returned'&&hash(j.output)===j.digest);return j.digest});
   assert.equal(digests.length,sent.size);
   O.record(r,id,{stream:'receipts',sequence:done,passed:digests.length,failed:0,digest:hash(JSON.stringify(digests))});
   O.record(r,id,{stream:'products',sequence:done,passed:products.length,failed:0,digest:hash(JSON.stringify(products))});
   if(done===15||done===30||done===44){
    win.win.close();await turn();win=desktop(r);reopens++;
   }
   log({items:done,calls:sent.size,reviews:reviews.size,checks:done*2,reopens,samples:v.observation.samples,gaps:v.observation.gaps});
  }
  if(v.end)break;
  const idle=!v.items.some(x=>x.state==='running'||x.state==='waiting'&&x.notBefore<=Date.now());
  if(idle){
   const target=Math.min(v.until,v.observation.next,...v.items.filter(x=>x.state==='waiting').map(x=>x.notBefore));
   if(real)await delay(Math.max(10,target-Date.now()+1));else now=Math.max(now+1,target);
  }else if(real)await delay(160);else now+=5;
 }
 win.win.refresh(true);
 const row=tx(g=>g('pi:watch11:out:'+id),true),check=D.verifyLocal(v,row);
 const metrics=O.metrics(v,Date.parse(v.end));
 log({state:v.state,receipt:D.receipt(v).label,issues:v.verification?.issues.slice(0,10),calls:sent.size,reviews:reviews.size,reopens,paired:v.verification?.ledger.returned,items:check.items,metrics});
 assert.equal(v.state,'completed');
 assert.equal(v.verification.ledger.returned,135);assert.equal(sent.size,135);assert.equal(reviews.size,30);
 assert.equal(check.items.matched,45);assert.equal(metrics.missingSamples,0);assert.equal(D.receipt(v).label,Q.ok);
 assert(win.last('state').jobs.some(j=>j.key==='watch-'+id&&j.body.includes(Q.ok)));
 fs.writeFileSync(path.join(dir,'passed.json'),JSON.stringify({timezone:'UTC',run:id,mode:real?'elapsed':'virtual',
  start:v.start,end:v.end,elapsedWall:clock()-init,metrics,reopens,items:check.items,sha256:row.sha256},null,2));
}
main().catch(e=>{console.error(e.stack?.slice(0,2000));process.exitCode=1}).finally(()=>win?.win.close());
