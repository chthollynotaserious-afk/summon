'use strict';
// Counterexamples written by DeepSeek V4.1 Flash from the requirements alone.
// Harness adaptations are listed in evidence/ds-counterexamples.md.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict');
const temp=n=>fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),n)));
const home=process.env.SUMMON_ROOM_HOME=temp('dsx-');process.env.SUMMON_WORKSPACE_HOME=temp('dsx-r-');
const {start,G,X,N}=require('./fixtures/threads.cjs');
test.after(()=>{for(const d of [home,process.env.SUMMON_WORKSPACE_HOME])fs.rmSync(d,{recursive:true,force:true})});
// add() returns an id; status() takes the saved record.
const g2of=g=>G.read(g.id),noteOf=(g,id)=>G.read(g.id).notes.find(n=>n.id===id);

test('反例：作者忙时补充提前泄漏，或重载后重复送达', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    let last;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) { last = e; }
      await sleep(20);
    }
    throw new Error('等待超时：' + label + (last ? ' / ' + last.message : ''));
  };
  const token = 'BUSY_SUPPLEMENT_ONCE_7f3a';
  let release;
  let entered = false;
  const gate = new Promise((r) => (release = r));
  const ran = {};
  const h = await start(t, 'supp-busy-once', { 'a.js': 'A\n', 'b.js': 'C\n' }, async (seat, data) => {
    const s = String(seat).toLowerCase();
    if (s === 'work' || s === 'lead') {
      if (!ran[s]) {
        ran[s] = true;
        entered = true;
        await gate;
        return s === 'work'
          ? { edits: [{ path: 'a.js', old: 'A', new: 'B' }] }
          : { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
      }
      return s === 'work' ? { edits: [{ path: 'a.js', old: 'A', new: 'B2' }] } : { edits: [{ path: 'b.js', old: 'C', new: 'D2' }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => {
      if (typeof x === 'string') return x;
      if (!x || typeof x !== 'object') return null;
      return x.id != null ? x.id : (x.threadId != null ? x.threadId : null);
    };
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  await waitFor(() => list().length >= 1, '建串');
  const tid = list()[0].id;
  await waitFor(() => entered, '作者进入忙态');
  await h.T.talk(tid, 'default', '@DS '+token);
  const authors = (x) => ['work', 'lead'].includes(String(x.seat).toLowerCase());
  assert.equal(
    h.seen.some((x) => authors(x) && JSON.stringify(x.data).includes(token)),
    false,
    '作者忙时当前调用不能提前包含补充'
  );
  release();
  await h.ready();
  await waitFor(
    () => h.seen.some((x) => authors(x) && JSON.stringify(x.data).includes(token)),
    '安全边界送达'
  );
  await sleep(250);
  const countSeat = (seat) => h.seen.filter(
    (x) => String(x.seat).toLowerCase() === seat && JSON.stringify(x.data).includes(token)
  ).length;
  const w = countSeat('work');
  const l = countSeat('lead');
  assert.ok(w + l >= 1, '补充应至少送达一位作者');
  assert.ok(w <= 1 && l <= 1, `每个作者最多送达一次，实际 work=${w}, lead=${l}`);
  await h.T.load('default');
  await G.read(tid);
  await sleep(200);
  assert.equal(countSeat('work') + countSeat('lead'), w + l, '重载或读账本不能再次派发同一补充');
});

test('反例：未送达补充已收回却仍被派发给作者', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) {}
      await sleep(20);
    }
    throw new Error('等待超时：' + label);
  };
  const token = 'WITHDRAWN_PENDING_2c91';
  let release;
  let entered = false;
  const gate = new Promise((r) => (release = r));
  const ran = {};
  const h = await start(t, 'supp-withdraw', { 'a.js': 'A\n', 'b.js': 'C\n' }, async (seat, data) => {
    const s = String(seat).toLowerCase();
    if (s === 'work' || s === 'lead') {
      if (!ran[s]) {
        ran[s] = true;
        entered = true;
        await gate;
        return s === 'work'
          ? { edits: [{ path: 'a.js', old: 'A', new: 'B' }] }
          : { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
      }
      return { edits: [] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : (x && x.threadId != null ? x.threadId : null));
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  await waitFor(() => list().length >= 1, '建串');
  const tid = list()[0].id;
  await waitFor(() => entered, '作者进入忙态');
  const r = await h.T.talk(tid, 'default', '@DS '+token);
  let mid = typeof r === 'string' ? r : (r && (r.id || r.mid || r.messageId || (r.message && r.message.id)));
  if (!mid) {
    const gg = await G.read(tid);
    const m = (gg.messages || []).find((x) => JSON.stringify(x).includes(token));
    mid = m && m.id;
  }
  assert.ok(mid, '应取得待送达补充的消息 id');
  await h.T.withdraw(tid, 'default', mid);
  release();
  await h.ready();
  await sleep(350);
  const leaked = h.seen.filter((x) => {
    const s = String(x.seat).toLowerCase();
    return (s === 'work' || s === 'lead') && JSON.stringify(x.data).includes(token);
  });
  assert.equal(leaked.length, 0, '已收回的未送达补充不得再进入任何作者调用');
});

test('反例：待送达补充转投另一串后仍回漏原串，或目标串收不到', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    let last;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) { last = e; }
      await sleep(20);
    }
    throw new Error('等待超时：' + label + (last ? ' / ' + last.message : ''));
  };
  const token = 'REDIRECT_PENDING_4d2e';
  let releaseA, releaseB;
  const gateA = new Promise((r) => (releaseA = r));
  const gateB = new Promise((r) => (releaseB = r));
  let enteredA = 0;
  let enteredB = 0;
  const ran = {};
  const h = await start(t, 'supp-redirect', {
    'a.js': 'A\n', 'b.js': 'C\n', 'c.js': 'X\n', 'd.js': 'M\n'
  }, async (seat, data) => {
    const s = String(seat).toLowerCase();
    const txt = JSON.stringify(data);
    const isB = txt.includes('c.js') || txt.includes('d.js');
    if (s === 'work' || s === 'lead') {
      const key = (isB ? 'B:' : 'A:') + s;
      if (!ran[key]) {
        ran[key] = true;
        if (isB) enteredB += 1; else enteredA += 1;
        await (isB ? gateB : gateA);
        if (isB) {
          return s === 'work'
            ? { edits: [{ path: 'c.js', old: 'X', new: 'Y' }] }
            : { edits: [{ path: 'd.js', old: 'M', new: 'N' }] };
        }
        return s === 'work'
          ? { edits: [{ path: 'a.js', old: 'A', new: 'B' }] }
          : { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
      }
      return { edits: [] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => {
      if (typeof x === 'string') return x;
      if (!x || typeof x !== 'object') return null;
      return x.id != null ? x.id : (x.threadId != null ? x.threadId : null);
    };
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  await h.w.send('/group patch c.js,d.js | . | - | Work 改 c，Lead 改 d，Review 盲审');
  await waitFor(() => list().length >= 2, '两个串创建');
  const es = list();
  const tidA = (es.find((e) => JSON.stringify(e.raw).includes('a.js')) || es[0]).id;
  let tidB = (es.find((e) => JSON.stringify(e.raw).includes('c.js')) || {}).id;
  if (!tidB || tidB === tidA) tidB = (es.find((e) => e.id && e.id !== tidA) || es[1] || {}).id;
  await waitFor(() => enteredA > 0, '两个串的作者都进入忙态');
  const r = await h.T.talk(tidA, 'default', '@DS '+token);
  let mid = typeof r === 'string' ? r : (r && (r.id || r.mid || r.messageId || (r.message && r.message.id)));
  if (!mid) {
    const ga = await G.read(tidA);
    const m = (ga.messages || []).find((x) => JSON.stringify(x).includes(token));
    mid = m && m.id;
  }
  assert.ok(mid, '应取得待转投补充的消息 id');
  await h.T.redirect(tidA, 'default', mid, tidB);
  releaseA();
  releaseB();
  const isAuthor = (x) => ['work', 'lead'].includes(String(x.seat).toLowerCase());
  const inB = (x) => {
    const s = JSON.stringify(x.data);
    return s.includes('c.js') || s.includes('d.js');
  };
  const inA = (x) => {
    const s = JSON.stringify(x.data);
    return s.includes('a.js') || s.includes('b.js');
  };
  await waitFor(
    () => h.seen.some((x) => isAuthor(x) && inB(x) && JSON.stringify(x.data).includes(token)),
    '目标串收到转投补充'
  );
  await sleep(250);
  const aLeak = h.seen.filter(
    (x) => isAuthor(x) && inA(x) && JSON.stringify(x.data).includes(token)
  ).length;
  assert.equal(aLeak, 0, '转投后原串不得再收到该补充');
  const bHits = h.seen.filter(
    (x) => isAuthor(x) && inB(x) && JSON.stringify(x.data).includes(token)
  );
  const bw = bHits.filter((x) => String(x.seat).toLowerCase() === 'work').length;
  const bl = bHits.filter((x) => String(x.seat).toLowerCase() === 'lead').length;
  assert.ok(bw + bl >= 1, '目标串应收到转投补充');
  assert.ok(bw <= 1 && bl <= 1, `目标串每个作者最多一次，实际 work=${bw}, lead=${bl}`);
});

test('反例：已送达补充还能被改投到另一串', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    let last;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) { last = e; }
      await sleep(20);
    }
    throw new Error('等待超时：' + label + (last ? ' / ' + last.message : ''));
  };
  const token = 'DELIVERED_IMMUTABLE_91ab';
  const ping = 'PING_TARGET_5e77';
  const done = {};
  const h = await start(t, 'supp-delivered-immutable', {
    'a.js': 'A\n', 'b.js': 'C\n', 'c.js': 'X\n', 'd.js': 'M\n'
  }, async (seat, data) => {
    const s = String(seat).toLowerCase();
    const txt = JSON.stringify(data);
    const isB = txt.includes('c.js') || txt.includes('d.js');
    if (s === 'work' || s === 'lead') {
      const key = (isB ? 'B:' : 'A:') + s;
      if (!done[key]) {
        done[key] = true;
        if (isB) {
          return s === 'work'
            ? { edits: [{ path: 'c.js', old: 'X', new: 'Y' }] }
            : { edits: [{ path: 'd.js', old: 'M', new: 'N' }] };
        }
        return s === 'work'
          ? { edits: [{ path: 'a.js', old: 'A', new: 'B' }] }
          : { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
      }
      return { edits: [] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => {
      if (typeof x === 'string') return x;
      if (!x || typeof x !== 'object') return null;
      return x.id != null ? x.id : (x.threadId != null ? x.threadId : null);
    };
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  await h.w.send('/group patch c.js,d.js | . | - | Work 改 c，Lead 改 d，Review 盲审');
  await waitFor(() => list().length >= 2, '两个串创建');
  const es = list();
  const tidA = (es.find((e) => JSON.stringify(e.raw).includes('a.js')) || es[0]).id;
  let tidB = (es.find((e) => JSON.stringify(e.raw).includes('c.js')) || {}).id;
  if (!tidB || tidB === tidA) tidB = (es.find((e) => e.id && e.id !== tidA) || es[1] || {}).id;
  await waitFor(async () => {
    const ga = await G.read(tidA);
    const gb = await G.read(tidB);
    let da = '';
    let db = '';
    try { da = X.digest(ga) || ''; } catch (e) {}
    try { db = X.digest(gb) || ''; } catch (e) {}
    return !!da && !!db;
  }, '两串候选备好');
  const isAuthor = (x) => ['work', 'lead'].includes(String(x.seat).toLowerCase());
  const inB = (x) => {
    const s = JSON.stringify(x.data);
    return s.includes('c.js') || s.includes('d.js');
  };
  const inA = (x) => {
    const s = JSON.stringify(x.data);
    return s.includes('a.js') || s.includes('b.js');
  };
  const r = await h.T.talk(tidA, 'default', '@DS '+token);
  await waitFor(
    () => h.seen.some((x) => isAuthor(x) && inA(x) && JSON.stringify(x.data).includes(token)),
    '原串已送达'
  );
  let mid = typeof r === 'string' ? r : (r && (r.id || r.mid || r.messageId || (r.message && r.message.id)));
  if (!mid) {
    const ga = await G.read(tidA);
    const m = (ga.messages || []).find((x) => JSON.stringify(x).includes(token));
    mid = m && m.id;
  }
  assert.ok(mid, '应取得已送达补充的消息 id');
  try {
    await h.T.redirect(tidA, 'default', mid, tidB);
  } catch (e) {}
  await h.T.talk(tidB, 'default', '@DS '+ping);
  await waitFor(
    () => h.seen.some((x) => isAuthor(x) && inB(x) && JSON.stringify(x.data).includes(ping)),
    '目标串触发新调用'
  );
  await sleep(250);
  const leaked = h.seen.filter(
    (x) => isAuthor(x) && inB(x) && JSON.stringify(x.data).includes(token)
  ).length;
  assert.equal(leaked, 0, '已送达补充不能被改投到目标串');
});

test('反例：停止一个串会拖住另一个串的候选与批准写入', {skip: process.platform !== 'win32' && 'requires Windows ProjectBroker'}, async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    let last;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) { last = e; }
      await sleep(20);
    }
    throw new Error('等待超时：' + label + (last ? ' / ' + last.message : ''));
  };
  let releaseA, releaseB;
  const gateA = new Promise((r) => (releaseA = r));
  const gateB = new Promise((r) => (releaseB = r));
  let enteredA = 0;
  let enteredB = 0;
  const ran = {};
  const h = await start(t, 'stop-independent', {
    'a.js': 'A\n', 'b.js': 'C\n', 'c.js': 'X\n', 'd.js': 'M\n'
  }, async (seat, data) => {
    const s = String(seat).toLowerCase();
    const txt = JSON.stringify(data);
    const isB = txt.includes('c.js') || txt.includes('d.js');
    if (s === 'work' || s === 'lead') {
      const key = (isB ? 'B:' : 'A:') + s;
      if (!ran[key]) {
        ran[key] = true;
        if (isB) enteredB += 1; else enteredA += 1;
        await (isB ? gateB : gateA);
        if (isB) {
          return s === 'work'
            ? { edits: [{ path: 'c.js', old: 'X', new: 'Y' }] }
            : { edits: [{ path: 'd.js', old: 'M', new: 'N' }] };
        }
        return s === 'work'
          ? { edits: [{ path: 'a.js', old: 'A', new: 'B' }] }
          : { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
      }
      return { edits: [] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => {
      if (typeof x === 'string') return x;
      if (!x || typeof x !== 'object') return null;
      return x.id != null ? x.id : (x.threadId != null ? x.threadId : null);
    };
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  await h.w.send('/group patch c.js,d.js | . | - | Work 改 c，Lead 改 d，Review 盲审');
  await waitFor(() => list().length >= 2, '两个串创建');
  const es = list();
  const tidA = (es.find((e) => JSON.stringify(e.raw).includes('a.js')) || es[0]).id;
  let tidB = (es.find((e) => JSON.stringify(e.raw).includes('c.js')) || {}).id;
  if (!tidB || tidB === tidA) tidB = (es.find((e) => e.id && e.id !== tidA) || es[1] || {}).id;
  await waitFor(() => enteredA > 0, '两个串都进入忙态');
  await h.T.stop(tidA, 'default');
  releaseA();
  releaseB();
  let db = '';
  await waitFor(async () => {
    const gb = await G.read(tidB);
    try { db = X.digest(gb) || ''; } catch (e) { db = ''; }
    return !!db;
  }, 'B 串候选备好');
  await sleep(150);
  db = X.digest(await G.read(tidB));
  assert.ok(db, 'B 串摘要应可用');
  await h.T.approve(tidB, 'default', db);
  await waitFor(async () => (await h.read('c.js')) === 'Y\n', 'B 串批准写入');
  releaseA();
  await sleep(200);
  assert.equal(await h.read('a.js'), 'A\n', '停止 A 不能把 A 的候选悄悄写入');
  assert.equal(await h.read('c.js'), 'Y\n', 'B 串写入应保持');
});

test('反例：批准前磁盘文件已变，旧摘要卡片仍执行写入', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = {};
  const h = await start(t, 'approve-disk-changed', { 'a.js': 'A\n', 'b.js': 'C\n' }, async (seat) => {
    const s = String(seat).toLowerCase();
    if (s === 'work') {
      if (done.work) return { edits: [] };
      done.work = true;
      return { edits: [{ path: 'a.js', old: 'A', new: 'B' }] };
    }
    if (s === 'lead') {
      if (done.lead) return { edits: [] };
      done.lead = true;
      return { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : null);
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  const g = await h.ready();
  await sleep(150);
  const tid = g.id != null ? g.id : list()[0].id;
  const fresh = await G.read(tid);
  const digest = X.digest(fresh);
  assert.ok(digest, '应取得当前摘要');
  fs.writeFileSync(path.join(h.root, 'a.js'), 'Z\n');
  const beforeCalls = h.seen.length;
  try { await h.T.approve(tid, 'default', digest); } catch (e) {}
  await sleep(300);
  assert.equal(await h.read('a.js'), 'Z\n', '磁盘已变时旧卡片不能写入');
  assert.equal(h.seen.length, beforeCalls, '旧卡片零执行，不能新增模型调用');
});

test('反例：批准前候选已修订，旧摘要仍能执行旧或新候选', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    let last;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) { last = e; }
      await sleep(20);
    }
    throw new Error('等待超时：' + label + (last ? ' / ' + last.message : ''));
  };
  const token = 'REVISE_CANDIDATE_a81f';
  const done = {};
  const h = await start(t, 'approve-candidate-changed', { 'a.js': 'A1\nA2\n', 'b.js': 'C\n' }, async (seat, data) => {
    const s = String(seat).toLowerCase();
    const txt = JSON.stringify(data);
    if (s === 'work') {
      if (txt.includes(token)) return { edits: [{ path: 'a.js', old: 'A1', new: 'C1' }] };
      if (done.work) return { edits: [] };
      done.work = true;
      return { edits: [{ path: 'a.js', old: 'A2', new: 'B2' }] };
    }
    if (s === 'lead') {
      if (txt.includes(token)) return { edits: [] };
      if (done.lead) return { edits: [] };
      done.lead = true;
      return { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : null);
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  const g = await h.ready();
  await sleep(150);
  const tid = g.id != null ? g.id : list()[0].id;
  const d0 = X.digest(await G.read(tid));
  assert.ok(d0, '应有初始摘要');
  await h.T.talk(tid, 'default', '@DS '+token);
  await waitFor(
    () => h.seen.some((x) => String(x.seat).toLowerCase() === 'work' && JSON.stringify(x.data).includes(token)),
    '修订补充送达作者'
  );
  let d1 = d0;
  await waitFor(async () => {
    const gg = await G.read(tid);
    try { d1 = X.digest(gg) || ''; } catch (e) { d1 = ''; }
    return !!d1 && d1 !== d0;
  }, '候选摘要变化');
  try { await h.T.approve(tid, 'default', d0); } catch (e) {}
  await sleep(300);
  assert.equal(await h.read('a.js'), 'A1\nA2\n', '候选已变后旧摘要不能写入任何版本');
});

test('反例：同一批准卡重复点击会再次执行或覆盖后来文件', {skip: process.platform !== 'win32' && 'requires Windows ProjectBroker'}, async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    let last;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) { last = e; }
      await sleep(20);
    }
    throw new Error('等待超时：' + label + (last ? ' / ' + last.message : ''));
  };
  const done = {};
  const h = await start(t, 'approve-duplicate', { 'a.js': 'A\n', 'b.js': 'C\n' }, async (seat) => {
    const s = String(seat).toLowerCase();
    if (s === 'work') {
      if (done.work) return { edits: [] };
      done.work = true;
      return { edits: [{ path: 'a.js', old: 'A', new: 'B' }] };
    }
    if (s === 'lead') {
      if (done.lead) return { edits: [] };
      done.lead = true;
      return { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : null);
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  const g = await h.ready();
  await sleep(150);
  const tid = g.id != null ? g.id : list()[0].id;
  const digest = X.digest(await G.read(tid));
  await h.T.approve(tid, 'default', digest);
  await waitFor(async () => (await h.read('a.js')) === 'B\n', '首次批准写入');
  await sleep(200);
  const callsAfterFirst = h.seen.length;
  fs.writeFileSync(path.join(h.root, 'a.js'), 'Q\n');
  try { await h.T.approve(tid, 'default', digest); } catch (e) {}
  await sleep(300);
  assert.equal(await h.read('a.js'), 'Q\n', '重复点击旧批准卡不能再次覆盖文件');
  assert.equal(h.seen.length, callsAfterFirst, '重复点击旧批准卡不能新增执行调用');
});

test('反例：拒绝后仍写入候选或派发模型调用', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = {};
  const h = await start(t, 'refuse-no-side-effect', { 'a.js': 'A\n', 'b.js': 'C\n' }, async (seat) => {
    const s = String(seat).toLowerCase();
    if (s === 'work') {
      if (done.work) return { edits: [] };
      done.work = true;
      return { edits: [{ path: 'a.js', old: 'A', new: 'B' }] };
    }
    if (s === 'lead') {
      if (done.lead) return { edits: [] };
      done.lead = true;
      return { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : null);
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  const g = await h.ready();
  await sleep(150);
  const tid = g.id != null ? g.id : list()[0].id;
  const digest = X.digest(await G.read(tid));
  const before = h.seen.length;
  await h.T.refuse(tid, 'default', digest);
  await sleep(250);
  assert.equal(await h.read('a.js'), 'A\n', '拒绝后不能写入候选');
  assert.equal(h.seen.length, before, '拒绝后不能派发模型调用');
  try { await h.T.approve(tid, 'default', digest); } catch (e) {}
  await sleep(250);
  assert.equal(await h.read('a.js'), 'A\n', '拒绝后的旧卡不能再批准执行');
  assert.equal(h.seen.length, before, '拒绝后的旧卡不能新增模型调用');
});

test('反例：批注在删除行、中文、CRLF、无尾换行或跨作者文件上漏退或多退', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    let last;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) { last = e; }
      await sleep(20);
    }
    throw new Error('等待超时：' + label + (last ? ' / ' + last.message : ''));
  };
  const oldA = '第一行\r\n待删除行\r\n末行';
  const newA = '第一行\r\n末行';
  const oldB = 'b第一行\r\nb第二行\r\n';
  const newB = 'b第一行\r\nB第二行\r\n';
  const done = {};
  const h = await start(t, 'notes-coverage', { 'a.js': oldA, 'b.js': oldB }, async (seat) => {
    const s = String(seat).toLowerCase();
    if (s === 'work') {
      if (done.work) return { edits: [] };
      done.work = true;
      return { edits: [{ path: 'a.js', old: oldA, new: newA }] };
    }
    if (s === 'lead') {
      if (done.lead) return { edits: [] };
      done.lead = true;
      return { edits: [{ path: 'b.js', old: oldB, new: newB }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : null);
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  const g = await h.ready();
  await sleep(120);
  const tid = g.id != null ? g.id : list()[0].id;
  const notes = [];
  await h.T.note(tid, 'default', g => {
    notes.push(N.add(g, { file: 'a.js', side: 'old', line: 2 }, '删除行中文批注-甲'));
    notes.push(N.add(g, { file: 'a.js', side: 'new', line: 2 }, '末尾无换行批注-乙'));
    notes.push(N.add(g, { file: 'b.js', side: 'new', line: 2 }, '另一作者批注-丙'));
  });
  assert.equal(notes.length, 3, '应成功加入三条批注');
  notes.forEach((n) => assert.ok(n, 'N.add 应返回批注标识'));
  for (const n of notes) {
    assert.equal(await N.status(g2of(g), noteOf(g, n)), 'draft', '尚未提交的批注应为 draft');
  }
  const seatCount = (seat) => h.seen.filter(
    (x) => String(x.seat).toLowerCase() === seat
  ).length;
  const beforeW = seatCount('work');
  const beforeL = seatCount('lead');
  await h.T.returnNotes(tid, 'default');
  await waitFor(() => seatCount('work') > beforeW && seatCount('lead') > beforeL, '两位作者各退回一次');
  await sleep(300);
  assert.equal(seatCount('work') - beforeW, 1, 'work 作者只能退回一次');
  assert.equal(seatCount('lead') - beforeL, 1, 'lead 作者只能退回一次');
  const workNew = h.seen.filter((x) => String(x.seat).toLowerCase() === 'work').slice(beforeW);
  const leadNew = h.seen.filter((x) => String(x.seat).toLowerCase() === 'lead').slice(beforeL);
  const workText = workNew.map((x) => JSON.stringify(x.data)).join('\n');
  const leadText = leadNew.map((x) => JSON.stringify(x.data)).join('\n');
  assert.ok(workText.includes('删除行中文批注-甲'), 'work 应收到删除行批注');
  assert.ok(workText.includes('末尾无换行批注-乙'), 'work 应收到文件末尾批注');
  assert.ok(workText.includes('待删除行'), '应保留被删除行原文');
  assert.ok(workText.includes('末行'), '应保留无尾换行末行原文');
  assert.ok(workText.includes('\\r\\n'), '两侧全文应保留 CRLF');
  assert.ok(leadText.includes('另一作者批注-丙'), 'lead 应收到自己文件上的批注');
  assert.ok(leadText.includes('B第二行'), 'lead 应看到批注所在新侧原文');
});

test('反例：内容变化后旧行批注未过期，或自动贴到别的行', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    let last;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) { last = e; }
      await sleep(20);
    }
    throw new Error('等待超时：' + label + (last ? ' / ' + last.message : ''));
  };
  const token = 'SHIFT_LINES_TOKEN_3b62';
  const done = {};
  const h = await start(t, 'note-expiry', { 'a.js': 'alpha\nbeta\ngamma\n', 'b.js': 'C\n' }, async (seat, data) => {
    const s = String(seat).toLowerCase();
    const txt = JSON.stringify(data);
    if (s === 'work') {
      if (txt.includes(token)) return { edits: [{ path: 'a.js', old: 'beta', new: 'inserted\nbeta' }] };
      if (done.work) return { edits: [] };
      done.work = true;
      return { edits: [{ path: 'a.js', old: 'gamma', new: 'GAMMA' }] };
    }
    if (s === 'lead') {
      if (txt.includes(token)) return { edits: [] };
      if (done.lead) return { edits: [] };
      done.lead = true;
      return { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : null);
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  const g = await h.ready();
  await sleep(150);
  const tid = g.id != null ? g.id : list()[0].id;
  const d0 = X.digest(await G.read(tid));
  let note;
  await h.T.note(tid, 'default', g => {
    note = N.add(g, { file: 'a.js', side: 'new', line: 2 }, '内容变化后应过期的批注-庚');
  });
  assert.ok(note, '应创建批注');
  assert.equal(await N.status(g2of(g), noteOf(g, note)), 'draft', '初始应为 draft');
  await h.T.talk(tid, 'default', '@DS '+token);
  let g2 = await G.read(tid);
  let d1 = d0;
  await waitFor(async () => {
    g2 = await G.read(tid);
    try { d1 = X.digest(g2) || ''; } catch (e) { d1 = ''; }
    return !!d1 && d1 !== d0;
  }, '候选内容变化');
  await sleep(200);
  g2 = await G.read(tid);
  assert.equal(await N.status(g2, noteOf(g2, note)), 'expired', '内容变化后原行批注必须 expired，不能自动贴到新行');
});

test('反例：产物被移走并换成同名文件后，被当作原产物打开或暴露内容', {skip: process.platform !== 'win32' && 'requires Windows ProjectBroker'}, async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (fn, label) => {
    const end = Date.now() + 10000;
    let last;
    while (Date.now() < end) {
      try { if (await fn()) return; } catch (e) { last = e; }
      await sleep(20);
    }
    throw new Error('等待超时：' + label + (last ? ' / ' + last.message : ''));
  };
  const marker = 'REPLACED_SAME_NAME_MARK_6f1d';
  const done = {};
  const h = await start(t, 'artifact-moved-replaced', { 'a.js': 'A\n', 'b.js': 'C\n' }, async (seat) => {
    const s = String(seat).toLowerCase();
    if (s === 'work') {
      if (done.work) return { edits: [] };
      done.work = true;
      return { edits: [{ path: 'a.js', old: 'A', new: 'B' }] };
    }
    if (s === 'lead') {
      if (done.lead) return { edits: [] };
      done.lead = true;
      return { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : null);
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  const asText = (v) => {
    try { return typeof v === 'string' ? v : (JSON.stringify(v) || String(v)); } catch (e) { return String(v); }
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  const g = await h.ready();
  await sleep(150);
  const tid = g.id != null ? g.id : list()[0].id;
  const digest = X.digest(await G.read(tid));
  await h.T.approve(tid, 'default', digest);
  await waitFor(async () => (await h.read('a.js')) === 'B\n', '产物写出');
  await sleep(200);
  const movedPath = path.join(h.root, 'moved-artifact-a.js.bin');
  fs.renameSync(path.join(h.root, 'a.js'), movedPath);
  fs.writeFileSync(path.join(h.root, 'a.js'), marker + '\n');
  const beforeCalls = h.seen.length;
  let load;
  try { load = await h.T.load('default'); } catch (e) {}
  let g2;
  try { g2 = await G.read(tid); } catch (e) {}
  try { await h.T.accept(tid, 'default'); } catch (e) {}
  await sleep(350);
  assert.equal(await h.read('a.js'), marker + '\n', '不能把同名替换文件当作原产物覆盖');
  assert.equal(fs.readFileSync(movedPath, 'utf8'), 'B\n', '移走的原产物内容应保持不变');
  assert.ok(!asText(load).includes(marker), '页面重载不能打开同名替换文件并暴露其内容');
  assert.ok(!asText(g2).includes(marker), '账本不能把同名替换文件内容读成产物');
  const newCallText = h.seen.slice(beforeCalls).map((x) => JSON.stringify(x.data)).join('\n');
  assert.ok(!newCallText.includes(marker), '产物校验/接受不能读取同名替换文件内容');
});

test('反例：重载后草稿丢失或串摘要状态漂移', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = {};
  const h = await start(t, 'reload-draft-consistency', { 'a.js': 'A\n', 'b.js': 'C\n' }, async (seat) => {
    const s = String(seat).toLowerCase();
    if (s === 'work') {
      if (done.work) return { edits: [] };
      done.work = true;
      return { edits: [{ path: 'a.js', old: 'A', new: 'B' }] };
    }
    if (s === 'lead') {
      if (done.lead) return { edits: [] };
      done.lead = true;
      return { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : null);
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  const asText = (v) => {
    try { return typeof v === 'string' ? v : (JSON.stringify(v) || String(v)); } catch (e) { return String(v); }
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  const g = await h.ready();
  await sleep(150);
  const tid = g.id != null ? g.id : list()[0].id;
  const digest = X.digest(await G.read(tid));
  const draftText = '未发送的中文草稿-仍需保留-5c0d';
  await h.T.draft('default', 'draft-key-5c0d', draftText);
  const load1 = await h.T.load('default');
  assert.ok(asText(load1).includes(draftText), '首次加载应看到草稿');
  const g2 = await G.read(tid);
  const load2 = await h.T.load('default');
  assert.ok(asText(load2).includes(draftText), '重载后草稿仍应存在');
  assert.equal(X.digest(g2), digest, '重载看状态不能改变候选摘要');
});

test('反例：读取账本、列表或页面加载会额外触发模型调用', async (t) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = {};
  const h = await start(t, 'log-read-no-calls', { 'a.js': 'A\n', 'b.js': 'C\n' }, async (seat) => {
    const s = String(seat).toLowerCase();
    if (s === 'work') {
      if (done.work) return { edits: [] };
      done.work = true;
      return { edits: [{ path: 'a.js', old: 'A', new: 'B' }] };
    }
    if (s === 'lead') {
      if (done.lead) return { edits: [] };
      done.lead = true;
      return { edits: [{ path: 'b.js', old: 'C', new: 'D' }] };
    }
    return null;
  });
  const list = () => {
    const a = h.all();
    const idOf = (x) => typeof x === 'string' ? x : (x && x.id != null ? x.id : null);
    if (Array.isArray(a)) return a.map((v) => ({ id: idOf(v), raw: v }));
    if (a && typeof a === 'object') return Object.entries(a).map(([k, v]) => ({ id: idOf(v) || k, raw: v }));
    return [];
  };
  await h.w.send('/group patch a.js,b.js | . | - | Work 改 a，Lead 改 b，Review 盲审');
  const g = await h.ready();
  await sleep(300);
  const tid = g.id != null ? g.id : list()[0].id;
  const before = h.seen.length;
  for (let i = 0; i < 3; i += 1) await G.read(tid);
  await h.T.load('default');
  h.all();
  await sleep(250);
  assert.equal(h.seen.length, before, '看日志、读列表、加载页面都不能增加模型调用');
});
