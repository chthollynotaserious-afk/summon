'use strict';
// Run with node tests/fixtures/offline-demo.cjs. Only the model reply is synthetic.
// Observe real product processes without replacing spawn.
const assert = require('node:assert/strict');
const {execFile, fork} = require('node:child_process');
const {createHash} = require('node:crypto');
const {subscribe} = require('node:diagnostics_channel');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {Worker, workerData, parentPort} = require('node:worker_threads');
const base = path.resolve(process.env.CANDIDATE || path.join(__dirname, '../..'));
const background = path.join(base, 'src/background.cjs');
const seed = 41001;
const filename = 'src/background.cjs';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function tree(dir) {
  const entries = fs.readdirSync(dir).sort().map(name => {
    const file = path.join(dir, name);
    return [name, fs.lstatSync(file).isDirectory() ? tree(file) : digest(fs.readFileSync(file))];
  });
  return digest(JSON.stringify(entries));
}

function observe() {
  const file = path.join(process.env.SUMMON_ROOM_HOME, 'events.jsonl');
  const record = data => fs.appendFileSync(file, JSON.stringify(data) + '\n');
  subscribe('child_process', ({process:child}) => child.once('spawn', () => {
    const args = child.spawnargs;
    record({start:true, isolated:args.includes('/usr/bin/bwrap'),
      privateOutput:args.includes('--tmpfs') && args.includes('/out')});
    // Hold the launcher's status pipe until both namespaces coexist. The CLI
    // still checks the original status bytes before it releases any inputs.
    if (process.send && args.includes('--json-status-fd')) {
      const status = child.stdio[Number(args[args.indexOf('--json-status-fd') + 1])];
      status.pause();
      let sent = false;
      function ready() {
        if (sent) return;
        sent = true;
        process.once('message', () => {
          status.off('readable', ready);
          status.resume();
        });
        process.send('ready');
      }
      status.on('readable', ready);
    }
    const hash = createHash('sha256');
    let bytes = 0;
    child.stdout?.on('data', chunk => { hash.update(chunk); bytes += chunk.length; });
    child.stderr?.on('data', chunk => { bytes += chunk.length; });
    child.once('close', exitCode => record({exitCode, bytes, sha256:hash.digest('hex')}));
  }));
}

// Use the same receipt API as the background worker, without a provider or credentials.
async function stage(source, pass, id = 'maintenance-' + seed) {
  const db = require(path.join(base, 'src/room.cjs'));
  const bg = require(background);
  const file = path.join(source, filename);
  const {room, revision} = await bg.run('open', {authorized:true, files:[{file}]});
  const turn = {room, revision, id, authorized:true};
  const name = 'asset0.cjs';
  const ticket = db.grant({...turn, target:'agy', model:'fixture', effort:'medium',
    mode:'raw', prompt:'Review the synthetic change', include:[name]}, true);
  const text = 'module.exports = ' + (seed + 1) + (pass ? ';\n' : ';  \n');
  const output = JSON.stringify({edits:[{name, text}]});
  db.claim(ticket, true);
  db.finish(ticket, {state:'returned', output}, true);
  const draft = await bg.run('stage', {...turn, source, paths:[{name, path:filename}], digest:digest(output)});
  const q = {...turn, candidate:draft.id};
  const verified = await bg.run('verify', {...q, digest:digest(output)});
  assert.deepEqual(verified.checks, ['node-check']);
  assert.equal(draft.files[0].sha256, digest(text));
  return {q, draft, hash:verified.hash};
}

function approval(q, {project, hash, validator, scope}) {
  return {...q, project, hash, validator, scope, expiresAt:Date.now() + 120000};
}

