'use strict';
const {tx,hash,root}=require('./store.cjs');
const fs=require('node:fs'),path=require('node:path');
const label=s=>typeof s==='string'&&/^[A-Za-z0-9_.-]{1,128}$/.test(s)?s:'job-'+hash(String(s)).slice(0,8);
const providers=new Set(['claude','agy','codex','codespaces']);
const routes=new Set(['claude_cloud','agy_remote','codex_cloud','github_codespaces','local']);
function snapshot(view){
 const now=Date.now();
 if(!fs.existsSync(path.join(root,'room.sqlite')))return {now,rows:[],used:0};
 return tx((get,put,del,db)=>{
  const data=[],dashboard=typeof view==='function';
  // Only project out superseded waits on the dashboard. Never alter history or capacity.
  const waits=new Map(),latest=new Map();
  const read=(kind)=>db.prepare("SELECT v FROM records WHERE k GLOB ?").iterate(kind+':*');
  let used=0;
  for(const bucket of ['cloud','dispatch','monitor']){
   for(const {v} of read(bucket)){
    const r=JSON.parse(v),cloud=bucket==='cloud';
    const at=cloud?Date.parse(r.observed?.at||r.checked||r.created):r.updated||r.started;
    if(cloud&&!r.closed)used++;
    const state=cloud?r.observed?.state||r.delivery:r.state;
    const stale=!r.closed&&now-at>300000;
    const meta=get('telemetry:'+bucket+':'+hash(r.id));
    if(meta){delete meta.heldGoal;delete meta.heldTeam}
    const profile=meta?{...meta,stale:!r.closed&&now-meta.at>300000}:undefined;
    const live=!r.closed&&typeof view==='function'?(cloud&&r.session?view('claude',hash(r.session)):
      r.route==='agy_remote'?view('agy',r.watchKey||(r.task?hash(r.task):undefined)):undefined):undefined;
    data.push({live,profile,id:label(r.id),route:cloud?'claude_cloud':routes.has(r.route)?r.route:'local',
      target:cloud?'claude':providers.has(r.target)?r.target:'unknown',
      state:label(state),at,stale,closed:!!r.closed,files:r.files?.length||0,
      source:cloud?r.observed?.source||'ledger':'ledger',
      requested:r.model?label(r.model):undefined,effort:r.effort?label(r.effort):undefined,
      delivery:cloud?label(r.delivery):undefined});
    if(dashboard&&cloud&&typeof r.session==='string'&&r.session&&Number.isFinite(at)){
     if(state==='waiting'&&r.closed)waits.set(data.at(-1),r.session);
     if(['waiting','queued','running','final','failed'].includes(state))
      latest.set(r.session,Math.max(latest.get(r.session)??-Infinity,at));
    }
   }
  }
  used+=db.prepare("SELECT count(*) AS n FROM records WHERE k GLOB 'claude-local:*'").get().n;
  const rows=dashboard?data.filter(r=>!waits.has(r)||latest.get(waits.get(r))<=r.at):data;
  const hidden=r=>Number(r.closed&&(!dashboard||r.state!=='waiting'));
  rows.sort((a,b)=>hidden(a)-hidden(b)||b.at-a.at);
  return {now,used,rows:rows.slice(0,100),total:data.length};
 },true);
}
function mark(put,q,state){
 const key='monitor:'+hash(q.id);
 put(key,{id:label(q.id),target:q.target,allocation:q.allocation,model:q.model,effort:q.effort,route:'local',state,
   closed:!['sending','running','queued','ready','unknown'].includes(state),updated:Date.now()});
}
let cached;
function schema(){
 if(cached)return cached;
 const {z}=require('node:module').createRequire(require('node:path').resolve(__dirname,'../server/index.mjs'))('zod');
return cached=z.strictObject({
 id:z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/),
 route:z.enum(['claude_cloud','agy_remote','local']),
 target:z.enum(['agy','claude']),verified:z.literal(true),
 source:z.enum(['web','desktop','cli','receipt']),
 at:z.number().int().positive(),
 model:z.string().regex(/^(?:claude-|gemini-|opus-|sonnet-|haiku-)[a-zA-Z0-9._-]{1,70}$/i).optional(),
 effort:z.enum(['none','low','medium','high','xhigh','max','auto']).optional(),
 goal:z.enum(['active','unchecked','checking','completed','cancelled','blocked','paused']).optional(),
 team:z.enum(['swarm','agent_teams']).optional(),
 members:z.number().int().min(0).max(999).optional(),
 context:z.number().int().min(0).max(100).optional()
});
}
function observe(input){
 const {id,target,route,verified,...p}=schema().parse(input);
 const bucket=route==='local'?'monitor':route==='claude_cloud'?'cloud':'dispatch';
 if(p.at>Date.now()||(!p.model&&!p.effort&&!p.goal&&!p.team&&p.context==null)||
    (p.members!=null&&!p.team)||(p.team&&p.team!==(target==='agy'?'swarm':'agent_teams')))throw Error('invalid observation');
 return tx((get,put)=>{
  const r=get(bucket+':'+hash(id));
  if(!r||r.id!==id||(bucket==='cloud'?target!=='claude':r.target!==target||r.route!==route))throw Error('job mismatch');
  const k='telemetry:'+bucket+':'+hash(id);
  const prev=get(k);
  if(prev?.at>=p.at)throw Error('old observation');
  // Preserve capacity evidence independently of the latest display observation.
  put(k,{...p,heldGoal:p.goal??prev?.heldGoal??prev?.goal,heldTeam:p.team??prev?.heldTeam??prev?.team});return {id,recorded:true};
 });
}
module.exports={snapshot,mark,observe,get observation(){return schema()}};
