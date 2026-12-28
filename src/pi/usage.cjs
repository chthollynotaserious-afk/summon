'use strict';
// Observation only. No provider calls, private-session reads, routing or budget changes.
const fs = require('node:fs'), path = require('node:path');
const {root,hash,tx,check} = require('../store.cjs');
// Step numbers shown to operators start at one. Keep the existing
// reservation and v1 continuation keys so old receipts still reconcile.
const stepId=(job,n)=>n===1?job:hash(job+'/go-step/'+(n-1));
const U = 'UNKNOWN', NA = 'N/A', prefix = 'pi:usage:v1:';
const phases = ['plan','handoff','discuss','execute','review','rework','unknown'];
const active = ['running','snapshot','unknown'];
const terminal = ['returned','failed','cancelled','timeout','missing','not_sent'];
const {builtins:targets,clientId}=require('./clients.cjs');
const count = n=>Number.isSafeInteger(n) && n>=0;
const time = n=>count(n) && n<=8.64e15;
const valid = s=>typeof s==='string' && s.length<=512 && s.trim().length>0;
const identifier = s=>valid(s) && !/^(?:unknown|n\/a|-|null|undefined)$/i.test(s.trim());
const id = s=>valid(s) ? hash(s) : undefined;
const digest = v=>hash(JSON.stringify(v));
const label = s=>typeof s==='string' && /^[A-Za-z0-9][\w.:-]{0,95}(?:\/[\w.-]{1,64})?$/.test(s) &&
  !/secret|password|token|api[-_]?key|sk-|^gh[pousr]_|bearer|^unknown$/i.test(s) ? s : U;
const iso = n=>time(n) ? new Date(n).toISOString() : U;
const percent = (n,d)=>d>0 ? Math.round((n/d)*10000)/100 : U;

// Store only these numeric leaves. A value named "reasoning" must be a count.
const aliases = {
  input:['input_tokens','inputTokens','input','prompt_tokens','promptTokenCount'],
  output:['output_tokens','outputTokens','output','completion_tokens','candidatesTokenCount'],
  reasoning:['reasoning_output_tokens','reasoning_tokens','thinking_tokens','reasoningTokens','thoughtsTokenCount',
    'reasoning','output_tokens_details.reasoning_tokens'],
  cacheRead:['cached_input_tokens','cache_read_input_tokens','cache_read_tokens','cacheReadInputTokens',
    'cacheRead','cache.read','input_tokens_details.cached_tokens','cachedContentTokenCount'],
  cacheWrite:['cache_creation_input_tokens','cache_write_tokens','cacheCreationInputTokens','cacheWrite','cache.write'],
  total:['total_tokens','totalTokens','total','totalTokenCount']
};
function validCounts(raw){
  return raw&&typeof raw==='object'&&!Array.isArray(raw)&&Object.keys(raw).length>0&&
    Object.entries(raw).every(([key,value])=>Object.values(aliases).flat().includes(key)&&count(value));
}
function extract(raw) {
  const tokens = {};
  for (const path of Object.values(aliases).flat()) {
    const n = raw?.[path] ?? path.split('.').reduce((p,k)=>p?.[k],raw);
    if (count(n)) tokens[path]=n;
  }
  return tokens;
}
function semantics(target, supplied) {
  const result = {};
  // Summon Codex turn.completed and Claude result. Other receipts need
  // explicit field semantics, even if their sample totals look additive.
  const defaults = target==='codex' ? ['included','na','included'] :
    target==='claude' ? ['separate','separate','included'] : [];
  for (const [i,k] of ['read','write','reasoning'].entries()) {
    const v = supplied?.[k] ?? defaults[i];
    result[k]=['included','separate','na'].includes(v) ? v : 'unknown';
  }
  return result;
}
function clean(e) {
  if (!e || typeof e!=='object') return;
  const {target,at,revision=0,attempt=1,mode='call',state='returned'} = e;
  if (!valid(e.project) || !valid(e.task) || !time(at) || !(targets.includes(target)||e.location==='cli'&&clientId(target)) ||
      ![...active,...terminal].includes(state) || !['call','aggregate','cumulative'].includes(mode) ||
      !count(revision) || !count(attempt) || attempt===0) return;
  const account = identifier(e.account) ? digest([id(e.provider) ?? target,id(e.account)]) : undefined;
  const native = account && identifier(e.callId) ? digest([account,id(e.callId)]) : undefined;
  const source = ['pi','native','summon'].includes(e.source) ? e.source : 'unknown';
  const c = e.context;
  const context = identifier(c?.window) && count(c.used) && count(c.capacity) && c.capacity>0 && c.used<=c.capacity ?
    {used:c.used,capacity:c.capacity,window:id(c.window)} : undefined;
  const pool = label(e.pool);
  return {
    project:id(e.project),task:id(e.task),session:id(e.session),parent:id(e.parent),root:id(e.root),
    local:identifier(e.localId) ? id(e.localId) : undefined,native,source,
    event:identifier(e.eventId) ? digest([source,account,id(e.eventId)]) : undefined,
    target,model:label(e.model),pool:pool.toLowerCase()==='go' ? 'go' : pool,
    location:['linux','cloud','local','cli'].includes(e.location) ? e.location : 'unknown',
    phase:phases.includes(e.phase) ? e.phase : 'unknown',background:e.background===true,
    flagship:typeof e.flagship==='boolean' ? e.flagship : undefined,
    at,revision,attempt,mode,state,context,timeBasis:['receipt','start','completion'].includes(e.timeBasis)?e.timeBasis:undefined,
    bytes:count(e.bytes) ? e.bytes : undefined,
    stream:identifier(e.stream) ? digest([target,account,id(e.stream)]) : undefined,
    sequence:count(e.sequence) ? e.sequence : undefined,reset:e.reset===true,
    tokens:extract(e.tokens),semantics:semantics(target,e.semantics)
  };
}
const marker=project=>'pi:usage-revision:'+project;
const revision=(get,project)=>get(marker(id(project)));
function write(get,put,event) {
  const e = clean(event);
  if (!e) return {state:'invalid'};
  const key = prefix+e.project+':'+digest(e);
  if (get(key)) return {state:'duplicate'};
  put(key,e);
  put(marker(e.project),digest(e));
  return {state:e.local || e.native ? 'recorded' : 'pending'};
}
// Competing CLI imports can exhaust SQLite's busy wait before a writer
// starts. Allow one more lock acquisition for this local observation only.
// Once the callback starts, even a BUSY at COMMIT must reach the caller.
function record(event) {
  let started=false;
  const persist=(get,put)=>{
    started=true;
    return write(get,put,event);
  };
  try{return tx(persist,false,false)}
  catch(error){
    if(started||error?.code!=='ERR_SQLITE_ERROR'||error.errcode!==5)throw error;
    return tx(persist,false,false);
  }
}

