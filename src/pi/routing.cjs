'use strict';

// Pure projection. Call choose and record the reservation inside the same
// store.tx. One row per dispatch, including all unsettled rows across projects.
const UNKNOWN = 'UNKNOWN';
const minute = 60_000;
const {builtins:targets,clientRoute,windowsRoute,targetIds}=require('./clients.cjs');
const names = xs => Array.isArray(xs) && xs.every(name);
const name = x => typeof x === 'string' && /^[a-zA-Z0-9][\w.:-]{0,127}$/.test(x);
const stamp = x => Number.isSafeInteger(x) && x >= 0 && x <= 8.64e15;
const poolOf = r => /^go$/i.test(r.pool) ? 'go' : (r.pool ?? (['ds','kimi'].includes(r.target) ? 'go' : r.target));
const active = u => u.state !== 'done' && u.state !== 'manual';

// Never convert tokens, percentages or money into calls. A stale window does
// not refill on the clock. An explicit reading must be refreshed to resume.
function balance(routes, usage, now) {
  const pending = usage.filter(active).length;
  const unknown = {remaining:UNKNOWN,limit:UNKNOWN,available:UNKNOWN,reserved:pending,
    observedAt:UNKNOWN,resetAt:UNKNOWN,source:UNKNOWN,fresh:false};
  const readings = routes.map(r=>r.quota).filter(q=>q !== undefined);
  let reason;
  if (routes.some(r=>r.expiresAt !== undefined && (!stamp(r.expiresAt) || r.expiresAt <= now))) {
    reason = 'subscription_expired';
  }
  // A metered window and the subscription expiry have different
  // recovery conditions. Never synthesize expiry from a zero reading.
  const held=routes.find(r=>r.windowExhausted===true);
  if (held) reason ||= held.target+'_quota_exhausted';
  if (routes.some(r=>r.unverified||r.subscriptionObservedAt>now))reason||='subscription_unverified';
  if (routes.some(r=>r.staleQuota))return {quota:unknown,reason:reason||'quota_stale'};
  if (routes.some(r=>r.quotaConflict===true)) return {quota:unknown,reason:reason||'quota_conflict'};
  if (!readings.length) return {quota:unknown,reason};
  const invalid = {quota:unknown,reason:reason || 'quota_invalid'};
  if (readings.some(q=>!stamp(q?.observedAt) || q.observedAt > now)) return invalid;
  readings.sort((a,b)=>b.observedAt-a.observedAt);
  const {remaining,limit,resetAt,observedAt,source,unit='calls',maxAgeMs=5*minute} = readings[0];
  if (!name(source) || source.toUpperCase() === UNKNOWN || unit !== 'calls' ||
      !Number.isSafeInteger(limit) || limit <= 0 || !Number.isSafeInteger(remaining) ||
      remaining < 0 || remaining > limit || !stamp(resetAt) || resetAt <= observedAt ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0) return invalid;
  if (readings.some(q=>q.observedAt === observedAt && (q.remaining !== remaining ||
      q.limit !== limit || q.resetAt !== resetAt || (q.unit ?? 'calls') !== unit ||
      (q.maxAgeMs ?? 5*minute) !== maxAgeMs || !name(q.source) || q.source.toUpperCase() === UNKNOWN))) {
    return {quota:unknown,reason:reason || 'quota_conflict'};
  }
  if (now >= resetAt || now-observedAt > maxAgeMs) {
    return {quota:{...unknown,source,observedAt,resetAt},reason:reason || 'quota_stale'};
  }
  // A newer reading can absorb completed calls only. It cannot prove that
  // an outstanding delivery is reflected yet. Equal timestamps are ambiguous.
  const reserved = pending + usage.filter(u=>u.state === 'done' && (!stamp(u.at) || u.at >= observedAt)).length;
  const available = Math.max(0,remaining-reserved);
  if (!available) reason ||= 'quota_exhausted';
  return {quota:{remaining,limit,available,reserved,observedAt,resetAt,source,fresh:true},reason};
}

