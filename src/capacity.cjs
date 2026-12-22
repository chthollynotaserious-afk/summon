'use strict';

// Summon 并发策略核心：纯函数，不读写任何外部状态。
// 事务、去重、SQLite 与 MCP 参数由集成方负责。

const limits = Object.freeze({
  claude: Object.freeze({ total: 5, goal: 1, team: 2 }),
  agy: Object.freeze({ total: 2, goal: 1, swarm: 1 }),
});

// 每个平台的协作类型（kind）及其在统计中的名额字段（slot）。
const GROUPS = Object.freeze({
  claude: Object.freeze({ kind: 'agent_teams', slot: 'team' }),
  agy: Object.freeze({ kind: 'swarm', slot: 'swarm' }),
});

// 遥测处于这些状态时占用 Goal；completed / cancelled 不额外占用。
const LIVE_GOALS = new Set(['active', 'checking', 'unchecked', 'paused', 'blocked']);

function invalid() {
  return new Error('invalid_allocation');
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function normalize(target, allocation) {
  if (typeof target !== 'string' || !Object.hasOwn(limits, target)) throw invalid();
  if (allocation === undefined) return {};
  if (!isPlainObject(allocation)) throw invalid();

  const result = {};
  for (const key of Reflect.ownKeys(allocation)) {
    const descriptor = Object.getOwnPropertyDescriptor(allocation, key);
    // 拒绝访问器属性，避免校验值与实际使用值不一致。
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw invalid();
    const { value } = descriptor;
    if (key === 'goal') {
      if (typeof value !== 'boolean') throw invalid();
      if (value) result.goal = true;
    } else if (key === 'team') {
      if (value !== GROUPS[target].kind) throw invalid();
      result.team = value;
    } else {
      throw invalid();
    }
  }
  return result;
}

// 单行分类取声明与遥测的并集：遥测丢失不会释放已声明的名额，
// 两个来源同时命中也只计一次。历史行缺少字段时按未分类处理。
function classify(row, kind) {
  const { allocation, profile } = row;
  return {
    goal: allocation?.goal === true || LIVE_GOALS.has(profile?.goal),
    team: allocation?.team === kind || profile?.team === kind,
  };
}

// used 为现有占用，不含本次申请；ok 表示加入本次申请后仍不超限。
function assess(rows, target, allocation) {
  const request = normalize(target, allocation);
  const cap = limits[target];
  const { kind, slot } = GROUPS[target];
  const used = { total: 0, goal: 0, [slot]: 0 };

  for (const row of rows) {
    // 仅 closed === true 释放名额，未知投递、失联、过期仍占用。
    if (row?.target !== target || row.closed === true) continue;
    const held = classify(row, kind);
    used.total += 1;
    if (held.goal) used.goal += 1;
    if (held.team) used[slot] += 1;
  }

  // 总数优先；分类上限只约束申请了该分类的任务。
  let error;
  if (used.total >= cap.total) error = `${target}_limit`;
  else if (request.goal && used.goal >= cap.goal) error = `${target}_goal_limit`;
  else if (request.team && used[slot] >= cap[slot]) error = `${target}_${slot}_limit`;

  return error === undefined
    ? { ok: true, used, limits: cap }
    : { ok: false, error, used, limits: cap };
}

module.exports = { limits, normalize, assess };

if (require.main === module) {
  const assert = require('node:assert/strict');
  const row = (target, extra) => ({ target, id: 'x', closed: false, ...extra });
  const fill = (n, target, extra) => Array.from({ length: n }, () => row(target, extra));
  const bad = { message: 'invalid_allocation' };

  assert.ok(Object.isFrozen(limits) && Object.isFrozen(limits.claude) && Object.isFrozen(limits.agy));
  assert.deepEqual(normalize('claude'), {});
  assert.deepEqual(normalize('claude', { goal: false }), {});
  assert.deepEqual(normalize('agy', { goal: true, team: 'swarm' }), { goal: true, team: 'swarm' });
  for (const value of [null, [], 'goal', { goal: 1 }, { team: 'swarm' }, { extra: true }]) {
    assert.throws(() => normalize('claude', value), bad);
  }
  assert.throws(() => normalize('agy', { team: 'agent_teams' }), bad);
  assert.throws(() => normalize('toString'), bad);

  // 普通工作可用满总额，其他平台与已关闭的行不计。
  assert.equal(assess(fill(4, 'claude'), 'claude').ok, true);
  assert.equal(assess(fill(5, 'claude'), 'claude').error, 'claude_limit');
  assert.equal(assess(fill(2, 'agy'), 'agy', { goal: true }).error, 'agy_limit');
  assert.equal(assess([...fill(5, 'claude', { closed: true }), row('agy')], 'claude').used.total, 0);
  assert.equal(assess(fill(5, 'claude', { closed: 1 }), 'claude').ok, false);

  // 同属两类的一行：总数计一次，分类各计一次。
  const both = row('claude', {
    allocation: { goal: true, team: 'agent_teams' },
    profile: { goal: 'active', team: 'agent_teams' },
  });
  assert.deepEqual(assess([both], 'claude').used, { total: 1, goal: 1, team: 1 });
  assert.equal(assess([both], 'claude', { goal: true }).error, 'claude_goal_limit');
  assert.equal(assess([both], 'claude', { team: 'agent_teams' }).ok, true);
  assert.equal(assess([both, both], 'claude', { team: 'agent_teams' }).error, 'claude_team_limit');

  // 遥测状态与声明的并集。
  for (const goal of LIVE_GOALS) {
    assert.equal(assess([row('agy', { profile: { goal } })], 'agy', { goal: true }).error, 'agy_goal_limit');
  }
  assert.equal(assess([row('agy', { profile: { goal: 'completed' } })], 'agy', { goal: true }).ok, true);
  assert.equal(assess([row('agy', { allocation: { goal: true }, profile: null })], 'agy').used.goal, 1);
  assert.equal(
    assess([row('agy', { profile: { team: 'swarm' } })], 'agy', { team: 'swarm' }).error,
    'agy_swarm_limit',
  );
}