// Local starts can precede native IDs. Link them transitively at read time
// so that restarts and out-of-order observations cannot split one call.
function grouped(rows, key) {
  const out = new Map();
  for (const r of rows) {
    const k = key(r);
    if (!out.has(k)) out.set(k,[]);
    out.get(k).push(r);
  }
  return [...out.values()];
}
function identities(events) {
  const parent = new Map(), seen = new Map(), clashes = new Set();
  const local=e=>e.local&&e.project+':'+e.local;
  function find(k) {
    while (parent.has(k)) k = parent.get(k);
    return k;
  }
  for (const e of events) {
    if (e.local && e.native && find(local(e))!==find(e.native)) parent.set(find(local(e)),find(e.native));
  }
  for (const e of events) {
    e.identity = find(e.native || local(e)) || digest(e);
    if(e.event)e.event=e.project+':'+e.event;
    if (e.event && seen.has(e.event) && seen.get(e.event)!==e.identity) {
      clashes.add(seen.get(e.event)); clashes.add(e.identity);
    }
    if (e.event) seen.set(e.event,e.identity);
  }
  return grouped(events,e=>e.identity).map(rows=>resolve(rows,clashes.has(rows[0].identity)));
}

function resolve(rows,conflict) {
  rows.sort((a,b)=>a.at-b.at);
  const starts=rows.filter(e=>e.state==='running'), done=rows.filter(e=>terminal.includes(e.state));
  let selected = done.length ? done : [rows.at(-1)];
  if (selected.some(e=>e.state!=='missing')) selected=selected.filter(e=>e.state!=='missing');
  const evidence=selected;
  function latest(items){
    const rev=items.reduce((n,r)=>Math.max(n,r.revision),0);
    return items.filter(r=>r.revision===rev);
  }
  selected=latest(evidence);
  const last = selected.find(r=>r.source==='native') || selected[0];
  const meter=last.mode==='call'?evidence.filter(r=>r.mode==='call'&&r.state===last.state):selected;
  const attribution=[];
  const c={...last,rows,counts:{},inFlight:!done.length};
  function unique(values) {
    const known = new Set(values.filter(v=>v!==undefined && v!==U));
    if (known.size>1) conflict=true;
    return known.values().next().value;
  }
  for (const field of ['project','target','attempt','native']) unique(rows.map(r=>r[field]));
  // Do not use arrival order to settle contradictory terminal states or
  // allocation. A registered start fixes ownership before an answer exists.
  for (const field of ['mode','state']) unique(selected.map(r=>r[field]));
  // A metering dispute does not invalidate an otherwise identified
  // call's path through the task tree. Invalid identities cannot link it.
  c.linkable=!conflict&&rows.some(r=>r.local||r.native);
  // A revision of a number is not a new claim about the parent. Use the
  // latest explicit statement of each optional field. Naming oneself as
  // root without a parent is an explicit removal of a former edge.
  for(const field of ['task','root','parent']){
    const supplied=r=>r[field]!==undefined||field==='parent'&&r.root===r.task;
    const updates=latest((field==='task'?selected:meter).filter(supplied));
    const initial=new Set(starts.filter(supplied).map(r=>r[field]));
    const final=new Set(updates.map(r=>r[field]));
    let values=initial.size?initial:final;
    if(initial.size>1&&final.size===1&&starts.every(r=>updates[0].revision>r.revision)&&
        initial.has(final.values().next().value))values=final;
    if(values.size>1){
      c.allocationPending=true;
      for(const r of initial.size?starts:updates)
        if(supplied(r))attribution.push({task:r.task,[field]:r[field]});
    }
    c[field]=values.values().next().value;
  }
  for (const field of ['session','background','flagship','bytes','phase']){
    const stated=r=>r[field]!==undefined&&r[field]!=='unknown'&&
      (field!=='background'||r.session!==undefined||r.background||!r.revision);
    const initial=starts.filter(stated);
    const proof=initial.length?initial:latest(meter.filter(stated));
    c[field]=unique(proof.map(r=>r[field]));
    if(field==='session'&&proof.length>1)c.sessionClaims=proof;
  }
  c.phase??='unknown';
  c.attribution=[{task:c.task,root:c.root,parent:c.parent},...attribution];
  if(c.mode==='cumulative'){
    for(const field of ['stream','sequence','reset']){
      const values=selected.map(r=>r[field]);
      if(new Set(values).size!==1)conflict=true;
    }
  }
  // Completion and token provenance are independent. Even a higher count
  // revision with receipt time alone cannot erase a verified completion.
  if(done.length){
    const timed=done.filter(r=>r.state!=='missing'&&(!r.timeBasis||r.timeBasis==='completion'));
    if(timed.length){
      const newest=timed.reduce((n,r)=>Math.max(n,r.revision),0);
      const eligible=timed.filter(r=>r.revision===newest);
      const verified=eligible.filter(r=>r.timeBasis==='completion');
      // Legacy v1 events can omit timeBasis. Prefer the native clock among
      // those, while retaining every observation for inspection.
      const native=eligible.filter(r=>r.source==='native');
      const times=(verified.length?verified:native.length?native:eligible).map(r=>r.at);
      unique(times);
      c.at=times.reduce((a,b)=>Math.max(a,b));c.timeBasis='completion';
    }else{
      c.at=selected[0].at;c.timeBasis='receipt';
    }
  }
  // counts is an enrichment of one terminal call. Revisions replace the
  // fields they actually supply, including zero. Cumulative readings and
  // aggregates still require a complete snapshot at their own revision.
  c.model=unique(latest(meter.filter(r=>r.model!==U)).map(r=>r.model)) ?? U;
  c.pool=unique(rows.map(r=>r.pool)) ?? U;
  if (selected.some(r=>r.state==='not_sent') && selected.some(r=>r.state!=='not_sent' ||
      Object.keys(r.tokens).length)) conflict=true;
  for (const [k,keys] of Object.entries(aliases)) {
    const supplied=latest(meter.filter(r=>keys.some(key=>count(r.tokens[key]))));
    const values=supplied.flatMap(r=>keys.map(key=>r.tokens[key])).filter(count);
    if(new Set(values).size>1)c.countDispute=true;
    const v = unique(values);
    if (count(v)) c.counts[k]=v;
  }
  c.semantics={};
  for (const k of ['read','write','reasoning']) {
    const stated=latest(meter.filter(r=>r.semantics[k]!=='unknown'));
    c.semantics[k]=unique(stated.map(r=>r.semantics[k])) ?? 'unknown';
  }
  c.pending = Boolean(conflict || c.allocationPending || !rows.some(e=>e.local || e.native));
  c.allocationOnly=Boolean(c.allocationPending&&!conflict&&c.mode==='call'&&rows.some(e=>e.local||e.native));
  return c;
}