function describe(routes, usage = [], now = Date.now()) {
  if (!Array.isArray(routes) || !Array.isArray(usage) || !stamp(now) ||
      routes.some(r=>!name(r?.id) || !(targets.includes(r.target)||clientRoute(r)) || !name(poolOf(r))) ||
      new Set(routes.map(r=>r.id)).size !== routes.length) throw Error('invalid route configuration');
  const ids = new Map(routes.map(r=>[r.id,r]));
  const pools = new Map();
  return routes.map(route=>{
    const {id,target,location} = route;
    const pool = poolOf(route);
    if (!pools.has(pool)) {
      const charges = usage.filter(u=>poolOf(u.pool == null ? ids.get(u.route) ?? u : u) === pool);
      pools.set(pool,balance(routes.filter(r=>poolOf(r) === pool),charges,now));
    }
    const {quota,reason} = pools.get(pool);
    const load = usage.filter(u=>u.target === target && active(u)).length;
    const row = (state,why=state) => ({id,target,location,pool,state,reason:why,quota,load});
    if (route.rollingBlocked) return row('exhausted','five_hour_quota_below_floor');
    if (route.weeklyBlocked) return row('exhausted','weekly_quota_below_floor');
    if (route.foreignSession===true) return row('unknown','native session belongs to another project');
    if (usage.some(u=>u.state === 'manual' && (u.target === target || !u.target && u.route === id))) return row('manual');
    // Status, reservation and preflight share the same occupancy check.
    // Fall back to the old route ID only where destination keys are missing.
    const held = usage.filter(u=>active(u) && (!u.target||u.target===target) &&
      (u.sessionKey&&route.sessionKey ? u.sessionKey===route.sessionKey : u.route===id));
    if (held.length) {
      if (held.some(u=>!['running','waiting'].includes(u.state))) return row('unknown','unconfirmed');
      return row(held.some(u=>u.state === 'running') ? 'running' : 'waiting');
    }
    if (target === 'kimi' && route.model !== 'opencode-go/kimi-k3.2-flash') return row('offline','model_locked');
    if (location==='cli'&&(!clientRoute(route)||!route.readOnlyVerified||!(route.noExtraCost||route.billing==='metered'&&route.meter)||!route.pinnedOnly))
      return row('offline',route.blocker||'client_unverified');
    if (location==='local'&&!['ds','kimi'].includes(target)&&!(target==='agy'&&route.localLead)&&
        !((windowsRoute(route)||route.pinnedReview)&&route.readOnlyVerified&&route.noExtraCost&&route.pinnedOnly))
      return row('offline',route.blocker||'local_forbidden');
    if (route.disabled === true) return row('offline','disabled');
    if (route.online === false) return row('offline');
    if (route.online !== true) return row('unknown','availability_unknown');
    if (route.authorized !== true) return row('unknown','authorization_required');
    if (route.billing !== 'subscription'&&!(location==='cli'&&route.billing==='metered'&&route.meter)) return row('unknown','billing_unverified');
    if (!['cloud','linux','local','cli'].includes(location) || typeof route.model !== 'string' ||
        !/^[a-zA-Z0-9][\w./:-]{0,127}$/.test(route.model) || !name(route.effort) ||
        !names(route.tools ?? [])) return row('unknown','invalid_capability');
    if (route.localExpired) return row('exhausted','subscription_expired');
    if (reason) return row((reason==='subscription_expired'||reason.endsWith('quota_exhausted')) ? 'exhausted' : 'unknown',reason);
    return row('idle');
  });
}

// Resolve an explicit request before scoring. Never weaken allow, tools or
// location for a fallback. Kimi acceptance is opt-in, never an execution route.
function choose(routes, request = {}, usage = [], now = Date.now(), readings = {}) {
  const {target='auto',tools=[],location='cloud',previous,allow,model,effort,general,acceptance} = request;
  if (!['auto',...targetIds(routes)].includes(target) || !['cloud','linux','local','cli'].includes(location) ||
      !names(tools) || (allow !== undefined && !names(allow))) throw Error('invalid routing request');
  const states = describe(routes,usage,now);
  const reasons = new Set();
  let best, fallback, score = -Infinity;
  for (const [i,r] of routes.entries()) {
    if (target !== 'auto' && target !== r.target) continue;
    if (allow && !allow.includes(r.id)) { reasons.add('outside_scope'); continue; }
    if ((acceptance === true && target !== 'kimi'&&!request.finalDesk) || (r.target === 'kimi'&&!request.positioned&&!acceptance&&!request.triage) || (r.target === 'ds' && general !== true)) {
      reasons.add('role_unavailable'); continue;
    }
    if ((clientRoute(r)||windowsRoute(r)||r.pinnedReview)&&(target==='auto'||!request.pinned)) { reasons.add('position_required'); continue; }
    if (r.location !== location) { reasons.add('location_unavailable'); continue; }
    const row = states[i];
    if (row.state !== 'idle') { reasons.add(row.reason); continue; }
    if ((model !== undefined && model !== r.model) || (effort !== undefined && effort !== r.effort) ||
        !tools.every(t=>r.tools?.includes(t))) { reasons.add('capability_unavailable'); continue; }
    if (r.id === request.deprioritize) { fallback=r; continue; }
    if (r.id === previous) return r;
    const q = row.quota;
    // Prefer fresh headroom. Give earlier resets up to twice the weight;
    // discount concurrent load. Unknown readings rank below known capacity.
    const scoreWindow=(fraction,resetAt)=>fraction*(1+1/(1+(resetAt-now)/(60*minute)));
    const scores=[];
    if(q.fresh)scores.push(scoreWindow(q.available/q.limit,q.resetAt));
    // Official windows are percentages, not an estimated number of calls.
    // Compare relative headroom only, with the tightest verified window first.
    const reading=readings[r.target];
    if(reading?.fresh)for(const w of reading.windows){
      if(w.resetAt>now&&w.remaining>=0&&w.remaining<=1)scores.push(scoreWindow(w.remaining,w.resetAt));
    }
    const value = scores.length ? Math.min(...scores)/(1+row.load) : -row.load;
    if (value > score) { best = r; score = value; }
  }
  if (!best && fallback) return fallback;
  if (!best) throw Error(target+' unavailable: '+([...reasons].join(', ') || 'not_configured'));
  return best;
}

// A worker only needs anonymous quota constraints of other routes in its
// pool, not their destinations, credentials, material references or prompts.
function poolPolicy(routes,selected) {
  const pool=poolOf(selected);
  return routes.filter(r=>r.id!==selected.id&&poolOf(r)===pool&&(r.quota!==undefined||r.expiresAt!==undefined))
    .map(({id,target,quota,expiresAt})=>({id,target,pool,quota,expiresAt}));
}

module.exports = {choose, describe, poolPolicy, poolOf, balance};
