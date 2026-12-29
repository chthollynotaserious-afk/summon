'use strict';

process.env.SUMMON_ROOM_HOME=require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"t-"));
const assert=require("node:assert/strict");
const {test}=require("node:test");
const {create,claim,finish,change,message,recover,read}=require("../src/pi/group.cjs");
const status=(g,i)=>read(g).items.find(x=>x.id===i).status;

test("specified and shared contention",()=>{
  create({id:"g1",goal:"demo",members:["a","b"],budget:8,items:[{id:"x",seat:"a",after:[]},{id:"y",after:["x"]}]});
  assert.equal(status("g1","x"),"ready");
  assert.equal(status("g1","y"),"waiting");
  assert.equal(claim("g1","b"),null);
  const lx=claim("g1","a");
  assert.ok(lx);
  assert.equal(lx.id,"x");
  assert.equal(lx.seat,"a");
  assert.equal(claim("g1","a"),null);
  assert.equal(claim("g1","b"),null);
  assert.equal(finish("g1",lx,"ok"),true);
  assert.equal(status("g1","x"),"done");
  assert.equal(status("g1","y"),"ready");
  const la=claim("g1","a"),lb=claim("g1","b");
  assert.equal([la,lb].filter(Boolean).length,1);
  const ly=la||lb;
  assert.equal(ly.id,"y");
  assert.equal(finish("g1",ly,"ok"),true);
  assert.equal(status("g1","y"),"done");
});

test("duplicate message",()=>{
  create({id:"g2",goal:"demo",members:["a","b"],budget:8,items:[{id:"x",after:[]}]});
  assert.equal(message("g2",{id:"m",to:"a",body:"hi"}),true);
  assert.equal(message("g2",{id:"m",to:"a",body:"hi"}),false);
});

test("lost lease recover",()=>{
  create({id:"g3",goal:"demo",members:["a","b"],budget:8,items:[{id:"x",after:[]}]});
  const lease=claim("g3","a");
  assert.ok(lease);
  assert.equal(status("g3","x"),"running");
  recover("g3",()=>false);
  assert.equal(status("g3","x"),"blocked");
  assert.equal(finish("g3",lease,"late"),false);
});

test("change revokes old lease",()=>{
  create({id:"g4",goal:"demo",members:["a","b"],budget:8,items:[{id:"x",after:[]}]});
  const old=claim("g4","a");
  assert.ok(old);
  change("g4","x","new requirement");
  assert.equal(status("g4","x"),"ready");
  assert.equal(finish("g4",old,"late"),false);
  const cur=claim("g4","a");
  assert.ok(cur);
  assert.notEqual(cur.token,old.token);
  assert.equal(finish("g4",cur,"ok"),true);
  assert.equal(status("g4","x"),"done");
});

test.after(()=>require('node:fs').rmSync(process.env.SUMMON_ROOM_HOME,{recursive:true,force:true}));