// A cross-call cumulative meter requires a known baseline and contiguous
// ordering. Recompute before calendar filtering, across session boundaries.
function differences(calls) {
  for (const stream of grouped(calls.filter(c=>c.mode==='cumulative' && !c.inFlight),c=>c.stream&&c.project+':'+c.stream)) {
    const ordered = stream.sort((a,b)=>a.sequence-b.sequence);
    let prior;
    for (const [i,c] of ordered.entries()) {
      if (!c.stream || !count(c.sequence) || !c.sequence || c.sequence===ordered[i-1]?.sequence ||
          c.sequence===ordered[i+1]?.sequence) c.pending=true;
      const values = c.counts;
      if (!c.reset && c.sequence!==1) {
        if (!prior || prior.sequence+1!==c.sequence) c.pending=true;
        else {
          c.counts={};
          for (const [k,n] of Object.entries(values)) {
            if (!count(prior.values[k])) continue;
            if (n<prior.values[k]) c.pending=true;
            else c.counts[k]=n-prior.values[k];
          }
        }
      }
      prior=c.pending ? undefined : {sequence:c.sequence,values};
    }
  }
}

// Preserve the observed input/output when overlap is unverified. Never
// derive a total or a cache denominator from an incomplete component.
function normalize(c) {
  const raw=c.counts, m={}, s=c.semantics;
  const known = n=>count(n) ? n : U;
  function complete(base,fields) {
    if (!count(base)) return U;
    let n=base;
    for (const [field,relation] of fields) {
      if (relation==='unknown' || (relation==='na' && count(field))) return U;
      if (relation==='separate') {
        if (!count(field)) return U;
        n+=field;
      }
      if (relation==='included' && count(field) && field>base) return U;
    }
    return known(n);
  }
  const input=complete(raw.input,[[raw.cacheRead,s.read],[raw.cacheWrite,s.write]]);
  const output=complete(raw.output,[[raw.reasoning,s.reasoning]]);
  m.input=count(input) ? input : known(raw.input);
  m.output=count(output) ? output : known(raw.output);
  for (const [k,relation] of [['cacheRead',s.read],['cacheWrite',s.write],['reasoning',s.reasoning]]) {
    m[k]=count(raw[k]) ? raw[k] : relation==='na' ? NA : U;
  }
  const sum=count(input) && count(output) ? known(input+output) : U;
  m.total=raw.total ?? sum;
  m.bytes=known(c.bytes);
  c.totalDelta=count(raw.total) && count(sum) ? raw.total-sum : U;
  c.completeInput=input;
  c.completeOutput=output;
  c.metrics=m;
}

