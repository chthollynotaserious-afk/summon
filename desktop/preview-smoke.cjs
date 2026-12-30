const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process');
const assert=require('node:assert/strict');
const app=process.cwd();
assert.equal(fs.readFileSync('PREVIEW-VERSION','utf8').trim(),'2.0.0-snapshot.1');
assert(!fs.existsSync('UPDATE.json'));
assert(!fs.existsSync('config'));
// Resolve the Lead policy from the extracted app, never from the checkout.
assert(require(path.join(app,'src','wish.cjs')).leadPolicy().trim());
function environment(){
 const home=fs.mkdtempSync(path.join(path.dirname(app),'fresh-'));
 const env={};
 for(const k of ['SystemRoot','WINDIR','COMSPEC','SystemDrive','OS','PATHEXT'])if(process.env[k])env[k]=process.env[k];
 return {...env,HOME:home,USERPROFILE:home,TEMP:home,TMP:home,Path:path.join(env.SystemRoot,'System32'),APPDATA:home,LOCALAPPDATA:home,
 SUMMON_ROOM_HOME:path.join(home,'forbidden'),SUMMON_PI_CONFIG:path.join(home,'nonexistent.json'),SUMMON_PI_CLIENTS:path.join(home,'no.json')};
}
async function scenario(mode){
 const env=environment();
 const home=env.HOME;
 const test=path.join(home,'inspect.cjs');
 fs.writeFileSync(test,'('+(function observe(){
 const cp=require('node:child_process'),spawn=cp.spawn;
 const assert=require('node:assert/strict');
 assert.equal(require('node:os').homedir(),process.env.USERPROFILE);
 cp.spawn=(file,args,opts)=>{
   assert.deepEqual(args,['--attached']);
   const gui=spawn(file,args,{...opts,windowsHide:true});
   const write=gui.stdin.write.bind(gui.stdin);
   let state=false,choice=false,update=false,done=false;
   gui.stdin.write=(line,...more)=>{
     const x=JSON.parse(line);
     if(x.kind==='update')update=!x.enabled&&!x.available;
     if(x.kind==='state')state=x.jobs.length===0&&(process.argv.includes('--demo')?x.demo:!x.demo&&!x.desk);
     if(x.kind==='catalog')choice=x.stage==='choose'&&x.items.length===0;
     const result=write(line,...more);
     if(state&&update&&(choice||process.argv.includes('--demo'))&&!done){
       done=true;setTimeout(()=>gui.stdout.emit('data',JSON.stringify({action:'shutdown',seq:100000,group:'default',confirmed:true})+'\n'),850);
     }
     return result;
   };
   gui.on('exit',code=>{if(code!==0||!done)process.exitCode=4});
   setTimeout(()=>{if(!done){gui.kill();process.exit(!state?5:!update?6:7)}},20000).unref();
   return gui;
 };
}).toString()+')();');
 const child=cp.fork('scripts/desktop.cjs',['--serve',mode],{execArgv:['--require',test],env,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
 let opened=false;child.on('message',msg=>{opened=msg==='opened'});
 await new Promise(resolve=>child.once('exit',code=>{assert.equal(code,0);resolve()}));
 assert(opened);
 assert(!fs.existsSync(env.SUMMON_ROOM_HOME));
 assert(!fs.existsSync(path.join(home,'.summon','desktop-updates')));
 console.log(mode,'fresh isolated GUI, no calls, updates off, clean exit');
}
(async()=>{
 const health=cp.spawnSync(process.execPath,['scripts/desktop.cjs','--health','2.0.0-snapshot.1'],{env:environment(),stdio:'ignore',windowsHide:true,timeout:25000});
 assert.equal(health.status,0);
 console.log('SHA, health OK');
 await scenario('--preview');
 await scenario('--demo');
})();
