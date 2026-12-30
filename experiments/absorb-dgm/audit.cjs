'use strict';

// Standalone observer. No imports from the policy runner or from Summon.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');

const policies = ['once', 'fixed', 'archive', 'progress', 'both'];

function readArray(file) {
  const entries = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(Array.isArray(entries), 'expected a JSON array');
  return entries;
}

function checkCandidate(project, candidate) {
  assert.ok(Array.isArray(candidate));
  if (project === 'summon') {
    assert.equal(candidate.length, 2);
    for (const route of candidate) {
      assert.ok(Array.isArray(route));
      assert.ok(route.every(name => typeof name === 'string' && /^[a-zA-Z0-9][\w.:-]{0,127}$/.test(name)));
    }
  } else {
    assert.equal(project, 'parcel');
    for (const band of candidate) {
      assert.ok(Array.isArray(band) && band.length === 2 && band.every(Number.isSafeInteger));
    }
  }
}

// Only valid for this study's two idle routes with equal load and headroom.
function observe(project, candidate, input) {
  if (project === 'summon') {
    for (const index of [0, 1]) {
      const available = new Set(candidate[index]);
      if (input.every(tool => available.has(tool))) return index === 0 ? 'A' : 'B';
    }
  } else {
    for (const [ceiling, price] of candidate) {
      if (ceiling >= input) return price;
    }
  }
  return null;
}

function passes(task, candidate) {
  checkCandidate(task.project, candidate);
  assert.ok(task.visible.length > 0 && task.hidden.length > 0);
  return [...task.visible, ...task.hidden].every(([input, expected]) =>
    observe(task.project, candidate, input) === expected);
}

const checks = ['pass', 'improved', 'regressed', 'tied', 'mixed', 'duplicate'];
const stops = ['satisfied', 'empty', 'accepted', 'once', 'exhausted', 'budget', 'stalled',
  'duplicate', 'pause', 'scope', 'unknown', 'interrupt'];

function checkTrace(task, row, label) {
  assert.ok(stops.includes(row.stop), label + ' stop');
  assert.equal(row.manual, !['satisfied', 'empty', 'accepted'].includes(row.stop), label + ' handoff');
  assert.equal(row.accepted, row.stop === 'accepted', label + ' disposition');
  assert.ok(Array.isArray(row.steps), label);
  assert.equal(row.attempts, row.steps.length, label + ' attempt count');
  if (row.policy === 'once') assert.ok(row.attempts <= 1, label);
  let nextRoot = 0;
  const children = new Map();
  for (const [index, step] of row.steps.entries()) {
    assert.equal(step.slot, index + 1, label + ' slot');
    if (step.parent === 'root') {
      const offer = task.offers[nextRoot++];
      assert.ok(offer, label + ' unoffered root');
      if (offer.event) {
        assert.equal(step.outcome, offer.event, label + ' event');
        assert.equal(step.value, undefined, label + ' event with candidate');
        if (offer.event !== 'crash') {
          assert.equal(row.attempts, step.slot, label + ' work after stop');
          assert.equal(row.stop, offer.event, label + ' missed stop');
        }
        continue;
      }
      assert.deepEqual(step.value, offer.value, label + ' root');
      if (offer.child) children.set(step.slot, offer.child);
    } else {
      assert.ok(['both', 'archive'].includes(row.policy), label + ' unexpected branch');
      assert.ok(children.has(step.parent), label + ' parent missing or reused');
      assert.deepEqual(step.value, children.get(step.parent), label + ' child');
      children.delete(step.parent);
    }
    assert.ok(checks.includes(step.outcome), label + ' outcome');
    checkCandidate(task.project, step.value);
    if (step.outcome === 'pass') {
      for (const [input, expected] of task.visible) {
        assert.equal(observe(task.project, step.value, input), expected, label + ' visible failure');
      }
      assert.equal(step.slot, row.attempts, label + ' work after pass');
      assert.ok(row.accepted, label + ' unrecorded pass');
    }
  }
}

