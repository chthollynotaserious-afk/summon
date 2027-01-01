'use strict';
// The private build loads the approved client identities in place. No driver
// sends a model request. Only synthetic files, fake replies and a new ledger.
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),cp=require('node:child_process');
const assert=require('node:assert/strict');
const top=path.resolve(__dirname,'../..'),app=path.join(top,'ux-build/absorb-03/Summon');
const local=fs.mkdtempSync(path.join(os.tmpdir(),'absorb-check-'));
require(path.join(top,'live-ux.cjs'));
process.env.SUMMON_ROOM_HOME=path.join(local,'state');
process.env.NODE_TEST_CONTEXT='isolated';
const mod=file=>require(path.join(app,'src',file+'.cjs'));
async function check(){
 const config=mod('pi/config').readConfig();
 const c=mod('pi/control').controller(config),name={agy:'lead',claude:'review',codex:'review.b',ds:'work',kimi:'triage'};
 for(const route of config.routes){
  assert(route.online&&route.noExtraCost&&mod('pi/windows-pin').approved(route.target));
  c.positions(name[route.target],route.id);
 }
 const q={target:'codex',authorized:true,model:config.routes.find(r=>r.target==='codex').model,effort:config.routes.find(r=>r.target==='codex').effort,disposable:true,mode:'raw',prompt:'synthetic',nativeSearch:true};
 const api=mod('summon'),cmd=api.command(q,local),args=cmd.args.slice(0,-1).concat('--help');
 const help=argv=>cp.spawnSync(cmd.exe,argv,{cwd:local,env:{...api.systemEnv(),CODEX_HOME:local},windowsHide:true,timeout:10000,encoding:'utf8'});
 assert.equal(help(args).status,0);
 const previous=args.slice(),at=previous.indexOf('web_search="live"');
 assert(at>0);
 previous.splice(at-1,2,'--web-search','live');
 assert.match(help(previous).stderr,/unexpected argument '--web-search'/);
 console.log('PASS five native pins, installed Codex old/new argument parse (no search)');
 const dir=path.join(local,'files');
 assert.equal(cp.spawnSync(path.join(app,'runtime/python/python.exe'),['-I','-B','-S',path.join(__dirname,'folder-formats.py'),dir,'--four'],{cwd:local,windowsHide:true,stdio:'ignore'}).status,0);
 const reader=mod('pi/folder-reader');
 const data=await reader.extract(reader.inspect(dir),()=>{});
 assert.equal(data.docs.length,4);
 const body=data.docs.map(x=>x.body).join('\n');
 for(const word of ['PAGE-ONE','PAGE-TWO','风筝设计说明','采购','复核','四十二','TEXT-FOUR'])assert(body.includes(word));
 console.log('PASS installed parsers: two PDF pages, Word, two visible sheets, text');
 const decisions=[{action:'gather',parts:[{seat:'review',ask:'核对文档',see:[2]}]},{reply:'文档依据 F2'},{action:'chat',reply:'请核对表格和文档中的条目。'}];
 const frames=[],sent=[];
 const runtime={config,c,async submit(q){
   assert(!q.web&&!q.nativeSearch);
   const j=c.reserve({...q,viaPi:true});assert(!j.pluginLead);
   assert(c.claim(j.id)&&c.permit(j.id));sent.push(j);
   return c.receive(j.id,{state:'returned',output:JSON.stringify(decisions.shift())});
 }};
 const connect=()=>mod('pi/desktop').attach(runtime,x=>frames.push(x),()=>{});
 let host=connect(),seq=0;
 const act=(action,extra={})=>host.receive({seq:++seq,action,group:'default',...extra});
 const answer=()=>act('answer',{id:frames.findLast(x=>x.kind==='question').id,yes:true});
 await act('refresh');await act('send',{line:'阅读 "'+dir+'" 逐份归纳'});
 for(let i=0;i<4;i++)await answer();
 assert.equal(sent.length,3);
 assert(sent[1].prompt.includes('风筝设计说明')&&!sent[1].prompt.includes('TEXT-FOUR'));
 const saved=frames.findLast(x=>x.kind==='state').jobs.find(j=>j.handoff);
 assert(saved);
 host.close();host=connect();await act('refresh');
 assert(frames.at(-1).jobs.some(x=>x.key===saved.key));assert.equal(sent.length,3);
 decisions.push({headline:'材料已归纳，请核对来源。',next:'核对引用。',attention:[{text:'检查表格范围',ref:'#1'}]});
 await act('send',{line:'任务简报 #1'});
 assert.equal(frames.filter(x=>x.kind==='question').length,5);await answer();
 assert.equal(sent.length,4);
 assert(frames.findLast(x=>x.kind==='state').jobs.some(j=>j.handoff&&j.body.includes('核对引用')));
 assert(!sent[3].prompt.includes('风筝设计说明'));
 host.close();
 console.log('PASS simulated Desk + Claude under real route constraints, subset only, no inherited plugins; reopened snapshot without re-dispatch');
 fs.writeFileSync(path.join(dir,'A.pdf'),'broken');
 const broken=await reader.extract(reader.inspect(dir),()=>{});
 assert.equal(broken.docs.length,3);assert(broken.failures.length===1);
 console.log('PASS corrupted PDF: explicit 3/4 gap');
}
check().catch(e=>{console.error('FAIL',e.name,e.stack.split('\n').filter(x=>x.includes('absorb-check.cjs:')).map(x=>x.match(/cjs:\d+/)?.[0]));process.exit(1)});

