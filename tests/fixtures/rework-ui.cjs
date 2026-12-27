'use strict';
// A genuine Pi controller with simulated replies in a fresh test-only home.
// Use the same fixture through either the loopback UI or Slint private pipe.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createInterface}=require('node:readline');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'group-replay-'));
process.env.SUMMON_ROOM_HOME=home;
const {setup,raw,replies}=require('./pi-rework.cjs');
const en=process.argv.includes('--en'),web=process.argv.includes('--web');
const answers=en?[{action:'clarify',reply:'Do you mean physical memory on this computer?'},
  {action:'chat',reply:'I can only pass text along with the request.'},{action:'dispatch'}]:replies.slice(0,3);
const typeTest=process.argv.includes('--type');
const sample=setup('Studio',{delay:typeTest?0:1900,answers,work:j=>j.prompt.includes('DSML-TEST')?raw:
  j.prompt.includes('TYPE-TEST')?'Invoice / 金额核对\n\x60\x60\x60js\nconst total = 800 + 350 + 120\n\x60\x60\x60\n本组输入的三笔金额合计 1,270 元。 The invoice matches the three items you listed.':
    en?'The three amounts add up to 1,270.':'三笔金额合计 1,270 元。'});
if(typeTest){
  // A long public model identifier in the read-only renderer fixture.
  const route=sample.config.routes.find(r=>r.target==='codex'&&r.id==='B');
  route.model='fixture-multilingual-2026-extended-translation-preview-v4.1';
  sample.c.positions('lead','B');
}
const {save}=require('../../src/pi/quota.cjs');
function balance(percent){
  const now=Date.now();
  save('go',sample.config.project,'offline',[{id:'weekly',remaining:percent/100,resetAt:now+3600000}],now);
}
balance(72);
async function main(){
  let current={},child,view,server;
  const events=[];
  if(web){
    server=await require('../../src/pi/browser.cjs').listen(sample);
    console.log(server.link());
  }else{
    child=require('node:child_process').spawn(process.env.SUMMON_DESKTOP_BIN,['--attached'],
      {stdio:['pipe','pipe','inherit'],env:process.env,shell:false});
    child.stdin.on('error',()=>{});
    view=require('../../src/pi/desktop.cjs').attach(sample,e=>{
      if(e.kind==='state')current=e;
      if(e.kind==='question')events.push(['question',e.message.split('\n')[0]]);
      child.stdin.write(JSON.stringify(e)+'\n');
    },()=>child.stdin.end());
    createInterface({input:child.stdout}).on('line',line=>{
      const q=JSON.parse(line);
      if(q.action==='ready')view.refresh(true);
      else{events.push([q.action,q.yes]);void view.receive(q)}
    });
  }
  try{
    for await(const line of createInterface({input:process.stdin})){
      if(line==='quit')break;
      if(line==='low'||line==='refill'){balance(line==='low'?7:70);view?.refresh(true)}
      const jobs=sample.c.board().jobs.map(({number,position,state,closed})=>[number,position,state,!!closed]);
      console.log(JSON.stringify({jobs,events,reads:sample.reads.length,calls:sample.sent.map(j=>j.position),
        latest:current.jobs?.[0],paused:current.paused,group:current.group}));
    }
  }finally{server?.close();view?.close();child?.stdin.end()}
}
process.on('exit',()=>{try{fs.rmSync(home,{recursive:true,force:true})}catch{}});
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
