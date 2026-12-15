'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'test-rooms-'));
const db=require('../src/room.cjs');
const {spawn}=require('node:child_process');
require('./mock.cjs');
const {shared,relay}=require('../src/summon.cjs');
const file=n=>path.join(__dirname,'..',n);
const publish=()=>db.publish({authorized:true,files:['a.png','b.png'].map(n=>({file:file(n)}))});
const q={target:'agy',authorized:true,mode:'creative',model:'gemini-4-neon-high',effort:'high',prompt:'check',ops:['simulate_one']};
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
  assert.throws(()=>db.grant({...s,...q,id:'x',target:'claude',credits_off_confirmed:true}));
  const token=db.grant({...s,...q,id:'x'});
  assert.throws(()=>db.claim({...token,ticket:'bad'}));
  db.claim(token);
  assert.throws(()=>db.claim(token));
  assert.throws(()=>db.operation(token,'version'));
  db.revoke(s);
  assert.throws(()=>db.operation(token,'simulate_one'));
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
test('single grant cancellation and locked count',()=>{
  const s=publish();
  const a={...s,...q,id:'locked',simulation:{count:2,model:'mock',prompt:'test'}};
  assert.throws(()=>db.grant(a));
  a.simulation.count=1;
  const t=db.grant(a);
  db.cancel(t);
  assert.throws(()=>db.claim(t));
  const b=db.grant({...a,id:'other'});
  db.claim(b);
  assert.equal(db.operation(b,'simulate_one').count,1);
  db.cancel(b);
  assert.throws(()=>db.operation(b,'simulate_one'));
});
test('cross process simulation race and restart',async()=>{
  const s=publish(),t=db.grant({...s,...q,id:'race'});
  db.claim(t);
  const invoke=()=>new Promise((resolve,reject)=>{
    const cmd="const db=require('./src/room.cjs');console.log(JSON.stringify(db.operation(JSON.parse(process.argv[1]),'simulate_one')))";
    const p=spawn(process.execPath,['-e',cmd,JSON.stringify(t)],{cwd:file('.'),windowsHide:true});
    let out='';p.stdout.on('data',x=>out+=x);p.stderr.pipe(process.stderr);
    p.on('close',code=>code?reject(Error('child')):resolve(JSON.parse(out)));
  });
  const results=await Promise.all(Array.from({length:8},invoke));
  results.push(await invoke());
  assert.equal(new Set(results.map(x=>x.operation_id)).size,1);
  assert.equal(results[0].submitted,false);
  const calls=[['version',{}],['simulate_one',{count:2}],['simulate_one',{}]];
  const child=require('node:child_process').spawnSync(process.execPath,[file('src/bridge.cjs')],{
    encoding:'utf8',windowsHide:true,env:{...process.env,SUMMON_ROOM_HOME:root,SUMMON_BRIDGE_GRANT:JSON.stringify(t)},
    input:calls.map(([name,args],id)=>JSON.stringify({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}})).join('\n')+'\n'
  });
  assert.equal(child.status,0);
  const [denied,oversized,same]=child.stdout.trim().split(/\r?\n/).map(JSON.parse);
  assert.ok(denied.error&&oversized.error);
  assert.equal(JSON.parse(same.result.content[0].text).operation_id,results[0].operation_id);
  assert.equal(db.inspect(s).events.filter(e=>e.type==='simulate_one').length,1);
  db.finish(t,{state:'unknown'});
  assert.throws(()=>db.operation(t,'simulate_one'));
});
const missingFFmpeg=!process.env.FFMPEG&&!fs.existsSync(file('runtime-paths.json'));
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
