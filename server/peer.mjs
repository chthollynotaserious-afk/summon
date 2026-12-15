import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {registerPeer} from './channel.mjs';
import channel from '../src/dialogue.cjs';

const peer=channel.endpoint(process.argv[2]);
const server=new McpServer({name:'summon-contact',version:'0.9.0-rc.1'});
registerPeer(server,peer);
let closed=false;
function disconnect(){
  if(closed||!peer.connected)return;
  closed=true;
  try{channel.disconnect(peer);}catch{/* A crashed local transport also expires. */}
}
server.server.onclose=disconnect;
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{disconnect();process.stdin.destroy();});
process.once('exit',disconnect);
await server.connect(new StdioServerTransport());
