'use strict';
// The caller installs a disposable ledger BEFORE requiring this module.
// No account, agent executable or machine data is used.
const assert=require('node:assert/strict');
const {configure}=require('../../src/pi/config.cjs');
const {controller}=require('../../src/pi/control.cjs');
const {attach}=require('../../src/pi/desktop.cjs');
const {decode}=require('../../src/pi/go.cjs');
const ds='opencode-go/deepseek-v4.1-flash',kimi='opencode-go/kimi-k3.2-flash';
const raw='<｜DSML｜function_calls>\n<｜DSML｜invoke name="bash">\n<｜DSML｜parameter name="command" string="true">ls; find ./synthetic-path</｜DSML｜parameter>\n</｜DSML｜invoke>\n</｜DSML｜function_calls>';
const dialogue=['帮我把电脑扫描一下，我想看看内存占比多少，work席位上限2','是，你的判断没问题','可以，开始吧','现在work开工了吗','是的','hi'];
const replies=[{action:'clarify',reply:'你想看这台电脑的物理内存使用率吗？'},
  {action:'chat',reply:'我这里只能随任务传文字。'},{action:'dispatch'},
  {action:'status'},{action:'dispatch'},{action:'chat',reply:'你好！'}];
function trace(receipt,model=ds){
  const sessionID='ses_offlineFixture';
  return decode(['step_start','text','step_finish'].map(type=>JSON.stringify({type,sessionID,part:{
    messageID:'msg_0',model,...(type==='text'?{text:receipt}:type==='step_finish'?{reason:'stop',tokens:{input:10,output:3}}:{})
  }})).join('\n'),model);
}
function setup(project,{desk=true,work=raw,answers=[...replies],delay=0,read=()=>({total:8*2**30,free:3*2**30})}={}){
  const common={readOnlyVerified:true,authorized:true,online:true,billing:'subscription',tools:['text']};
  const local={...common,location:'local',pool:'go',expiresAt:Date.now()+3600000,pinnedOnly:true};
  const routes=['A','B','C'].map(id=>({...common,id,location:'cloud',target:'codex',model:'test',effort:'low',
    remote:{model:'test',effort:'low',verified:true,environment:'fixture'+id,branch:'test'}}));
  routes.push({...local,target:'ds',model:ds,effort:'low',id:'cheap'},
    {...local,target:'kimi',model:kimi,effort:'high',id:'desk'});
  const config=configure({project,routes},{SUMMON_PI_ENABLE:routes.map(r=>r.id).join(','),SUMMON_PI_SUBSCRIPTION:'no-overage',
    SUMMON_PI_GO:'balance-off',SUMMON_PI_LEVELS:JSON.stringify({test:['low'],[ds]:['low','high'],[kimi]:['low','high']})});
  config.triage=desk;
  const c=controller(config),sent=[],reads=[];
  if(desk)c.positions('triage','desk');
  c.positions('work','cheap');c.positions('lead','A');
  const runtime={config,c,sent,reads,readMemory(){reads.push('memory');return read()},
    submit(q,prior){
      const j=c.reserve({...q,viaPi:true},prior);
      assert.ok(c.claim(j.id)&&c.permit(j.id));
      sent.push(j);
      const receive=()=>{
        const tri=j.position==='triage';
        const data=tri?JSON.stringify(answers.shift()||{action:'dispatch'}):typeof work==='function'?work(j):work;
        const decoded=typeof data==='string'?trace(data,j.model):data;
        return c.receive(j.id,{...decoded,source:'offline'});
      };
      if(delay){
        setTimeout(receive,delay);
        return {id:j.id,number:j.number,state:'running'};
      }
      return receive();
    }};
  return runtime;
}
function desktop(runtime){
  const frames=[];let group,seq=0;
  const win=attach(runtime,evt=>{frames.push(evt);if(evt.kind==='state')group=evt.group},()=>{});
  const last=kind=>frames.findLast(x=>x.kind===kind);
  win.refresh(true);
  const act=(action,fields={})=>win.receive({action,seq:++seq,group,...fields});
  async function send(line,consent=()=>true){
    const begin=frames.length,approvals=[];
    let n=begin;
    await act('send',{line});
    for(;;){
      const q=frames.slice(n).find(x=>x.kind==='question');
      if(!q)break;
      n=frames.length;
      approvals.push(q);
      assert.ok(approvals.length<=4);
      await act('answer',{id:q.id,yes:consent(q)});
    }
    win.refresh(true);
    return {jobs:last('state').jobs,notes:frames.slice(begin).filter(x=>x.kind==='note'),approvals};
  }
  return {win,send,last,frames,act};
}
module.exports={setup,desktop,dialogue,raw,replies,trace};

