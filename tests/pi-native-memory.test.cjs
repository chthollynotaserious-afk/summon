'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'summon-memory-')));
process.env.SUMMON_ROOM_HOME=path.join(temp,'test-ledger');
delete process.env.CODEX_HOME;delete process.env.CLAUDE_CONFIG_DIR;
test.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
const {library,slug}=require('../src/pi/native-memory.cjs');
const yes=async()=>true;
function fixture(t){
  const home=fs.mkdtempSync(path.join(temp,'profile '));
  const dir=(...args)=>{const p=path.join(...args);fs.mkdirSync(p,{recursive:true,mode:0o700});return p};
  const file=(root,name,text)=>{const f=path.join(root,name);dir(path.dirname(f));fs.writeFileSync(f,text,{mode:0o600});return f};
  const root=dir(home,'project A'),other=dir(home,'project B');
  const codex=dir(home,'.codex','memories'),claude=dir(home,'.claude','projects',slug(root),'memory');
  const agy=dir(home,'.gemini','antigravity','knowledge','sample');
  const group=(cwd,title)=>'# Task Group: '+title+'\nscope: one folder\napplies_to: cwd='+cwd+'; reuse_rule=local\n\n## Task 1\n### rollout_summary_files\n- rollout_summaries/a.md (cwd='+cwd+', rollout_path=dummy, updated_at=2026-04-02T00:00:00Z, thread_id=sample)\n\n### learnings\n- '+title+'\n';
  const doc=file(codex,'MEMORY.md',group(root,'red envelope')+group(other,'foreign orange'));
  const summary=file(codex,'memory_summary.md','global purple');
  const note=file(claude,'reading.md','---\nname: sample\ndescription: Blue source\ntype: project\n---\nBlue receipt');
  file(claude,'MEMORY.md','[Reading](reading.md)\n[Outside](../../../../private.md)');
  file(agy,'metadata.json',JSON.stringify({title:'Mint ledger',summary:'Mint summary',references:[]}));
  file(agy,'artifacts/overview.md','Mint cards');
  file(root,'AGENTS.md','not a memory');
  file(root,'CLAUDE.md','not a memory');
  file(root,'.agents/memory/MEMORY.md','handwritten, not native');
  file(home,'.gemini/antigravity-cli/conversations/unknown.pb','not a memory');
  file(home,'.codex/auth.json','should never open');
  file(home,'.claude/settings.json','should never open');
  const config={project:'demo-local',root,home,env:{}};
  const source=library(config);
  const find=(provider,scope)=>source.sources().find(x=>x.provider===provider&&x.scope===scope);
  return {config,source,home,root,other,codex,claude,agy,doc,summary,note,dir,file,find,group};
}
test('native sources need separate read grants and never substitute rules, notes or conversations',async t=>{
  const {source,find,doc,note,summary}=fixture(t);
  const opened=[],read=fs.openSync;
  t.mock.method(fs,'openSync',function(p,...args){opened.push(p);return read.call(fs,p,...args)});
  const a=find('codex','project'),b=find('codex','global'),c=find('claude','mapped'),d=find('agy','global');
  assert.ok([a,b,c,d].every(x=>x.available&&!x.enabled));
  assert.ok(find('agy','cli').reason);
  assert.throws(()=>source.read(a.key));
  await assert.rejects(source.enable(a.key,async()=>false));
  assert.equal(opened.length,0);
  await source.enable(a.key,yes);
  const r=source.read(a.key,'envelope');
  assert.ok(r.items.length&&r.items.every(x=>x.updated&&x.label==='MEMORY.md'));
  assert.equal(source.read(a.key,'foreign').items.length,0);
  assert.throws(()=>source.read(b.key));
  assert(!opened.includes(note)&&!opened.includes(summary));
  for(const [item,query] of [[b,'purple'],[c,'blue receipt'],[d,'mint cards']]){
    await source.enable(item.key,async question=>question.includes('单独')&&question.includes(item.provider));
    assert.equal(source.read(item.key,query).items.length,1);
  }
  assert.ok(opened.includes(doc)&&opened.includes(note)&&opened.includes(summary));
  assert(!opened.some(x=>/auth\.json|settings\.json|private\.md|CLAUDE\.md|AGENTS\.md|conversations/.test(x)));
});

