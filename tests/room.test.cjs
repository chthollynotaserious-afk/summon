'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'test-rooms-'));
const db=require('../src/room.cjs');
const {tx}=require('../src/store.cjs');
// A build that ships its own generation module sets SUMMON_TOOL_BUILD=1 and tests its tools itself.
const withTools=process.env.SUMMON_TOOL_BUILD==='1'&&'this build ships its own generation module';
require('./mock.cjs');
const {shared,relay}=require('../src/summon.cjs');
const file=n=>path.join(__dirname,'fixtures',n);
const publish=()=>db.publish({authorized:true,files:['a.png','b.png'].map(n=>({file:file(n)}))});
// Ordinary AGY Neon turns stay available. This build grants no room tools.
const q={local_reason:'offline_only',no_extra_cost_confirmed:true,target:'agy',authorized:true,mode:'creative',model:'gemini-4-neon-high',effort:'high',prompt:'check'};
test('blank after header fails',async()=>{
  const r=await relay({...q,prompt:'blank',model:'future/Model',effort:'tiny'});
  assert.equal(r.error,'empty_body');
});
test('pinned bytes, revocation and scope',()=>{
  const s=publish(),name='asset0.png';
  assert.deepEqual(Buffer.from(db.read({...s,name}).data,'base64'),fs.readFileSync(file('a.png')));
  assert.throws(()=>db.read({...s,name:'../a.png'}));
  assert.throws(()=>db.read({...s,name,revision:'stale'}));
  assert.throws(()=>db.grant({...s,...q,id:'x',ops:['shell']}));
  const token=db.grant({...s,...q,id:'x'});
  assert.throws(()=>db.claim({...token,ticket:'bad'}));
  db.claim(token);
  assert.throws(()=>db.claim(token));
  assert.throws(()=>db.operation(token,'legacy_tool'));
  db.revoke(s);
  assert.throws(()=>db.operation(token,'legacy_tool'));
  assert.throws(()=>db.read({...s,name}));
});
test('Claude two image stream, selective feedback and no tools',async()=>{
  const s=publish(),n=db.note({...s,authorized:true,text:'approved note'});
  const a={...s,...q,id:'claude',target:'claude',ops:[],feedback:[n.id],model:'future/Model',effort:'tiny'};
  assert.throws(()=>db.grant(a));
  const t=db.grant({...a,credits_off_confirmed:true});
  const r=await shared(t);
  assert.equal(r.output,'two images');
  assert.deepEqual(r.evidence.map(f=>f.transport),['inline_image','inline_image']);
  assert.equal(db.inspect(s).events.at(-1).result.output,r.output);
  await assert.rejects(shared(t));
});
test('single grant cancellation',()=>{
  const s=publish();
  const t=db.grant({...s,...q,id:'locked'});
  db.cancel(t);
  assert.throws(()=>db.claim(t));
  assert.throws(()=>db.operation(t,'legacy_tool'));
});
test('without room tools, tool grants and older tool tickets are refused before claim',{skip:withTools},()=>{
  const s=publish();
  assert.equal(require('../src/generation.cjs').bridge,null);
  for(const ops of [['legacy_tool'],['another_tool','legacy_tool']])
    assert.throws(()=>db.grant({...s,...q,id:'tool-grant',ops}));
  assert.throws(()=>db.grant({...s,...q,id:'simulated',simulation:{count:1,model:'mock',prompt:'test'}}),/simulation unavailable/);
  const t=db.grant({...s,...q,id:'legacy-tools'});
  // Rewrite the stored job as an earlier build would have saved it.
  tx((get,put)=>{const j=get('job:'+t.id);j.ops=['legacy_tool'];put('job:'+t.id,j);});
  assert.throws(()=>db.claim(t),/room tools unavailable/);
  assert.equal(db.roomStatus(t),null);
  assert.throws(()=>db.operation(t,'legacy_tool'));
  assert.equal(db.cancel(t).previous,'ready');
  assert.throws(()=>db.claim(t));
  assert.ok(!db.inspect(s).events.some(e=>e.type==='claimed'));
  assert.ok(!fs.existsSync(path.join(__dirname,'..','src','bridge.cjs')));
  const media=require('../src/media.cjs'),cmd={settings:null,args:[],input:'{}'};
  assert.throws(()=>media.prepare({target:'agy',revision:s.revision,share:{files:[],ops:['legacy_tool'],token:t}},root,cmd,[]),/room tools unavailable/);
});
const missingFFmpeg=!process.env.FFMPEG&&!fs.existsSync(path.join(__dirname,'..','runtime-paths.json'));
test('frame timestamps and source binding',{skip:missingFFmpeg},()=>{
  const s=require('../src/frames.cjs')({authorized:true,file:file('sample.mp4'),seconds:[0,1]});
  assert.equal(s.manifest[0].source,require('node:crypto').createHash('sha256').update(fs.readFileSync(file('sample.mp4'))).digest('hex'));
  assert.notEqual(s.manifest[0].sha256,s.manifest[1].sha256);
  assert.deepEqual(s.manifest.map(x=>x.kind),['frame','frame']);
});
test('Automatic sampling preserves actual PTS, a short flash and repeated positions',{skip:missingFFmpeg},()=>{
  const frames=require('../src/frames.cjs');
  const vfr={streams:[{index:0,time_base:'1/1000'}],frames:[700,810,990].map(best_effort_timestamp=>({best_effort_timestamp,duration:40}))};
  assert.deepEqual(frames.plan(vfr,{seconds:[0.29,0.109,0.11]}).positions.map(p=>p.pts),[700,810,990]);
  assert.equal(frames.plan(vfr,{}).mode,'auto');
  assert.throws(()=>frames.plan(vfr,{seconds:[0.34]}),/outside/);
  assert.throws(()=>frames.plan(vfr,{fps:100}),/budget/);
  const s=frames({authorized:true,file:file('acceptance.mp4'),fps:4});
  assert.equal(s.media.positions.length,12);
  assert.equal(s.manifest[2].seconds,0.5);
  assert.equal(s.manifest[2].timing.actual,0.48);
  assert.notEqual(s.manifest[1].sha256,s.manifest[2].sha256);
  assert.equal(s.manifest[1].sha256,s.manifest[3].sha256);
  const files=s.manifest.map(({name})=>db.read({...s,name}));
  const media=require('../src/media.cjs'),cmd={args:['--output-format','json'],input:'test'};
  const m={target:'claude',revision:s.revision,share:{files,ops:[]}};
  media.prepare(m,null,cmd,[]);
  const proof=media.evidence(m,[]);
  assert.equal(proof.length,12);
  assert.equal(proof[3].transport,'reference');
  assert.equal(proof[3].via,proof[0].name);
  assert.equal(proof[3].seconds,0.75);
  assert.equal(JSON.parse(cmd.input).message.content.filter(f=>f.type==='image').length,new Set(files.map(f=>f.sha256)).size);
});
test.after(()=>{fs.unlinkSync(path.join(root,'room.sqlite'));fs.rmdirSync(root)});