function metric(rows,k,uncertain) {
  const vals = rows.map(c=>c.metrics[k]), data=vals.filter(count);
  const na = vals.filter(v=>v===NA).length;
  const sum = data.reduce((a,v)=>a+v,0);
  const known = data.length && count(sum) ? sum : na && na===rows.length ? NA : U;
  const incomplete = k==='input' ? rows.some(c=>!count(c.completeInput)) :
    k==='output' && rows.some(c=>!count(c.completeOutput));
  const full = !uncertain && !incomplete && data.length+na===rows.length ? known : U;
  return {known,covered:data.length,expected:uncertain ? U : rows.length,na,full};
}
function summary(rows,uncertain=false) {
  const metrics={};
  for (const k of [...Object.keys(aliases),'bytes']) metrics[k]=metric(rows,k,uncertain);
  const eligible=rows.filter(c=>count(c.completeInput) && count(c.metrics.cacheRead) &&
    c.metrics.cacheRead<=c.completeInput && c.semantics.read!=='unknown');
  const input=eligible.reduce((n,c)=>n+c.completeInput,0), read=eligible.reduce((n,c)=>n+c.metrics.cacheRead,0);
  const hit={percent:count(input) && count(read) ? percent(read,input) : U,
    covered:eligible.length,expected:uncertain ? U : rows.length};
  return {calls:rows.length,metrics,hit};
}
function phaseSummary(rows,uncertain) {
  const flagship=rows.filter(c=>c.flagship===true);
  const unclassified=rows.filter(c=>c.flagship===undefined).length;
  return {...summary(rows,uncertain),flagship:{...summary(flagship,uncertain || unclassified>0),unclassified}};
}