function project(root, label, pass) {
  const home = path.join(root, label);
  const source = path.join(home, '项目 source');
  fs.mkdirSync(path.join(source, 'src'), {recursive:true});
  fs.writeFileSync(path.join(source, filename), 'module.exports = ' + seed + ';\n');
  const env = {SUMMON_ROOM_HOME:home, HOME:home, USERPROFILE:home, TMPDIR:home, TEMP:home, TMP:home,
    CODEX_HOME:home, CANDIDATE:base, SYSTEMROOT:process.env.SYSTEMROOT || ''};
  const log = path.join(home, 'events.jsonl');
  const events = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : [];

  function cli(action, request) {
    return new Promise((resolve, reject) => {
      const child = execFile(process.execPath, ['--require', __filename, background, action],
        {cwd:home, env, windowsHide:true, timeout:20000}, (error, stdout, stderr) => {
          try {
            if (error && (error.code !== 1 || !stderr.includes('"state":"rejected"'))) throw error;
            resolve(error ? {state:'rejected'} : JSON.parse(stdout));
          } catch (e) { reject(e); }
        });
      child.stdin.end(JSON.stringify(request));
    });
  }

  async function prepare() {
    const before = tree(source);
    const {q, draft, hash} = await new Promise((resolve, reject) => {
      const worker = new Worker(__filename, {env, workerData:{source, pass}});
      worker.once('error', reject);
      worker.once('message', resolve);
    });
    const info = await cli('offline_status', {...q, details:true});
    assert.equal(info.state, 'not_run');
    assert.equal(info.hash, hash);
    const grant = await cli('offline_approve', approval(q, info));
    assert.equal(grant.state, 'approved');
    assert.ok(grant.checkId);
    assert.deepEqual(events(), []);
    return {q, draft, before, info, checkId:grant.checkId};
  }

  function start(request, rendezvous) {
    return new Promise((resolve, reject) => {
      const child = fork(background, ['offline_run'], {cwd:home, env, windowsHide:true,
        silent:true, timeout:20000, execArgv:['--require', __filename]});
      child.once('message', () => rendezvous().then(() => child.send('continue')));
      child.once('error', reject);
      child.once('close', code => code === 0 ? resolve() : reject(Error('offline_run failed')));
      child.stdin.end(JSON.stringify(request));
    });
  }

  async function check({q, draft, before, info, checkId}, rendezvous) {
    const request = {...q, checkId};
    await start(request, rendezvous);
    const status = await cli('offline_status', {...q, details:true});
    assert.equal(status.checkId, checkId);
    assert.equal(status.project, info.project);
    assert.equal(status.hash, info.hash);
    assert.equal(status.candidate, q.candidate);
    assert.equal((await cli('draft', q)).dir, draft.dir);
    const observed = events();
    const real = status.evidence?.kind === 'real';
    if (real) {
      const expected = pass ? 'passed' : 'failed';
      assert.equal(status.state, expected);
      assert.deepEqual(observed, [
        {start:true, isolated:true, privateOutput:true},
        {exitCode:pass ? 0 : 2, bytes:7, sha256:digest(expected + '\n')}
      ]);
      assert.equal(status.evidence.outputSha256, observed[1].sha256);
      assert.equal(status.evidence.outputBytes, observed[1].bytes);
    } else {
      assert.ok(['unavailable', 'start_failed'].includes(status.state), status.state);
      assert.ok(status.reason);
      if (!info.availability.available) assert.deepEqual(observed, []);
    }
    assert.equal((await cli('offline_run', request)).state, 'rejected');
    assert.deepEqual(events(), observed, 'second click must not start another process');
    const decision = await cli('close', {...q, conclusion:'Fixture review', adopted:[q.id]});
    assert.equal(decision.state, real && pass ? 'closed' : 'rejected');
    assert.equal((await cli('discard', q)).disposed, true);
    assert.ok(!fs.existsSync(path.dirname(draft.dir)));
    const after = tree(source);
    assert.equal(after, before);
    assert.deepEqual(fs.readdirSync(home).sort(), ['room.sqlite', '项目 source',
      ...(observed.length ? ['events.jsonl'] : [])].sort());
    return {label, id:q.id, filename, checkId, project:info.project, hash:info.hash,
      state:status.state, reason:status.reason, evidence:status.evidence,
      startedAt:status.startedAt, finishedAt:status.finishedAt,
      observed, before, after, discarded:true, adopted:decision.state === 'closed'};
  }
  return {prepare, check};
}

async function demo() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'offline-'));
  const scheduler = path.join(base, 'src');
  const before = tree(scheduler);
  try {
    const projects = [project(root, 'Summon', true), project(root, 'Other', false)];
    const ready = await Promise.all(projects.map(p => p.prepare()));
    const gate = Promise.withResolvers();
    let arrivals = 0;
    function rendezvous() {
      if (++arrivals === projects.length) gate.resolve();
      return gate.promise;
    }
    const results = await Promise.all(projects.map((p, i) => p.check(ready[i], rendezvous)));
    const [a, b] = results;
    if (a.evidence?.kind === 'real' && b.evidence?.kind === 'real') {
      assert.equal(arrivals, 2);
      for (const ns of ['mnt', 'net', 'pid'])
        assert.notEqual(a.evidence.namespaces[ns], b.evidence.namespaces[ns]);
    }
    assert.notEqual(a.project, b.project);
    assert.notEqual(a.hash, b.hash);
    assert.notEqual(a.checkId, b.checkId);
    const after = tree(scheduler);
    assert.equal(before, after);
    return {seed, platform:process.platform, scheduler:{before, after}, results};
  } finally {
    fs.rmSync(root, {recursive:true, force:true});
  }
}

module.exports = {demo, stage, approval, filename};
if (require.main === module) {
  if (workerData?.source) {
    observe();
    stage(workerData.source, workerData.pass).then(result => parentPort.postMessage(result));
  } else {
    demo().then(report => console.log(JSON.stringify(report, null, 2)));
  }
} else if (process.argv[1] === background) {
  observe();
}
