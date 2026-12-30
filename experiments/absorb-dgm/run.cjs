'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { hash } = require('../../src/store.cjs');
const { observe, eligible, size } = require('./checks.cjs');

function inputs(split) {
  const manifest = ['INPUTS.sha256', 'ENGINE.sha256'].map(file =>
    fs.readFileSync(path.join(__dirname, file), 'utf8')).join('');
  for (const line of manifest.trim().split('\n')) {
    const [digest, file] = line.split('  ');
    if (split === 'dev' && file === 'holdout.json') continue;
    assert.equal(hash(fs.readFileSync(path.join(__dirname, file))), digest, file);
  }
  return JSON.parse(fs.readFileSync(path.join(__dirname, split + '.json'), 'utf8'));
}

function attempt({ project, initial, visible, simplify, offers }, policy) {
  const start = performance.now();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'summon-study-'));
  try {
    const env = {
      HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home,
      SUMMON_ROOM_HOME: path.join(home, 'ledger'), PI_OFFLINE: '1', TZ: 'UTC'
    };
    if (process.platform === 'win32') env.SystemRoot = process.env.SystemRoot;
    const child = spawnSync(process.execPath, [require.resolve('./worker.cjs')], {
      cwd: home, env, timeout: 15000, windowsHide: true, encoding: 'utf8',
      input: JSON.stringify({ task: { project, initial, visible, simplify }, offers, policy })
    });
    assert.equal(child.status, 0, child.error?.message || child.stderr);
    return { ...JSON.parse(child.stdout), outerMs: Number((performance.now() - start).toFixed(3)) };
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

// Reveal independent observations only after the worker has exited.
function score(task, row) {
  const { id, project, initial, visible, hidden } = task;
  assert.ok(hidden.length && visible.length);
  const all = [...visible, ...hidden];
  const before = observe(project, initial, all);
  const after = observe(project, row.final, all);
  const initialOK = before.every(Boolean);
  const finalOK = after.every(Boolean);
  const accepted = row.stop === 'accepted';
  let firstMs = initialOK ? 0 : null;
  let invalid = 0;
  let relapse = false;
  const repaired = new Set();
  for (const step of row.steps) {
    if (!step.value) {
      invalid++;
      continue;
    }
    const mask = observe(project, step.value, all);
    if (step.visible) assert.deepEqual(step.visible, mask.slice(0, visible.length));
    step.observed = mask;
    if (mask.every(Boolean)) firstMs ??= step.atMs;
    if (!eligible(task, step.value, mask)) invalid++;
    mask.forEach((pass, i) => {
      if (!pass && repaired.has(i)) relapse = true;
      if (pass && !before[i]) repaired.add(i);
    });
  }
  return { id, project, ...row, initialOK, finalOK, accepted, firstMs, invalid, relapse,
    rescued: !initialOK && finalOK, broken: initialOK && !finalOK,
    wrongAdoption: accepted && !finalOK, lost: before.filter((ok, i) => ok && !after[i]).length,
    activeStop: ['satisfied', 'empty', 'accepted', 'duplicate', 'stalled'].includes(row.stop),
    manual: !['satisfied', 'empty', 'accepted'].includes(row.stop),
    complexityDelta: size(project, row.final) - size(project, initial) };
}

const [split, output] = process.argv.slice(2);
assert.ok(['dev', 'holdout'].includes(split) && output, 'usage: node run.cjs dev|holdout output.json');
const policies = ['once', 'fixed', 'archive', 'progress', 'both'];
const tasks = inputs(split);
const rows = [];
for (const [i, task] of tasks.entries()) {
  for (let k = 0; k < policies.length; k++) {
    const policy = policies[(45541 + i + k) % policies.length];
    rows.push(score(task, attempt(task, policy)));
  }
}
assert.deepEqual(inputs(split), tasks);
fs.writeFileSync(output, JSON.stringify(rows, null, 2) + '\n', { flag: 'wx' });
