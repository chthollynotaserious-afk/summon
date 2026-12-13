'use strict';
// Generate absolute paths on the machine that will run the plugin.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, '.summon-market');
const plugin = path.join(out, 'plugins', 'summon');
const server = path.join(root, 'server');
function json(file, data) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  fs.writeFileSync(file, JSON.stringify(data,null,2)+'\n');
}
for (const dependency of ['@modelcontextprotocol/sdk/server/mcp.js','zod']) {
  require.resolve(dependency,{paths:[server]});
}
const routing = path.join(root,'config','routing.json');
if (!fs.existsSync(routing)) fs.copyFileSync(path.join(root,'config','routing.example.json'),routing,fs.constants.COPYFILE_EXCL);
fs.mkdirSync(plugin,{recursive:true});
for(const part of ['.codex-plugin','skills']) {
  fs.cpSync(path.join(root,'plugins','summon',part),path.join(plugin,part),{recursive:true});
}
json(path.join(plugin,'.mcp.json'),{mcpServers:{summon:{
  command:process.execPath,args:[path.join(server,'index.mjs')],cwd:server,
  startup_timeout_sec:20,tool_timeout_sec:90
}}});
json(path.join(out,'.agents','plugins','marketplace.json'),{
  name:'summon-cli',interface:{displayName:'Summon'},plugins:[{
    name:'summon',source:{source:'local',path:'./plugins/summon'},
    policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'},category:'Productivity'
  }]
});
console.log('Prepared Summon at '+out);
