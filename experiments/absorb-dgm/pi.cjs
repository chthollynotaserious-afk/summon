'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { hash } = require('../../src/store.cjs');
const { controller } = require('../../src/pi/control.cjs');
const { run } = require('../../scripts/pi-verify.cjs');

// Materialize a reviewed suite outside the ledger. Only the trusted harness
// constructs this file. The product contains two JSON arrays, never code.
function reviewer({ project, initial, visible, simplify }) {
  const file = path.resolve('suite.cjs');
  const code = `'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { observe, eligible } = require(${JSON.stringify(require.resolve('./checks.cjs'))});
const task = ${JSON.stringify({ project, initial, visible, simplify })};
const raw = readFileSync(process.env.SUMMON_TEST_PRODUCT);
const digest = createHash('sha256').update(raw).digest('hex');
assert.equal(digest, process.env.SUMMON_TEST_SHA256);
const value = JSON.parse(raw);
const mask = observe(task.project, value, task.visible);
test('input', t => t.diagnostic('summon-product ' + digest));
test('run', () => {
  assert.ok(eligible(task, value, mask));
});
`;
  fs.writeFileSync(file, code, { flag: 'wx', mode: 0o400 });
  const suite = { file, sha256: hash(code) };
  const c = controller({
    project: 'routing-study', suite,
    routes: [{ id: 'mock', target: 'codex', model: 'fixture', effort: 'low', location: 'cloud',
      tools: ['text'], authorized: true, online: true, billing: 'subscription' }]
  });

  return async function checkProduct(value, expected) {
    const ticket = c.reserve({ viaPi: true, target: 'codex', prompt: 'Check tool assignments' });
    assert.ok(c.claim(ticket.id) && c.permit(ticket.id));
    const output = JSON.stringify(value);
    const job = c.receive(ticket.id, { state: 'returned', output });
    const item = c.stage(job.id, job);
    assert.equal(item.sha256, hash(output));
    assert.equal(fs.readFileSync(item.file, 'utf8'), output);
    const proof = run([job.id, file, suite.sha256], c);
    if (!expected) {
      await assert.rejects(proof, /product tests failed or incomplete/);
      const result = c.job(job.id).verification;
      assert.equal(result.state, 'failed');
      // A loader or product-read failure must not count as a normal rejection.
      assert.deepEqual(result.failure.failed, [2]);
      assert.equal(c.job(job.id).accepted, undefined);
    } else {
      const verified = await proof;
      assert.equal(verified.product, item.sha256);
      assert.equal(c.review(job.id, verified.review).accepted, true);
      assert.ok(c.job(job.id).accepted);
    }
    assert.equal(hash(fs.readFileSync(file)), suite.sha256);
  };
}

module.exports = { reviewer };
