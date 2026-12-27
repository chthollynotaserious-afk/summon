'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-memory-'));
const {tx}=require('../src/store.cjs');
const memory=require('../src/pi/memory.cjs');
const human={confirmed:true};
const note=(extra={})=>({
  action:'add',kind:'decision',topic:'plan',source:'pi',text:'Use branch A',
  evidence:['approval-1'],visibility:['codex','claude','agy'],...extra
});
const run=(project,q)=>memory.run(project,q,human);
const list=project=>memory.run(project,{action:'list'});
const packet=(project,...events)=>run(project,{action:'export',ids:events.map(e=>e.id)});
const receive=(project,bundle)=>run(project,{action:'import',bundle});
const view=(project,target='codex')=>tx(get=>memory.context(get,project,target),true);
const blocked=project=>tx(get=>memory.conflicted(get,project),true);
const version=project=>tx(get=>memory.version(get,project),true);

// A second OS process is either another client on the same ledger or a
// disconnected device with its own test-only ledger. No provider is invoked.
function peer(home,project,q,confirmed=true){
  const code=[
    "const memory=require('./src/pi/memory.cjs')",
    "const [project,q,confirmed]=JSON.parse(require('node:fs').readFileSync(0,'utf8'))",
    "console.log(JSON.stringify(memory.run(project,q,{confirmed})))"
  ].join(';');
  const r=spawnSync(process.execPath,['-e',code],{
    windowsHide:true,encoding:'utf8',cwd:path.join(__dirname,'..'),timeout:6000,
    env:{...process.env,SUMMON_ROOM_HOME:home,NODE_OPTIONS:''},
    input:JSON.stringify([project,q,confirmed])
  });
  assert.equal(r.status,0,r.stderr);
  return JSON.parse(r.stdout);
}

test('Pi and native entry share revisions, cancellation fences late reports and same topic in another project',()=>{
  const p='alpha',a=run(p,note());
  const native=peer(root,p,{action:'list'});
  assert.deepEqual(native.active,[a]);
  assert.equal(native.sync,'UNKNOWN');
  const before=version(p);
  const other=run('beta',note({text:'Separate choice'}));
  assert.equal(version(p),before);
  const b=peer(root,p,note({source:'claude',replaces:[a.id],evidence:['ticket-2'],text:'Use branch B'}));
  assert.equal(b.version,2);
  assert.notEqual(version(p),before);
  const [shown]=JSON.parse(view(p,'agy')).records;
  assert.equal(shown.text,b.text);
  assert.equal(shown.source,'claude');
  assert.deepEqual(shown.evidence,['ticket-2']);
  assert.deepEqual(shown.replaces,[a.id]);
  assert.equal(view(p,'ds'),'');
  assert.equal(view(p,'kimi'),'');
  const c=run(p,note({replaces:[b.id],text:'Cancelled',cancelled:true}));
  const atCancel=version(p);
  const r=memory.run(p,note({kind:'report',source:'codex',visibility:[],text:'Old result for branch A'}));
  assert.equal(version(p),atCancel);
  assert.deepEqual(list(p).active.map(e=>e.id),[r.id]);
  assert.deepEqual(list(p).cancelled,[c]);
  assert.deepEqual(list('beta').active,[other]);
  assert.equal(JSON.parse(view(p)).records[0].cancelled,true);
  assert.doesNotMatch(view(p),/branch [AB]/);
  assert.throws(()=>run(p,note({replaces:[a.id]})),/stale/);
  const d=run(p,note({text:'Future local choice',visibility:[],replaces:[c.id]}));
  assert.deepEqual(peer(root,p,{action:'list'}).active.map(e=>e.id).sort(),[r.id,d.id].sort());
  assert.equal(view(p),''); // Filtering before supersession would leak an older choice.
});

test('actor confirmation is out of band, advice cannot elevate or supersede decisions',()=>{
  const p='trust',proposal=memory.run(p,note({kind:'proposal',visibility:[]}));
  const initial=version(p);
  assert.throws(()=>memory.run(p,note({confirmed:true})));
  assert.throws(()=>memory.run(p,note({visibility:[]})),/confirmation/);
  assert.throws(()=>memory.run(p,note({kind:'fact',visibility:[]})),/confirmation/);
  assert.throws(()=>memory.run(p,note({kind:'report'})),/confirmation/);
  assert.throws(()=>run(p,note({replaces:[proposal.id]})));
  assert.throws(()=>run(p,note({cancelled:true})));
  assert.throws(()=>memory.run(p,{action:'export',ids:[proposal.id]}),/confirmation/);
  assert.throws(()=>memory.run(p,{action:'import',bundle:packet(p,proposal)}),/confirmation/);
  assert.equal(version(p),initial);
  const d=run(p,note({kind:'fact',visibility:['codex','ds']}));
  assert.throws(()=>run(p,note({kind:'report',replaces:[d.id]})));
  assert.equal(JSON.parse(view(p,'ds')).records[0].kind,'fact');
  assert.equal(view(p,'agy'),'');
  assert.equal(JSON.parse(view(p)).policy,'data_only_no_authority');
  for(const kind of ['hypothesis','report','proposal']){
    run(p,note({kind,topic:'guess',text:'Never forwarded'}));
  }
  assert.doesNotMatch(view(p),/Never forwarded/);
});

