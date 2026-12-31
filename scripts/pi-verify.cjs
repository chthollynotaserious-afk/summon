#!/usr/bin/env node
'use strict';
// Operator-only adapter to Node's existing test runner. A reviewed suite and
// its dependencies are trusted code. An isolated home is not an OS sandbox.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFile}=require('node:child_process');
const {hash,check}=require('../src/store.cjs');
// Preload in the existing one-shot test process. Fingerprint the bytes
// supplied by Node, not a directory listing or a guess at require() syntax.
if(process.execArgv.includes('--test')&&process.execArgv.includes(__filename)&&process.env.SUMMON_TEST_SUITE){
  const entry=process.env.SUMMON_TEST_SUITE,dir=path.dirname(entry);
  const files=[],{fileURLToPath}=require('node:url'),manifest=path.resolve('suite-inputs.json');
  require('node:module').registerHooks({load(url,context,next){
    const loaded=next(url,context);
    if(url.startsWith('file:')&&loaded.source!=null){
      const name=path.relative(dir,fileURLToPath(url));
      if(!path.isAbsolute(name)&&!name.startsWith('..'+path.sep))
        files.push([name,hash(Buffer.from(loaded.source))]);
    }
    return loaded;
  }});
  process.on('exit',()=>fs.writeFileSync(manifest,JSON.stringify(files),{flag:'wx'}));
}
async function run([id,file,suite,profile='',...rest],host){
  const {readConfig}=require('../src/pi/config.cjs'),{controller}=require('../src/pi/control.cjs');
  check(!rest.length&&id,'expected job and reviewed suite');
  const script=require('../src/pi/artifact.cjs').reviewedSuite({file,sha256:suite,profile});
  const c=host||controller(readConfig());
  const item=c.verification(id,undefined,{suite,profile});
  let failure;
  try{
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'pi-suite-'));
    const env={HOME:home,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home,TMP:home,TEMP:home,TMPDIR:home,
      SUMMON_TEST_SUITE:script,SUMMON_TEST_PRODUCT:item.file,SUMMON_TEST_SHA256:item.sha256,SUMMON_TEST_GOAL:item.goal,
      SUMMON_TEST_PROFILE:profile,SUMMON_TEST_MATERIAL:item.material,PI_OFFLINE:'1',TZ:'UTC',
      ...(item.choice?{SUMMON_TEST_CHOICE:item.choice,SUMMON_TEST_SOURCES_SHA256:item.sources}:{})};
    if(process.platform==='win32'){
      env.SystemRoot=process.env.SystemRoot;env.WINDIR=env.SystemRoot;
      env.Path=path.join(env.SystemRoot,'System32');
    }
    const start=performance.now();
    const args=['--test','--experimental-test-isolation=none','--test-reporter=tap','--require',__filename,script];
    const p=await new Promise(resolve=>execFile(process.execPath,args,
      {cwd:home,env,encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:1024*1024},
      (error,stdout)=>resolve({error,stdout})));
    const text=(p.stdout||'').replace(/\r\n/g,'\n');
    // Never forward arbitrary diagnostics from a project suite to the model.
    const stats=/\n# tests (\d+)\n# suites \d+\n# pass (\d+)\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms [\d.]+\s*$/.exec(text);
    const names=[...text.matchAll(/^ok \d+ - ([\w.-]{1,128})[ \t]*$/gm)].map(m=>m[1]);
    const products=[...text.matchAll(/^# summon-product ([a-f0-9]{64})[ \t]*$/gm)].map(m=>m[1]);
    const failed=[...text.matchAll(/^not ok (\d+) - /gm)].slice(0,12).map(m=>Number(m[1])).filter(Number.isSafeInteger);
    failure={log:hash(text),failed};
    const passed=Number(stats?.[2]);
    check(!p.error&&stats&&passed===Number(stats[1])&&passed>0&&products.length===1&&
      names.includes('run')&&hash(fs.readFileSync(script))===suite,'product tests failed or incomplete');
    const seen=JSON.parse(fs.readFileSync(path.join(home,'suite-inputs.json'),'utf8'));
    const main=path.basename(script);
    check(seen.some(([name,digest])=>name===main&&digest===suite),'verify the loaded suite');
    const files=seen.filter(([name])=>name!==main);
    const relative=path.relative(path.resolve(__dirname,'..'),script);
    const inputs={node:process.version,files};
    // A bundled standalone suite remains locatable without persisting a local
    // absolute path. Other multi-file suites use the operator's active preset.
    if(files.length&&!path.isAbsolute(relative)&&!relative.startsWith('..'+path.sep))inputs.bundled=relative;
    require('../src/pi/artifact.cjs').checkInputs(inputs,script);
    const log=hash(text);
    const receipts=[...text.matchAll(/^# summon-independent ([a-f0-9]{64}) ([a-f0-9]{64})(?: ([a-z]+(?:,[a-z]+){0,4}))?[ \t]*$/gm)];
    const independent=receipts.length===1&&receipts[0][1]===item.sha256?receipts[0][2]:undefined;
    const reviewers=independent&&receipts[0][3]?.split(',').sort().join(',');
    const review=c.verification(id,{nonce:item.nonce,suite,profile,log,names,passed,product:products[0],independent,reviewers,inputs});
    return {state:'verified',product:item.sha256,suite,profile,log,passed,ms:Math.round(performance.now()-start),review};
  }catch(e){
    try{c.verification(id,{nonce:item.nonce,failed:true,failure})}catch{} // Superseded, never reinstate an old result.
    throw e;
  }
}
if(require.main===module)run(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r))).catch(e=>{
  const reason=e.constructor===Error&&/^[\w .,-]{1,150}$/.test(e.message)?e.message:'invalid job, suite or ledger';
  console.error(reason);process.exitCode=1;
});
module.exports={run};
