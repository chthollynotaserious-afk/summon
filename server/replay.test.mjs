import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

const base=path.resolve(process.env.CANDIDATE||path.join(import.meta.dirname,'..'));
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-replay-'));
const db=createRequire(import.meta.url)(path.join(base,'src/room.cjs'));
const trace=path.join(root,'trace');
const q={local_reason:'offline_only',no_extra_cost_confirmed:true,target:'agy',authorized:true,model:'future/Model',effort:'tiny',mode:'raw',prompt:'synthetic-only'};
async function connect(extra={}){
  const client=new Client({name:'fixture',version:'1'});
  await client.connect(new StdioClientTransport({command:process.execPath,
    args:['--require',path.resolve('tests/mock.cjs'),process.env.MCP_ENTRY||path.join(base,'server/index.mjs')],
    env:{SUMMON_ROOM_HOME:root,TRACE_TEST:trace,SUMMON_SESSIONS:root,SUMMON_LOCAL_CONFIG:path.join(root,'none'),...extra}}));
  return {close:()=>client.close(),call:async(name,args)=>JSON.parse((await client.callTool({name,arguments:args})).content[0].text)};
}
test('MCP replay after restart, conflict, no temporary body, invalidate',async()=>{
  const req={...q,id:'same',cache_result:true};
  const first=await connect();
  let initial;
  const tempRequest={...q,id:'temp',disposable:true};
  try{
    assert.equal((await first.call('spawn',tempRequest)).state,'returned');
    assert.deepEqual(await first.call('status',{id:'temp'}),{state:'returned',delivered:true});
    const contender=await connect();
    try{
      assert.equal((await contender.call('spawn',tempRequest)).state,'duplicate');
    }finally{await contender.close()}
    initial=await first.call('spawn',req);
    assert.equal(initial.state,'returned');
    assert.equal((await first.call('spawn',{...req,prompt:'changed'})).state,'conflict');
  }finally{await first.close()}
  const other=await connect();
  try{
    const replay=await other.call('spawn',{...req,wait_seconds:0});
    assert.equal(replay.state,'duplicate');
    assert.deepEqual(replay.existing,initial);
    const temp=await other.call('spawn',tempRequest);
    assert.equal(temp.state,'duplicate');
    assert.equal(temp.existing,undefined);
    assert.equal((await other.call('stop',{id:req.id,invalidate:true})).state,'stale');
    assert.equal((await other.call('spawn',req)).state,'stale');
    assert.equal(fs.readFileSync(trace,'utf8').trim().split('\n').length,2);
    const bytes=fs.readFileSync(path.join(root,'room.sqlite'));
    assert.ok(!bytes.includes('synthetic-only')&&!bytes.includes('  reply'));
  }finally{await other.close()}
});
test('room reuse, previously granted feedback, late receipt and unrelated work',()=>{
  const s=db.publish({authorized:true,files:[{file:'tests/fixtures/a.png'}]});
  const grant=(id,feedback=[])=>db.grant({...s,...q,id,feedback});
  const ok={state:'returned',output:'verified example'};
  const a=grant('source');db.claim(a);db.finish(a,ok);
  const b=grant('derived',['source']);db.claim(b);
  const evidence=db.grant({...q,...s,id:'from-feedback',include:[],feedback:['source']});
  db.claim(evidence);db.finish(evidence,ok);
  const reuse=file=>db.reuse({...evidence,authorized:true,current:{'asset0.png':file}});
  assert.deepEqual(reuse('tests/fixtures/a.png').existing,ok);
  assert.deepEqual(reuse('tests/fixtures/b.png'),{state:'baseline_mismatch',unverified:['asset0.png']});
  const c=grant('waiting',['source']);
  const d=grant('independent');db.claim(d);db.finish(d,ok);
  db.cancel(a);
  assert.deepEqual(reuse('tests/fixtures/a.png'),{state:'stale'});
  assert.equal(db.finish(b,ok).state,'stale');
  assert.throws(()=>db.claim(c));
  assert.throws(()=>grant('bad',['source']),/feedback unavailable/);
  assert.throws(()=>grant('late',['derived']),/feedback unavailable/);
  assert.equal(db.inspect(s).events.find(e=>e.type==='receipt'&&e.id==='source').result.state,'stale');
  assert.deepEqual(db.roomStatus(d).existing,ok);
  assert.throws(()=>db.roomStatus({...d,ticket:a.ticket}));
  assert.equal(db.claim(grant('valid',['independent'])).request.context[0].text,ok.output);
  db.revoke(s);
  assert.equal(db.roomStatus(d).state,'stale');
});
test('two MCP hosts: takeover stops a real local process and freezes only the named work',async()=>{
  const lead=await connect({SUMMON_DUMMY_CHILD:'yes'}),user=await connect();
  const id='chapter', work={id,epoch:0};
  const ctl=(action,expected)=>user.call('work_control',{action,id,expected,authorized:true});
  try{
    const s=db.publish({authorized:true,files:[{file:'tests/fixtures/a.png'}]});
    const ticket=db.grant({...q,...s,work,id:'scheduled'});
    assert.deepEqual(db.grant({...q,...s,work,id:'mistyped-retry'}),{state:'duplicate',id:'scheduled',previous:'ready'});
    const media=db.grant({...q,...s,work,id:'media',prompt:'inspect a different feature'});
    db.claim(media);
    const old=await user.call('spawn',{...q,work,id:'initial',retain:true});
    assert.ok(old.checkpoint);
    const req={...q,id:'running',work,wait_seconds:0};
    assert.equal((await lead.call('spawn',req)).state,'running');
    assert.equal((await ctl('status')).running,2);
    assert.equal((await ctl('takeover',0)).owner,'user');
    assert.throws(()=>db.claim(ticket));
    assert.equal(db.finish(media,{state:'returned',output:'late'}).state,'stale');
    assert.equal((await user.call('spawn',{...req,id:'blocked'})).state,'stale');
    assert.equal((await lead.call('status',{id:req.id,wait_seconds:5})).state,'stale');
    const stopped=await ctl('status');
    assert.equal(stopped.pending,0);
    assert.equal(stopped.last.local,'cli_closed');
    assert.equal(stopped.last.remote,'unknown');
    assert.equal((await user.call('spawn',{...q,id:'other'})).state,'returned');
    const resumed=await ctl('handback',1);
    assert.deepEqual(resumed.work,{id,epoch:2});
    assert.equal((await user.call('followup',{...q,id:'old',checkpoint:old.checkpoint})).state,'stale');
    assert.equal((await user.call('spawn',{...q,id:'new',work:resumed.work})).state,'returned');
    assert.equal((await ctl('revise',2)).epoch,3);
    assert.equal((await user.call('status',{id:'new'})).state,'stale');
    fs.unlinkSync(path.join(root,old.checkpoint));
  }finally{await lead.close();await user.close()}
});
test('A retired retained turn stales its descendants and a late reply, preserving earlier evidence',()=>{
  const checkpoint='fixture-session';
  const requests=['first','retired','derived','in-flight'].map((prompt,i)=>({
    ...q,prompt,id:'retained-'+i,cache_result:true,...(i?{checkpoint}:{retain:true})
  }));
  const result={state:'returned',output:'synthetic',checkpoint};
  for(const req of requests){
    assert.equal(db.reserveText(req),null);
    if(req!==requests.at(-1))db.finishText(req.id,result,true);
  }
  db.textStatus(requests[1].id,true);
  assert.deepEqual(db.reserveText(requests[2]),{state:'stale'});
  assert.equal(db.textActive(requests[3].id),false);
  assert.deepEqual(db.finishText(requests[3].id,result,true),{state:'stale'});
  assert.deepEqual(db.reserveText(requests[0]).existing,result);
  assert.equal(db.reserveText({...requests[1],id:'no-resume'}).state,'stale');
});
test('CLI and MCP share scoped reuse, read-only lookup and disposable file fingerprints',async()=>{
  const m=await connect();
  const req={...q,id:'cli-1',cache_result:true,work:{id:'shared-lookup',epoch:0}};
  const lines=()=>fs.existsSync(trace)?fs.readFileSync(trace,'utf8').trim().split('\n').length:0;
  const initial=lines();
  const cli=(input,cmd=['summon.cjs'])=>JSON.parse(execFileSync(process.execPath,[
    '--require',path.resolve('tests/mock.cjs'),path.join(base,'src',cmd[0]),...cmd.slice(1)
  ],{input:JSON.stringify(input),encoding:'utf8',windowsHide:true,
    env:{...process.env,SUMMON_ROOM_HOME:root,TRACE_TEST:trace,SUMMON_LOCAL_CONFIG:path.join(root,'none')}}));
  try{
    assert.equal((await m.call('spawn',{...req,lookup_only:true})).state,'miss');
    const original=cli(req);
    assert.equal(original.state,'returned');
    assert.deepEqual((await m.call('spawn',{...req,id:'cli-2'})).existing,original);
    assert.deepEqual(cli({...req,lookup_only:true}).existing,original);
    const once={...q,id:'once-cli',files:[{file:'tests/fixtures/a.png'}]};
    const command=['room.cjs','once'];
    assert.equal(cli(once,command).state,'returned');
    assert.deepEqual(cli(once,command),{state:'duplicate',previous:'returned'});
    assert.equal(cli({...once,files:[{file:'tests/fixtures/b.png'}]},command).state,'conflict');
    assert.equal(lines()-initial,2);
  }finally{await m.close()}
});
test.after(()=>{for(const f of ['trace','room.sqlite'])fs.rmSync(path.join(root,f),{force:true});fs.rmdirSync(root)});
