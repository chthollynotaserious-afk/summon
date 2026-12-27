'use strict';
const fs=require('node:fs'),path=require('node:path');
const {fixture}=require('./pi-clients.cjs');
const f=fixture(),a=f.a;
try{
  const root=f.home('Reading Club'),sessionRoot=f.home('Codex Lab');
  const cli={...a,protocol:'codex-proxy',args:[],sessionRoot,timeoutMs:30000,
    variants:[{id:'native',model:'leaf',effort:'low',tier:1}]};
  f.write(cli.script,fs.readFileSync(path.join(__dirname,'session-peer.cjs')));
  f.write(path.join(a.home,'summon-synthetic-only'),'test');
  f.write(path.join(a.home,'mode'),'live');
  f.approve([cli]);
  const env={...f.env,SUMMON_PROJECT_ROOT:root};
  Object.assign(process.env,env);
  const r=require('../../src/pi/runtime.cjs').runtime(require('../../src/pi/config.cjs').readConfig());
  r.c.positions('lead',cli.id+'.native');
  const send=x=>fs.writeSync(1,JSON.stringify(x)+'\n');
  send({root:f.root,env});
  const buf=Buffer.alloc(1);
  let line='';
  while(fs.readSync(0,buf,0,1)){
    if(buf[0]!==10){line+=buf.toString();continue}
    if(line==='quit')break;
    if(line==='methods')send(f.calls(a).map(x=>x.split(' ')[0]));
    else throw Error('unexpected action');
    line='';
  }
}finally{f.cleanup()}
