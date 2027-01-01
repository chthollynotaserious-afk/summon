'use strict';
// Synthetic provider replies and in-memory Drive only. The desktop, Pi queue,
// reservations, permits and receipt reconciliation use the real SQLite code.
const fs=require('node:fs'),path=require('node:path');
const {root,hash,tx}=require('../../src/store.cjs');
const assert=require('node:assert/strict');
assert.ok(path.basename(root).startsWith('desk-restart-'));
const {runtime}=require('../../src/pi/runtime.cjs'),{configure}=require('../../src/pi/config.cjs');
const mod=require('../../src/pi/compute/desktop.cjs'),M=require('../../src/pi/compute/members.cjs');
const {attach}=require('../../src/pi/desktop.cjs');
const sample=require('./compute-sample.cjs'),stage=process.argv[3];
const cross=process.argv[4]==='cross',single=process.argv[4]==='single',normal=process.argv[4]==='normal';
const inputId='mockfolder00000000001';
const goal='请读取获准表格，交付图表与可复跑脚本。'+(single?'':'独立复核实际文件。')+'只处理本单，不覆盖任何旧文件。'+(normal?'成果和报告分开归档。':'')+
  ' https://drive.google.com/drive/folders/'+(normal?inputId:'mock');
const project='mock-process',expires=Number(process.argv[2]);
const text={location:'local',authorized:true,online:true,readOnlyVerified:true,billing:'subscription',tools:['text']};
const go={...text,pinnedOnly:true,pool:'go',expiresAt:expires};
const routes=[{...go,id:'desk',target:'kimi',model:'opencode-go/kimi-k3.2-flash',effort:'high'},
  {...text,id:'math',target:'agy',model:'gemini-4-neon-medium',effort:'medium'},
  {...go,id:'data',target:'ds',model:'opencode-go/deepseek-v4.1-flash',effort:'low'}];
const g={project,inputs:{'mock.csv':{sha:hash('col\n7')}},routes:routes.map(x=>x.id),
  subscriptionOnly:true,access:{read:true,workspaceWrite:true,execute:true,browser:false,members:true,driveWrite:true},
  budget:8,expires,folder:'mock',intent:hash(goal)};
const mark=s=>fs.appendFileSync(path.join(root,'events.txt'),s+'\n',{flush:true});
const rt=runtime(configure({project,routes,budget:g.budget},{SUMMON_PI_ENABLE:g.routes.join(','),
  SUMMON_PI_LOCAL_AGY:project,SUMMON_PI_TRIAGE:project,SUMMON_PI_SUBSCRIPTION:'no-overage',SUMMON_PI_GO:'balance-off'}));
const {c}=rt;
if(!c.positions().length)for(const [position,id] of [['work','data'],['triage','desk'],[cross?'lead':'review','math']])c.positions(position,id);
rt.submit=async q=>{
  const j=c.reserve({...q,viaPi:true});
  assert.ok(c.claim(j.id,process.pid)&&c.permit(j.id));
  mark('call '+j.step);
  if(stage==='disconnect'&&j.step==='review')process.exit(44);
  const role=j.step==='main'?'plan':j.position==='triage'?'accept':j.phase==='review'?'review':j.position;
  if(role==='review'){
    assert.equal(j.material,hash(q.prompt));assert.equal(j.prompt,q.prompt);
    if(cross){assert.equal(j.position,'lead');assert.equal(j.lead,undefined)}
  }
  const output=role==='plan'?sample.plan({review:single?null:cross?'lead':'review'}):sample.answer({role});
  c.receive(j.id,{state:'returned',output,provider:{model:j.model,effort:j.effort},tokens:{input:5,output:2}});
  if(stage==='received'&&j.step==='review')process.exit(45);
  return c.job(j.id);
};
const original=M.bridge;
M.bridge=(...args)=>({...original(...args),quota:async()=>Object.fromEntries(['codex','go','agy'].map(k=>[k,{week:.75,available:true}])),
  drive:{input:async()=>({'mock.csv':'col\n7'}),dirs:async()=>({}),put:async(_,kind,name,v)=>{
    if(stage==='interrupt'&&name==='summary.txt')process.exit(43);
    mark('upload '+name);
    return {name,kind,sha:hash(v),bytes:Buffer.byteLength(v),id:name,url:'https://drive.google.com/file/d/fileid/view',verified:true};
  },verify:async()=>mark('verified')}});
