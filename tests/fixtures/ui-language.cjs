'use strict';
// Browser-only probe. The caller supplies a fresh HOME. Both programs,
// the approved catalog and the project ledger live in temporary directories.
async function main(){
  const demo=process.argv.includes('--demo');
  const f=demo?null:require('./pi-clients.cjs').fixture();
  let server,demoRoom;
  try{
    if(demo){
      demoRoom=require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'web-demo-'));
      process.env.SUMMON_ROOM_HOME=demoRoom;
    }
    else{Object.assign(process.env,f.env);f.approve([f.a,f.b])}
    const {configure,readConfig}=require('../../src/pi/config.cjs');
    const config=demo?configure({project:'Budget',demo:true},{}):readConfig();
    const r=require('../../src/pi/runtime.cjs').runtime(config);
    if(demo){
      r.c.positions('lead','demo-codex');r.c.positions('review','demo-claude');
    }
    server=await require('../../src/pi/browser.cjs').listen(r);
    console.log(server.link());
    for await(const line of require('node:readline').createInterface({input:process.stdin})){
      if(line==='quit')break;
      if(line==='jobs')console.log(JSON.stringify(r.c.board().jobs));
      if(!demo&&line==='cli')console.log(JSON.stringify({
        first:f.a.id+'.entry',second:f.b.id+'.plus',
        calls:[f.calls(f.a).length,f.calls(f.b).length],
        jobs:r.c.board().jobs.map(j=>({number:j.number,state:j.state,route:j.route})),
        bound:r.c.positions().find(p=>p.name==='lead')?.route
      }));
    }
  }finally{
    server?.close();f?.cleanup();
    if(demoRoom)require('node:fs').rmSync(demoRoom,{recursive:true,force:true});
  }
}
if(require.main===module)main();
