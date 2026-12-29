'use strict';

const assert = require('node:assert/strict');
const { choose } = require('../../src/pi/routing.cjs');

function size(project, value) {
  assert.ok(Array.isArray(value) && Buffer.byteLength(JSON.stringify(value)) <= 4096);
  if (project === 'parcel') {
    for (const band of value) {
      assert.ok(Array.isArray(band) && band.length === 2 && band.every(Number.isSafeInteger));
    }
    return value.length;
  }
  assert.equal(project, 'summon');
  assert.equal(value.length, 2);
  for (const tools of value) {
    assert.ok(Array.isArray(tools) && tools.every(tool =>
      typeof tool === 'string' && /^[a-zA-Z0-9][\w.:-]{0,127}$/.test(tool)));
  }
  return value[0].length + value[1].length;
}

function route(value, tools) {
  const routes = value.map((list, index) => ({
    id: index === 0 ? 'A' : 'B', target: 'codex', model: 'fixture', tools: list,
    effort: 'low', location: 'cloud', authorized: true, online: true, billing: 'subscription'
  }));
  try {
    return choose(routes, { tools }, [], 1).id;
  } catch (error) {
    if (error.message !== 'auto unavailable: capability_unavailable') throw error;
    return null;
  }
}

function price(bands, weight) {
  return bands.find(([limit]) => weight <= limit)?.[1] ?? null;
}

function observe(project, value, cases) {
  size(project, value);
  assert.ok(cases.length > 0);
  const evaluate = project === 'summon' ? route : price;
  return cases.map(([input, expected]) => evaluate(value, input) === expected);
}

function eligible(task, value, mask) {
  if (!mask.every(Boolean)) return false;
  return !task.simplify || size(task.project, value) < size(task.project, task.initial);
}

module.exports = { size, observe, eligible };
