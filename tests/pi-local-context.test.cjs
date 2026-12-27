'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const test=require('node:test'),assert=require('node:assert/strict');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'pi-context-'));
process.env.SUMMON_ROOM_HOME=path.join(home,'ledger');
const {contextReader}=require('../src/pi/local-context.cjs');
const {fixture}=require('./fixtures/local-context.cjs');
const {runtime}=require('../src/pi/runtime.cjs');
const {command}=require('../src/pi/commands.cjs');
const {execute}=require('../src/pi/ui.cjs');
const yes=async()=>true;
function setup(project){
  const dir=path.join(home,project);fs.mkdirSync(dir);
  const f=fixture(dir,project);
  return {...f,local:contextReader(project,f.manifest)};
}
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
test('no discovery, no writes, per-provider and per-kind opt-in, progress contains no transcript',async()=>{
  const {manifest,root,local,sources}=setup('isolate');
  assert.deepEqual(contextReader('isolate').sources(),[]);
  assert.throws(()=>contextReader('other',manifest).sources(),/不可用/);
  assert.equal(local.sources().filter(x=>x.enabled).length,0);
  const snapshot=()=>fs.readdirSync(root).map(f=>[f,fs.readFileSync(path.join(root,f),'utf8'),fs.statSync(path.join(root,f)).mtimeMs]);
  const before=snapshot();
  for(const p of Object.keys(sources)){
    await assert.rejects(local.enable(p,'work',async()=>false));
    await assert.rejects(local.enable(p,'work',async()=>{local.revoke(p,'work');return true}));
    assert.throws(()=>local.read(p,'work'));
    await local.enable(p,'work',yes);
    assert.throws(()=>local.read(p,'memory'));
    const v=local.read(p,'work');
    assert.ok(Date.parse(v.updated));assert.equal(v.provider,p);
    assert.doesNotMatch(JSON.stringify(v),/PRIVATE_TEST/);
    if(p==='agy')assert.deepEqual([v.done,v.active,v.total],[1,1,3]);
    else assert.equal(v.activity,'回合结束');
    await local.enable(p,'memory',yes);
    const x=local.read(p,'memory','英镑');
    assert.equal(x.items.length,1);assert.equal(x.items[0].value,p+' 使用英镑显示');
    local.revoke(p,'memory');assert.throws(()=>local.read(p,'memory'));
    await local.enable(p,'memory',yes);
    assert.throws(()=>local.read(p,'memory','',x.items[0].id));
    local.revoke(p,'work');assert.throws(()=>local.read(p,'work'));
  }
  assert.deepEqual(snapshot(),before);
});
test('mixed cwd, relocation, missing files, symlinks, credential markers and manifest drift fail closed',async()=>{
  const {manifest,root,local,sources,write}=setup('scope');
  for(const p of Object.keys(sources)){
    await local.enable(p,'work',yes);await local.enable(p,'memory',yes);
    const file=path.join(root,sources[p].work);
    if(p!=='agy')fs.appendFileSync(file,JSON.stringify(p==='codex'?
      {type:'turn_context',payload:{cwd:home}}:{type:'relocated',relocatedCwd:home}));
    else fs.renameSync(file,file+'.old');
    assert.throws(()=>local.read(p,'work'),/不可用/);
    write(sources[p].memory,'safe text\npassword: SYNTHETIC\n');
    assert.throws(()=>local.read(p,'memory'),/不可用/);
    write(sources[p].memory,'restored');
    assert.equal(local.read(p,'memory').items[0].value,'restored');
  }
  const target=path.join(root,'CLAUDE.md');
  fs.unlinkSync(target);
  if(process.platform==='win32')fs.linkSync(path.join(root,'GEMINI.md'),target);
  else fs.symlinkSync(path.join(root,'GEMINI.md'),target);
  assert.throws(()=>local.read('claude','memory'));
  fs.appendFileSync(manifest,' ');
  assert.throws(()=>local.read('codex','memory'));
  assert.ok(local.sources().every(x=>!x.enabled));
  write('local.json',JSON.stringify({project:'scope',root,sources:{codex:{memory:'../AGENTS.md'}}}));
  await assert.rejects(local.enable('codex','memory',yes));
  assert.throws(()=>local.read('codex','memory'));
});
test('quoted fragment binds to the selected receiver and is rechecked after the question',async()=>{
  const {manifest,write}=setup('cite');
  const old=process.env.SUMMON_PI_CONTEXT;
  process.env.SUMMON_PI_CONTEXT=manifest;
  const r=runtime({project:'cite',routes:[{id:'A',target:'codex',location:'cloud',authorized:true,
    billing:'subscription',online:true,tools:['text'],model:'test',effort:'low'}]});
  if(old===undefined)delete process.env.SUMMON_PI_CONTEXT;else process.env.SUMMON_PI_CONTEXT=old;
  r.c.positions('lead','A');
  const calls=[];
  r.submit=async q=>{
    const j=r.c.reserve({...q,viaPi:true});assert.ok(r.c.claim(j.id)&&r.c.permit(j.id));
    calls.push(j);return r.c.receive(j.id,{state:'returned',output:'ok'});
  };
  const dispatch=(line,confirm=yes)=>execute(r,'default',line,confirm,()=>true);
  await command(r,'context enable claude memory',yes);
  const selected=()=>r.local.read('claude','memory','英镑').items[0].id;
  const cite=()=>'/summon cite claude '+selected()+' lead 核查';
  let questions=0;
  await assert.rejects(dispatch(cite()+' @Lead 和 @Claude 不要并行',async()=>{questions++;return true}),/分步/);
  assert.equal(questions,0);assert.equal(calls.length,0);
  await assert.rejects(dispatch(cite(),async()=>false));
  await assert.rejects(dispatch(cite(),async()=>{r.local.revoke('claude','memory');return true}));
  await command(r,'context enable claude memory',yes);
  await assert.rejects(dispatch(cite(),async()=>{write('CLAUDE.md','不同版本 英镑');return true}));
  assert.equal(calls.length,0);
  await dispatch('@Lead 正常任务');
  assert.doesNotMatch(calls[0].prompt,/英镑/);
  await command(r,'close 1',yes);
  write('CLAUDE.md','独立一行\n只选英镑\n不应外发');
  await dispatch(cite(),async(msg,details)=>{
    assert.match(msg,/A · codex/);assert.match(details,/只选英镑/);return true;
  });
  assert.equal(calls.length,2);
  assert.equal(calls[1].target,'codex');
  assert.match(calls[1].prompt,/只选英镑/);assert.doesNotMatch(calls[1].prompt,/不应外发|独立一行/);
  assert.doesNotMatch(JSON.stringify(r.c.job(2)),/只选英镑/);
});
