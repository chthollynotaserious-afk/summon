'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'summon-replay-')));
process.env.SUMMON_ROOM_HOME = path.join(home, 'ledger');
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

const bg = require('../../src/background.cjs');
const db = require('../../src/room.cjs');
const work = require('../../src/work.cjs');
const grant = { authorized: true, target: 'agy', model: 'fixture', effort: 'medium', mode: 'raw' };

test('an interrupted stage recovers its original receipt once without applying the edit', async () => {
  assert.deepEqual(await bg.run('list'), []);
  assert.deepEqual(fs.readdirSync(home), []);
  const source = path.join(home, 'project');
  fs.mkdirSync(source);
  const file = path.join(source, 'value.cjs');
  fs.writeFileSync(file, '1');
  const room = await bg.run('open', { authorized: true, files: [{ file }], budget: 1 });
  const name = room.manifest[0].name;
  const request = { ...grant, ...room, id: 'draft', prompt: 'Change value', include: [name] };
  const ticket = db.grant(request, true);
  db.claim(ticket, true);
  const receipt = { state: 'returned', output: JSON.stringify({ edits: [{ name, text: '2' }] }) };
  db.finish(ticket, receipt, true);
  assert.throws(() => db.finish(ticket, receipt, true), /invalid request/);
  assert.equal(db.grant(request, true).state, 'duplicate');
  const [turn] = (await bg.run('status', room)).turns;
  const stage = { ...room, authorized: true, id: ticket.id, digest: turn.digest, source,
    paths: [{ name, path: 'value.cjs' }] };
  await assert.rejects(bg.run('stage', { ...stage, authorized: false }), /local approval/);
  await assert.rejects(bg.run('stage', { ...stage, paths: [{ name, path: '../escape.cjs' }] }), /unsafe path/);
  assert.equal(fs.existsSync(path.join(home, 'escape.cjs')), false);

  // Interrupt only the fixture process after the sandbox receipt reaches disk,
  // before implementation.run can move the ledger from preparing to staged.
  const interrupt = `
    const sandbox = require('./sandbox.cjs');
    const stage = sandbox.stage;
    sandbox.stage = (...args) => {
      stage(...args);
      process.exit(73);
    };
    const request = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    require('./implementation.cjs').run('stage', request);
  `;
  const child = spawnSync(process.execPath, ['-e', interrupt], {
    cwd: path.resolve(__dirname, '../../src'), input: JSON.stringify(stage),
    env: { ...require('../../src/summon.cjs').systemEnv(), HOME: home, USERPROFILE: home,
      SUMMON_ROOM_HOME: process.env.SUMMON_ROOM_HOME, TMPDIR: home, TEMP: home, TMP: home },
    encoding: 'utf8', timeout: 10000, windowsHide: true
  });
  assert.equal(child.status, 73, child.stderr || child.error?.message);

  const status = await bg.run('status', room);
  assert.deepEqual(status.budget, { limit: 1, used: 1 });
  const { state, candidate } = status.turns[0].draft;
  assert.equal(state, 'preparing');
  const proof = { ...stage, candidate };
  const decision = { ...room, authorized: true, adopted: [ticket.id], conclusion: 'Reviewed' };
  await assert.rejects(bg.run('close', decision), /still being prepared/);
  await assert.rejects(bg.run('recover_draft', proof), /verify interrupted/);
  const recovery = { ...proof, verified_idle: true };
  const draft = await bg.run('recover_draft', recovery);
  assert.equal(draft.id, candidate);
  assert.equal(fs.readFileSync(path.join(draft.dir, 'value.cjs'), 'utf8'), '2');
  await assert.rejects(bg.run('recover_draft', recovery), /verify interrupted/);
  assert.equal((await bg.run('stage', stage)).id, candidate);
  const verification = await bg.run('verify', proof);
  assert.equal(verification.verified, true);
  assert.deepEqual(verification.checks, ['node-check']);
  await bg.run('close', decision);
  const archive = await bg.run('trace', room);
  assert.deepEqual(archive.decision.adopted, [ticket.id]);
  assert.equal(archive.turns.length, 1);
  await bg.run('close', decision);
  assert.deepEqual(await bg.run('trace', room), archive);
  await assert.rejects(bg.run('close', { ...decision, adopted: [] }), /different decision/);
  const takeover = { authorized: true, id: room.work.id, action: 'takeover', expected: 0 };
  assert.equal(work.control(takeover).owner, 'user');
  await assert.rejects(bg.run('verify', proof), /invalidated/);
  assert.equal((await bg.run('discard', proof)).disposed, true);
  assert.equal(fs.existsSync(draft.dir), false);
  assert.deepEqual(fs.readdirSync(process.env.SUMMON_ROOM_HOME), ['room.sqlite']);
  assert.deepEqual(fs.readdirSync(source), ['value.cjs']);
  assert.equal(fs.readFileSync(file, 'utf8'), '1');
});

test('unknown work blocks closure and a new grant, then stays stale after handback', async () => {
  const room = await bg.run('open', { authorized: true, files: [], budget: 2 });
  const request = { ...grant, ...room, id: 'lost', prompt: 'Check value' };
  const ticket = db.grant(request, true);
  db.claim(ticket, true);
  db.finish(ticket, { state: 'unknown' }, true);
  const control = { id: room.work.id, authorized: true };
  assert.equal(work.control(control).unconfirmed, 1);
  assert.throws(() => db.grant({ ...request, id: 'retry', prompt: 'Retry' }, true), /not settled/);
  await assert.rejects(bg.run('close', request), /still running or unconfirmed/);
  work.control({ ...control, action: 'takeover', expected: 0 });
  const handback = { ...control, action: 'handback', expected: 1 };
  assert.throws(() => work.control(handback), /verify remaining/);
  assert.equal(work.control({ ...handback, verified_idle: true }).pending, 0);
  assert.equal((await bg.run('status', room)).state, 'stale');
  await assert.rejects(bg.run('close', { ...request, adopted: [ticket.id], conclusion: 'Late' }), /invalid turn/);
  await bg.run('close', request);
  assert.deepEqual((await bg.run('trace', room)).decision.adopted, []);
});
