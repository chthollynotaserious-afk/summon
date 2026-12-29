'use strict';

// One process per task and policy. No hidden cases or task identifiers enter it.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { hash, root } = require('../../src/store.cjs');
const { observe, eligible, size } = require('./checks.cjs');

function elapsed(start) {
  return Number((performance.now() - start).toFixed(3));
}

function relation(mask, best) {
  const gained = mask.some((passed, i) => passed && !best[i]);
  const lost = mask.some((passed, i) => !passed && best[i]);
  if (lost && gained) return 'mixed';
  if (lost) return 'regressed';
  return gained ? 'improved' : 'tied';
}

function diskUsage(dir) {
  if (!fs.existsSync(dir)) return 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    bytes += entry.isDirectory() ? diskUsage(file) : fs.statSync(file).size;
  }
  return bytes;
}

async function search({ policy, task, offers }) {
  const start = performance.now();
  assert.equal(root, path.resolve('ledger'));
  assert.deepEqual(fs.readdirSync(process.cwd()), []);
  const archive = ['archive', 'both'].includes(policy);
  const progress = ['progress', 'both'].includes(policy);
  const { project, initial, visible } = task;
  const baseline = observe(project, initial, visible);
  const seen = new Set([hash(JSON.stringify(initial))]);
  const steps = [];
  let best = baseline;
  let smallest = size(project, initial);
  let final = initial;
  let review;
  let next = 0;
  let branch;
  let saved;
  let misses = 0;
  let stop;
  if (eligible(task, initial, baseline)) stop = 'satisfied';
  else if (!offers.length) stop = 'empty';

  while (!stop) {
    if (steps.length === 4) {
      stop = 'budget';
      break;
    }
    if (!branch && next === offers.length) {
      stop = 'exhausted';
      break;
    }
    const step = { slot: steps.length + 1, parent: branch?.parent ?? 'root' };
    const offer = branch ?? offers[next++];
    branch = undefined;
    steps.push(step);
    if (offer.event) {
      assert.ok(['unknown', 'interrupt', 'pause', 'scope', 'crash'].includes(offer.event));
      step.outcome = offer.event;
      if (offer.event !== 'crash') stop = offer.event;
      misses++;
    } else {
      const { value } = offer;
      const count = size(project, value);
      const digest = hash(JSON.stringify(value));
      step.value = value;
      step.digest = digest;
      if (seen.has(digest)) {
        step.outcome = 'duplicate';
        if (progress) stop = 'duplicate';
      } else {
        seen.add(digest);
        if (project === 'parcel') {
          const file = path.resolve('proposal-' + step.slot + '.json');
          fs.writeFileSync(file, JSON.stringify(value), { flag: 'wx', mode: 0o400 });
          assert.equal(hash(fs.readFileSync(file)), digest);
          step.value = JSON.parse(fs.readFileSync(file, 'utf8'));
        }
        const mask = observe(project, step.value, visible);
        const pass = eligible(task, step.value, mask);
        if (project === 'summon') {
          review ??= require('./pi.cjs').reviewer(task);
          await review(value, pass);
        }
        step.visible = mask;
        step.outcome = pass ? 'pass' : relation(mask, best);
        if (pass) {
          final = step.value;
          stop = 'accepted';
        } else {
          const better = step.outcome === 'improved' || (step.outcome === 'tied' && count < smallest);
          if (progress && better) {
            best = mask;
            smallest = count;
            misses = 0;
          } else {
            misses++;
          }
          if (archive && !saved && offer.child && step.slot < 4 && !(progress && misses >= 2)) {
            saved = { parent: step.slot, digest, visible: mask };
            branch = { parent: step.slot, value: offer.child };
          }
        }
      }
    }
    step.atMs = elapsed(start);
    if (!stop && progress && misses >= 2) stop = 'stalled';
    if (!stop && policy === 'once') stop = 'once';
  }

  const waits = steps.filter(step => ['unknown', 'interrupt'].includes(step.outcome)).length;
  const checks = steps.filter(step => step.visible).length;
  const reviews = Number(stop === 'accepted');
  const units = 1 + 2 * steps.length + checks + reviews + Number(Boolean(saved)) + waits;
  const record = steps.map(({ slot, parent, outcome, digest, visible }) =>
    ({ slot, parent, outcome, digest, visible }));
  const archiveBytes = saved ? Buffer.byteLength(JSON.stringify(saved)) : 0;
  const recordBytes = steps.length ? Buffer.byteLength(JSON.stringify(record)) : 0;
  const ledgerBytes = project === 'summon' ? diskUsage(root) : diskUsage(process.cwd());
  const retainedBytes = ledgerBytes + archiveBytes + recordBytes;
  assert.ok(units <= 25 && retainedBytes <= 2 * 1024 * 1024);
  if (!steps.length) assert.equal(retainedBytes, 0);
  return { policy, final, steps, stop, baseline, attempts: steps.length, checks, reviews, waits, units,
    saved, archiveBytes, recordBytes, ledgerBytes, retainedBytes, elapsedMs: elapsed(start) };
}

if (require.main === module) {
  search(JSON.parse(fs.readFileSync(0, 'utf8'))).then(result => {
    process.stdout.write(JSON.stringify(result));
  });
}
