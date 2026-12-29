'use strict';
const fs = process.getBuiltinModule('fs');
const os = process.getBuiltinModule('os');
const path = process.getBuiltinModule('path');

const dirs = [];
const temp = () => {
  const d = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ds02-')));
  dirs.push(d);
  return d;
};
process.env.SUMMON_ROOM_HOME = temp();
process.env.SUMMON_WORKSPACE_HOME = temp();
// Discovery only. Use the same synthetic Windows layout on every test host.
const nodeHome = process.env.SUMMON_NODE_HOME = temp();
const npmBin = path.join(nodeHome, 'node_modules', 'npm', 'bin');
fs.mkdirSync(npmBin, {recursive:true});
fs.writeFileSync(path.join(nodeHome, 'npm.cmd'), '');
fs.writeFileSync(path.join(npmBin, 'npm-cli.js'), '');
const rustBin = temp();
fs.writeFileSync(path.join(rustBin, 'cargo.exe'), '');
process.env.SUMMON_RUST_BIN = rustBin;

const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/pi/workspace.cjs');
const T = require('../src/pi/workspace-task.cjs');
const X = require('../src/pi/workspace-group.cjs');

test.after(() => {
  for (const d of dirs.slice().reverse()) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
  }
});

const write = (root, rel, data = '') => {
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return file;
};
const make = (files = {}) => {
  const root = temp();
  for (const [rel, data] of Object.entries(files)) write(root, rel, data);
  return root;
};
const baseToml = '[package]\nname = "demo"\nversion = "0.1.0"\nedition = "2021"\n';
const cargoProject = (toml, lock) => make(lock ? { 'Cargo.toml': toml, 'Cargo.lock': 'version = 3\n' } : { 'Cargo.toml': toml });
const cargoTasks = (tasks) => tasks.filter((t) => String(t.id).startsWith('cargo:'));
const npmIds = (tasks) => tasks.filter((t) => String(t.id).startsWith('npm:')).map((t) => t.id).sort();

test('findTool 只认 override 并忽略 PATH 相对目录', () => {
  const tool = 'ds02tool.exe';
  const bin = temp();
  const toolFile = write(bin, tool, '');
  const savedPath = process.env.PATH;
  const savedCwd = process.cwd();
  try {
    process.env.PATH = bin;
    const found = P.findTool(tool, toolFile);
    assert.ok(found);
    assert.equal(fs.realpathSync.native(found), fs.realpathSync.native(toolFile));
    assert.equal(P.findTool(tool, path.join(bin, 'missing.exe')), null);
    const cwd = temp();
    write(cwd, tool, '');
    process.chdir(cwd);
    process.env.PATH = '.';
    assert.equal(P.findTool(tool), null);
    process.chdir(savedCwd);
    process.env.PATH = bin;
    assert.equal(fs.realpathSync.native(P.findTool(tool)), fs.realpathSync.native(toolFile));
  } finally {
    process.chdir(savedCwd);
    process.env.PATH = savedPath;
  }
});