test('Codex v1 and v2, exact-cwd summaries and raw memories, never follow the rollout path',async t=>{
  const {source,home,codex,doc,group,root,other,file,find,dir}=fixture(t);
  const tid='01945130-9247-7e00-a170-001992580057',when='2026-05-26T01:02:03Z';
  const raw=(cwd,body)=>'## Thread '+tid+'\nupdated_at: '+when+'\ncwd: '+cwd+'\nrollout_path: /hidden/history\nrollout_summary_file: elsewhere.md\n\n'+body+'\n';
  file(codex,'raw_memories.md',raw(other,'foreign branch')+raw(root,'Pecan pie')+raw(root,'cwd: '+other+'\nambiguous'));
  fs.appendFileSync(doc,group(root,'invalid owner').replace('(cwd='+root+', rollout_path=','(cwd='+other+', rollout_path=')+
    group(root,'mixed markers').replace('rollout_path=','missing=')+'# Task Group: Unknown\nmissing owners\n');
  const key=find('codex','project').key;
  await source.enable(key,yes);
  const text=JSON.stringify(source.read(key).items);
  assert.match(text,/Pecan pie/);
  assert.doesNotMatch(text,/rollout_path|history|ambiguous|invalid owner|mixed markers|missing owners|foreign/);
  const second=dir(home,'.codex','memories_v2');
  const name='2026-05-26T12-15-00-P9qa-a_realistically_long_consolidated_memory_slug.md';
  file(second,'memory_summary.md','v1\n## What’s in Memory\n- rollout_summaries/'+name+' — Printed cards; thread_id='+tid);
  const summary=(cwd,note)=>'thread_id: '+tid+'\r\nupdated_at: '+when+'\r\nrollout_path: /hidden/private\r\ncwd: '+cwd+'\r\ngit_branch: branch\r\n\r\n'+note+'\n';
  file(second,'rollout_summaries/'+name,summary(root,'Window checklist'));
  file(second,'rollout_summaries/2026-05-26T12-15-00-H9qa-other.md',summary(other,'Other checklist'));
  file(second,'rollout_summaries/handwritten.md',summary(root,'handwritten'));
  const v2=source.sources().filter(e=>e.dir===second);
  assert.equal(v2.length,2);
  const project=v2.find(s=>s.scope==='project'),global=v2.find(s=>s.scope==='global');
  assert.ok(project.label.includes('V2')&&project.available&&!project.enabled);
  await source.enable(project.key,yes);
  const rows=source.read(project.key).items;
  assert.deepEqual(rows.map(x=>x.value),['Window checklist']);
  assert.equal(rows[0].number,7);
  assert.throws(()=>source.read(global.key));
  await source.enable(global.key,yes);
  assert.deepEqual(source.read(global.key,'cards').items.map(x=>x.value),['Printed cards']);
  assert.equal(source.read(key,'Pecan').items.length,1);
});

test('profile overrides deduplicate by physical path and never merge distinct accounts or issue grants',async t=>{
  const {config,root,other,dir,home,file,codex,claude}=fixture(t);
  const alt=dir(home,'Codex B'),second=dir(home,'Claude B');
  file(alt,'memories/memory_summary.md','Separate plum');
  file(second,'projects/'+slug(root)+'/memory/MEMORY.md','Separate lime');
  const lib=library({...config,env:{CODEX_HOME:alt,CLAUDE_CONFIG_DIR:second}});
  for(const [name,base] of [['codex',alt],['codex',dir(home,'.codex')],['claude',second],['claude',dir(home,'.claude')]])lib.add(name,base);
  lib.add('claude',claude,'same',true);
  const rows=lib.sources();
  assert.equal(rows.filter(x=>x.provider==='codex').length,4);
  assert.equal(rows.filter(x=>x.provider==='claude').length,2);
  assert.equal(rows.filter(x=>x.dir===codex).length,2);
  assert(rows.every(x=>!x.enabled));
  const b=rows.find(x=>x.dir.startsWith(alt)&&x.scope==='global');
  await lib.enable(b.key,yes);
  assert.deepEqual(lib.read(b.key).items.map(x=>x.value),['Separate plum']);
  assert.throws(()=>lib.read(rows.find(x=>x.dir===codex).key));
  const custom=dir(home,'Claude effective memory directory');
  file(custom,'MEMORY.md','Unofficial path validated in client');
  lib.add('claude',custom,'custom',true);
  const c=lib.sources().find(x=>x.dir===custom);
  assert.ok(c.available&&!c.enabled&&c.scope==='mapped');
  await lib.enable(c.key,async text=>text.includes('/memory')&&text.includes(custom));
  assert.equal(lib.read(c.key,'path').total,1);
  for(const forbidden of [home,root,dir(home,'.ssh'),dir(home,'.claude','projects',slug(other),'memory'),dir(root,'memory')])
    assert.throws(()=>lib.add('claude',forbidden,'custom',true));
  assert.throws(()=>lib.add('codex',custom,'custom',true));
  assert.throws(()=>library({...config,root:path.parse(root).root}));
  assert.equal(slug('C:\\Work\\Book Club_2'),'C--Work-Book-Club-2');
  // Collision is why a slug cannot act as a project grant.
  assert.equal(slug('a.b'),slug('a-b'));
  const elsewhere=library({...config,root:other});
  const there=elsewhere.sources().find(x=>x.provider==='claude');
  assert.ok(there.available&&!there.enabled);
  await elsewhere.enable(there.key,yes);
  assert.equal(elsewhere.read(there.key,'Blue receipt').total,0);
  assert.throws(()=>elsewhere.read(c.key));
});

