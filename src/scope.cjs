'use strict';
const {check,hash}=require('./store.cjs');
const work=require('./work.cjs');
const now=()=>new Date().toISOString();
const accepts=(p,q)=>p.target===q.target&&p.model===q.model&&p.effort===q.effort;
const grant=(r,id)=>r.events.find(e=>e.type==='grant'&&e.id===id);
const receipt=(r,id)=>r.events.find(e=>e.type==='receipt'&&e.id===id)?.result;
function policy(q){
  if(q.children===undefined)return;
  const p=q.children;
  check(!q.generation&&q.parent===undefined&&p&&Number.isSafeInteger(p.limit)&&p.limit>0&&p.limit<=8&&
    Array.isArray(p.allow)&&p.allow.length>0&&p.allow.length<=8,'invalid child budget');
  const allow=p.allow.map(row=>{
    check(row&&['codex','claude','agy'].includes(row.target)&&[row.model,row.effort].every(s=>
      typeof s==='string'&&/^[a-zA-Z0-9][\w./-]{0,99}$/.test(s)),'invalid child route');
    return {target:row.target,model:row.model,effort:row.effort};
  });
  return {limit:p.limit,allow};
}
function status(r,get){
  const h=r.handoff;
  if(!h)return;
  const stale=require('./room.cjs').staleIds(r,get);
  const blocked=r.events.some(e=>e.type==='grant'&&(get('job:'+e.id)?.state!=='finished'||
    require('./implementation.cjs').inspect(get,r.roomId,e.id)?.state==='preparing'))||
    Object.keys(get(r.binding.key)?.active||{}).length>0||
    ['ready','submitted','unconfirmed'].includes(get('generation:'+r.roomId)?.state);
  const current=work.current(get,r.binding)&&h.verified.every(id=>!stale.has(id));
  return {seq:h.seq,digest:h.digest,saved:h.saved,state:!current?'stale':h.used?'consumed':blocked?'waiting':'ready',used:h.used};
}
function handoff(action,q,r,get,put,turns){
  check(q.authorized===true,'local authorization required');
  const key='background:'+q.room;
  if(action==='handoff'){
    check(work.current(get,r.binding)&&q.expected===(r.handoff?.seq??0),'work or handoff changed');
    const {done='',remaining,avoid='',verified=[]}=q;
    check([done,remaining,avoid].every(x=>typeof x==='string'&&x.length<=3000&&
      !/PRIVATE KEY|Bearer\s+\S+|sk-[\w-]{12}|(?:password|api[_-]?key|token)\s*[:=]/i.test(x))&&remaining.trim(),'invalid handoff text');
    check(Array.isArray(verified)&&verified.length<=16&&new Set(verified).size===verified.length&&
      verified.every(id=>turns.some(t=>t.id===id&&t.state==='returned')&&!get('job:'+id)?.generation),'unavailable evidence');
    const data={done,remaining,avoid,verified};
    r.roomId=q.room;
    r.handoff={...data,seq:q.expected+1,digest:hash(JSON.stringify(data)),saved:now()};
    put(key,r);
  }
  const h=status(r,get);
  const overview={room:q.room,revision:r.revision,handoff:h,turns,
    budget:r.budget?{limit:r.budget,used:turns.length}:undefined,generation:require('./generation.cjs').status(get,q.room)};
  if(action==='recover'&&h){
    const {done,remaining,avoid,verified}=r.handoff;
    return {...overview,notes:{done,remaining,avoid,verified}};
  }
  return overview;
}
function validate(q,r,get,aliases,feedback,stale){
  if(q.blind)check(!feedback.length&&q.resume===undefined,'blind review cannot see prior feedback');
  if(q.parent!==undefined){
    const p=grant(r,q.parent);
    check(!q.generation&&!q.children&&q.resume===undefined&&p?.children&&!p.parent&&!stale.has(p.id)&&
      receipt(r,p.id)?.state==='returned'&&get('job:'+p.id)?.expires>Date.now(),'parent unavailable');
    check(p.children.allow.some(x=>accepts(x,q))&&aliases.every(x=>p.aliases.includes(x))&&
      feedback.every(x=>x===p.id||p.feedback.includes(x)),'child scope denied');
    check(typeof q.step==='string'&&/^[\w-]{1,64}$/.test(q.step),'stable child step required');
    const prior=r.events.filter(e=>e.type==='grant'&&e.parent===p.id);
    check(!prior.some(e=>e.step===q.step),'child step already used');
    check(prior.length<p.children.limit,'child budget spent');
  }else check(q.step===undefined,'missing parent');
  const h=status(r,get);
  if(q.resume!==undefined){
    check(!q.generation&&h?.state==='ready'&&q.resume===h.seq,'handoff not ready');
    const {done,remaining,avoid,verified}=r.handoff;
    return {id:'handoff-'+h.seq,target:'lead',text:JSON.stringify({done,remaining,avoid,verified})};
  }
  check(!h||h.state==='consumed','handoff pending, recover first');
}
module.exports={policy,status,handoff,validate,grant,receipt};