test('同名不同位置项目与目录替换后的授权和最近记录', () => {
  const rootA = path.join(temp(), 'same-name');
  const rootB = path.join(temp(), 'same-name');
  fs.mkdirSync(rootA);
  fs.mkdirSync(rootB);
  write(rootA, 'a.js', 'const a = 1;\n');
  write(rootB, 'a.js', 'const b = 2;\n');
  const recA = P.ident(rootA);
  const recB = P.ident(rootB);
  assert.notEqual(recA.real, recB.real);
  assert.notEqual(recA.id, recB.id);
  assert.equal(P.same(recA), true);
  assert.equal(P.same(recB), true);
  const hist = temp();
  P.touch(hist, 'desktop', recA);
  P.touch(hist, 'desktop', recB);
  let listed = P.list(hist, 'desktop').recent;
  assert.equal(listed.length, 2);
  assert.ok(listed.some((r) => r.real === recA.real && r.id === recA.id && r.stale === false));
  assert.ok(listed.some((r) => r.real === recB.real && r.id === recB.id && r.stale === false));
  const qA = X.grant(rootA, { files: 'a.js', sub: '.', tasks: '-' });
  const qB = X.grant(rootB, { files: 'a.js', sub: '.', tasks: '-' });
  assert.equal(qA.base.rec.real, recA.real);
  assert.equal(qB.base.rec.real, recB.real);
  assert.notEqual(qA.base.rec.id, qB.base.rec.id);
  assert.equal(X.allowed({ meta: { patch: qA } }), true);
  assert.equal(X.allowed({ meta: { patch: qB } }), true);
  const moved = path.join(temp(), 'renamed');
  fs.renameSync(rootA, moved);
  fs.mkdirSync(rootA);
  write(rootA, 'a.js', 'const a = 3;\n');
  assert.equal(P.same(recA), false);
  assert.equal(X.allowed({ meta: { patch: qA } }), false);
  assert.equal(X.allowed({ meta: { patch: qB } }), true);
  listed = P.list(hist, 'desktop').recent;
  const old = listed.find((r) => r.real === recA.real);
  const other = listed.find((r) => r.real === recB.real);
  assert.ok(old);
  assert.equal(old.stale, true);
  assert.ok(other);
  assert.equal(other.stale, false);
});

test('空项目可授权不存在的新文件', () => {
  const root = temp();
  const q = X.grant(root, { files: 'new-a.js,new-b.js', sub: '.', tasks: '-' });
  assert.ok(q);
  assert.ok(q.base && q.base.rec);
  assert.equal(q.base.rec.real, root);
  assert.ok(q.paths);
  assert.ok(q.tasks !== undefined);
  assert.ok(q.until);
  assert.ok(q.rights !== undefined);
  assert.equal(X.allowed({ meta: { patch: q } }), true);
});

test('授权拒绝缺失命令、超限、重复、受保护、逃逸与密钥文本', () => {
  const root = make({
    'package.json': JSON.stringify({ name: 'x', scripts: {} }),
    'a.js': '1\n',
    '.env': 'A=1\n',
    'my-secret-key.txt': 'x\n',
    '.git/config': '[core]\n',
    'private.pem': '-----BEGIN PRIVATE KEY-----\nMIIBOgIBAAJBAK\n-----END PRIVATE KEY-----\n',
  });
  const grant = (files, tasks = '-') => X.grant(root, { files, sub: '.', tasks });
  assert.throws(() => grant('a.js', 'npm:test'));
  assert.throws(() => grant(Array.from({ length: 13 }, (_, i) => `f${i}.js`).join(',')));
  assert.throws(() => grant('a.js,a.js'));
  for (const file of ['.env', 'my-secret-key.txt', '.git/config', '../escape.js', 'private.pem']) {
    assert.throws(() => grant(file));
  }
});

test('Cargo.lock 存在时 locked/offline 与 package 参数', () => {
  const root = cargoProject(baseToml, true);
  const tasks = cargoTasks(T.discover(root, '.'));
  for (const id of ['cargo:build', 'cargo:test', 'cargo:run', 'cargo:package']) {
    const t = tasks.find((x) => x.id === id);
    assert.ok(t);
    assert.ok(t.source);
    assert.ok(t.exe);
    assert.ok(t.cwd);
    assert.ok(t.signature);
    assert.ok(t.args.includes('--locked'));
    assert.ok(t.args.includes('--offline'));
  }
  const pkg = tasks.find((x) => x.id === 'cargo:package');
  assert.deepEqual(pkg.args.slice(0, 2), ['build', '--release']);
});

test('无锁且无依赖表时 unlocked 且 offline 且 missing 为空', () => {
  const root = cargoProject(baseToml, false);
  const tasks = cargoTasks(T.discover(root, '.'));
  assert.equal(tasks.length, 4);
  for (const t of tasks) {
    assert.ok(!t.args.includes('--locked'));
    assert.ok(t.args.includes('--offline'));
    assert.equal(t.missing.length, 0);
  }
});

