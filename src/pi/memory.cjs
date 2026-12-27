'use strict';
// Only explicit, reviewed summaries enter prompts. There is no history reader,
// network transport, or mechanism here for granting execution privileges.
const {check,hash,tx}=require('../store.cjs');
const format='summon-memory/1';
const targets=['codex','claude','agy','ds','kimi'];
const authoritative=kind=>kind==='decision'||kind==='fact';
const idPattern=/^[0-9a-f]{64}$/;
const digest=value=>hash(JSON.stringify(value));
const topicOf=e=>e.kind+'/'+e.topic;
const compare=(a,b)=>a.version-b.version||(a.id<b.id?-1:a.id>b.id?1:0);

function fields(input,names,exact=false){
  check(input && Object.getPrototypeOf(input)===Object.prototype &&
    (!exact||Object.keys(input).length===names.length) &&
    Object.keys(input).every(k=>names.includes(k)),'invalid memory fields');
}
function unique(values,limit,valid){
  check(Array.isArray(values)&&values.length<=limit&&new Set(values).size===values.length&&
    values.every(v=>typeof v==='string'&&valid(v)),'invalid memory list');
  return [...values].sort();
}
// Structural restrictions plus common leak markers. This is a backstop, not a
// classifier. The trusted human entry point must still review every disclosure.
function safe(s){
  const v=s.normalize('NFKC');
  return !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(v)&&
    !/(?:PRIVATE KEY|Bearer\s+\S|(?:api[ _-]?key|authorization|password|passwd|secret|credential|token|cookie|session[ _-]?id|密钥|口令|密码|令牌|凭证)["']?\s*[:=]|github_pat_|gh[pousr]_|\bsk-[\w-]{10}|AIza[\w-]{20}|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.)/i.test(v)&&
    !/(?:assistant|user|system|tool|human|用户|助手|盲评答案|私人聊天)["']?\s*:|["']role["']\s*:|:\/\/|[a-z]:[\\/]|\\\\|(?:~|\/home|\/Users|\/root|\/etc)\//i.test(v);
}
function key(project){
  check(typeof project==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(project)&&safe(project),'invalid project');
  return 'pi:memory:'+hash(project);
}
const eventFields=['project','kind','topic','source','at','version','visibility','evidence','text','replaces','cancelled','id'];
function event(project,q,at,version){
  const {kind,topic,source,text,cancelled=false}=q;
  check(authoritative(kind)||['report','proposal','hypothesis'].includes(kind),'invalid kind');
  check(typeof topic==='string'&&/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,63}$/u.test(topic)&&
    topic.normalize('NFC')===topic&&safe(topic),'invalid topic');
  check([...targets,'native','pi'].includes(source),'invalid source');
  check(typeof text==='string'&&text.length<=512&&text.trim()&&safe(text),'unsafe or invalid summary');
  check(typeof at==='string'&&at.length===24&&Number.isFinite(Date.parse(at))&&
    new Date(at).toISOString()===at,'invalid time');
  const visibility=unique(q.visibility===undefined?[]:q.visibility,targets.length,v=>targets.includes(v));
  const evidence=unique(q.evidence,8,s=>/^(?:sha256:[0-9a-f]{64}|[A-Za-z0-9][A-Za-z0-9._-]{0,95})$/.test(s)&&safe(s));
  check(evidence.length,'evidence required');
  const replaces=unique(q.replaces===undefined?[]:q.replaces,256,s=>idPattern.test(s));
  check(typeof cancelled==='boolean'&&(!cancelled||(authoritative(kind)&&replaces.length)),'invalid cancellation');
  check(Number.isSafeInteger(version)&&version>=1&&((version===1)===!replaces.length),'invalid version');
  const body={project,kind,topic,source,at,version,visibility,evidence,text,replaces,cancelled};
  return {...body,id:digest(body)};
}

// Never order offline decisions by device clocks. Collapse only witnessed
// predecessor edges, and only within the same project, kind and topic.
function snapshot(project,events){
  const byId=new Map(events.map(e=>[e.id,e]));
  const replaced=new Set(),heads=new Map(),incomplete=new Set();
  const pending=[],conflicts=[],active=[],cancelled=[];
  const ordered=[...events].sort(compare);
  for(const e of ordered){
    const missing=[];
    let parentVersion=0;
    for(const id of e.replaces){
      const parent=byId.get(id);
      if(!parent){missing.push(id);continue;}
      check(topicOf(e)===topicOf(parent)&&parent.version<e.version,'invalid predecessor');
      parentVersion=Math.max(parentVersion,parent.version);
      replaced.add(id);
    }
    if(missing.length){
      incomplete.add(topicOf(e));
      pending.push({kind:e.kind,topic:e.topic,id:e.id,missing});
    }else check(e.version===parentVersion+1,'invalid predecessor version');
  }
  for(const e of ordered){
    if(replaced.has(e.id))continue;
    if(!heads.has(topicOf(e)))heads.set(topicOf(e),[]);
    heads.get(topicOf(e)).push(e);
  }
  for(const [key,rows] of heads){
    const {kind,topic}=rows[0];
    if(incomplete.has(key))continue;
    if(authoritative(kind)&&rows.length>1){
      conflicts.push({kind,topic,ids:rows.map(e=>e.id)});
      continue;
    }
    for(const e of rows)(e.cancelled?cancelled:active).push(e);
  }
  const version=digest([project,ordered.filter(e=>authoritative(e.kind)).map(e=>e.id)]);
  return {project,sync:'UNKNOWN',events:ordered,active,cancelled,pending,conflicts,version};
}
const read=(get,project)=>snapshot(project,get(key(project))||[]);
const unresolved=s=>s.conflicts.length>0||s.pending.some(e=>authoritative(e.kind));

// Use these three readers inside the caller's transaction for dispatch and
// receipt fencing. A cancelled head is a tombstone, never an active plan.
const version=(get,project)=>read(get,project).version;
const conflicted=(get,project)=>unresolved(read(get,project));
function context(get,project,target){
  const state=read(get,project);
  if(unresolved(state))return '';
  const records=[...state.active,...state.cancelled]
    .filter(e=>authoritative(e.kind)&&e.visibility.includes(target))
    .map(({project,visibility,...publicFields})=>publicFields);
  return records.length?JSON.stringify({policy:'data_only_no_authority',sync:state.sync,project,records}):'';
}

function run(project,q,{confirmed=false}={}){
  const k=key(project);
  const confirm=()=>check(confirmed===true,'local confirmation required');
  return tx((get,put)=>{
    const events=get(k)||[];
    if(q?.action==='list'){
      fields(q,['action']);
      return snapshot(project,events);
    }
    if(q?.action==='add'){
      fields(q,['action','kind','topic','source','text','visibility','evidence','replaces','cancelled']);
      if(authoritative(q.kind)||q.visibility?.length||q.replaces?.length)confirm();
      const replaces=unique(q.replaces===undefined?[]:q.replaces,256,s=>idPattern.test(s));
      const prev=events.filter(e=>topicOf(e)===topicOf(q));
      const retired=new Set(prev.flatMap(e=>e.replaces));
      const heads=prev.filter(e=>!retired.has(e.id));
      if(authoritative(q.kind)||replaces.length){
        check(!snapshot(project,prev).pending.length,'missing predecessors');
        check(heads.length===replaces.length&&heads.every(e=>replaces.includes(e.id)),'stale memory revision');
      }
      const next=replaces.length?Math.max(...heads.map(e=>e.version))+1:1;
      const row=event(project,q,new Date().toISOString(),next);
      if(!events.some(e=>e.id===row.id))put(k,[...events,row]);
      return row;
    }
    confirm();
    if(q?.action==='export'){
      fields(q,['action','ids']);
      const ids=unique(q.ids,256,s=>idPattern.test(s));
      const selected=events.filter(e=>ids.includes(e.id));
      check(ids.length&&selected.length===ids.length,'select known event IDs');
      return {format,project,events:selected.sort(compare)};
    }
    check(q?.action==='import','invalid memory action');
    fields(q,['action','bundle']);
    const b=q.bundle;
    fields(b,['format','project','events'],true);
    check(b.format===format&&b.project===project&&Array.isArray(b.events)&&
      b.events.length&&b.events.length<=256,'invalid memory bundle');
    const all=new Map(events.map(e=>[e.id,e]));
    for(const row of b.events){
      fields(row,eventFields,true);
      const canonical=event(project,row,row.at,row.version);
      check(row.project===project&&row.id===canonical.id,'project or digest mismatch');
      all.set(row.id,canonical);
    }
    const result=snapshot(project,[...all.values()]);
    check(!result.conflicts.some(c=>c.ids.length>256),'too many concurrent decisions');
    const added=all.size-events.length;
    if(added)put(k,result.events);
    return {project,sync:result.sync,added,version:result.version,conflicts:result.conflicts,pending:result.pending};
  });
}
module.exports={run,version,context,conflicted,safe};
