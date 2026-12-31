'use strict';
const {test,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-panel-'));
after(()=>fs.rmSync(home,{recursive:true,force:true}));
const pi=name=>require('../src/pi/'+name+'.cjs'), reports=pi('desktop-reports');
test('handoff displays the actual Markdown result before the request, keeping original ticket scope',()=>{
 const g={id:'abcd1234',meta:{},items:[{number:1,id:'T1',ask:'original request',text:'### Title\n- **list**',digest:'abc',by:'work'}],
  review:{number:2,note:'reviewed',digest:'abc'},approval:{number:3,note:'checked'},reviewer:'review',
  result:{at:1000},goal:'scope',spent:3,snapshot:'abc',version:1};
 const note=reports.handoff(pi('group-view').report(g),n=>n!==2);
 assert.equal(note.kind,'note');assert.equal(note.panel,true);
 assert.equal(note.fields[0].body,g.items[0].text);
 assert.equal(note.fields[0].body,note.fields[0].subtitle);
 assert.deepEqual(note.trail.map(x=>x.enabled),[true,false,true]);
 assert.match(JSON.stringify(note.technical),/SHA256 abc/);
 assert(!JSON.stringify(note.fields).includes('SHA256 abc'));
});
test('saved brief yields readable text without a listener and refuses tampering',()=>{
 const b=pi('brief'),p=b.build({kind:'日报',project:'demo',jobs:[]});
 p.headline='Read & compare';const entry=b.publish(p,'demo','room');
 const plain=b.readText(entry.id);
 assert.match(plain,/Read & compare/);assert.doesNotMatch(plain,/<main|<style|font-family:|<svg|http:\/\/127\./);
 fs.appendFileSync(path.join(home,'briefs',entry.id+'.html'),'x');
 assert.throws(()=>b.readText(entry.id));
});
test('Desk Markdown is displayed only after checking the archived bytes',()=>{
 const h=pi('desk-handoff'),entry={task:'example',time:Date.now()},f=h.file(entry.task,entry.time);
 fs.mkdirSync(path.dirname(f),{recursive:true});
 const data=Buffer.from('\uFEFF## Read\n- one');
 fs.writeFileSync(f,data);entry.fileDigest=require('../src/store.cjs').hash(data);
 assert.equal(h.read(entry),'## Read\n- one');
 fs.appendFileSync(f,'x');assert.throws(()=>h.read(entry));
});