test('AGY checks workspace provenance again before quoting, keeps unknown scope separate and CLI unavailable',async t=>{
  const {find,source,root,other,file,agy}=fixture(t);
  const set=(...paths)=>file(agy,'metadata.json',JSON.stringify({title:'Mint ledger',summary:'Mint summary',
    references:paths.map(value=>({type:'workspace',value}))}));
  const p=find('agy','project'),g=find('agy','global'),cli=find('agy','cli');
  await source.enable(p.key,yes);await source.enable(g.key,yes);
  await assert.rejects(source.enable(cli.key,yes));
  assert.equal(source.read(p.key).total,0);
  assert.equal(source.read(g.key).total,3);
  set(root,other);
  assert.equal(source.read(p.key).total+source.read(g.key).total,0);
  set(root);
  const [result]=source.read(p.key,'cards').items;
  assert.equal(JSON.parse(source.resolve(p.key,result.id)).text,'Mint cards');
  set(other);
  assert.throws(()=>source.resolve(p.key,result.id));
  assert.equal(source.read(g.key).total,0);
  file(agy,'metadata.json','{"title":"a","title":"b","summary":"secret duplicate"}');
  const r=source.read(g.key);
  assert.ok(!r.total&&r.warnings.length);
});

test('revocation while reviewing, restart and same-length file change invalidate every outstanding quote',async t=>{
  const {source,config,note,find}=fixture(t);
  const {key}=find('claude','mapped');
  await assert.rejects(source.enable(key,async()=>{source.revoke(key);return true}));
  await source.enable(key,yes);
  const [item]=source.read(key,'Blue receipt').items;
  const next=library(config);
  assert.throws(()=>next.resolve(key,item.id));
  source.clear();assert.throws(()=>source.resolve(key,item.id));
  await source.enable(key,yes);
  assert.throws(()=>source.resolve(key,item.id));
  await source.enable(key,yes);
  const [fresh]=source.read(key,'Blue receipt').items;
  const stat=fs.statSync(note);
  fs.writeFileSync(note,fs.readFileSync(note,'utf8').replace('Blue receipt','Dark receipt'));
  fs.utimesSync(note,stat.atime,stat.mtime);
  assert.equal(source.read(key,'Dark receipt').total,1);
  assert.throws(()=>source.resolve(key,fresh.id));
  assert.equal(find('claude','mapped').enabled,false);
});

test('broken data, disguised credentials, oversized files and linked entries stay out of search',async t=>{
  const {home,source,claude,find,file,dir}=fixture(t);
  const body='---\nname: hidden\ntype: project\n---\nshould stay hidden\n';
  const outside=file(home,'another.md',body);
  fs.linkSync(outside,path.join(claude,'hard.md'));
  if(process.platform!=='win32')fs.symlinkSync(outside,path.join(claude,'follow.md'));
  file(claude,'auth.md',body);
  file(claude,'config.json',body);
  file(claude,'CLAUDE.md',body);
  file(claude,'a.md',body+'\ntoken=synthetic-only');
  file(claude,'b.md',body+'z'.repeat(270000));
  file(claude,'c.md',Buffer.concat([Buffer.from(body),Buffer.from([0xff])]));
  file(claude,'d.md','untyped should stay hidden');
  const {key}=find('claude','mapped');
  const opened=[],read=fs.openSync;
  t.mock.method(fs,'openSync',function(p,...args){opened.push(p);return read.call(fs,p,...args)});
  await source.enable(key,yes);
  const r=source.read(key,'hidden');
  assert(!r.total&&r.warnings.length);
  assert(!opened.some(n=>/auth\.md|another\.md|config\.json|CLAUDE\.md|hard\.md|follow\.md/.test(n)));
  fs.renameSync(claude,claude+' previous');
  dir(claude);file(claude,'MEMORY.md','replacement');
  assert.throws(()=>source.read(key));
  assert.equal(find('claude','mapped').enabled,false);
  fs.renameSync(claude,claude+' missing');
  assert.equal(find('claude','mapped').available,false);
});

