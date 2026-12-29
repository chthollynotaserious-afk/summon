'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {subscribe, unsubscribe} = require('node:diagnostics_channel');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {demo, stage, approval, filename} = require('./fixtures/offline-demo.cjs');

const tmp = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'offline-tests-'));
process.env.SUMMON_ROOM_HOME = path.join(tmp, 'ledger');
process.env.TEMP = process.env.TMP = process.env.TMPDIR = tmp;
const base = path.resolve(process.env.CANDIDATE || path.join(__dirname, '..'));
const bg = require(path.join(base, 'src/background.cjs'));
const backend = require(path.join(base, 'src/offline-linux.cjs'));
const source = path.join(tmp, 'synthetic');
fs.mkdirSync(path.join(source, 'src'), {recursive:true});
fs.writeFileSync(path.join(source, filename), 'module.exports = 41001;\n');

async function fixture(t, id) {
  const {q, draft} = await stage(source, true, id);
  const info = await bg.run('offline_status', {...q, lang:'zh', details:true});
  assert.equal(info.state, 'not_run');
  assert.equal(info.validator, 'text-hygiene@1');
  const approve = approval(q, info);
  const adopt = () => bg.run('close', {...q, conclusion:'local review', adopted:[id]});
  const status = () => bg.run('offline_status', q);
  t.after(() => bg.run('discard', q));
  return {q, draft, approve, adopt, status};
}

function noLaunch(t) {
  let count = 0;
  const created = () => count++;
  subscribe('child_process', created);
  t.after(() => {
    unsubscribe('child_process', created);
    assert.equal(count, 0, 'no asynchronous process should be started');
  });
}

test('offline approval is local, bound to this draft and limited to the registered policy', async t => {
  noLaunch(t);
  const {q, approve, adopt} = await fixture(t, 'binding');
  for (const change of [
    {authorized:false}, {validator:'text-hygiene@2'}, {project:'other'}, {hash:'wrong'},
    {scope:'other'}, {candidate:'other'}, {id:'other'}, {revision:'wrong'}, {room:'other'},
    {expiresAt:Date.now() - 1}, {expiresAt:Date.now() + 3600000},
    {command:'fixture'}, {script:'fixture'}, {mounts:[]}, {permissions:[]}
  ]) await assert.rejects(bg.run('offline_approve', {...approve, ...change}));
  await assert.rejects(bg.run('offline_run', {...q, checkId:'none'}));
  // Earlier behavior remains available for an ordinary, unselected draft.
  assert.equal((await adopt()).state, 'closed');
});

test('offline expiry and revocation survive a repeat click and block adoption', async t => {
  noLaunch(t);
  const {q, approve, adopt, status} = await fixture(t, 'expire');
  const grant = await bg.run('offline_approve', approve);
  const run = {...q, checkId:grant.checkId};
  await assert.rejects(bg.run('offline_approve', approve));
  await assert.rejects(bg.run('offline_run', {...run, command:'fixture'}));
  await assert.rejects(bg.run('offline_run', {...run, checkId:'other'}));
  const clock = t.mock.method(Date, 'now', () => approve.expiresAt);
  assert.equal((await status()).state, 'expired');
  await assert.rejects(bg.run('offline_run', run));
  await assert.rejects(adopt());
  clock.mock.restore();
  const second = await bg.run('offline_revoke', run);
  assert.equal(second.state, 'revoked');
  await assert.rejects(bg.run('offline_run', run));
  await assert.rejects(adopt());
  assert.equal((await bg.run('draft', q)).id, q.candidate);
  const replacement = await bg.run('offline_approve', approval(q, await status()));
  assert.notEqual(replacement.checkId, run.checkId);
  await assert.rejects(bg.run('offline_run', run));
});

test('offline check stops on changed files, a changed source or a stopped turn', async t => {
  noLaunch(t);
  for (const condition of ['candidate', 'source', 'stop']) {
    const {q, draft, approve, adopt, status} = await fixture(t, condition);
    const grant = await bg.run('offline_approve', approve);
    const file = path.join(condition === 'candidate' ? draft.dir : source, filename);
    const before = fs.readFileSync(file);
    try {
      if (condition === 'stop') await bg.run('stop', q);
      else fs.appendFileSync(file, '// edited\n');
      assert.ok(['stale', 'revoked'].includes((await status()).state));
      await assert.rejects(bg.run('offline_run', {...q, checkId:grant.checkId}));
      await assert.rejects(adopt());
      assert.equal((await bg.run('draft', q)).id, q.candidate);
    } finally {
      if (condition !== 'stop') fs.writeFileSync(file, before);
    }
  }
});

test('offline unavailable: retain the candidate and show the reason in background status', async t => {
  noLaunch(t);
  const {q, approve, adopt} = await fixture(t, 'unsupported');
  t.mock.method(backend, 'probe', () => ({available:false, reason:'unsupported_platform'}));
  const {checkId} = await bg.run('offline_approve', approve);
  assert.equal((await bg.run('offline_run', {...q, checkId})).state, 'unavailable');
  const {draft} = (await bg.run('status', q)).turns[0];
  assert.equal(draft.offline.reason, 'unsupported_platform');
  assert.equal(draft.offline.checkId, checkId);
  assert.equal((await bg.run('draft', q)).id, q.candidate);
  await assert.rejects(adopt());
});

test('offline mock: a missing receipt holds the candidate until a verified exit', async t => {
  noLaunch(t);
  const {q, approve, adopt, status} = await fixture(t, 'missing');
  const gate = Promise.withResolvers();
  t.mock.method(backend, 'probe', () => ({available:true}));
  const execute = t.mock.method(backend, 'execute', () => gate.promise);
  const {checkId} = await bg.run('offline_approve', approve);
  const run = {...q, checkId};
  const pending = bg.run('offline_run', run);
  const active = await status();
  assert.equal(active.state, 'running');
  await assert.rejects(bg.run('offline_resolve', {...run, verified_idle:true}));
  t.mock.method(Date, 'now', () => active.deadline);
  const unknown = await status();
  assert.equal(unknown.state, 'unknown');
  assert.equal(unknown.checkId, checkId);
  await assert.rejects(bg.run('offline_run', run));
  await assert.rejects(bg.run('offline_approve', approval(q, unknown)));
  await assert.rejects(bg.run('offline_resolve', run));
  await assert.rejects(bg.run('discard', q));
  await assert.rejects(adopt());
  const resolved = await bg.run('offline_resolve', {...run, verified_idle:true});
  assert.equal(resolved.state, 'stopped');
  gate.resolve({state:'passed', evidence:{kind:'simulated'}});
  await assert.rejects(pending, /superseded/);
  assert.equal((await status()).state, 'stopped');
  assert.equal(execute.mock.callCount(), 1);
  await assert.rejects(adopt());
});

test('offline CLI checks two independent projects concurrently, with an observed pass and failure', async t => {
  const {results} = await demo();
  if (results.every(result => result.state === 'unavailable')) {
    return t.skip('No real receipts: ' + results.map(result => result.reason).join(', '));
  }
  assert.deepEqual(results.map(result => result.state), ['passed', 'failed']);
  assert.deepEqual(results.map(result => result.adopted), [true, false]);
});

test.after(() => fs.rmSync(tmp, {recursive:true, force:true}));