// Use local calendar dates, not a fixed UTC offset. Find the first actual
// instant of the day/week even across skipped or repeated local hours.
function boundary(now,timezone,week) {
  let fmt;
  try { fmt=new Intl.DateTimeFormat('en-US',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}); }
  catch { throw Error('invalid timezone'); }
  function date(ms) {
    const p=Object.fromEntries(fmt.formatToParts(ms).map(v=>[v.type,v.value]));
    return Date.UTC(+p.year,+p.month-1,+p.day);
  }
  const today=date(now), day=86400000;
  const start=today-(week ? ((new Date(today).getUTCDay()+6)%7)*day : 0);
  let low=Math.max(0,now-9*day), high=now;
  while (low<high) {
    const mid=Math.floor((low+high)/2);
    if (date(mid)<start) low=mid+1;
    else high=mid;
  }
  return low;
}
function eventsFor(db,project){
  const rows=db.prepare('SELECT v FROM records WHERE k GLOB ?');
  return rows.all(prefix+id(project)+':*').map(row=>JSON.parse(row.v));
}
// The status strip needs one bit per affected call, not a second ledger.
// Cache one anonymous projection only while the persisted revision matches.
let projection;
function disputed(get,db,project){
  const marker=revision(get,project),now=Date.now();
  if(projection?.project===id(project)&&projection.marker===marker&&now>=projection.at&&now<projection.until)
    return projection;
  const events=eventsFor(db,project),ids=new Set();
  const until=events.reduce((n,r)=>r.at>now?Math.min(n,r.at):n,Infinity);
  let count=0;
  for(const c of identities(events.filter(r=>r.at<=now)))if(c.countDispute){
    ++count;
    for(const e of c.rows)if(e.local)ids.add(e.local);
  }
  projection={project:id(project),marker,at:now,until,count,has:key=>ids.has(key)};
  return projection;
}
function readProjects(projects,now) {
  if (!fs.existsSync(path.join(root,'room.sqlite'))) return [];
  return tx((_get,_put,_del,db)=>{
    return [...projects].flatMap(p=>eventsFor(db,p).filter(e=>e.at<=now));
  },true);
}
// Edges in the accounting graph belong to a project. Each *call* keeps
// its own parent. Labels are only a way to resolve the next ancestor; they
// cannot transfer a sibling's amount via a disputed or reused child name.
function relations(rows,task){
  const roots=new Set(),parents=new Map(),children=new Map(),nodes=new Set();
  const usable=rows.filter(c=>c.linkable&&!c.allocationPending&&c.mode!=='aggregate'&&c.state!=='not_sent');
  for(const c of usable){
    nodes.add(c.task);
    if(c.root||!c.parent)roots.add(c.root||c.task);
  }
  const link=(map,a,b)=>{
    if(!map.has(a))map.set(a,new Set());
    map.get(a).add(b);
  };
  const add=(parent,child)=>{
    link(parents,child,parent);link(children,parent,child);
  };
  for(const c of usable){
    if(c.root&&c.parent&&(c.root===c.task||c.root!==c.parent&&roots.has(c.parent))){
      c.allocationPending=true;continue;
    }
    const parent=c.root||c.parent;
    if(parent&&(parent!==c.task||!c.root))add(parent,c.task);
  }
  // If no independent call owns this label, an unresolved assignment is
  // the only path for its implicit descendants. Surface them to both sides
  // as pending. A verified sibling must not inherit this disputed edge.
  const fixed=new Set(usable.filter(c=>!c.allocationPending).map(c=>c.task));
  const blocked=new Set();
  for(const c of rows)if(c.allocationPending)for(const r of c.attribution){
    if(fixed.has(r.task)||roots.has(r.task))continue;
    blocked.add(r.task);
    for(const k of [r.parent,r.root])if(k)add(k,r.task);
  }
  // Peel acyclic paths without recursion. Preserve the unresolved tail
  // of each cycle and the descendants of ambiguous aliases.
  function unresolved(parents,children,anchors,scope){
    const degree=new Map(),ready=new Set(),unsafe=scope?blocked:new Set();
    for(const key of new Set([...parents.keys(),...children.keys()])){
      const n=parents.get(key)?.size||0;
      if(!n){ready.add(key);scope?.set(key,key)}else degree.set(key,n);
      if(n&&anchors.has(key)||n>1&&!scope)unsafe.add(key);
    }
    for(const key of ready)for(const child of children.get(key)||[]){
      // Two paths can be a retry with and without a repeated root.
      // Compare their actual owners first, then check local parent names.
      if(scope&&!unsafe.has(key)){
        const owner=scope.get(key);
        if(scope.has(child)&&scope.get(child)!==owner)unsafe.add(child);
        else scope.set(child,owner);
      }
      const left=degree.get(child)-1;
      if(!left)ready.add(child);
      degree.set(child,left);
    }
    for(const [key,n] of degree)if(n)unsafe.add(key);
    for(const key of unsafe)for(const child of children.get(key)||[])unsafe.add(child);
    return unsafe;
  }
  const scope=new Map(),unsafe=unresolved(parents,children,roots,scope);
  for(const c of rows)if(!c.root&&unsafe.has(c.parent))c.allocationPending=true;
  // An unresolved parent is present. Keep it out of the graph used to
  // assign amounts, but do not ask the user to recover a missing record.
  for(const c of usable)if(c.parent&&!c.root&&!nodes.has(c.parent)&&!roots.has(c.parent)&&!blocked.has(c.parent))
    c.orphan=true;

  // Resolve implicit edges before walking the full path inside a branch.
  // A parent name that exists only under a different root cannot be used
  // to enter this branch. Never recurse, even for arbitrarily deep chains.
  // A parentless call anchors itself. A namesake in another branch
  // must not make its label a shortcut into that branch.
  const owner=c=>c.root||(c.parent?scope.get(c.parent):c.task);
  // Summaries never supply edges. Retain the resolved tree for each
  // matching summary before the caller selects a session or date range.
  const rollups=new Map();
  for(const c of rows)if(c.mode==='aggregate'&&c.linkable&&!c.allocationPending)link(rollups,owner(c),c);
  const inside=new Map(),top=roots.has(task)||!nodes.has(task)&&children.has(task);
  for(const branch of grouped(usable.filter(c=>!c.allocationPending&&owner(c)),owner)){
    const anchor=owner(branch[0]),local=new Set(branch.map(c=>c.task));
    const up=new Map(),down=new Map();
    for(const c of branch)if(c.parent&&c.task!==anchor){
      if(c.parent!==anchor&&!local.has(c.parent))c.orphan=true;
      link(up,c.task,c.parent);link(down,c.parent,c.task);
    }
    const uncertain=unresolved(up,down,new Set());
    for(const c of branch)if(uncertain.has(c.parent))c.allocationPending=true;
    for(const sum of rollups.get(anchor)||[]){
      if(sum.parent&&(sum.task===anchor||up.has(sum.task)&&!up.get(sum.task).has(sum.parent)))continue;
      sum.coverage={anchor,branch,down};
    }
    if(task&&!top&&(local.has(task)||!nodes.has(task))){
      const reachable=new Set([task]);
      for(const key of reachable)for(const child of down.get(key)||[])reachable.add(child);
      inside.set(anchor,reachable);
    }
  }
  if(!task)return rows;
  const possible=new Set([task]);
  for(const path of inside.values())for(const node of path)possible.add(node);
  for(const key of possible)for(const child of children.get(key)||[]){
    if(!roots.has(child))possible.add(child);
  }
  function matches(r){
    if(r.root){
      if(top||r.root===task)return r.root===task;
      return r.task===task||inside.get(r.root)?.has(r.parent);
    }
    return r.task===task||possible.has(r.parent);
  }
  const result=[];
  for(const c of rows){
    // Root reports are disjoint. Resolve the call's own edge before
    // matching a reused label, including when only its counts disagree.
    // Non-root queries still collect every subtree of the given name.
    if(top&&c.linkable&&!c.allocationPending){
      const anchor=owner(c);
      if(anchor&&anchor!==task)continue;
    }
    const doubtful=c.pending||c.allocationPending;
    if(matches(c)||doubtful&&c.attribution.some(r=>matches(r)||r.parent===task||r.task===task))
      result.push(c.allocationPending?{...c,pending:true}:c);
  }
  return result;
}
function descendants(calls,task){
  return grouped(calls,c=>c.project).flatMap(rows=>relations(rows,task));
}
// A summary is never added to its component calls. A larger reported total
// or missing components are evidence of a gap. Late calls may exceed an old rollup.
function missingChildren(summary,visible) {
  if(!summary.coverage||summary.pending)return true;
  const {anchor,branch,down}=summary.coverage;
  const subtree=summary.task===anchor?null:new Set([summary.task]);
  if(subtree)for(const key of subtree)for(const child of down.get(key)||[])subtree.add(child);
  let measured=0,found=false;
  for(const c of branch){
    if(!visible.has(c)||c.allocationPending||subtree&&!subtree.has(c.task))continue;
    if(c.task===summary.task&&summary.parent&&c.parent&&c.parent!==summary.parent)continue;
    if(count(c.metrics.total)){measured+=c.metrics.total;found=true}
  }
  normalize(summary);
  const reported=summary.metrics.total;
  return !found || !count(reported) || reported>measured;
}
function select(q) {
  const {scope='default',project,task,session,timezone=Intl.DateTimeFormat().resolvedOptions().timeZone,
    workspace=[project],now=Date.now()}=q;
  check(valid(project) && time(now) &&
    ['default','session','task','today','week','project','overhead'].includes(scope),'invalid usage scope');
  check(valid(timezone),'invalid timezone');
  const shared=scope==='today' || scope==='week';
  if (shared) check(Array.isArray(workspace) && workspace.every(valid),'invalid workspace');
  const start=boundary(now,timezone,scope==='week');
  const events=readProjects(new Set(shared ? workspace : [project]),now);
  let calls=identities(events);
  differences(calls);
  const firstAt=events.reduce((min,e)=>Math.min(min,e.at),Infinity);
  const from=shared || scope==='default' ? start : firstAt;
  if (scope==='task' || scope==='overhead') {
    check(valid(task),'usage task required');
    calls=descendants(calls,id(task));
  }else calls=descendants(calls);
  if (scope==='session') {
    check(valid(session),'usage session required');
    const sid=id(session),matches=r=>r.session===sid&&!r.background;
    calls=calls.filter(c=>matches(c)||c.pending&&c.sessionClaims?.some(matches));
  }
  const visible=calls.filter(c=>c.at>=from);
  const done=visible.filter(c=>c.mode!=='aggregate' && c.state!=='not_sent' && !c.inFlight && !c.pending);
  done.forEach(normalize);
  const pending=visible.filter(c=>c.pending).length;
  const aggregates=visible.filter(c=>c.mode==='aggregate');
  // A verified amount with disputed task ownership remains part of the
  // independent ledger. Do not assign it to either possible root.
  const byTask=scope==='task'||scope==='overhead';
  const extra=byTask?[]:visible.filter(c=>c.allocationOnly&&!c.inFlight&&c.state!=='not_sent');
  extra.forEach(normalize);
  const ledger=[...done,...extra],unallocated=ledger.filter(c=>c.allocationPending);
  const uncertain=visible.some(c=>c.pending&&!c.allocationOnly)||byTask&&pending>0;
  const eligible=aggregates.length?new Set(done):null;
  const unverifiedAggregates=aggregates.filter(c=>missingChildren(c,eligible)).length;
  const totals=(calls,gap)=>({calls:calls.length,total:metric(calls,'total',gap)});
  return {done,visible,pending,info:{version:1,scope,timezone,timezoneSource:q.timezone?'configured':'system',
    through:iso(now),from:iso(from),firstAt:iso(firstAt),includesBackground:scope!=='session',
    inFlight:calls.filter(c=>c.inFlight && !c.pending).length,pending,
    countDisputes:visible.filter(c=>c.countDispute).length,
    allocationPending:visible.filter(c=>c.allocationPending).length,orphanLinks:visible.filter(c=>c.orphan).length,
    ...(!byTask?{ledger:totals(ledger,uncertain||unverifiedAggregates>0),unallocated:totals(unallocated,uncertain)}:{}),
    excludedAggregates:aggregates.length,unverifiedAggregates,
    excludedNotSent:visible.filter(c=>!c.pending && c.state==='not_sent').length,
    receiptTimes:done.filter(c=>c.timeBasis==='receipt').length,
    totalConflicts:done.filter(c=>Number.isSafeInteger(c.totalDelta) && c.totalDelta!==0).length,
    totalDifference:done.reduce((sum,c)=>sum+(Number.isSafeInteger(c.totalDelta) ? c.totalDelta : 0),0),
    incompleteComponents:done.filter(c=>!count(c.completeInput) || !count(c.completeOutput)).length,
    subscription:U,billing:U,untrackedNative:U}};
}
function detail(c) {
  const {target,location,model,phase,attempt,state,mode,semantics,metrics,totalDelta,pool,pending,inFlight}=c;
  return {target,location,model,phase,attempt,state,mode,semantics,countDispute:Boolean(c.countDispute),allocationPending:Boolean(c.allocationPending),orphan:Boolean(c.orphan),metrics:metrics ?? U,totalDelta:totalDelta ?? U,
    at:iso(c.at),timeBasis:c.timeBasis||'completion',pool,pending,inFlight,native:c.rows.map(r=>({source:r.source,at:iso(r.at),
      state:r.state,revision:r.revision,timeBasis:r.timeBasis||'completion',phase:r.phase,
      mode:r.mode,sequence:r.sequence,reset:r.mode==='cumulative'?r.reset:undefined,tokens:r.tokens}))};
}
function query(q) {
  const {done,visible,pending,info}=select(q), uncertain=pending>0 || info.unverifiedAggregates>0;
  const all=summary(done,uncertain);
  const phaseRows=phases.map(phase=>({phase,...phaseSummary(done.filter(c=>c.phase===phase),uncertain)}));
  const coordination=phaseSummary(done.filter(c=>phases.slice(0,3).includes(c.phase)),uncertain);
  const full=all.metrics.total.full, known=coordination.metrics.total.full;
  coordination.percent=count(full) && !info.inFlight && !phaseRows.at(-1).calls && (count(known) || !coordination.calls) ?
    percent(coordination.calls ? known : 0,full) : U;
  const models=grouped(done,c=>JSON.stringify([c.target,c.model])).map(rows=>({
    target:rows[0].target,model:rows[0].model,...summary(rows,uncertain)
  }));
  const pools=grouped(done,c=>c.pool).map(rows=>({pool:rows[0].pool,...summary(rows,uncertain)}));
  return {...info,...all,models,pools,phases:phaseRows,coordination,...(q.details?{details:visible.map(detail)}:{})};
}
function footer(q) {
  const {done,visible,pending,info}=select({...q,scope:'session'});
  const {metrics,hit}=summary(done,pending>0 || info.unverifiedAggregates>0);
  const target=targets.includes(q.target)||clientId(q.target)&&q.location==='cli' ? q.target : U, model=label(q.model);
  const last=visible.sort((a,b)=>b.at-a.at)[0];
  const c=last?.context;
  const current=c && !last.pending && last.model===model && model!==U && target===last.target &&
    c.window===id(q.window) && visible[1]?.at!==last.at;
  return {target,model,input:metrics.input.full,output:metrics.output.full,
    hit:count(hit.covered) && hit.covered===hit.expected && hit.percent!==U ? hit.percent+'%' : U,
    context:current ? percent(c.used,c.capacity)+'%' : U};
}

