'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-files-'));
const {hash}=require('../src/store.cjs'),{controller}=require('../src/pi/control.cjs');
const {openLocal}=require('../src/pi/runtime.cjs');
const file=path.join(home,'sample.txt');fs.writeFileSync(file,'synthetic');
const route={id:'linux-1',location:'linux',target:'agy',authorized:true,online:true,billing:'subscription',
  model:'test',effort:'low',tools:['text'],materials:[{name:'sample',file,sha256:hash('synthetic'),upload:true}]};
const request={prompt:'test',location:'linux',reason:'file',materials:['sample'],target:'agy'};
test('Linux file dependencies require an explicit alias, upload permission and exact frozen bytes',async()=>{
  const c=controller({project:'materials',routes:[route]});
  for(const q of [{...request,materials:undefined},{...request,materials:['other']},
    {...request,location:'cloud'},{...request,reason:'device'}])assert.throws(()=>c.reserve(q));
  const denied=controller({project:'other',routes:[{...route,materials:[{...route.materials[0],upload:false}]}]});
  assert.throws(()=>denied.reserve(request));
  const j=c.reserve(request);assert.ok(!JSON.stringify(j).includes(home));
  assert.notEqual(j.material,hash('test'));
  const ref=await openLocal(route,j);
  assert.deepEqual(ref.manifest.map(m=>m.sha256),[hash('synthetic')]);
  fs.writeFileSync(file,'new material');
  await assert.rejects(openLocal(route,j),/material/);
  fs.writeFileSync(file,'token: synthetic');
  await assert.rejects(openLocal(route,j),/material|sensitive/);
});
