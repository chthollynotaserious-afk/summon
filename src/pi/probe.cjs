'use strict';
// Fixed diagnostic only. A new, explicitly isolated room home is required for each run.
const {tx,check}=require('../store.cjs');
const {randomUUID}=require('node:crypto');
const bg=require('../background.cjs');
const key='pi:diagnostic:neon-1';
const prompt='Synthetic read-only check. No tools or files. After the requested header reply only PI_OK_42.';
async function read(run=bg.run){
  const ref=tx(get=>get(key));
  if(!ref?.room)return {id:ref?.id,state:ref?'unknown':'absent'};
  const turn=(await run('status',ref)).turns.find(t=>t.id===ref.id);
  if(!turn)return {id:ref.id,state:'unknown'};
  const result=turn.state==='returned'?await run('result',{...ref,authorized:true}):{};
  return {id:ref.id,state:turn.state,finished:turn.finished,output:result.output,tokens:turn.tokens,provider:turn.provider,
    cleanup:turn.cleanup,requested:turn.model,effort:turn.effort,digest:turn.digest};
}
async function start(run=bg.run){
  check(process.env.SUMMON_PI_PROBE==='neon-low-subscription-only'&&process.env.SUMMON_ROOM_HOME,
    'isolated home and explicit subscription probe required');
  const id=randomUUID();
  const fresh=tx((get,put)=>{
    if(get(key))return false;
    put(key,{id});return true;
  });
  if(!fresh)return read(run);
  const {room,revision}=await run('open',{authorized:true,budget:1});
  const ref={id,room,revision};
  tx((get,put)=>put(key,ref));
  const sent=await run('send',{...ref,authorized:true,target:'agy',model:'gemini-4-neon-low',effort:'low',mode:'raw',prompt});
  return {state:sent.state,id};
}
// Explicit import of this one diagnostic. The query path is always read-only.
async function meter(){
  const row=await read();
  check(row.state==='returned'&&row.digest&&Number.isFinite(Date.parse(row.finished)),'no verified receipt');
  return require('./usage.cjs').record({project:'diagnostic',task:'probe',session:'probe',phase:'execute',
    localId:row.id,at:Date.parse(row.finished),target:'agy',model:row.provider?.model||undefined,
    pool:'agy',location:'local',source:'summon',state:row.state,tokens:row.tokens});
}
module.exports={read,start,prompt,meter};
