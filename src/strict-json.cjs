'use strict';

// A JSON.parse reviver only sees the last occurrence of a name. Inspect the
// original keys first, leaving string escapes and JSON syntax to JSON.parse.
function checkUniqueKeys(text) {
  const objects = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      objects.push(new Set());
    } else if (text[i] === '}') {
      objects.pop();
    } else if (text[i] === '"') {
      const start = i;
      i++;
      while (i < text.length && text[i] !== '"') {
        i += text[i] === '\\' ? 2 : 1;
      }
      // Only a string followed by a colon names a member. Never inspect
      // braces, colons or JSON snippets inside a string value.
      let next = i + 1;
      while (next < text.length && ' \t\r\n'.includes(text[next])) next++;
      if (text[next] !== ':' || !objects.length) continue;
      const keys = objects.at(-1);
      const name = JSON.parse(text.slice(start, i + 1));
      if (keys.has(name)) throw new Error('duplicate JSON key');
      keys.add(name);
    }
  }
}

function parseStrictJson(text) {
  if (typeof text !== 'string') throw new TypeError('expected JSON text');
  try {
    checkUniqueKeys(text);
    return JSON.parse(text);
  } catch (error) {
    // Native syntax diagnostics may include private input.
    if (error instanceof SyntaxError) throw new Error('invalid JSON');
    throw error;
  }
}

module.exports = {parseStrictJson};
