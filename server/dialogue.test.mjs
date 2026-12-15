import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

const base=path.resolve(process.env.CANDIDATE||path.join(import.meta.dirname,'..'));
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-chat-'));
const require=createRequire(import.meta.url);
const db=require(path.join(base,'src/room.cjs'));
const {tx}=require(path.join(base,'src/store.cjs'));
async function host(provider,clients){
  const client=new Client({name:'fixture',version:'1'});
  clients.push(client);
  const launch=provider?[path.join(base,'server/peer.mjs'),provider]:[process.env.MCP_ENTRY||path.join(base,'server/index.mjs')];
  await client.connect(new StdioClientTransport({command:process.execPath,
    args:['--require',path.resolve('tests/mock.cjs'),...launch],
    env:{SUMMON_ROOM_HOME:root,SUMMON_LOCAL_CONFIG:path.join(root,'none')}}));
  if(provider)assert.deepEqual((await client.listTools()).tools.map(t=>t.name).sort(),['summon_contact','summon_read']);
  const invoke=(name,args)=>client.callTool({name,arguments:args});
  const contact=async(args,name=provider?'summon_contact':'dialogue')=>{
    const res=await invoke(name,args);
    if(res.isError)throw Error(res.content[0].text);
    return JSON.parse(res.content[0].text);
  };
  return {invoke,contact};
}

test('Two opt-in stdio peers: bounded reads, private replies, acknowledgements, takeover & revoke',async()=>{
  const clients=[];
  try{
    const [l,a,b]=await Promise.all([undefined,'claude','agy'].map(p=>host(p,clients)));
    const auth={authorized:true}, connect={...auth,action:'connect',minutes:5};
    assert.equal((await l.contact({action:'online'})).peers.length,0);
    const ca=await a.contact({...connect,label:'A'}),cb=await b.contact({...connect,label:'B'});
    const {room,revision}=db.publish({...auth,files:['a.png','b.png'].map(n=>({file:'tests/fixtures/'+n}))});
    const scope={room,revision};
    const lead=q=>l.contact({...scope,...q});
    const invite={...auth,action:'invite',include:['asset0.png']};
    await lead({...invite,peer:ca.id,work:{id:'A-scope',epoch:0}});
    await lead({...invite,peer:cb.id,direct:true});
    const get=async(h,name)=>(await h.invoke('summon_read',{name}));
    assert.equal((await get(a,'asset1.png')).isError,true);
    for(const peer of [a,b])assert.equal((await get(peer,'asset0.png')).content[0].data,fs.readFileSync('tests/fixtures/a.png','base64'));
    assert.equal(db.inspect(scope).events.filter(e=>e.type==='peer_fetch').length,2);
    const send={...auth,action:'send',to:ca.id,id:'q',text:'fixture'};
    await assert.rejects(b.contact(send));
    assert.equal((await lead(send)).state,'queued');
    assert.equal((await lead(send)).state,'duplicate');
    await assert.rejects(lead({...send,text:'conflict'}));
    const inbox={action:'inbox'},status={action:'status'};
    assert.deepEqual((await b.contact(inbox)).messages,[]);
    assert.equal((await a.contact(inbox)).messages[0].text,send.text);
    assert.ok((await lead(status)).messages[0].fetched);
    const reply={...send,to:'lead',reply_to:'q',id:'reply',text:'response'};
    await a.contact(reply);
    assert.equal((await lead(inbox)).messages[0].text,'response');
    await lead({action:'ack',id:'reply'});
    assert.ok(tx(get=>get('mail:'+room).messages.every(m=>m.ack&&!m.text),true));
    await assert.rejects(lead({action:'history'}));
    await l.contact({...auth,action:'takeover',expected:0,id:'A-scope'},'work_control');
    assert.equal((await get(a,'asset0.png')).isError,true);
    await assert.rejects(a.contact({...reply,id:'late'}));
    await b.contact({...send,to:'lead',id:'survives'});
    await b.contact({action:'disconnect'});
    assert.equal((await lead(inbox)).messages[0].sender_offline,true);
    await l.contact(scope,'room_revoke');
    db.purge({...scope,...auth});
    assert.equal(tx(get=>get('mail:'+room),true),null);
    const fresh=await l.contact({...auth,action:'open'});
    const one=await a.contact({...connect,label:'A'}),two=await b.contact({...connect,label:'B'});
    assert.notEqual(one.id,ca.id);
    const saved={...auth,action:'invite',room:fresh.room,revision:fresh.revision,direct:true,keep:true};
    for(const peer of [one.id,two.id])await l.contact({...saved,peer});
    await a.contact({...send,to:two.id});
    assert.equal((await b.contact(inbox)).messages[0].text,send.text);
    await b.contact({action:'ack',id:'q'});
    assert.equal((await b.contact({action:'history'})).messages[0].text,send.text);
    assert.equal((await l.contact({action:'history',room:fresh.room,revision:fresh.revision})).messages.length,0);
    await l.contact({room:fresh.room,revision:fresh.revision},'room_revoke');
    await assert.rejects(b.contact(inbox));
  }finally{
    await Promise.all(clients.map(c=>c.close()));
    fs.rmSync(path.join(root,'room.sqlite'),{force:true});
    fs.rmdirSync(root);
  }
});