// Reconstruct behavior and costs from the proposed values and the frozen cases.
// The runner's own masks and outcome counters are observations to check.
function auditMetrics(task, row, label) {
  const cases = [...task.visible, ...task.hidden];
  const mask = value => cases.map(([input, expected]) =>
    observe(task.project, value, input) === expected);
  const count = value => task.project === 'parcel' ? value.length : value.flat().length;
  const initial = mask(task.initial);
  const final = mask(row.final);
  const visible = initial.slice(0, task.visible.length);
  assert.deepEqual(row.baseline, visible, label);
  assert.equal(row.project, task.project);
  assert.equal(row.lost, initial.filter((passed, i) => passed && !final[i]).length);
  assert.equal(row.complexityDelta, count(row.final) - count(task.initial));
  assert.ok(row.attempts <= 4 && row.units <= 25 && row.retainedBytes <= 2097152);
  assert.equal(row.activeStop, ['accepted', 'empty', 'satisfied', 'stalled', 'duplicate'].includes(row.stop));
  if (visible.every(Boolean) && !task.simplify) assert.equal(row.stop, 'satisfied');
  if (row.stop === 'empty') assert.equal(task.offers.length, 0);
  if (row.stop === 'satisfied' || row.stop === 'empty') {
    assert.equal(row.attempts, 0);
    assert.equal(row.retainedBytes, 0);
  }

  const seen = new Set([JSON.stringify(task.initial)]);
  let first = initial.every(Boolean) ? 0 : null;
  let invalid = 0;
  let checks = 0;
  let waits = 0;
  let relapse = false;
  let lastTime = 0;
  const repaired = new Set();
  for (const step of row.steps) {
    assert.ok(step.atMs >= lastTime && step.atMs <= row.elapsedMs, label);
    lastTime = step.atMs;
    if (['unknown', 'interrupt'].includes(step.outcome)) waits++;
    if (!step.value) {
      invalid++;
      continue;
    }
    const raw = JSON.stringify(step.value);
    assert.equal(step.digest, createHash('sha256').update(raw).digest('hex'));
    assert.equal(step.outcome === 'duplicate', seen.has(raw), label);
    const observed = mask(step.value);
    assert.deepEqual(step.observed, observed);
    const partial = observed.slice(0, task.visible.length);
    if (!seen.has(raw)) {
      checks++;
      seen.add(raw);
      assert.deepEqual(step.visible, partial, label);
    }
    const goal = !task.simplify || count(step.value) < count(task.initial);
    assert.equal(step.outcome === 'pass', goal && partial.every(Boolean), label);
    if (!observed.every(Boolean) || !goal) invalid++;
    if (observed.every(Boolean) && first === null) first = step.atMs;
    for (const [i, current] of observed.entries()) {
      if (!initial[i] && current) repaired.add(i);
      if (!current && repaired.has(i)) relapse = true;
    }
  }
  assert.equal(row.invalid, invalid);
  assert.equal(row.relapse, relapse);
  assert.equal(row.firstMs, first);
  assert.equal(row.waits, waits);
  assert.equal(row.checks, checks);
  assert.equal(row.reviews, Number(row.accepted));
  assert.equal(row.units, 1 + row.attempts * 2 + waits + checks + row.reviews + Number(!!row.saved));
  const archive = row.saved ? Buffer.byteLength(JSON.stringify(row.saved)) : 0;
  assert.equal(row.archiveBytes, archive);
  assert.equal(row.steps.filter(step => step.parent !== 'root').length, Number(!!row.saved));
}

function checkRow(task, row) {
  const label = task.id + '/' + row.policy;
  const initialOK = passes(task, task.initial);
  const finalOK = passes(task, row.final);
  assert.equal(row.initialOK, initialOK, label + ' initial result');
  assert.equal(row.finalOK, finalOK, label + ' final result');
  assert.equal(typeof row.accepted, 'boolean');
  checkTrace(task, row, label);
  auditMetrics(task, row, label);
  if (!row.accepted) {
    assert.deepEqual(row.final, task.initial, label + ' changed without acceptance');
  } else {
    const accepted = row.steps.at(-1);
    assert.equal(accepted?.outcome, 'pass', label + ' accepted without pass');
    assert.deepEqual(row.final, accepted.value, label + ' substituted value');
  }
  return {initialOK, finalOK, falseAcceptance: row.accepted && !finalOK};
}

function audit(tasks, rows) {
  assert.ok(tasks.length > 0);
  const byId = new Map(tasks.map(task => [task.id, task]));
  assert.equal(byId.size, tasks.length, 'duplicate task');
  assert.equal(rows.length, tasks.length * policies.length, 'unexpected number of rows');
  const results = {};
  for (const policy of policies) {
    const seen = new Set();
    const counts = {tasks: 0, initialOK: 0, finalOK: 0, falseAcceptance: 0};
    for (const row of rows) {
      if (!byId.has(row.id) || row.policy !== policy) continue;
      assert.ok(!seen.has(row.id), 'duplicate pair ' + row.id + '/' + policy);
      seen.add(row.id);
      const observed = checkRow(byId.get(row.id), row);
      counts.tasks++;
      for (const [field, value] of Object.entries(observed)) counts[field] += Number(value);
    }
    assert.deepEqual(seen, new Set(byId.keys()), 'incomplete pairs for ' + policy);
    results[policy] = counts;
  }
  return results;
}

const [tasksPath, rowsPath] = process.argv.slice(2);
assert.ok(tasksPath && rowsPath, 'usage: node audit.cjs holdout.json rows.json');
console.log(JSON.stringify(audit(readArray(tasksPath), readArray(rowsPath)), null, 2));