test('无锁且存在任一依赖表时 missing 非空', () => {
  const variants = [
    '[dependencies]\nserde = "1"\n',
    '[dev-dependencies]\nfoo = "1"\n',
    '[build-dependencies]\ncc = "1"\n',
    '[dependencies.foo]\nversion = "1"\n',
    "[target.'cfg(windows)'.dependencies]\nfoo = \"1\"\n",
  ];
  for (const dep of variants) {
    const root = cargoProject(baseToml + '\n' + dep, false);
    const tasks = cargoTasks(T.discover(root, '.'));
    const build = tasks.find((t) => t.id === 'cargo:build');
    assert.ok(build);
    assert.ok(build.missing.length > 0);
  }
});

test('npm 任务仅来自既有脚本且脚本或清单变化后 verify 为 false', () => {
  const scripts = {
    test: 'node --test',
    build: 'node build.js',
    start: 'node start.js',
    package: 'node package.js',
    lint: 'node lint.js',
    check: 'node check.js',
    dev: 'node dev.js',
    other: 'node other.js',
  };
  const root = make({ 'package.json': JSON.stringify({ name: 'p', version: '1.0.0', scripts }) });
  const tasks = T.discover(root, '.');
  const ids = npmIds(tasks);
  assert.deepEqual(ids, ['npm:build', 'npm:check', 'npm:lint', 'npm:package', 'npm:start', 'npm:test']);
  const testTask = tasks.find((t) => t.id === 'npm:test');
  assert.ok(testTask);
  assert.equal(T.verify(root, '.', 'npm:test', testTask.signature), true);
  const changed = { ...scripts, test: 'node --test changed.js' };
  write(root, 'package.json', JSON.stringify({ name: 'p', version: '1.0.0', scripts: changed }));
  assert.equal(T.verify(root, '.', 'npm:test', testTask.signature), false);

  const cargoRoot = cargoProject(baseToml, true);
  const ct = T.discover(cargoRoot, '.').find((t) => t.id === 'cargo:build');
  assert.ok(ct);
  assert.equal(T.verify(cargoRoot, '.', 'cargo:build', ct.signature), true);
  write(cargoRoot, 'Cargo.toml', baseToml + '\n[features]\nextra = []\n');
  assert.equal(T.verify(cargoRoot, '.', 'cargo:build', ct.signature), false);
});

test('授权任务、中文卡片、命令名和可读差异', () => {
  const root = make({
    'a.js': 'const x = 1;\n',
    'Cargo.toml': baseToml,
    'Cargo.lock': 'version = 3\n',
    'package.json': JSON.stringify({ name: 'p', version: '1.0.0', scripts: { test: 'node --test' } }),
  });
  const q = X.grant(root, { files: 'a.js', sub: '.', tasks: 'cargo:test,npm:test' });
  assert.ok(q);
  assert.ok(q.tasks);
  assert.equal(X.allowed({ meta: { patch: q } }), true);

  const card = X.card(q, ['work'], 'lead', 6);
  assert.equal(typeof card, 'string');
  assert.ok(card.includes('\n'));
  assert.match(card, /[\u4e00-\u9fff]/);
  for (const bad of [root, root.replace(/\\/g, '/'), '/group', '--', 'digest', 'SHA']) {
    assert.ok(!card.includes(bad));
  }

  const name = X.commandName({ id: 'cargo:test', source: 'Cargo.toml' }, false);
  assert.equal(typeof name, 'string');
  assert.ok(name.length > 0);

  const diff = X.changes({
    meta: { patch: q },
    items: [{ text: JSON.stringify([{ path: 'a.js', old: 'const x = 1;\n', new: 'const x = 2;\n' }]) }],
  });
  const text = typeof diff === 'string' ? diff : Array.isArray(diff) ? diff.join('\n') : JSON.stringify(diff);
  assert.ok(text.includes('a.js'));
  assert.ok(text.includes('x = 1') || text.includes('x=1'));
  assert.ok(text.includes('x = 2') || text.includes('x=2'));
});