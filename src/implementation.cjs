'use strict';
// Models produce data only. The local Lead supplies paths separately. No project
// command, configuration, hook or model-provided script is executed for checks.
const {hash,tx,check}=require('./store.cjs');
const {parseStrictJson}=require('./strict-json.cjs');
const sandbox=require('./sandbox.cjs'),db=require('./room.cjs'),scope=require('./scope.cjs');
const key=(room,id)=>'draft:'+hash(JSON.stringify([room,id]));
function valid(get,q){
  const r=get('background:'+q.room);
  check(r&&r.revision===q.revision&&!db.staleIds(r,get).has(q.id),'invalid draft scope');
  const grant=scope.grant(r,q.id),reply=scope.receipt(r,q.id);
  check(grant&&!grant.ops.length&&reply?.state==='returned'&&hash(reply.output)===q.digest,'verify output digest first');
  return {r,grant,reply};
}
function verifyArchived(get,archive,q){
  check(archive.room===q.room&&archive.revision===q.revision&&
    require('./work.cjs').current(get,archive.binding)&&archive.decision.adopted.includes(q.id),'invalidated');
  // Closing removes the raw output. Only this turn's saved digest can identify it.
  const turn=archive.turns.find(entry=>entry.id===q.id);
  check(turn?.state==='returned'&&turn.digest,'archived output digest unavailable');
  check(turn.digest===q.digest,'verify output digest first');
}
function files(q,ctx){
  const {r,grant,reply}=ctx;
  check(Array.isArray(q.paths)&&q.paths.length&&q.paths.length<=24,'explicit paths required');
  const edits=parseStrictJson(reply.output).edits;
  check(Array.isArray(edits)&&edits.length===q.paths.length,'unexpected edits');
  const seen=new Set();
  return edits.map(e=>{
    check(typeof e?.name==='string'&&!seen.has(e.name)&&Object.keys(e).length===2&&typeof e.text==='string','invalid edit');
    seen.add(e.name);
    const selected=q.paths.find(x=>x.name===e.name);
    check(selected&&typeof selected.path==='string','unapproved file');
    const original=r.manifest.find(f=>f.name===e.name&&f.kind==='text');
    if(original)check(grant.aliases.includes(e.name),'material not granted');
    else check(/^new-[a-zA-Z0-9_-]{1,40}$/.test(e.name)&&selected.create===true,'creation denied');
    const code=e.text;
    let syntax='unchecked';
    if(/\.json$/i.test(selected.path)){JSON.parse(code);syntax='json';}
    if(/\.(?:js|mjs|cjs)$/i.test(selected.path)){
      require('node:child_process').execFileSync(process.execPath,['--check','--input-type='+
        (/\.mjs$/i.test(selected.path)?'module':'commonjs'),'-'],
        {input:code,stdio:['pipe','ignore','ignore'],env:require('./summon.cjs').systemEnv(),windowsHide:true,timeout:5000});
      syntax='node-check';
    }
    return {path:selected.path,text:code,base:original?.sha256??null,syntax};
  });
}
function inspect(get,room,id){
  const item=get(key(room,id));
  if(!item)return;
  return {state:item.state,candidate:item.record?.id??item.pending,checks:item.checks,hash:item.hash};
}
function offlineDraft(get,q){
  const item=get(key(q.room,q.id));
  check(item?.state==='staged'&&item.revision===q.revision&&item.record.id===q.candidate,'unknown draft');
  return item;
}
function run(action,q){
  check(q.authorized===true&&typeof q.id==='string','local approval required');
  const k=key(q.room,q.id);
  if(action==='recover_draft'){
    return tx((get,put,del)=>{
      const item=get(k);
      check(item?.state==='preparing'&&item.revision===q.revision&&item.pending===q.candidate&&
        q.verified_idle===true,'verify interrupted candidate first');
      const record=sandbox.recover(item.pending);
      if(!record){
        check(q.inspected_partial===true,'inspect partial files first');
        del(k);
        return {state:'released',candidate:item.pending};
      }
      put(k,{...item,state:'staged',record,hash:hash(JSON.stringify(record.files))});
      return record;
    });
  }
  if(action==='stage'){
    const ctx=tx(get=>valid(get,q),true);
    const edits=files(q,ctx),fingerprint=hash(JSON.stringify([q.digest,q.source,q.paths]));
    const pending=require('node:crypto').randomUUID();
    const saved=tx((get,put)=>{
      valid(get,q);
      const prior=get(k);
      if(prior){
        check(prior.fingerprint===fingerprint&&prior.state==='staged','draft unavailable');
        return prior;
      }
      put(k,{state:'preparing',pending,fingerprint,revision:q.revision,checks:edits.map(x=>x.syntax)});
    });
    if(saved){sandbox.verify(saved.record);return saved.record;}
    let record;
    try{
      record=sandbox.stage({source:q.source,edits},pending);
      tx((get,put)=>{
        valid(get,q);
        check(get(k)?.pending===pending&&get(k).state==='preparing','draft changed');
        put(k,{state:'staged',fingerprint,record,revision:q.revision,
          checks:edits.map(x=>x.syntax),hash:hash(JSON.stringify(record.files))});
      });
      return record;
    }catch(error){
      if(record)sandbox.dispose(record);
      if(!error.message?.includes('retained for inspection'))
        tx((get,put,del)=>{if(get(k)?.pending===pending&&get(k).state==='preparing')del(k)});
      throw error;
    }
  }
  const item=tx(get=>get(k),true);
  check(item?.state==='staged'&&item.revision===q.revision,'unknown draft');
  if(action==='draft')return item.record;
  check(item.record.id===q.candidate,'wrong candidate');
  if(action==='verify'){
    sandbox.verify(item.record);
    return tx(get=>{
      const current=get(k);
      check(current?.state==='staged'&&current.revision===q.revision&&current.record.id===q.candidate,'draft unavailable');
      const archived=get('trace:'+q.room);
      if(archived)verifyArchived(get,archived,q);
      else valid(get,q);
      return {verified:true,checks:item.checks,hash:item.hash};
    },true);
  }
  check(action==='discard','unknown action');
  return tx((get,put)=>{
    offlineDraft(get,q);
    require('./offline.cjs').assertIdle(get,q.candidate);
    const result=sandbox.dispose(item.record);
    put(k,{state:'discarded',hash:item.hash});
    return result;
  });
}
function checkClose(get,room,id,adopt){
  const item=get(key(room,id));
  if(!item)return;
  check(item.state!=='preparing','draft still being prepared');
  if(item.record)require('./offline.cjs').checkClose(get,room,id,item,adopt);
  else check(!adopt,'missing draft');
}
module.exports={run,inspect,checkClose,offlineDraft,valid};
