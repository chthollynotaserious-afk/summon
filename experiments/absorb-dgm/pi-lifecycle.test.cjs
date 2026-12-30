'use strict';

// The fixture calls the ledger controller directly. No adapters or workers.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-lifecycle-'));
const ledger = path.join(home, 'ledger');
process.env.SUMMON_ROOM_HOME = ledger;
for (const variable of ['TMPDIR', 'TEMP', 'TMP']) process.env[variable] = home;
test.after(() => fs.rmSync(home, {recursive: true, force: true}));

const {controller} = require('../../src/pi/control.cjs');
const usage = require('../../src/pi/usage.cjs');
const {hash} = require('../../src/store.cjs');
const verifier = require('../../scripts/pi-verify.cjs');

function config(project) {
  const route = {
    id: project, target: 'codex', model: 'fixture', effort: 'low',
    location: 'cloud', tools: ['text'], online: true,
    authorized: true, billing: 'subscription'
  };
  return {project, routes: [route], budget: 1};
}

const request = {target: 'codex', task: 'fix', prompt: 'return a price table', viaPi: true};

test('empty read-only status creates no ledger or candidate', () => {
  const session = controller(config('empty'));
  const status = session.status({readOnly: true});
  assert.deepEqual(status.pending, []);
  assert.deepEqual(status.recent, []);
  assert.equal(fs.existsSync(ledger), false);
});

test('pausing after claim blocks dispatch and does not charge a call', () => {
  const setup = config('pause');
  const session = controller(setup);
  const job = session.reserve(request);
  assert.ok(session.claim(job.id));
  session.pause(true);
  const reopened = controller(setup);
  assert.equal(reopened.permit(job.id), false);
  assert.equal(reopened.job(job.id).reason, 'paused_before_send');
  assert.throws(() => reopened.reserve({...request, retry: true}), /paused/);
  assert.equal(usage.query({project: setup.project, scope: 'project'}).calls, 0);
  assert.equal(reopened.status().recent.length, 1);
});

test('restart preserves unresolved work and replay never overwrites the first result', () => {
  const setup = config('restart');
  const session = controller(setup);
  const job = session.reserve(request);
  assert.ok(session.claim(job.id) && session.permit(job.id));
  session.receive(job.id, {state: 'unknown'});
  const script = `
    const assert = require('node:assert/strict');
    const [modulePath, config, id, input] = process.argv.slice(1);
    const session = require(modulePath).controller(JSON.parse(config));
    assert.deepEqual(session.status().pending.map(job => job.id), [id]);
    assert.equal(session.job(id).state, 'unknown');
    assert.throws(() => session.reserve({...JSON.parse(input), retry: true}));
    const receipt = {state: 'returned', output: 'first'};
    session.receive(id, receipt);
    session.receive(id, receipt);
    session.receive(id, {...receipt, output: 'changed'});
  `;
  execFileSync(process.execPath, [
    '-e', script, require.resolve('../../src/pi/control.cjs'),
    JSON.stringify(setup), job.id, JSON.stringify(request)
  ], {cwd: home, timeout: 15000, windowsHide: true});
  const status = session.status({readOnly: true});
  assert.deepEqual(status.pending, []);
  assert.deepEqual(status.recent.map(item => item.id), [job.id]);
  assert.equal(session.job(job.id).output, 'first');
  assert.equal(usage.query({project: setup.project, scope: 'project'}).calls, 1);
  assert.ok(!session.job(job.id).accepted);
});

test('independent suite proof cannot be used while paused or after revision', async () => {
  const file = path.join(home, 'approved.cjs');
  const suite = `
    const assert = require('node:assert/strict');
    const {readFileSync} = require('node:fs');
    const {createHash} = require('node:crypto');
    require('node:test')('run', t => {
      const product = readFileSync(process.env.SUMMON_TEST_PRODUCT);
      assert.deepEqual(JSON.parse(product), [[5, 7], [12, 15]]);
      t.diagnostic('summon-product ' + createHash('sha256').update(product).digest('hex'));
    });
  `;
  fs.writeFileSync(file, suite, {flag: 'wx'});
  const sha256 = hash(suite);
  const session = controller({...config('revision'), suite: {file, sha256}});
  const job = session.reserve(request);
  assert.ok(session.claim(job.id) && session.permit(job.id));
  const result = session.receive(job.id, {state: 'returned', output: '[[5,7],[12,15]]'});
  const staged = session.stage(job.id, result);
  assert.throws(() => session.review(job.id, {...result, tests: {run: 'pass'}}), /independent/);
  const proof = await verifier.run([job.id, file, sha256], session);
  assert.equal(proof.state, 'verified');
  assert.equal(proof.product, staged.sha256);
  session.pause(true);
  assert.throws(() => session.review(job.id, proof.review), /paused/);
  session.pause(false);
  session.revise(job.task, job.version);
  assert.equal(session.job(job.id).state, 'stale');
  assert.throws(() => session.review(job.id, proof.review), /stale/);
  assert.ok(!session.job(job.id).accepted);
  // Positive control: a new job with the same bytes must earn its own proof.
  const fresh = session.reserve({...request, task: 'new'});
  assert.ok(session.claim(fresh.id) && session.permit(fresh.id));
  const same = session.receive(fresh.id, {state: 'returned', output: result.output});
  session.stage(fresh.id, same);
  assert.throws(() => session.review(fresh.id, proof.review), /independent/);
  const valid = await verifier.run([fresh.id, file, sha256], session);
  assert.equal(session.review(fresh.id, valid.review).accepted, true);
  assert.throws(() => session.review(fresh.id, valid.review), /stale/);
  assert.equal(hash(fs.readFileSync(file)), sha256);
});
