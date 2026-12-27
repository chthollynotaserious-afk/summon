#!/usr/bin/env node
'use strict';
// Run only against an unpacked local build. Verify the example against the
// checkout before constructing a *temporary*, offline test-only trust root.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const checkout=path.resolve(__dirname,'..'),win=process.platform==='win32';
assert.equal(process.argv.length,3,'node tests/package-desktop.cjs <unpacked Summon directory>');
const app=fs.realpathSync.native(process.argv[2]);
const file=name=>path.join(app,name);
assert.equal(path.basename(app),'Summon');
const digest=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const manifest=new Set();
for(const row of fs.readFileSync(file('MANIFEST.sha256'),'utf8').trimEnd().split('\n')){
  const [,sha,name]=/^([0-9a-f]{64})  ([a-zA-Z0-9_./-]+)$/.exec(row);
  assert(!manifest.has(name)&&!name.startsWith('/')&&!name.split('/').includes('..'));
  assert.equal(fs.realpathSync.native(file(name)),file(name));
  assert.equal(digest(file(name)),sha,name);
  manifest.add(name);
  if(/^(?:src|scripts|plugins|config)\//.test(name))assert.equal(digest(path.join(checkout,name)),sha,name);
}
assert(manifest.has(win?'Summon.exe':'Summon'));
for(const required of ['scripts/pi-clients.cjs','scripts/example-cli-bridge.cjs','config/pi.clients.example.json',
  'src/pi/windows-text.cjs','scripts/pi-windows.cjs','scripts/pi-doctor.cjs',
  'src/pi/chat-view.cjs','src/pi/receipts.cjs','src/pi/conversation.cjs',
  'README.md','README.en.md','src/pi/runtime.cjs','src/pi/demo.cjs','src/pi/ui.cjs','src/pi/desktop.cjs','licenses/Cargo.lock','licenses/crates.txt']){
  assert(manifest.has(required),required);
}
for(const [name,src] of [['README.md','TRIAL.md'],['README.en.md','README.en.md'],['licenses/Cargo.lock','Cargo.lock']])
  assert.equal(digest(file(name)),digest(path.join(checkout,'desktop',src)),name);
for(const notice of ['LICENSE','licenses/third-party.txt','licenses/rust-library.txt',...(win?['licenses/mingw-w64.txt']:[])])
  assert(manifest.has(notice)&&fs.statSync(file(notice)).size>0,notice);
assert.equal(manifest.has('runtime/node.exe'),manifest.has('runtime/LICENSE.txt'));
const files=fs.readdirSync(app,{recursive:true,withFileTypes:true}).filter(entry=>!entry.isDirectory());
assert(files.every(entry=>entry.isFile()));
assert.equal(files.length,manifest.size+1);
assert(![...manifest].some(name=>/\.html?$|\.sqlite|browser\.cjs|node_modules|\.env|^ui\//i.test(name)));
console.log('PASS archive manifest and source parity',manifest.size+1,'files');

const base=fs.mkdtempSync(path.join(os.tmpdir(),'Summon offline trial '));
async function smoke(){
  for(const k of Object.keys(process.env))if(k.startsWith('SUMMON_'))delete process.env[k];
  const home=path.join(base,'Green'),script=path.join(base,'bridge.cjs');
  fs.mkdirSync(home,{mode:0o700});
  const {env}=process;
  Object.assign(env,{HOME:base,USERPROFILE:base,SUMMON_ROOM_HOME:path.join(base,'ledger'),
    SUMMON_PI_CONFIG:path.join(base,'project.json'),SUMMON_PI_CLIENTS:path.join(base,'clients.json'),
    SUMMON_PI_SUBSCRIPTION:'no-overage'});
  const write=(p,obj)=>fs.writeFileSync(p,JSON.stringify(obj),{mode:0o600,flag:'wx'});
  const project='offline-check';
  write(env.SUMMON_PI_CONFIG,{project,routes:[]});
  const sample=JSON.parse(fs.readFileSync(file('config/pi.clients.example.json'),'utf8'));
  const cli=sample.clients[1];
  assert.equal(cli.enabled,false);
  assert.equal(cli.protocol,'json-v1');
  const executable=fs.realpathSync.native(process.execPath);
  const copy=manifest.has('runtime/node.exe');
  if(copy){
    assert.equal(digest(executable),digest(file('runtime/node.exe')));
    fs.copyFileSync(file('runtime/node.exe'),path.join(base,'node.exe'));
    fs.copyFileSync(file('runtime/LICENSE.txt'),path.join(base,'LICENSE.txt'));
  }
  fs.copyFileSync(file('scripts/example-cli-bridge.cjs'),script);
  write(env.SUMMON_PI_CLIENTS,{version:1,project,clients:[{...cli,enabled:true,readOnly:true,
    subscription:'no-overage',script,home,executable:copy?path.join(base,'node.exe'):executable}]});
  function tool(op,...args){
    const result=spawnSync(process.execPath,[file('scripts/pi-clients.cjs'),op,env.SUMMON_PI_CLIENTS,...args],
      {cwd:app,encoding:'utf8',timeout:30000,shell:false});
    assert.equal(result.status,0,result.stderr);
    return result.stdout;
  }
  const preview=tool('review');
  assert.match(preview,/lab-green\.standard green json-v1 sample medium/);
  const [,proof]=/SHA256 ([0-9a-f]{64})/.exec(preview);
  tool('trust',proof);
  const load=name=>require(file('src/pi/'+name+'.cjs'));
  const client=load('runtime').runtime(load('config').readConfig());
  const send=(line,approve)=>load('ui').execute(client,'default',line,approve,()=>true);
  await send('/summon slot set lead lab-green.standard',async msg=>msg.includes('Lab'));
  const line='@Lead 数一下这行文字';
  await assert.rejects(send(line,async()=>false),/未授权/);
  assert.equal(client.c.board().jobs.length,0);
  let n=0;
  await send(line,async(msg,full)=>{
    assert(msg.includes(line)&&msg.includes('profile green')&&full.includes(line));
    n=Buffer.byteLength(full.slice(full.indexOf('\n',full.indexOf('\n')+1)+1));
    return true;
  });
  const timeout=Date.now()+30000;
  let j;
  do{
    j=client.c.job(1);
    if(!['reserved','running'].includes(j.state))break;
    await delay(70);
  }while(Date.now()<timeout);
  assert.equal(j.state,'returned',j.reason);
  assert.equal(j.output,'Offline bridge received '+n+' UTF-8 bytes.');
  assert.equal(client.c.board().jobs.length,1);
  await send('/summon close 1',async()=>true);
  assert(client.c.job(1).closed);
  console.log('PASS packaged review, trust, Lead, refusal, one matching UTF-8 byte count and close');
}
smoke().finally(()=>fs.rmSync(base,{recursive:true,force:true}));