test('one approved excerpt reaches only the named role, no echo, late receipt or redacted acceptance',async t=>{
  const {source,find,note}=fixture(t);
  const {base}=require('./fixtures/pi-quota-clock.cjs');
  const {execute}=require('../src/pi/ui.cjs');
  const {controller}=require('../src/pi/control.cjs');
  const config={project:'quote-once',routes:[{...base,id:'A',pool:'budget-a'},{...base,id:'B',pool:'budget-b',target:'claude'}]};
  const c=controller(config),calls=[];
  c.positions('lead','A');c.positions('lead.b','B');
  const r={config,c,submit(q,prior){
    const j=c.reserve({...q,viaPi:true},prior);
    assert.ok(c.claim(j.id)&&c.permit(j.id));
    calls.push(j);
    return c.receive(j.id,{state:'returned',output:'CLI echoes '+j.prompt,diff:j.prompt});
  }};
  const {key}=find('claude','mapped');
  const select=async()=>{
    await source.enable(key,yes);
    const [x]=source.read(key,'Blue receipt').items;
    return ()=>source.resolve(key,x.id);
  };
  const run=(material,confirm=yes,line='@Lead 请核对')=>execute(r,'default',line,confirm,()=>true,{material,privateContext:true});
  for(const bad of ['交给两人','@Lead 和 @Claude 各自检查','@Lead 先查，失败才交给 @Claude','/summon status'])
    await assert.rejects(run(await select(),yes,bad));
  await assert.rejects(run(await select(),async()=>false));
  let asked=0;
  await assert.rejects(execute(r,'default','@Lead 请核对',async()=>{asked++;return false},()=>true,
    {material:await select(),privateContext:true,access:'full'}),/已拒绝引用/);
  assert.equal(asked,1);
  assert.equal(calls.length,0);
  await assert.rejects(run(await select(),async()=>{source.revoke(key);return true}));
  await assert.rejects(run(await select(),async()=>{fs.appendFileSync(note,'\nnew line');return true}));
  assert.equal(calls.length,0);
  const result=await run(await select(),async (title,details)=>{
    assert.match(title,/Blue receipt/);assert.match(details,/lead · A · codex/);
    assert.doesNotMatch(details,/new line|Outside|Blue source/);
    return true;
  });
  const [j]=calls;
  assert.equal(j.position,'lead');
  assert.match(j.prompt,/Blue receipt/);
  assert.doesNotMatch(result,/Blue receipt/);
  assert.equal(calls.length,1);
  c.receive(j.id,{state:'returned',output:'late Blue receipt'});
  const after=c.job(j.id);
  assert.equal(after.privateContext,true);
  assert.doesNotMatch(JSON.stringify([after,c.board(),c.status()]),/Blue receipt|late Blue|reading\.md/);
  for(const op of ['candidate','stage','review','verification'])assert.throws(()=>c[op](j.id,after),/不留存正文/);
  for(const file of fs.readdirSync(process.env.SUMMON_ROOM_HOME)){
    const name=path.join(process.env.SUMMON_ROOM_HOME,file);
    if(fs.lstatSync(name).isFile())assert(!fs.readFileSync(name).includes('Blue receipt'));
  }
});

test('native window state drops pending, selected and consumed ids when changing project or group',async t=>{
  const {home,root}=fixture(t);
  const {memoryPanel}=require('../src/pi/desktop-memory.cjs');
  t.mock.method(os,'homedir',()=>home);
  const frames=[],panel=memoryPanel({project:'desk',projectRoot:root},m=>frames.push(m));
  const invoke=(op,id,arg='')=>{panel.act({op,id,arg});return frames.at(-1)};
  const row=invoke('open').items.find(x=>x.title.includes('Claude'));
  assert.ok(row&&!row.enabled);
  await panel.grant(row.key)(yes);
  const get=()=>{
    const r=invoke('read',row.key,'Blue receipt');
    assert.equal(r.items.length,1);
    const item=r.items[0].key;
    assert.equal(invoke('preview',item).body,'Blue receipt');
    return invoke('cite',item).id;
  };
  const one=get(),resolve=panel.take(one);
  assert.match(resolve(),/Blue receipt/);
  assert.throws(()=>panel.take(one)());
  invoke('revoke',row.key);
  assert.throws(resolve);
  await panel.grant(row.key)(yes);
  const two=get();
  panel.reset();
  assert.throws(()=>panel.take(two)());
  assert.ok(invoke('open').items.every(x=>!x.enabled&&x.key!==row.key));
  await assert.rejects(panel.grant(row.key)(yes));
});