function format(r) {
  const zone = new Intl.DateTimeFormat('zh-CN',{timeZone:r.timezone,dateStyle:'short',timeStyle:'medium',hourCycle:'h23'});
  const local = iso=>iso===U ? U : zone.format(new Date(iso));
  const value = m=>String(m.known)+' ['+m.covered+'/'+m.expected+(m.na ? ', N/A '+m.na : '')+']';
  const hit = h=>(h.percent===U ? U : h.percent+'%')+' ['+h.covered+'/'+h.expected+']';
  const counts = row=>{
    const m=row.metrics;
    return 'Input '+value(m.input)+' · Output '+value(m.output)+' · Reasoning '+value(m.reasoning)+
      ' · Cache Read '+value(m.cacheRead)+' · Cache Write '+value(m.cacheWrite)+' · Total '+value(m.total)+
      ' · 命中 '+hit(row.hit);
  };
  const lines = [
    '用量 '+r.scope+'  '+local(r.from)+' 至 '+local(r.through)+'  '+r.timezone+
      (r.timezoneSource==='system' ? '（系统时区）' : '（配置时区）'),
    '首次采集 '+local(r.firstAt)+' · '+(r.includesBackground?'含关联后台':'仅前台，不含后台')+
      ' · 已结束 '+r.calls+' · 在途 '+r.inFlight+' · 待核 '+r.pending+' · 排除父级汇总 '+r.excludedAggregates+
      ' · 确认未投递 '+r.excludedNotSent,
    'Token 已知量 [覆盖/应计]，覆盖或口径不全时全量 UNKNOWN',
    '合计  '+counts(r)
  ];
  if(r.allocationPending){
    lines.push('归属待核 '+r.allocationPending+' 次 · 不分摊到可能的父任务');
    if(r.ledger)lines.push('独立总账 '+r.ledger.calls+' 次 · Total '+value(r.ledger.total)+
      ' · 其中归属未明 '+value(r.unallocated.total)+'（已包含）');
  }
  if(r.orphanLinks)lines.push('父记录缺失 '+r.orphanLinks+' 次，仅按已有父标识归集');
  if(r.countDisputes)lines.push('用量待核 '+r.countDisputes+' 次 · 同级计数冲突，未纳入确定量');
  for (const row of r.models) lines.push(row.target+' / '+row.model+' · '+row.calls+' 次  '+counts(row));
  for (const row of r.pools) lines.push('额度池 '+row.pool+' · '+row.calls+' 次 · Token '+value(row.metrics.total));
  if (r.scope==='overhead') {
    const labels=['分诊与规划','交接与汇总','讨论','执行','独立复核','返工','未知'];
    for (const [i,row] of [...r.phases,r.coordination].entries()) {
      const f=row.flagship;
      lines.push((labels[i] || '协调合计')+' · '+row.calls+' 次 · Token '+value(row.metrics.total)+
        ' · 旗舰 '+f.calls+' 次 '+value(f.metrics.total)+' · 旗舰属性待核 '+f.unclassified);
    }
    lines.push('协调占比 '+(r.coordination.percent===U ? U : r.coordination.percent+'%'));
  }
  if (r.receiptTimes) lines.push(r.receiptTimes+' 次仅有到件时间，实际完成日待核');
  if (r.totalConflicts) lines.push('官方 Total 与分项合计有差异 '+r.totalConflicts+' 次，净差 '+r.totalDifference+'，采用官方值');
  if (r.unverifiedAggregates) lines.push('缺少可核子项的汇总 '+r.unverifiedAggregates+' 份，完整分母 UNKNOWN');
  if (r.incompleteComponents) lines.push('输入或输出口径不全 '+r.incompleteComponents+' 次，仅列可核计数');
  lines.push('内部传输字节 '+value(r.metrics.bytes)+' · 订阅余额 '+r.subscription+' · 账单 '+r.billing,
    '未接入的原生 IDE 及采集前历史 UNKNOWN，Token 不折算购买力');
  const wrapped=[];
  for (const line of lines) {
    const [first,...rest]=line.split(' · ');
    wrapped.push(first);
    for (const part of rest) {
      const joined=wrapped.at(-1)+' · '+part;
      if (joined.replace(/[^\x00-\x7f]/g,'xx').length>80) wrapped.push('  '+part);
      else wrapped[wrapped.length-1]=joined;
    }
  }
  return wrapped.join('\n');
}

module.exports = {record,write,query,format,footer,revision,validCounts,disputed,stepId};