if(normal){
  delete process.env.SUMMON_COMPUTE_GRANT;delete process.env.SUMMON_COMPUTE_SHA256;
  const D=require('../../src/pi/desk-drive.cjs'),parent='private000000000001',file='source000000000001';
  D.settings=()=>({enabled:true,parent,client:'fixture',pin:'test'});
  D.connect=async(_,dir,fn,mode)=>{
    assert.equal(mode,'file-list');assert.equal(stage,'interrupt');
    mark('manifest');
    const csv={id:file,title:'mock.csv',parent_ids:[inputId],shared:false,mime_type:'text/csv',size:5,sha256_checksum:hash('col\n7')};
    return fn(async(n,a)=>{
      if(n==='list_folder_page')return {files:[csv]};
      assert.equal(n,'get_file_metadata');
      if(a.fileId===file)return csv;
      assert.equal(a.fileId,inputId);
      return {id:inputId,title:'新目录',parent_ids:[parent],shared:false,mime_type:'application/vnd.google-apps.folder',
        url:'https://drive.google.com/drive/folders/'+inputId};
    });
  };
}else{
  const real=mod.attach;
  mod.attach=(r,s)=>real(r,s,{g,verify:()=>true});
  process.env.SUMMON_COMPUTE_GRANT='mock';
}
let state,note,question;
const win=attach(rt,e=>{if(e.kind==='state')state=e;if(e.kind==='note')note=e;if(e.kind==='question')question=e},()=>{});
win.refresh(true);
(async()=>{
  if(stage!=='recover'){
    await win.receive({action:'create',seq:1,group:state.group,name:'测试'});
    assert.notEqual(state.group,'default');
    await win.receive({action:'send',seq:2,group:state.group,line:goal});
    if(normal){
      assert.ok(question?.id,JSON.stringify(note));
      assert.match(question.message,/本单允许 Desk/);
      assert.equal(c.board().jobs.length,0);
      mark('consent');
      await win.receive({action:'answer',seq:3,id:question.id,group:state.group,yes:true});
      assert.ok(tx(get=>get('desk:file-orders:'+hash(project)),true),JSON.stringify({note,group:state.group,jobs:state.jobs.slice(-2)}));
    }
  }
  for(let i=0;i<160;i++){
    const r=tx(get=>get(normal?'desk:file-orders:'+hash(project)+':'+hash(state.group):'desk:compute:'+g.project),true);
    if(r&&r.phase!=='running'){
      win.refresh(true);
      const card=state.jobs.find(x=>x.key==='desk-'+r.id);
      const tickets=c.board().jobs.filter(j=>j.task===r.task);
      const rows=state.jobs.filter(x=>!x.hiddenChat).reverse();
      const visible=rows.map(({key,provider,subtitle,body,handoff})=>({key,provider,subtitle,body,handoff}));
      assert.equal(rows.filter(x=>x.origin===goal).length,1);
      assert.equal(rows.filter(x=>x.handoff).length,1);
      assert.equal(rows.at(-1).key,card.key);
      assert(!rows.some(x=>/function (?:audit|compute)|drive\.google|^\{/.test(x.body)));
      await win.receive({action:'handoff',group:state.group,id:card.key,seq:3});
      assert.equal(note?.kind,'note');
      const links=note.fields.filter(f=>f.body.startsWith('https://drive.google.com/file/')).length;
      assert.equal(links,r.phase==='delivered'?5:0);
      assert(note.technical.some(f=>f.body.includes(r.id)));
      if(r.phase==='delivered'){
        let seq=4;
        for(const row of rows.filter(x=>!x.handoff)){
          note=undefined;
          await win.receive({action:'send',group:state.group,line:'/summon show '+row.key,seq:seq++});
          assert.equal(note?.kind,'note');
          assert.equal(note.title,'#'+row.key+' · '+row.subtitle);
          assert.doesNotMatch(note.body,/function (?:audit|compute)/);
          assert(note.technical.some(f=>f.origin==='Original return'));
        }
        win.refresh(true);
        assert.deepEqual(state.jobs.filter(x=>!x.hiddenChat).reverse().map(x=>x.body),rows.map(x=>x.body));
      }
      console.log(JSON.stringify({phase:r.phase,card:card?.body,reason:r.reason,records:r.jobs.map(x=>[x.tag,x.state,x.reason]),
        steps:tickets.map(x=>x.step),visible,total:state.jobs.length}));win.close();return;
    }
    await new Promise(f=>setTimeout(f,25));
  }
  win.close();throw Error('fixture timeout '+JSON.stringify([state.jobs.slice(0,2).map(j=>j.body),tx(get=>get('desk:compute:'+project)?.events.slice(-3),true)]));
})().catch(e=>{console.error(e);process.exit(1)});
