'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const base = path.resolve(process.env.CANDIDATE || path.join(__dirname, '..'));
const {parseStrictJson} = require(path.join(base, 'src/strict-json.cjs'));

test('rejects repeated decoded names in the same object, including nested objects', () => {
  for (const input of [
    '{"edits":[],"edits":[]}',
    '{"edits":[],"\\u0065dits" \t\r\n:[]}',
    '{"edits":[{"name":"x","text":"before","te\\u0078t":"after"}]}',
    '[{"x":[{"a":1,"a":2}]}]',
    '{"key":{},"child":{"key":2},"key":3}',
    '{"":0,"":1}',
    '{"__proto__":0,"__proto__":1}',
    '{"a\\"b":1,"a\\u0022b":2}',
    '{"🔑":1,"\\ud83d\\udd11":2}'
  ]) assert.throws(() => parseStrictJson(input), {message:'duplicate JSON key'});
});

test('allows names in distinct objects and preserves the contents of strings', () => {
  const example = JSON.stringify({
    edits: [
      {name:'first',text:'{"key":1,"key":2}'},
      {name:'second',text:'\\", }[{ "text": "fake", "text": "fake" \\\\'}
    ],
    nested: {edits:[]}
  });
  for (const input of [
    example, 'null', 'false', '1.5e2', '"a:b"', '["}",{},[]]',
    '{"__proto__":1,"constructor":2,"toString":3}',
    '{"a":1,"A":2,"\\\\u0061":3,"é":4,"e\\u0301":5}'
  ]) assert.deepEqual(parseStrictJson(input), JSON.parse(input));
});

test('rejects malformed JSON without echoing its contents', () => {
  for (const input of ['{"secret":"unfinished', '{"\\q":1}', '[1,]', 'null true', '']) {
    assert.throws(() => parseStrictJson(input), {message:'invalid JSON'});
  }
  assert.throws(() => parseStrictJson({}), TypeError);
});
