'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),test=require('node:test');
const home=process.env.SUMMON_ROOM_HOME=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'desk-grant-')));
const {setup}=require('./fixtures/pi-rework.cjs'),pi=n=>require('../src/pi/'+n+'.cjs'),P=pi('desk-policy');
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
test('scope and receipts',()=>{
 assert.equal(P.scope('请只读检查项目里与会议材料有关的代码、配置和测试'),'read');
 assert.equal(P.scope('不要读取项目源码，做现状盘点'),'text');
 assert.equal(P.scope('请修改现有代码'),'execute');
 assert.equal(P.scope('请搜索公开资料'),'web');
 assert.equal(P.scope('你好'),'text');
 assert(P.blocked('## 检查结果\n**判断：BLOCKED**，没有读取权限'));
 assert(P.blocked(JSON.stringify({text:'BLOCKED 没有本地项目工具'})));
 assert(!P.blocked('验证了 BLOCKED 的回归用例'));
 assert(!P.request('分析问题','BLOCKED：等待产品决策'));
 assert(!P.request('禁止读取源码','BLOCKED：缺少本地文件工具'));
 assert.equal(P.verdict('该任务不建议继续，因为缺少条件'),'该任务不建议继续');
 assert.equal(P.verdict('已完成',true),'任务需要你决策');
});
for(const yes of [true,false])test('closed BLOCKED, confirm '+yes,async()=>{
 const id='grant'+yes,root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),id)));
 test.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.writeFileSync(path.join(root,'sample.js'),'const example = 123;\n');
 const r=setup(id,{answers:[{action:'gather',parts:[{seat:'work',ask:'查明原因'}],more:true},{action:'chat',reply:'任务完成，已交付。sample.js 第 1 行'}],
 work:j=>j.step==='work'?'**判断：BLOCKED（仅“现状盘点”部分）。** 本次缺少读取本地项目的工具，无法核对代码。':'sample.js 第 1 行'});
 r.config.projectRoot=root;
 const eng=pi('coordinator').coordinator(r,id,{schedule(){},skip:()=>false,reading:()=>false,done(){},note(){}});
 let draft;
 const send=(s,accept=true)=>pi('ui').execute(r,'default',s,async()=>accept,()=>true,{nativeTools:true,selected:()=>['sample.js'],teamDraft:d=>draft=d,gathered:eng.start,repair:eng.repair});
 const out=await send('分析问题，给出判断');
 assert(draft,out);eng.start(pi('approval').accepted(draft));
 const pump=async()=>{for(let i=0;i<9;i++){eng.advance(r.c.board());await new Promise(f=>setImmediate(f))}};
 await pump();assert.equal(r.sent.length,2,JSON.stringify(eng.results));
 assert(eng.panels[0]?.need,JSON.stringify(eng.results));
 const n=r.sent[1].number;
 await assert.rejects(send('补充授权 #'+n,false));assert.equal(r.sent.length,2);
 await send((yes?'补充授权 #':'拒绝补权 #')+n);
 await pump();
 assert.equal(r.sent.length,yes?4:2,JSON.stringify(eng.results));
 if(yes){assert(r.sent[2].sourceScope);assert.equal(r.sent[2].step,'work-2');assert.equal(eng.results[0].verdict,'任务完成，已交付')}
 await assert.rejects(send('补充授权 #'+n));
 eng.close();
});


for(const web of [true,false])test('managed team uses only explicitly requested public search '+web,async()=>{
 const id='search'+web;
 const r=setup(id,{answers:[{action:'gather',parts:[{seat:'work',ask:'梳理资料'}],more:true},{action:'chat',reply:'任务完成，已交付。正文示例'}],work:'正文示例'});
 const eng=pi('coordinator').coordinator(r,id,{schedule(){},skip:()=>false,reading:()=>false,done(){},note(){}});
 let d,consented=false;
 const result=await pi('ui').execute(r,'default',web?'搜索公开资料并分析':'分析这段文字',async msg=>{if(msg.includes('允许搜索公开资料'))consented=true;return true},()=>true,{nativeTools:true,teamDraft:x=>d=x,gathered:eng.start,repair:eng.repair});
 assert(d,result);assert.equal(consented,web);assert.equal(d.view.seats[0].web,web);
 eng.start(pi('approval').accepted(d));
 for(let i=0;i<8;i++){eng.advance(r.c.board());await new Promise(f=>setImmediate(f))}
 assert.equal(r.sent.length,3,JSON.stringify(eng.results));assert.equal(!!r.sent[1].web,web);
 eng.close();
});