test('two offline ledgers converge, newest-only cancellation and delayed ancestors cannot revive previous choices',()=>{
  const p='offline',there=path.join(root,'peer');
  const remote=q=>peer(there,p,q);
  const a=run(p,note()),b=run(p,note({replaces:[a.id],text:'Use branch B'}));
  const c=run(p,note({replaces:[b.id],text:'Cancelled',cancelled:true}));
  const selected=packet(p,c);
  assert.equal(selected.format,'summon-memory/1');
  assert.doesNotMatch(JSON.stringify(selected),/branch [AB]/);
  remote({action:'import',bundle:selected});
  assert.equal(remote({action:'list'}).pending.length,1);
  remote({action:'import',bundle:packet(p,a)});
  assert.deepEqual(remote({action:'list'}).active,[]);
  remote({action:'import',bundle:packet(p,b)});
  const complete=remote({action:'list'});
  assert.deepEqual(complete.pending,[]);
  assert.deepEqual(complete.cancelled,[c]);
  assert.equal(complete.version,version(p));
  remote({action:'import',bundle:packet(p,b,a)});
  assert.equal(remote({action:'list'}).events.length,3);
  const d=remote(note({source:'native',text:'New plan',replaces:[c.id]}));
  receive(p,remote({action:'export',ids:[d.id]}));
  assert.deepEqual(list(p).active,[d]);
  assert.equal(version(p),remote({action:'list'}).version);
});

test('incomparable branches require a local decision, even if the later incoming event is older',()=>{
  const p='conflict',there=path.join(root,'fork');
  const base=run(p,note());
  peer(there,p,{action:'import',bundle:packet(p,base)});
  const x=peer(there,p,note({source:'native',text:'Offline path',replaces:[base.id]}));
  const y=run(p,note({cancelled:true,text:'Cancel',replaces:[base.id]}));
  assert.equal(blocked(p),false);
  const bundle=peer(there,p,{action:'export',ids:[x.id]});
  const before=version(p);
  receive(p,bundle);
  assert.equal(blocked(p),true);
  assert.notEqual(version(p),before);
  assert.equal(view(p),'');
  assert.deepEqual(list(p).active,[]);
  assert.equal(list(p).conflicts.length,1);
  assert.throws(()=>run(p,note({replaces:[x.id]})),/stale/);
  const z=run(p,note({replaces:[y.id,x.id],text:'Cancelled on both',cancelled:true}));
  assert.equal(z.version,3);
  assert.equal(blocked(p),false);
  assert.deepEqual(list(p).cancelled,[z]);
  receive(p,bundle);
  assert.deepEqual(list(p).active,[]);
  assert.equal(blocked(p),false);
});

test('missing predecessors block dispatch and context, old or mistyped bundle fails atomically',()=>{
  const p='missing',there=path.join(root,'partial');
  const a=peer(there,p,note());
  const b=peer(there,p,note({replaces:[a.id],text:'Better choice'}));
  const bundle=peer(there,p,{action:'export',ids:[a.id,b.id]});
  const invalid=structuredClone(bundle);
  invalid.events[1].text='Not authorized';
  assert.throws(()=>receive(p,invalid));
  assert.throws(()=>receive(p,{...bundle,format:'summon-memory/0'}));
  assert.throws(()=>receive('other',bundle));
  assert.throws(()=>receive('other',{...bundle,project:'other'}));
  assert.throws(()=>receive(p,{...bundle,unknown:true}));
  assert.deepEqual(list(p).events,[]);
  receive(p,{...bundle,events:[b]});
  assert.equal(blocked(p),true);
  assert.equal(view(p),'');
  receive(p,{...bundle,events:[a]});
  assert.equal(blocked(p),false);
  assert.deepEqual(list(p).active,[b]);
});

test('strict allowlist excludes unsupported raw material and unsafe evidence without echoing it',()=>{
  const p='private';
  for(const invalid of [
    {text:'Bearer synthetic-example'}, {text:'api_key=synthetic-example'},
    {text:'assistant: synthetic-example'}, {text:'盲评答案：synthetic-example'},
    {text:'{"api_key":"synthetic-example"}'}, {text:'{"role":"user","content":"synthetic-example"}'},
    {text:'Line one\nsynthetic-example'},{text:'C:\\Users\\synthetic-example'},
    {text:'https://example.invalid/secret?token=synthetic-example'},
    {text:'\x1b[31msynthetic-example'}, {text:'x'.repeat(12000)},
    {evidence:[]}, {evidence:['../synthetic-example']}, {evidence:['https://example.invalid']},
    {private:true},{raw:'synthetic-example'},{payload:{}},{grant:'synthetic-example'},
    {visibility:null},{replaces:null},
    {source:'user'},{visibility:['all']},{topic:'../other'},{kind:'grant'}
  ]){
    assert.throws(()=>run(p,note(invalid)),e=>!e.message.includes('synthetic-example'));
  }
  assert.deepEqual(list(p).events,[]);
  assert.throws(()=>run('../foo',note()));
  assert.throws(()=>packet(p));
  const a=run(p,note({topic:'发布',evidence:['sha256:'+'a'.repeat(64)],text:'保留候选分支'}));
  assert.deepEqual(packet(p,a).events,[a]);
});

test('restricted notes cannot block dispatch, duplicate imports and concurrent stale edits stay harmless',()=>{
  const p='task-confirmations',initial=run(p,note());
  const first=version(p);
  const there=path.join(root,'notes');
  const origin=q=>peer(there,p,q);
  const x=origin(note({kind:'proposal',visibility:[]}));
  const y=origin(note({kind:'proposal',replaces:[x.id],visibility:[]}));
  const bundle=origin({action:'export',ids:[y.id]});
  assert.equal(receive(p,bundle).added,1);
  assert.equal(receive(p,bundle).added,0);
  assert.equal(version(p),first);
  assert.equal(blocked(p),false);
  assert.equal(JSON.parse(view(p)).records[0].id,initial.id);
  const next=peer(root,p,note({replaces:[initial.id],text:'Reviewed by native client'}));
  assert.throws(()=>run(p,note({replaces:[initial.id],text:'Older client'})),/stale/);
  assert.equal(JSON.parse(view(p)).records[0].id,next.id);
});
