'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const home=process.env.SUMMON_ROOM_HOME=fs.realpathSync.native(fs.mkdtempSync(path.join(require('os').tmpdir(),'watchcn-')));
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
const L=require('../src/pi/watch-language.cjs'),W=require('../src/pi/watch-run.cjs');
const {setup,desktop}=require('./fixtures/pi-rework.cjs');
const now=+new Date(2026,11,30,22,5);
const input='自主值守到明早8点，最多调用6次，按顺序执行：\n1. 写一份发布检查清单\n2. 列出发布失败后的应对措施';
test('中文清单、顺序、截止、预算',()=>{
 const d=L.parse(input,now);
 assert.deepEqual(L.parse(input.replace('8点','八点').replace('6次','六次'),now),d);
 assert.equal(L.parse('今晚帮我值守，持续两小时，最多十二次：写三篇短文',now).items[0].goal,'写三篇短文');
 assert.equal(+new Date(d.until),+new Date(2026,11,31,8));
 assert.deepEqual(d.items.map(x=>x.after),[[],['1']]);assert.equal(d.budget,6);
 assert.equal(d.items[1].goal,'列出发布失败后的应对措施');
 assert.equal(L.parse('请帮我开始自主值守，持续30分钟，逐项盲审：起草方案',now).budget,4);
 assert.equal(L.parse('值守到明天08:30：写提纲',now).until,new Date(2026,11,31,8,30).toISOString());
 assert.equal(L.parse('值守清单\n- 事项甲\n- 事项乙',now).items.length,2);
 const one=L.parse('值守：任务包含 http://example.org',now);
 assert.equal(one.items[0].goal,'任务包含 http://example.org');assert.equal(one.budget,1);
 assert.equal(Date.parse(one.until)-now,7200000);
});
test('讨论和否定不匹配，冲突或不支持的设置拒绝派发',()=>{
 for(const s of ['别开始值守','什么是自主值守？','讨论值守到明天','/watch status','值守能做什么'])assert(!L.match(s));
 for(const s of ['值守到今天8点：写提纲','值守到明早25点：写提纲','值守，最多1次：a\nb','值守，持续2小时，持续3小时：x','值守，自动付费：x','值守：/summon stop','值守：- [x] 已做','值守：1. a\n2. a','值守：1.'])assert.throws(()=>L.parse(s,now));
});
test('桌面预览、退回原文、拒绝、查看进度、定向停止',async t=>{
 const r=setup('watchcn');
 r.submit=async q=>{const j=r.c.reserve({...q,viaPi:true});assert(r.c.claim(j.id)&&r.c.permit(j.id));r.sent.push(j)};
 const w=desktop(r);t.after(()=>w.win.close());
 for(const s of ['值守帮助','自主值守','值守，未知设置：试验','值守进度']){
  const a=await w.send(s);assert.equal(a.approvals.length,0);
 }
 assert.equal(r.sent.length,0);
 await w.act('send',{line:input});
 const q=w.last('question');assert(q,JSON.stringify(w.last('note')));
 assert.equal(q.brief.text,input);assert.match(q.message,/按顺序验收/);
 await w.act('answer',{id:q.id,yes:false,edit:true});
 assert.equal(w.last('restoreDraft').text,input);assert(!W.latest(r));assert.equal(r.sent.length,0);
 const res=await w.send(input);assert.equal(res.approvals.length,1);
 const v=W.latest(r);assert(v,JSON.stringify(res.notes));assert.equal(v.destination,null);assert.deepEqual(v.items[1].after,['1']);
 await w.send('值守进度');assert.equal(W.latest(r).runId,v.runId);
 const stop=await w.send('停止本次值守',()=>false);
 assert.equal(stop.approvals.length,1,JSON.stringify([stop.notes,W.latest(r).items.map(x=>x.reason)]));
 assert.equal(W.latest(r).state,'running');
 await w.send('停止本次值守');assert.notEqual(W.latest(r).state,'running');
 for(const j of r.sent){
  r.c.receive(j.id,{state:'returned',output:'已停止',source:'offline'});r.c.closePosition(j.id);
 }
 W.advance(r,()=>{});
});
test('顺序清单离线执行并验收，重复提交不重派',async t=>{
 const r=setup('watchcn-finish',{work:'已收到文字交付'}),w=desktop(r);
 t.after(()=>w.win.close());
 const line='自主值守，按顺序执行：\n1. 起草邀请函\n2. 写一份回访提纲';
 assert.equal((await w.send(line)).approvals.length,1);
 for(let i=0;i<30&&!W.latest(r).end;i++){
  await new Promise(f=>setImmediate(f));w.win.refresh(true);
 }
 assert.deepEqual(W.latest(r).items.map(x=>x.state),['accepted','accepted']);
 assert.equal((await w.send(line)).approvals.length,0);
 assert.equal(r.sent.length,2);
});
