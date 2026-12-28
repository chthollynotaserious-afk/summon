import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

test('local MCP service advertises background controls without contacting a model', async () => {
  const client = new Client({name:'summon-smoke', version:'1.0.0'});
  const transport = new StdioClientTransport({
    command:process.execPath, args:[fileURLToPath(new URL('./index.mjs', import.meta.url))]
  });
  try {
    await client.connect(transport);
    const names = (await client.listTools()).tools.map(tool => tool.name);
    for (const name of ['spawn','status','stop','room_read']) assert.ok(names.includes(name), name);
  } finally {
    await client.close();
  }
});
