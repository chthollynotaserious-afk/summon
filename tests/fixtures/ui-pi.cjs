'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'summon-ui-'));
process.env.SUMMON_ROOM_HOME=path.join(home,'ledger');
const {hash}=require('../../src/store.cjs');
const {runtime}=require('../../src/pi/runtime.cjs');
const {sample}=require('./pi-lead-samples.cjs');
const {listen}=require('../../src/pi/ui.cjs');
const suite=path.join(home,'suite.cjs');
fs.writeFileSync(suite,`const test=require('node:test'),assert=require('node:assert/strict');
test('run',t=>{
 const raw=require('node:fs').readFileSync(process.env.SUMMON_TEST_PRODUCT);
 assert.equal(JSON.parse(raw).currency,'GBP');
 t.diagnostic('summon-product '+require('node:crypto').createHash('sha256').update(raw).digest('hex'));
});`);
const config={project:'browser',suite:{file:suite,sha256:hash(fs.readFileSync(suite))},
 routes:['A','B'].map(id=>({id,target:id==='A'?'claude':'codex',effort:'low',model:'test',location:'cloud',
 tools:['text'],authorized:true,online:true,billing:'subscription'}))};
const desk=process.argv.includes('--desk'),mentions=process.argv.includes('--mentions');
if(mentions){config.routes[0].target='codex';config.routes[1].target='claude'}
if(desk){
  const model='opencode-go/kimi-k3.2-flash';
  config.triage=true;config.levels={[model]:['low','high']};
  config.routes.push({...config.routes[0],id:'desk',model,effort:'high',target:'kimi',location:'local',
    expiresAt:Date.now()+3600000,pinnedOnly:true});
}
delete process.env.SUMMON_PI_CONTEXT;
if(process.argv.includes('--context'))
  process.env.SUMMON_PI_CONTEXT=require('./local-context.cjs').fixture(home,config.project).manifest;
function mock(){
  const r=runtime(config),c=r.c;
  r.submit=async(q,prior)=>{
    const j=c.reserve({...q,viaPi:true},prior);
    if(!c.claim(j.id)||!c.permit(j.id))throw Error('blocked');
    console.log('CALL',j.number,j.route,j.version);
    const receipt=q.prompt.includes('失联')?{state:'unknown'}:{state:'returned',
      output:j.position==='triage'?'{"action":"lead"}':q.prompt.includes('HTML')?'<img src=x onerror=alert(1)> @Work':sample('currency').output};
    if(q.prompt.includes('延迟'))setTimeout(()=>c.receive(j.id,receipt),700);
    else c.receive(j.id,receipt);
    return {id:j.id,number:j.number,state:c.job(j.id).state};
  };
  return r;
}
async function main(){
  let r=mock();
  r.c.positions('lead','A');
  if(mentions)r.c.positions('lead.b','B');
  if(desk)r.c.positions('triage','desk');
  let server=await listen(r);
  // Only the isolated fixture passes links to its parent via a private pipe.
  console.log(server.link());
  for await(const line of require('node:readline').createInterface({input:process.stdin})){
    if(line==='quit')break;
    if(line==='restart'){server.close();r=mock();server=await listen(r)}
    if(line==='swap'){r.c.positions('lead','B');console.log('swapped')}
    else if(line==='jobs')console.log(JSON.stringify(r.c.board().jobs));
    else console.log(server.link());
  }
  server.close();fs.rmSync(home,{recursive:true,force:true});
}
if(require.main===module)main();
