'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'summon-web-language-'));
process.env.HOME=process.env.USERPROFILE=home;
process.env.SUMMON_ROOM_HOME=path.join(home,'ledger');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
const {listen}=require('../src/pi/browser.cjs');
const {controller}=require('../src/pi/control.cjs');
const labels=require('../ui/language.js');

test('web labels have both languages, matching placeholders and no missing literal keys',()=>{
  const keys=new Set(Object.keys(labels));
  for(const [name,pair] of Object.entries(labels)){
    assert.equal(pair.length,2,name);
    assert.ok(pair.every(s=>typeof s==='string'&&s.trim()),name);
    assert.doesNotMatch(pair[1],/\p{Script=Han}/u,name);
    const indexes=pair.map(s=>Array.from(s.matchAll(/\{(\d+)\}/g),m=>Number(m[1])).sort());
    assert.deepEqual(indexes[0],indexes[1],name);
    assert.deepEqual([...new Set(indexes[0])],Array.from(new Set(indexes[0]),(_,i)=>i),name);
    for(const value of pair)assert.doesNotMatch(value.replace(/\{\d+\}/g,''),/[{}]/,name);
  }
  const ui=path.resolve(__dirname,'../ui');
  for(const file of ['live.js','theme.js','summon.html']){
    const source=fs.readFileSync(path.join(ui,file),'utf8');
    for(const [,key] of source.matchAll(/(?:\b(?:t|localAction)\('|localText\('\w+','|data-(?:txt|aria|hint|tip)=")([a-zA-Z]+)['"]/g))
      assert.ok(keys.has(key),file+' missing '+key);
  }
});

test('web preferences require an authenticated same-origin session and cannot approve a pending action',async t=>{
  const config={project:'web-locale',routes:[{...require('./fixtures/pi-quota-clock.cjs').base,id:'A'}]};
  const c=controller(config),sent=[];
  c.positions('lead','A');
  const runtime={config,c,submit:q=>sent.push(q)};
  let server=await listen(runtime);
  t.after(()=>server.close());
  let url=new URL(server.link()),authorization='';
  const post=(data,route='/language',headers={})=>fetch(url.origin+route,{method:'POST',
    headers:{origin:url.origin,authorization,'content-type':'application/json',...headers},body:JSON.stringify(data)});
  const login=async()=>{
    const response=await post({action:'login',token:url.hash.slice(1)},'/api');
    authorization=(await response.json()).token;
    assert.ok(authorization);
  };
  assert.equal((await post({})).status,403);
  assert.equal((await post({action:'login',token:url.hash.slice(1)})).status,403);
  await login();
  const html=await (await fetch(url.origin)).text();
  assert.ok(html.includes('/display.js')&&html.indexOf('/display.js')<html.indexOf('/live.js'));
  assert.doesNotMatch(html,/data-demo|id="fake"|id="mypic"/);
  assert.equal((await fetch(url.origin+'/language')).status,403);
  const mode=async()=> (await (await post({})).json()).mode;
  assert.equal(await mode(),'system');
  const original=c.board().generation;
  const question=await (await post({action:'send',line:'@Lead 未授权 · {0}',group:'default'},'/api')).json();
  assert.ok(question.id);
  for(const headers of [{origin:'null'},{origin:'https://example.org'},{authorization:''},{'content-type':'text/plain'}])
    assert.equal((await post({mode:'en'},'/language',headers)).status,403);
  for(const data of [{mode:'fr'},['en'],null,{mode:'en',action:'answer',id:question.id,yes:true},{mode:'en',line:'STOP'}])
    assert.equal((await post(data)).status,403);
  assert.equal(await mode(),'system');
  for(const value of ['en','system','zh-CN']){
    assert.equal((await post({mode:value})).status,200);
    assert.equal(await mode(),value);
    const state=await (await post({action:'state'},'/api')).json();
    assert.equal(state.pending,question.id);
    assert.equal(state.generation,original);
    assert.equal(state.paused,false);
    assert.deepEqual(sent,[]);
  }
  await post({action:'answer',group:'default',id:question.id,yes:false},'/api');
  assert.deepEqual(sent,[]);
  assert.deepEqual(c.board().jobs,[]);
  server.close();
  server=await listen(runtime);
  url=new URL(server.link());
  assert.equal((await post({mode:'en'})).status,403);
  await login();
  assert.equal(await mode(),'zh-CN');
});
