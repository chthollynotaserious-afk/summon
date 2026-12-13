const test = require('node:test');
const assert = require('node:assert/strict');
const { inspectInference } = require('../src/drivers/inference-diagnostic.cjs');
const inspect = (...events) => inspectInference({status:0, pid:1, stdout:events.map(e=>JSON.stringify(e)).join('\n')}, 'gemini-4-neon-medium');
const end = response => ({event:'result',result:{status:'SUCCESS',response}});
test('empty CLI answer differs from assistant content missed by result extraction', () => {
  assert.equal(inspect(end('')).reason, 'cli_empty_answer');
  assert.equal(inspect().stdoutEmpty, true);
  const d = inspect({event:'assistant',message:{content:[{type:'text',text:'diagnostic fixture'}]}}, end(''));
  assert.equal(d.reason, 'answer_not_extracted');
  assert.equal(d.extracted, false);
  assert.equal(d.observedAnswerText, true);
  assert.ok(!JSON.stringify(d).includes('diagnostic fixture'));
});
test('unrecognized stream stays indeterminate and supported result is extracted', () => {
  assert.equal(inspect({event:'future'},end('')).reason,'cli_stream_unrecognized');
  assert.equal(inspect(end('ok')).reason,'extracted');
});
