'use strict';
// Run a previously approved batch in its own chat while an older renderer
// remains connected. The ledger, project controls, pins and STOP are shared.
// Never create or amend a run in this process.
const {check,hash}=require('../store.cjs'),W=require('./watch-run.cjs'),guard=require('./night-guard.cjs');
function serve(runtime,id,reply,depth=0){
  const {config,c}=runtime;
  runtime.watchHost=true;
  const run=W.latest(runtime);
  check(run?.hosted&&run.runId===id&&run.project===W.project(runtime)&&!run.end&&
    run.directory===(config.projectRoot||'')&&run.generation===c.board().generation,'仅允许恢复本项目已确认的群聊任务');
  const lock=require('./desktop.cjs').instance({project:'watch-'+hash(run.project).slice(0,24),demo:!!config.demo});
  if(!lock.release)return reply('owned');
  let next,closed=false,checking=false,lastCheck=0,errors=0;
  const note=()=>{try{guard.journal(guard.projectId(config),'host-check-needed',[],depth)}catch{}};
  const supervisor=guard.supervisor(config,['--batch',id],schedule,note,depth);
  function close(){
    if(closed)return;
    closed=true;clearTimeout(next);supervisor.close();lock.release();
  }
  function schedule(){
    if(closed||checking)return;
    clearTimeout(next);next=setTimeout(tick,150);
  }
  function tick(){
    if(closed||checking)return;
    checking=true;clearTimeout(next);
    try{
      const before=W.latest(runtime);
      if(before?.runId!==id||!before.hosted)return close();
      if(Date.now()-lastCheck>=30000){c.reconcileWorkers();lastCheck=Date.now()}
      const alarm=W.advance(runtime,schedule);
      supervisor.sync();
      const current=W.read(id);
      if(current.end&&!Number.isFinite(alarm))return close();
      errors=0;
      next=setTimeout(tick,Math.max(150,Math.min(2000,alarm-Date.now()+10)));
    }catch{
      if(++errors===1||errors%30===0)note();
      if(Date.now()>=run.until+60000)return close();
      next=setTimeout(tick,2000);
    }finally{checking=false}
  }
  supervisor.sync();tick();
  reply('recovered');
  return {close};
}
module.exports={serve};
