'use strict';
// Offline. No provider process is started. Only random test homes are touched.
const test=require('node:test'),assert=require('node:assert/strict');
const {tmpdir}=require('node:os'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=fs.mkdtempSync(path.join(tmpdir(),'summon-rules18-'));
const here=name=>path.join(root,name);
process.env.SUMMON_ROOM_HOME=here('ledger');
process.env.SUMMON_LOCAL_CONFIG=here('empty.json');
fs.writeFileSync(process.env.SUMMON_LOCAL_CONFIG,'{}');
const db=require('../src/room.cjs'),{run}=require('../src/background.cjs');
const {hash,tx}=require('../src/store.cjs');
const cli=require('../src/summon.cjs'),media=require('../src/media.cjs');
const raw=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9lRacAAAAASUVORK5CYII=','base64');
const file=(name,data)=>{fs.writeFileSync(here(name),data);return {file:here(name)}};
const imgs=[file('ref-secret.png',raw),file('cropped.png',Buffer.concat([raw,Buffer.from('2')]))];
const note=file('AGENTS.md','NOT-SELECTED-AGENTS-911');
const extras=[file('unused.png',Buffer.concat([raw,Buffer.from('3')])),note];
const forbidden=['NOT-SELECTED-AGENTS-911','ref-secret.png','PRIOR-CRITIQUE','asset2.png','asset3.md','AGENTS.md'];
const boundary={id:'freeze',layer:'episode',kind:'boundary',text:'只读，禁止修改冻结片段。'};
const intent={id:'tone',layer:'series',kind:'creative',text:'保留平涂和青蓝色。'};
const task={id:'order',layer:'task',kind:'creative',text:'请只建议构图。'};
const assets=imgs.map((f,i)=>({name:'asset'+i+'.png',sha256:hash(fs.readFileSync(f.file)),purpose:i?'palette':'layout'}));
const spec=blind=>({mode:blind?'blind':'guided',required:['freeze'],selected:blind?[boundary]:[intent,boundary,task],
  assets:assets.map(a=>blind?{...a,purpose:'observe'}:{...a})});
const q0={authorized:true,mode:'creative',target:'claude',model:'claude-opus-5-6',effort:'high',id:'one',local_reason:'local_files',
  no_extra_cost_confirmed:true,credits_off_confirmed:true,prompt:'请提出两点建议。',include:assets.map(a=>a.name)};
const open=(opts={})=>run('open',{authorized:true,files:[...imgs,...extras],required_rules:['freeze'],...opts});
function make(room,id,blind=false,target='claude'){
  return {...q0,id,room:room.room,revision:room.revision,project:spec(blind),prompt:blind?undefined:q0.prompt,
    target,model:target==='claude'?q0.model:'gemini-4-neon-high'};
}
function wire(q){
  const ticket=db.grant(q,true);
  assert.ok(ticket.ticket);
  const {request,files,ops}=db.claim(ticket,true);
  const cwd=fs.mkdtempSync(here('isolated-')),staged=[];
  const envelope={...request,share:{files,ops}};
  const cmd=cli.command(envelope,cwd);
  media.prepare(envelope,cwd,cmd,staged);
  assert.equal(ops.length,0);
  assert.equal(request.context.length,0);
  const record={input:cmd.input,args:cmd.args};
  if(q.target==='agy'){
    record.settings=JSON.parse(fs.readFileSync(cmd.settings));record.cwd=cwd;
    assert.equal(record.settings.useG1Credits,false);
    assert.equal(record.settings.allowNonWorkspaceAccess,false);
    assert.deepEqual(record.settings.permissions.allow,files.map(f=>'read_file('+path.join(cwd,f.name).replace(/^[A-Za-z]:/,'').replaceAll('\\','/')+')'));
    for(const f of files)assert.equal(hash(fs.readFileSync(path.join(cwd,f.name))),f.sha256);
  }else{
    assert.ok(cmd.args.includes('--no-session-persistence'));
    assert.ok(cmd.args.includes('--restricted'));
    assert.equal(cmd.args[cmd.args.indexOf('--tools')+1],'');
  }
  assert.deepEqual(fs.readdirSync(cwd).sort(),q.target==='agy'?['asset0.png','asset1.png']:[]);
  for(const value of forbidden)assert.ok(!cmd.input.includes(value));
  const result=db.finish(ticket,{state:'returned',output:'PRIOR-CRITIQUE'},true);
  assert.equal(result.project.reading,'unverified');
  assert.equal(result.project.compliance,'unverified');
  return record;
}
for(const blind of [false,true])test('preview matches isolated CLI inputs for '+(blind?'blind':'guided'),async()=>{
  const r=await open(),q=make(r,blind?'blindc':'guidedc',blind),a=make(r,blind?'blinda':'guideda',blind,'agy');
  const preview=await run('project_preview',q),second=await run('project_preview',a);
  assert.equal(preview.state,'preview');
  assert.equal(preview.digest,second.digest);assert.equal(preview.prompt,second.prompt);
  assert.notEqual(preview.pin,second.pin);
  assert.equal(preview.prompt.includes(intent.text),!blind);
  assert.ok(preview.prompt.includes(boundary.text));
  assert.equal(preview.prompt.includes('palette'),!blind);
  const claude=wire({...q,project_pin:preview.pin}),agy=wire({...a,project_pin:second.pin});
  assert.equal(JSON.parse(claude.input).message.content.at(-1).text,preview.prompt);
  assert.ok(JSON.parse(agy.input).message.content.endsWith(preview.prompt));
  const checkPair={prompt:preview.prompt,assets:assets.map(({name,sha256})=>({name,sha256})),
    forbidden:blind?[...forbidden,intent.text,q0.prompt,task.text]:forbidden,claude,agy};
  if(process.env.SUMMON_TEST_WIRE_OUT)fs.writeFileSync(path.join(process.env.SUMMON_TEST_WIRE_OUT,blind?'blind.json':'guided.json'),
    JSON.stringify(checkPair),{flag:'wx'});
  const status=await run('status',q);
  assert.equal(status.turns.length,2);
  for(const t of status.turns){
    assert.equal(t.project.digest,preview.digest);
    assert.equal(t.project.transmission,'provider_returned');
  }
  const result=await run('result',q);
  assert.equal(result.project.pin,preview.pin);
  await run('close',q);
  const trace=await run('trace',q);
  assert.equal(trace.turns[1].project.digest,second.digest);
  assert.ok(!JSON.stringify(trace).includes(boundary.text));
});
test('pinned requirements cannot be erased and errors do not spend a call',async()=>{
  const r=await open({budget:1,required_rules:['freeze','tone']});
  const q=make(r,'amend');
  const noRules={...q,project:undefined,required_rules:[]};
  assert.deepEqual((await run('project_preview',noRules)).missing,['freeze','tone']);
  assert.throws(()=>db.grant(noRules,true),/missing_required_rules/);
  const bad={...q,project:{...q.project,required:[],selected:[boundary]}};
  assert.deepEqual((await run('project_preview',bad)).missing,['tone']);
  assert.throws(()=>db.grant(bad,true),/missing_required_rules/);
  assert.throws(()=>db.grant(q,true),/project_preview_required/);
  const pin=(await run('project_preview',q)).pin;
  for(const variant of [{prompt:'new'},{effort:'low'},{model:'other'},{project:{...q.project,assets:assets.map(a=>({...a,purpose:'style'}))}}]){
    assert.throws(()=>db.grant({...q,...variant,project_pin:pin},true),/project_preview_required/);
  }
  assert.equal((await run('status',q)).budget.used,0);
  wire({...q,project_pin:pin});
  assert.equal((await run('status',q)).budget.used,1);
  assert.throws(()=>db.grant({...q,id:'missingbill',no_extra_cost_confirmed:false,project_pin:pin},true),/billing_unverified/);
});
test('changed rules or asset purpose cannot reuse prior result or similar hints',async()=>{
  const r=await open(),q=make(r,'edition');
  const p=await run('project_preview',q);wire({...q,project_pin:p.pin});
  const reorder={...q,project:{...q.project,assets:[...assets].reverse(),selected:[...q.project.selected].reverse()}};
  assert.equal((await run('project_preview',reorder)).pin,p.pin);
  assert.equal(db.grant({...reorder,project_pin:p.pin},true).state,'duplicate');
  let i=0;
  for(const project of [{...q.project,selected:[boundary,task]},{...q.project,assets:[{...assets[0],purpose:'observe'},assets[1]]}]){
    const next={...q,project};
    const v=await run('project_preview',next);assert.notEqual(v.digest,p.digest);
    next.project_pin=v.pin;
    assert.equal(db.grant(next,true).state,'conflict');
    next.id='revision'+(++i);
    assert.equal((await run('find',next)).state,'miss');
    wire(next);
  }
});
test('blind input rejects history, scripts, unselected files, tool and privilege requests',async()=>{
  const r=await open(),q=make(r,'blind-input',true);
  const reject=patch=>assert.rejects(run('project_preview',{...q,...patch}));
  for(const patch of [{blind:false},{parent:'parent'},{resume:1},{children:{limit:1}},{prompt:'intent'},{generation:'x'},
    {ops:['version']},{simulation:{}},{feedback:['old']},{context:['old']},{checkpoint:'old'},{history:'old'},{share:{}},
    {mode:'raw'},{target:'codex'},{remote:{}},{file:'file'},{project:spec(false)},{include:['asset2.png']},
    {project:{...q.project,selected:[boundary,intent]}},{project:{...q.project,assets}},
    {project:{...q.project,tools:true}},{include:['asset0.png','asset0.png']},{include:[]},
    {include:['asset3.md'],project:{...q.project,assets:[{name:'asset3.md',purpose:'observe',sha256:r.manifest[3].sha256}]}}]){
      // A guided spec with no task also fails.
      await reject(patch);
  }
  const p=await run('project_preview',q);
  assert.throws(()=>db.grant({...q,project_pin:p.pin,feedback:['old']},true),/blind_leak/);
  assert.throws(()=>db.grant({...q,project_pin:p.pin,local_reason:undefined},true),/cloud_required/);
  assert.equal((await run('status',q)).turns.length,0);
});
test('once preview binds current bytes and leaves anonymous lookup isolated',async()=>{
  const q={...q0,id:'once-case',files:imgs,include:undefined,project:spec(false),lookup_only:true};
  const p=db.project_preview(q);
  const request={...q,project_pin:p.pin};
  assert.equal((await db.once(request)).state,'miss');
  await assert.rejects(db.once({...request,files:[imgs[1],imgs[0]]}),/project_asset_mismatch/);
  await assert.rejects(db.once({...request,prompt:'changed'}),/project_preview_required/);
  await assert.rejects(db.once({...request,files:[...imgs,note]}),/project_asset_mismatch/);
  await assert.rejects(db.once({...request,project:undefined}),/invalid_project_rules/);
  assert.throws(()=>db.project_preview({...q,authorized:false}));
  const b={...q,prompt:undefined,project:spec(true)};
  assert.equal((await db.once({...b,project_pin:db.project_preview(b).pin})).state,'miss');
  const standalone=JSON.parse(execFileSync(process.execPath,[path.resolve(__dirname,'../src/room.cjs'),'project_preview'],
    {cwd:root,input:JSON.stringify(q),encoding:'utf8'}));
  assert.equal(standalone.pin,p.pin);
});
test('unconfigured room remains unchanged and blind leak filters are fail closed',async()=>{
  const r=await open({required_rules:[]}),q=make(r,'legacy');
  delete q.project;
  const t=db.grant(q,true),{request,files}=db.claim(t,true);
  assert.equal(request.prompt,q0.prompt);assert.equal(files.length,2);
  assert.ok(!('project' in JSON.parse(JSON.stringify(request))));
  db.finish(t,{state:'returned',output:'legacy'},true);
  assert.ok(!(await run('status',q)).turns[0].project);
  const m=make(r,'unsafe');
  for(const text of ['https://private.invalid/', 'Bearer abcdefghij0123456789','C:\\Users\\fixture\\doc.txt']){
    await assert.rejects(run('project_preview',{...m,project:{...m.project,selected:[{...boundary,text}]}}),/unsafe_project_rules/);
  }
  assert.equal((await run('status',q)).turns.length,1);
  assert.ok(!JSON.stringify(tx(get=>get('background:'+r.room),true)).includes(q0.prompt));
});
test.after(()=>{
  const base=path.resolve(tmpdir());
  if(path.dirname(path.resolve(root))===base&&path.basename(root).startsWith('summon-rules18-')
    &&!fs.lstatSync(root).isSymbolicLink())fs.rmSync(root,{recursive:true});
});
