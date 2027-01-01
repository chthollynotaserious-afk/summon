'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'general-')));
process.env.SUMMON_ROOM_HOME=path.join(temp,'ledger');
delete process.env.SUMMON_WORKSPACE_HOME;
const S=require('../src/pi/general/space.cjs'),E=require('../src/pi/general/engine.cjs'),L=require('../src/pi/general/plan.cjs');
const C=require('../src/pi/commands.cjs'),{hash}=require('../src/store.cjs');
require('../src/store.cjs').tx(()=>{}); // Create the isolated ledger.
test.after(()=>fs.rmSync(temp,{recursive:true,force:true,maxRetries:5}));
const route=(target,x={})=>({id:target,target,model:'m-'+target,effort:'low',location:'local',authorized:true,online:true,noExtraCost:true,billing:'subscription',readOnlyVerified:true,tools:['text'],
  ...(['codex','claude'].includes(target)?{pinnedReview:'review',creditsOff:true}:{}),...(target==='agy'?{localLead:true}:{}),...x});
const seats={triage:route('kimi'),lead:route('agy'),review:route('claude'),'review.b':route('codex')};
// A scripted provider. Desk replies come in order, members by step id.
function setup({goal='做一个小程序并运行测试，交付文件',desk,members={},tools={},budget=8,urls=[],files={},recover}){
  const prompts=[],calls=[];
  const g={project:'p',budget,spent:1,expires:Date.now()+1e6,urls,routes:Object.keys(seats)};
  const r=E.create(g,{room:'r',goal,root:{id:'root',task:'t',number:1}});
  Object.assign(r,{g,generation:1,seats:Object.fromEntries(Object.keys(seats).map(k=>[k,'s-'+k])),base:S.create(r.id)});
  let n=0;
  const invoke=async(pin,prompt,j,recovering,scope)=>{
    prompts.push([j.tag,prompt]);calls.push(j.tag);
    const grants=recovering?{}:scope?.();
    const turn=pin.name==='triage'?desk[n++]:members[j.tag];
    const out=typeof turn==='function'?turn({prompt,grants,ws:path.join(r.base,'ws')}):turn;
    if(out===undefined)throw Error('no script for '+j.tag);
    return {state:'returned',number:prompts.length+1,original:'o'+prompts.length,tokens:{input:10,output:5},...(typeof out==='string'?{output:out}:out.edits?{...out,evidence:{tools:[{name:'Write',ok:1,failed:0}]}}:out.state?out:{output:JSON.stringify(out)})};
  };
  const io={invoke,recover:recover||invoke,save(){},current:()=>true,route:k=>seats[k],host:{run:['python','node'],browser:true,python:''},
    pins:()=>Object.entries(seats).map(([name,x])=>({name,route:x.id,target:x.target,pool:x.target,model:x.model,effort:x.effort,stamp:'s-'+name,session:name,grant:true,free:true,tools:['text'],profile:{},history:'UNKNOWN'})),
    quota:async()=>Object.fromEntries(Object.values(seats).map(x=>[x.target,{week:.5,available:true,fresh:true}])),
    async materials(ws){for(const [k,v] of Object.entries(files))S.write(ws,k,v)},
    tools:{run:async()=>({ok:true,code:0,out:'OK',err:'',ms:1}),visit:async()=>({ok:true,title:'t',text:'',actions:[],problems:[],denied:[],shots:[]}),download:async()=>{throw Error('offline')},...tools}};
  return {g,r,io,prompts,calls,go:()=>E.runOrder(g,r,io)};
}
const write=(p,body,text='已完成')=>({output:text,edits:[{path:p,old:null,new:body}]});
const run=(...steps)=>({action:'run',why:'按需求安排',steps});
const release=(...deliver)=>({action:'release',basis:'检查通过',summary:'结论',deliver});
const coder=(x={})=>({id:'code',tool:'member',seat:'review',ask:'写程序',why:'能改文件',writes:['app/main.py'],...x});

test('Desk decides, a member edits, the host runs and delivers',async()=>{
  const x=setup({desk:[run(coder(),{id:'check',tool:'python',args:['-m','unittest']}),release('app/main.py')],members:{code:write('app/main.py','print(1)\n')}});
  await x.go();
  assert.equal(x.r.phase,'delivered',x.r.reason);
  assert.equal(fs.readFileSync(path.join(x.r.base,'deliver/app/main.py'),'utf8'),'print(1)\n');
  assert.deepEqual(x.calls,['desk0','code','desk1']);
  assert.match(x.prompts[2][1],/"ok":true/);
  assert.equal(x.r.usage.calls,3);assert.ok(x.r.report.sha);
});
test('a plain answer invites nobody',async()=>{
  const x=setup({goal:'这份说明讲了什么',files:{'a.md':'内容'},desk:[{action:'release',basis:'已读全文',summary:'讲了内容',deliver:[]}]});
  await x.go();assert.equal(x.r.phase,'delivered');assert.deepEqual(x.calls,['desk0']);assert.match(x.prompts[0][1],/内容/);
});
test('a failed check goes back to its author with evidence',async()=>{
  let runs=0;
  const x=setup({desk:[run(coder(),{id:'check',tool:'python',args:['t.py'],retry:'code'}),release('app/main.py')],
    members:{code:write('app/main.py','bad\n'),'code~1':{output:'已修',edits:[{path:'app/main.py',old:'bad\n',new:'good\n'}]}},
    tools:{run:async()=>++runs===1?{ok:false,code:1,out:'',err:'AssertionError: 7',ms:1}:{ok:true,code:0,out:'ok',err:'',ms:1}}});
  await x.go();
  assert.equal(x.r.phase,'delivered',x.r.reason);assert.equal(runs,2);
  assert.match(x.prompts.find(p=>p[0]==='code~1')[1],/AssertionError: 7/);
  assert.match(fs.readFileSync(path.join(x.r.base,'ws/app/main.py'),'utf8'),/good/);
});
test('changed code without a current check cannot be delivered',async()=>{
  const x=setup({desk:[run(coder()),release('app/main.py'),run({id:'check',tool:'node',args:['x.cjs']}),release('app/main.py')],members:{code:write('app/main.py','print(1)\n')}});
  await x.go();
  assert.equal(x.r.phase,'delivered',x.r.reason);assert.match(x.r.rounds[1].refused,/还没有通过实际运行/);assert.match(x.prompts[3][1],/上次安排被退回/);
});
test('changed interface needs the browser, not only a script',async()=>{
  const page=coder({writes:['site/index.html']}),body={code:write('site/index.html','<p>1</p>\n')};
  const x=setup({desk:[run(page,{id:'n',tool:'node',args:['a.cjs']}),release('site/index.html'),run({id:'b',tool:'browser',page:'site/index.html',shot:'shots/a.png'}),release('site/index.html')],members:body});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.match(x.r.rounds[1].refused,/浏览器检查/);
});
test('an earlier pass is repeated after a later edit',async()=>{
  const seen=[];
  const x=setup({desk:[run(coder(),{id:'one',tool:'node',args:['one'],after:['code']},coder({id:'more',writes:['app/two.py'],after:['one']}),{id:'two',tool:'node',args:['two'],after:['more']}),release('app/main.py','app/two.py')],
    members:{code:write('app/main.py','a\n'),more:write('app/two.py','b\n')},tools:{run:async(_,t,a)=>{seen.push(a[0]);return {ok:true,code:0,out:'',err:'',ms:1}}}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.deepEqual(seen,['one','two','one']);
});
test('independent review must come from someone else and pass',async()=>{
  const goal='写程序并交付，需要独立复核',check={id:'check',tool:'python',args:['t.py']};
  const own={id:'rev',tool:'member',seat:'review.b',ask:'复核',why:'独立',reads:['app/main.py'],review:true,after:['check']};
  const x=setup({goal,desk:[run(coder(),check),release('app/main.py'),run({...own,after:[]}),release('app/main.py')],members:{code:write('app/main.py','x\n'),rev:'PASS\n逐项核对无误'}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.match(x.r.rounds[1].refused,/独立复核/);
  const y=setup({goal,desk:[run(coder(),check,own),{action:'hold',reason:'复核未通过'}],members:{code:write('app/main.py','x\n'),rev:'FAIL\n边界错误'}});
  await y.go();assert.equal(y.r.phase,'decision');assert.match(y.prompts.at(-1)[1],/复核未通过/);
});
test('the call limit always leaves one for acceptance',async()=>{
  const x=setup({budget:4,desk:[run(coder(),{id:'check',tool:'python',args:['a'],retry:'code'}),{action:'hold',reason:'检查仍失败'}],members:{code:write('app/main.py','x\n')},
    tools:{run:async()=>({ok:false,code:1,out:'',err:'no',ms:1})}});
  await x.go();assert.equal(x.r.phase,'decision');assert.deepEqual(x.calls,['desk0','code','desk1']);
  const y=setup({budget:3,desk:[run(coder(),coder({id:'b',writes:['b.py']})),{action:'hold',reason:'不够'}]});
  await y.go();assert.match(y.r.rounds[0].invalid,/超过剩余/);
});
test('members without a working adapter cannot be given files or pictures',async()=>{
  const bad=coder({seat:'lead'});
  const x=setup({desk:[run(bad),{action:'hold',reason:'停'}]});
  await x.go();assert.match(x.r.rounds[0].invalid,/不能直接改文件/);assert.deepEqual(x.calls,['desk0','desk1']);
});
test('a picture grant binds the exact seat and bytes',async()=>{
  const png=Buffer.from('89504e470d0a1a0a00','hex');
  let share;
  const x=setup({goal:'看图说明内容',files:{'a.png':png},desk:[run({id:'look',tool:'member',seat:'lead',ask:'描述',why:'能看图',images:['a.png']}),release()],
    members:{look:({grants})=>{share=require('../src/pi/general/grant.cjs').share(grants.orderGrant);
      assert.throws(()=>require('../src/pi/general/grant.cjs').verify({...grants.orderGrant},seats.lead,'lead'));return {output:'一张图'}}}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.equal(share.files[0].sha256,hash(png));assert.equal(share.files[0].name,'asset1.png');
});
test('only addresses in the order can be read',async()=>{
  const x=setup({urls:['https://example.com/'],desk:[run({id:'f',tool:'fetch',url:'https://other.com/',save:'web/a.txt'}),{action:'hold',reason:'停'}]});
  await x.go();assert.match(x.r.rounds[0].invalid,/只能读取工单列出的网址/);
});
test('file contents that look like credentials are not sent',async()=>{
  const x=setup({files:{'a.py':'api_key = "sk-abcdefghijklmnop"\n'},desk:[{action:'hold',reason:'停'}]});
  await x.go();assert.ok(!x.prompts[0][1].includes('sk-abcdef'));assert.match(x.prompts[0][1],/未提供/);
});
test('a lost reply is never sent again',async()=>{
  const x=setup({desk:[run(coder()),{action:'hold',reason:'原单待核'}],members:{code:{state:'unknown',reason:'inspect'}}});
  await x.go();assert.equal(x.r.phase,'decision');assert.deepEqual(x.calls,['desk0','code','desk1']);assert.match(x.prompts[2][1],/未重发/);
  assert.match(x.prompts[2][1],/本单已有未核实的原单/);
});
test('a restart adopts the original ticket and finished steps',async()=>{
  const x=setup({desk:[run(coder(),{id:'check',tool:'python',args:['a']}),release('app/main.py')],members:{code:write('app/main.py','x\n')},
    recover:async(pin,prompt,j)=>{assert.equal(j.tag,'code');return {state:'returned',number:9,output:'已完成',edits:[{path:'app/main.py',old:null,new:'x\n'}]}}});
  const invoke=x.io.invoke;let crash=true;
  x.io.invoke=async(...a)=>{const out=await invoke(...a);if(a[2].tag==='code'&&crash){crash=false;throw Object.assign(Error('crash'),{crash:true})}return out};
  // Simulate the process ending before the reply was recorded.
  const saved=[];x.io.save=()=>saved.push(JSON.parse(JSON.stringify(x.r)));
  await x.go();
  const before=saved.findLast(r=>r.jobs.at(-1)?.tag==='code'&&r.jobs.at(-1).state==='sent');
  const y=setup({desk:[release('app/main.py')]});
  const {tx}=require('../src/store.cjs');
  tx((get,put,del)=>{for(let n=before.jobs.length;n<9;n++)del('work:receipt:'+before.id+':'+before.id+'-'+n)});
  fs.rmSync(path.join(before.base,'ws/app'),{recursive:true,force:true});
  await E.runOrder(before.g,before,{...x.io,save(){},invoke:y.io.invoke});
  assert.equal(before.phase,'delivered',before.reason);
});
test('stop keeps the work and sends nothing more',async()=>{
  const x=setup({desk:[run(coder())],members:{code:()=>{x.r.cancelled=true;return write('app/main.py','x\n')}}});
  await x.go();assert.equal(x.r.phase,'decision');assert.deepEqual(x.calls,['desk0','code']);
});
test('plans cannot reach outside the workspace or form a loop',()=>{
  const o={host:{run:['python'],browser:true},seats:[{seat:'review',free:true,can:{files:'x',images:'x'}}],urls:[],goal:'g',remaining:5,done:['old'],invited:[]};
  const bad=s=>assert.throws(()=>L.parse(JSON.stringify(run(...s)),o));
  bad([coder({writes:['../x.py']})]);bad([coder({writes:['C:/x.py']})]);bad([coder({tool:'shell'})]);bad([coder({shell:'x'})]);
  bad([coder({after:['b']}),coder({id:'b',writes:['b.py'],after:['code']})]);bad([{id:'n',tool:'node',args:['x']}]);
  const same=L.parse(JSON.stringify(run(coder(),coder({id:'b'}))),o);assert.deepEqual(same.steps[1].after,['code']);
  assert.deepEqual(L.parse(JSON.stringify(run(coder(),{id:'t',tool:'python',args:['x']})),o).steps[1].after,['code']);
});
test('triage offers real orders only where they can run',()=>{
  assert.deepEqual(C.triageDecision('{"action":"work","reply":"我来处理","drive":true}'),{action:'work',reply:'我来处理',drive:true});
  assert.throws(()=>C.triageDecision('{"action":"work","reply":"x","seat":"lead"}'));
  assert.ok(!C.triagePrompt('你好').includes('"action":"work"'));
  assert.ok(C.triagePrompt('你好',[],undefined,undefined,undefined,undefined,true).includes('"action":"work"'));
});
test('a path or an address is never read as a member name',()=>{
  const A=require('../src/pi/assignments.cjs'),list=[{name:'work',target:'ds',route:'r',aliases:['work','ds'],free:true}];
  assert.equal(A.parse('读取 E:\\data\\x 里的表，说明理由，把结果交付给我',list),undefined);
  assert.equal(A.parse('读取 https://example.com/a，说明理由后交给我',list),undefined);
  assert.equal(A.parse('让 ds 检查 E:\\data\\x',list)?.[0]?.seat??A.parse('让 ds 检查 E:\\data\\x',list)?.parts?.[0]?.seat,'work');
});
test('small materials stay visible to Desk in later rounds',async()=>{
  const x=setup({goal:'说明内容',files:{'a.md':'独特材料'},desk:[run({id:'s',tool:'save',path:'note.md',text:'n'}),release('note.md')]});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.match(x.prompts[1][1],/独特材料/);
});
test('a later check can return to the author of an earlier round',async()=>{
  let n=0;
  const x=setup({desk:[run(coder()),run({id:'check',tool:'python',args:['t.py'],retry:'code'}),release('app/main.py')],
    members:{code:write('app/main.py','bad\n'),'code~1':{output:'已修',edits:[{path:'app/main.py',old:'bad\n',new:'good\n'}]}},
    tools:{run:async()=>++n===1?{ok:false,code:1,out:'',err:'E7',ms:1}:{ok:true,code:0,out:'',err:'',ms:1}}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.deepEqual(x.calls,['desk0','code','desk1','code~1','desk2']);
});
test('a step without its own reason uses the reason of the round',async()=>{
  const {why,...plain}=coder();
  const x=setup({desk:[run(plain,{id:'c',tool:'node',args:['a']}),{action:'hold',reason:'停'}],members:{code:write('app/main.py','x\n')}});
  await x.go();assert.equal(x.r.rounds[0].invalid,undefined);
  const kept=JSON.parse(fs.readFileSync(path.join(x.r.base,'report.json'),'utf8'));assert.equal(kept.phase,'decision');assert.equal(kept.calls.length,3);
});
test('reused step names and pictures given as reading are put right without another call',()=>{
  const seats=[{seat:'review',free:true,can:{files:'x',images:'x'}}],o={host:{run:['python'],browser:true},seats,urls:[],goal:'g',remaining:5,done:['code','look'],authors:[],invited:[]};
  const p=L.parse(JSON.stringify(run(coder(),{id:'look',tool:'member',seat:'review',ask:'看图',reads:['a.png','n.md']},{id:'t',tool:'python',args:['x'],retry:'code',after:['code']})),o);
  assert.deepEqual(p.steps.map(s=>s.id),['code-2','look-2','t']);assert.equal(p.steps[2].retry,'code-2');assert.deepEqual(p.steps[2].after,['code-2']);
  assert.deepEqual(p.steps[1].images,['a.png']);assert.deepEqual(p.steps[1].reads,['n.md']);
  assert.throws(()=>L.parse(JSON.stringify(run(coder({reads:['a.png'],images:['b.png']}))),o),/看不到图片 b\.png、a\.png/);
  assert.throws(()=>L.parse(JSON.stringify(run(coder({ask:'照 c.png 写页面'}))),{...o,images:['c.png']}),/看不到图片 c\.png/);
  L.parse(JSON.stringify(run(coder({ask:'页头引用 c.png，其余不变'}))),{...o,images:['c.png']});
  const w=L.parse(JSON.stringify(run(coder({reads:['a.png'],images:['b.png']}))),{...o,seen:['a.png','b.png']}).steps[0];assert.deepEqual(w.images,[]);assert.deepEqual(w.unseen,['b.png','a.png']);
  assert.throws(()=>L.parse(JSON.stringify(run(coder({id:'a'}),coder({id:'a'}))),o));
});
test('data files are left to programs, and a scope problem never becomes a lost ticket',async()=>{
  const o={host:{run:['python'],browser:true},seats:[{seat:'review',free:true,can:{files:'x',images:'x'}}],urls:[],goal:'g',remaining:5,done:[],invited:[]};
  const p=L.parse(JSON.stringify(run(coder({writes:['a.py','out.csv']}))),o).steps[0];
  assert.deepEqual(p.writes,['a.py']);assert.deepEqual(p.data,['out.csv']);
  assert.throws(()=>L.parse(JSON.stringify(run(coder({writes:['out.csv']}))),o),/由程序生成/);
  const q=L.parse(JSON.stringify(run(coder({save:'note.md'}))),o).steps[0];assert.deepEqual(q.writes,['app/main.py','note.md']);assert.equal(q.save,undefined);
});
test('a failed upload keeps the accepted work and retries without any model call',async()=>{
  const x=setup({desk:[run(coder(),{id:'c',tool:'node',args:['a']}),release('app/main.py')],members:{code:write('app/main.py','x\n')}});
  x.g.archive=true;x.r.grant=hash(JSON.stringify(x.g));
  const reports=[];let n=0;
  x.io.archive=async(r,out,report)=>{reports.push(report);if(!n++)throw Error('目录需要核对');return [...r.products,{}].map(p=>({name:p.path||'report.json',verified:true}))};
  await x.go();assert.equal(x.r.phase,'decision');assert.ok(x.r.retry);assert.match(x.r.reason,/重试归档 #1/);
  const calls=x.calls.length;x.r.phase='running';await x.go();
  assert.equal(x.r.phase,'delivered',x.r.reason);assert.equal(x.calls.length,calls);assert.equal(reports[0],reports[1]);assert.ok(!x.r.retry);
});
test('Drive delivery stages text, keeps exact bytes and never repeats a lost upload',async t=>{
  const D=require('../src/pi/desk-drive.cjs'),G=require('../src/pi/general/drive.cjs');
  const F='application/vnd.google-apps.folder',DOC='application/vnd.google-apps.document',base='B'.repeat(20),files=new Map();let seq=0,uploads=0,lose=true;
  const url=x=>x.mime_type===F?'https://drive.google.com/drive/folders/'+x.id:'https://drive.google.com/file/d/'+x.id+'/view';
  const put=(title,parent,mime_type,b)=>{const x={id:('F'+ ++seq).padEnd(20,'x'),title,parent_ids:[parent],shared:false,trashed:false,mime_type,bytes:b,...(b?{size:String(b.length),sha256_checksum:hash(b)}:{})};x.url=url(x);files.set(x.id,x);return x};
  files.set(base,{id:base,title:'base',parent_ids:['R'.repeat(20)],shared:false,mime_type:F,url:'https://drive.google.com/drive/folders/'+base});
  for(let i=0;i<250;i++)put('old'+i,base,'text/plain',Buffer.from('o'));
  const call=async(name,a)=>{
    if(name==='get_file_metadata')return files.get(a.fileId);
    if(name==='list_folder_page'){const all=[...files.values()].filter(x=>x.parent_ids[0]===a.url.split('/').at(-1)),at=+(a.page_token||0);return {files:all.slice(at,at+a.page_size),...(all.length>at+a.page_size?{next_page_token:String(at+a.page_size)}:{})}}
    if(name==='create_folder')return put(a.name,a.parent_folder,F);
    if(name==='create_file')return {fileId:Object.assign(put(a.title,a.parent_folder_id,DOC),{doc:'\n'}).id};
    if(name==='get_document')return {documentId:a.document_id,revisionId:'1',tabs:[{body:{content:[{paragraph:{elements:[{textRun:{content:files.get(a.document_id).doc}}]}}]}}]};
    if(name==='batch_update_document'){files.get(a.document_id).doc=a.requests[0].insertText.text+'\n';return {}}
    if(name==='upload_file'){
      if(typeof a.file_uri!=='object')throw Error('file_uri [type]: Expected object');
      uploads++;const x=put(a.file_name,a.parent_folder_id,a.mime_type,a.file_uri.b);if(lose){lose=false;throw Error('reply lost')}return {id:x.id};
    }
    if(name==='fetch'){
      const x=files.get(a.url.split('/')[5]);
      if(x.mime_type!==DOC)return {id:x.id,b64_string:x.bytes.toString('base64')};
      const b=Buffer.from('\uFEFF'+x.doc.slice(0,-2).replace(/(?<=\n)\n/g,'\n\n').replaceAll('\n','\r\n'));return {id:x.id,file_uri:{b},b64_string:b.toString('base64')};
    }
  };
  t.mock.method(D,'connect',async(s,dir,fn)=>fn(call));
  const dir=fs.mkdtempSync(path.join(temp,'drive-')),out=path.join(dir,'deliver'),png=Buffer.from('89504e470d0a1a0a0001ff','hex');
  fs.mkdirSync(path.join(out,'shots'),{recursive:true});fs.writeFileSync(path.join(out,'a.py'),'print("<b>&")\n');fs.writeFileSync(path.join(out,'shots/b.png'),png);fs.writeFileSync(path.join(out,'n.md'),'# 一\n\n二\n');fs.writeFileSync(path.join(dir,'report.json'),'{}');
  const r={id:'test',effects:{},products:[{path:'a.py'},{path:'shots/b.png'},{path:'n.md'}]},go=()=>G.push({parent:base},()=>{},r,()=>{},out,'{}');
  const links=await go();
  assert.deepEqual(links.map(x=>[x.name,x.form,x.verified]),[['a.py','document',true],['shots/b.png','bundle',true],['n.md','document',true],['report.json',undefined,true]]);assert.equal(uploads,2);
  const page=[...files.values()].find(x=>x.title==='成果包.html').bytes.toString('utf8').replaceAll('\r\n','\n');
  assert.deepEqual(G.unpack(page).map(x=>[x.name,hash(x.bytes)]),[['a.py',hash(fs.readFileSync(path.join(out,'a.py')))],['shots/b.png',hash(png)],['n.md',hash('# 一\n\n二\n')]]);
  assert.equal((await go()).length,4);assert.equal(uploads,2);
  // A definite failure is tried once more, but only after a complete listing.
  const k=Object.keys(r.effects).find(x=>x.endsWith('/summon-report.json')),id=r.effects[k].id;files.delete(id);r.effects[k]={at:Date.now(),uncertain:'x'};
  await assert.rejects(go(),/结果未知/);r.effects[k].at-=61000;await go();assert.equal(uploads,3);
  files.get(r.effects[k].id).shared=true;await assert.rejects(go(),/共享状态/);
});
test('temporary picture names never reach a deliverable',async()=>{
  const x=setup({goal:'看图说明',files:{'in/a.png':Buffer.from('89504e470d0a1a0a00','hex')},desk:[run({id:'look',tool:'member',seat:'lead',ask:'描述',images:['in/a.png'],save:'n.md'}),release('n.md')],
    members:{look:'读取 [asset1.png](file:///E:/temp/summon-x/job-1/asset1.png) 与 `C:\\t\\job 2\\asset1.png`，共一张'}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);
  const body=fs.readFileSync(path.join(x.r.base,'deliver/n.md'),'utf8');assert.match(body,/^读取 \[in\/a\.png\]\(in\/a\.png\)/);assert.ok(!/asset1|summon-x/.test(body),body);
});
test('an isolated copy accepts large new files and an edit to an empty file',()=>{
  const N=require('../src/pi/workspace-native.cjs'),ws=S.create(require('node:crypto').randomUUID().slice(0,13))+'/ws';S.write(ws,'app/__init__.py','');S.write(ws,'a.py','x\n');
  const s=N.issue(N.isolated(ws,'execute',['app/__init__.py','a.py','big.html']),'review',seats.review);
  const w=N.prepare(s,()=>true);
  fs.writeFileSync(path.join(w.native.root,'app/__init__.py'),'v=1\n');fs.writeFileSync(path.join(w.native.root,'big.html'),'z\n'.repeat(60000));fs.writeFileSync(path.join(w.native.root,'extra.py'),'e\n');
  const r=w.finish({state:'returned',output:'好了',nativeEvidence:{verified:true,tools:[{name:'Write',ok:3,failed:0}]}});w.close();
  assert.deepEqual(r.nativeEdits.map(e=>[e.path,e.old]).sort(),[['app/__init__.py',null],['big.html',null],['extra.py',null]]);
});
test('a refused review returns to the author, repeats the checks and is reviewed again',async()=>{
  let runs=0;const goal='写程序并交付，需要独立复核';
  const x=setup({goal,desk:[run(coder(),{id:'check',tool:'python',args:['t.py']},{id:'rev',tool:'member',seat:'review.b',ask:'复核',review:true,reads:['app/main.py'],after:['check'],retry:'code'}),release('app/main.py')],
    members:{code:write('app/main.py','bad\n'),rev:'FAIL\n第 1 行错误','code~1':{output:'已修',edits:[{path:'app/main.py',old:'bad\n',new:'good\n'}]},'rev~1':({prompt})=>{assert.match(prompt,/宿主实测回执/);return 'PASS\n已核对'}},
    tools:{run:async()=>{runs++;return {ok:true,code:0,out:'',err:'',ms:1}}}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.equal(runs,2);
  assert.deepEqual(x.calls,['desk0','code','rev','code~1','rev~1','desk1']);assert.match(x.prompts[3][1],/第 1 行错误/);
  const y=setup({goal,budget:6,desk:[run(coder(),{id:'check',tool:'python',args:['t.py']},{id:'rev',tool:'member',seat:'review.b',ask:'复核',review:true,after:['check'],retry:'code'}),{action:'hold',reason:'额度不足'}],members:{code:write('app/main.py','bad\n'),rev:'FAIL\n错'}});
  await y.go();assert.deepEqual(y.calls,['desk0','code','rev','desk1']);
});
test('pictures with long files show an honest excerpt instead of failing',async()=>{
  const x=setup({goal:'看图说明',files:{'a.png':Buffer.from('89504e470d0a1a0a00','hex'),'big.txt':'字'.repeat(190000),'s.txt':'短'},desk:[run({id:'look',tool:'member',seat:'lead',ask:'看',images:['a.png'],reads:['big.txt','s.txt']}),release()],members:{look:'好'}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);const p=x.prompts.find(q=>q[0]==='look')[1];assert.match(p,/全文 190000 字/);assert.ok(p.length<140000);
});
test('files named in an assignment are sent, and markup is measured as sent',async()=>{
  const x=setup({goal:'审阅内容',files:{'a.html':'<b>'.repeat(9000),'note.md':'要点甲'},desk:[run({id:'one',tool:'member',seat:'review',ask:'请读 note.md 后评价'},{id:'two',tool:'member',seat:'review',ask:'评价',reads:['a.html']}),release()],
    members:{one:({prompt,grants})=>{assert.match(prompt,/要点甲/);assert.ok(!grants.nativeGrant);return '好'},two:({grants})=>{assert.ok(grants.nativeGrant);return '好'}}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.ok(x.r.rounds[0].steps.every(s=>s.receipt.ok),JSON.stringify(x.r.rounds[0].steps.map(s=>s.receipt)));
});
test('program output loses local account paths, not the whole order',()=>{
  const s=E.mask('读 C:/Users/someone/AppData/Local/Temp/t1/door_1.csv 完成\n"C:\\\\Users\\\\someone\\\\x.py"\npassword = hunter22\nAssertionError: 217 != 227');
  assert.match(s,/<本机>\/door_1\.csv 完成/);assert.match(s,/217 != 227/);assert.ok(!/someone|hunter/.test(s),s);assert.ok(E.sendable(s));
});

test('a new file named in the closing text is delivered, source material is not',async()=>{
  const x=setup({goal:'整理 in.md 并生成文件',files:{'in.md':'原文'},desk:[run({id:'a',tool:'save',path:'out.md',text:'成果'},{id:'b',tool:'save',path:'extra.md',text:'附件'}),
    JSON.stringify({action:'release',basis:'已核对',summary:'依据 in.md 写成 out.md，附 extra.md',deliver:['out.md']})]});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.deepEqual(x.r.products.map(p=>p.path),['out.md','extra.md']);
});

test('leaving a concrete system alone does not withhold the work',()=>{
  const A=require('../src/pi/assignments.cjs');
  for(const s of ['修改导出页的配色并写检查记录。只改样式，不启动真实服务。','整理这份清单，不要启动数据库','给脚本补测试，不运行生产服务器，改完说明','Fix the layout. Do not start the real server.'])assert.ok(!['hold','talk'].includes(A.intent(s)),s);
  for(const s of ['修改导出页，先不启动','这项任务不启动','不要启动任务','不启动派单，等我确认',"Don't start the work yet",'整理清单，不要开始'])assert.ok(['hold','talk'].includes(A.intent(s)),s);
});

test('a new file cited by a delivered document is delivered with it',async()=>{
  const x=setup({goal:'整理 in.md 并生成文件',files:{'in.md':'原文'},desk:[run({id:'a',tool:'save',path:'out/r.md',text:'转录见 out/note.md，来源 in.md'},{id:'b',tool:'save',path:'out/note.md',text:'笔记'},{id:'c',tool:'save',path:'out/tmp.md',text:'草稿'}),
    JSON.stringify({action:'release',basis:'已核对',summary:'已完成',deliver:['out/r.md']})]});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.deepEqual(x.r.products.map(p=>p.path),['out/r.md','out/note.md']);
});

test('a wrong check is corrected only by a declared, passing check of the same kind',async()=>{
  const make=second=>setup({goal:'写 a.py 并运行',desk:[run({id:'w',tool:'save',path:'a.py',text:'print(1)'},{id:'v',tool:'python',args:['-c','wrong']}),second,JSON.stringify({action:'release',basis:'已核对',summary:'完成',deliver:['a.py']}),JSON.stringify({action:'release',basis:'已核对',summary:'完成',deliver:['a.py']}),JSON.stringify({action:'release',basis:'已核对',summary:'完成',deliver:['a.py']})],
    tools:{run:async(ws,tool,args)=>({ok:args[1]!=='wrong',code:args[1]==='wrong'?1:0,ms:1,out:'',err:''})}});
  const good=make(run({id:'v2',tool:'python',args:['-c','right'],replaces:'v',why:'期望的行序写反了'}));
  await good.go();assert.equal(good.r.phase,'delivered',good.r.reason);
  assert.deepEqual(good.r.corrected,[{from:'v',to:'v2',why:'期望的行序写反了'}]);assert.match(require('../src/pi/general/view.cjs').card(good.r).body,/更正过的检查　v 未通过/);
  assert.equal(good.r.rounds[0].steps[1].receipt.ok,false);
  const silent=make(run({id:'v2',tool:'python',args:['-c','right']}));
  await silent.go();assert.notEqual(silent.r.phase,'delivered');
  const o={host:{run:['python','node'],browser:true},seats:[],urls:[],goal:'写',remaining:5,done:['v'],failed:[{id:'v',tool:'python'}],authors:[],invited:[]};
  for(const s of [{id:'x',tool:'python',args:['a'],replaces:'v'},{id:'x',tool:'node',args:['a'],replaces:'v',why:'错'},{id:'x',tool:'python',args:['a'],replaces:'nope',why:'错'}])assert.throws(()=>L.parse(JSON.stringify(run(s)),o),/replaces/);
});

test('a program that prepares the work runs before its author',()=>{
  const o={host:{run:['python','node'],browser:true},seats:[{seat:'review',free:true,can:{files:true,images:true}}],urls:[],goal:'改页面',remaining:5,done:[],failed:[],authors:[],invited:[]};
  const p=L.parse(JSON.stringify(run({id:'prep',tool:'python',args:['-c','copy']},coder({after:['mid']}),{id:'mid',tool:'save',path:'n.md',text:'x',after:['prep']},{id:'check',tool:'python',args:['t.py']})),o);
  const at=Object.fromEntries(p.steps.map(s=>[s.id,s.after]));
  assert.deepEqual(at.prep,[]);assert.ok(at.check.includes('code'));
  assert.throws(()=>L.parse(JSON.stringify(run({id:'a',tool:'python',args:['x'],after:['b']},{id:'b',tool:'python',args:['y'],after:['a']})),o),/成环/);
});

test('an author learns what is not in the copy, and a folder can be delivered',async()=>{
  const csv='id,v\n'+'1,2\n'.repeat(90000);
  const x=setup({goal:'写脚本统计 data/big.csv，交付',files:{'data/big.csv':csv,'data/note.md':'口径甲','other.md':'无关'},
    desk:[run({...coder({ask:'读 data/big.csv 和 data/note.md，写统计脚本',writes:['out/a.py']})},{id:'t',tool:'python',args:['out/a.py']}),release('out/')],
    members:{code:({prompt,grants})=>{
      assert.match(prompt,/只给开头的大文件/);assert.match(prompt,/id,v/);assert.ok(prompt.length<20000);
      const body=JSON.stringify(grants.nativeGrant)+prompt;assert.match(prompt,/你的副本里现有的文件[^\]]*data\/note\.md/);assert.match(prompt,/不在你的副本里[^\]]*other\.md/);assert.ok(body);
      return write('out/a.py','print(1)\n')}}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.deepEqual(x.r.products.map(p=>p.path),['out/a.py']);
  const y=setup({goal:'核对数据',files:{'data/big.csv':csv},desk:[run({id:'v',tool:'member',seat:'review',ask:'看 data/big.csv 的列名'}),release()],members:{v:({prompt})=>{assert.match(prompt,/id,v/);return '好'}}});
  await y.go();assert.equal(y.r.rounds[0].steps[0].receipt.ok,true,JSON.stringify(y.r.rounds[0].steps[0].receipt));
});

test('a stated length for the answer is counted by the host',async()=>{
  assert.equal(L.limit('写一份 250 字内的意见'),250);assert.equal(L.limit('限 100 字，直接回复'),100);
  for(const s of ['每条限 50 字','标题 20 字以内','随便写','正文 300 字内，标题 20 字内'])assert.equal(L.limit(s),undefined,s);
  const say=n=>JSON.stringify({action:'release',basis:'已读',summary:'字'.repeat(n),deliver:[]});
  const x=setup({goal:'读 a.md，限 50 字回答',files:{'a.md':'内容'},desk:[say(60),say(40)]});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.equal(x.r.summary.length,40);assert.match(x.prompts[1][1],/60 字，超过用户限定的 50 字/);
});
test('a lapsed quota reading is read again, an exhausted one is not',async t=>{
  const real=Date.now;let skew=0;t.mock.method(Date,'now',()=>real()+skew);
  for(const [bad,sent] of [[undefined,true],[{week:.5,available:false,fresh:false},true],[{week:.05,available:true,fresh:true},false]]){
    const x=setup({desk:[()=>{skew+=16000;return JSON.stringify(run(coder(),{id:'check',tool:'python',args:['t.py']}))},sent?release('app/main.py'):{action:'hold',reason:'停'}],members:{code:write('app/main.py','print(1)\n')}});
    const normal=x.io.quota;let reads=0,waits=0;
    x.io.wait=async()=>{waits++};
    // The first reading is good. It then lapses until two waits have passed.
    x.io.quota=async()=>{const all=await normal();if(reads++){if(waits<2||!sent){if(bad)all[seats.review.target]=bad;else delete all[seats.review.target]}}return all};
    await x.go();
    assert.equal(x.r.rounds[0].steps[0].receipt.ok,sent,JSON.stringify(x.r.rounds[0].steps[0].receipt));assert.equal(waits,sent?2:0);
  }
});

const copyThen=(x,extra={})=>({run:async(ws,tool,args)=>{
  if(args[1]==='copy'){x.copies=(x.copies||0)+1;S.write(ws,'out/a.js',S.list(ws).some(f=>f.path==='ui/a.js')?fs.readFileSync(path.join(ws,'ui/a.js'),'utf8'):'')}
  if(args[1]==='late')S.write(ws,'out/extra.js','// extra');
  return {ok:true,code:0,out:'OK',err:'',ms:1};
},...extra});
test('preparing the work again never undoes what the author wrote',async()=>{
  const note={},x=setup({goal:'改 ui 的副本并检查，交付 out',files:{'ui/a.js':'old()\n'},tools:copyThen(note),
    desk:[run({id:'prep',tool:'python',args:['-c','copy']},coder({after:['prep'],writes:['out/a.js']}),{id:'t',tool:'node',args:['t.cjs'],after:['code']}),release('out')],
    members:{code:{output:'已改',edits:[{path:'out/a.js',old:'old()\n',new:'new_()\n'}]}}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);
  assert.equal(fs.readFileSync(path.join(x.r.base,'deliver/out/a.js'),'utf8'),'new_()\n');assert.equal(note.copies,1);
});
test('the host renews stale checks itself before it refuses a delivery',async()=>{
  let visits=0;const x=setup({goal:'改页面，交付 out',tools:copyThen({},{visit:async()=>{visits++;return {ok:true,title:'t',text:'',actions:[],problems:[],denied:[],shots:[]}}}),
    desk:[run(coder({writes:['out/p.html']}),{id:'b',tool:'browser',page:'out/p.html',after:['code']}),run({id:'late',tool:'python',args:['-c','late']}),release('out')],
    members:{code:write('out/p.html','<p>x</p>')}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.equal(visits,2);assert.equal(x.r.rounds.length,3);
  // A renewed check that fails still stops the delivery.
  let n=0;const y=setup({goal:'改页面，交付 out',tools:copyThen({},{visit:async()=>({ok:++n===1,title:'t',text:'',actions:[],problems:[],denied:[],shots:[]})}),
    desk:[run(coder({writes:['out/p.html']}),{id:'b',tool:'browser',page:'out/p.html',after:['code']}),run({id:'late',tool:'python',args:['-c','late']}),release('out'),release('out'),release('out')],
    members:{code:write('out/p.html','<p>x</p>')}});
  await y.go();assert.notEqual(y.r.phase,'delivered');
});
test('the record page names who did what and keeps raw data in the file',async()=>{
  const V=require('../src/pi/general/view.cjs'),x=setup({desk:[run(coder(),{id:'check',tool:'python',args:['-c','print(1)'.repeat(40)]},{id:'t',tool:'python',args:['t.py']}),release('app/main.py')],members:{code:write('app/main.py','print(1)\n')}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);
  const v=V.report(x.r,seat=>({review:'Claude'})[seat]),page=v.technical.map(f=>f.title+'\n'+f.body).join('\n');
  assert.match(page,/· Claude　写程序　完成/);assert.match(page,/· 运行 Python　t\.py　完成/);assert.match(page,/· 运行 Python　完成/);
  assert.doesNotMatch(page,/"at":|"offer"|print\(1\)print/);assert.match(page,/report\.json/);
  assert.doesNotMatch(v.fields.map(f=>f.body).join('\n'),/SHA-256/);
});
// A member's written refusal of the finished work, seen on a screenshot.
const shotStep=(id='shot',page='site/index.html',shot='shots/a.png')=>({id,tool:'browser',page,shot});
let drawn=0; // Every new screenshot has its own bytes.
const visit=async o=>{if(o.shot)S.write(o.ws,o.shot,Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489'+String(++drawn).padStart(4,'0'),'hex'));return {ok:true,title:'t',text:'',actions:[],problems:[],denied:[],shots:o.shot?[{path:o.shot}]:[]}};
const look=(id,after,shot='shots/a.png')=>({id,tool:'member',seat:'lead',ask:'看截图，判断排版是否合格',why:'能看图',images:[shot],after:[after]});
const refusal='# 视觉验收\n\n## 验收结论\n\n**不通过**\n\n## 问题\n\n1. **表格左右被裁切**\n   - 左侧看不到\n2. 页脚位置：\n   - 文字看不清\n\n## 修复建议\n\n1. 缩小列宽';
const pageOrder=(desk,members)=>setup({desk,members:{code:write('site/index.html','<p>1</p>\n'),...members},tools:{visit}});
test('a delivery tells the user which inspection was refused, even when Desk does not',async()=>{
  const V=require('../src/pi/general/view.cjs'),x=pageOrder([run(coder({writes:['site/index.html']}),{...shotStep(),after:['code']},look('see','shot')),release('site/index.html')],{see:refusal});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);
  const body=V.card(x.r,()=>'Gemini').body;
  assert.match(body,/^任务完成，已交付\n注意　有 1 项检查没有通过/);assert.match(body,/Gemini 查看 shots\/a\.png，不通过。表格左右被裁切；页脚位置：文字看不清\n/);
  assert.doesNotMatch(body,/缩小列宽/);
  assert.match(x.prompts.at(-1)[1],/"verdict":"FAIL"/);assert.match(x.prompts.find(p=>p[0]==='see')[1],/第一行单独写 PASS 或 FAIL/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(x.r.base,'report.json'),'utf8')).unmet.length,1);
});
test('a later pass on the same page clears the refusal, and Desk may explain an open one',async()=>{
  const V=require('../src/pi/general/view.cjs'),first=run(coder({writes:['site/index.html']}),{...shotStep(),after:['code']},look('see','shot'));
  const fixed=pageOrder([first,run({...shotStep('shot2','site/index.html','shots/b.png')},look('see2','shot2','shots/b.png')),release('site/index.html')],{see:refusal,see2:'PASS\n都清楚'});
  await fixed.go();assert.equal(fixed.r.phase,'delivered',fixed.r.reason);assert.deepEqual(fixed.r.unmet,[]);assert.doesNotMatch(V.card(fixed.r).body,/注意/);
  const told=pageOrder([first,{...release('site/index.html'),open:'表格偏宽，要左右拖动才能看全。次数快用完，先交付。'}],{see:refusal});
  await told.go();assert.match(V.card(told.r).body,/Desk 的说明　表格偏宽/);
});
test('reading the user\'s own picture is never mistaken for an inspection of the result',async()=>{
  const U=require('../src/pi/general/unmet.cjs');
  const x=setup({goal:'图里的结论是什么',files:{'in/a.png':Buffer.from('89504e470d0a1a0a','hex')},desk:[run({...look('see','see','in/a.png'),after:[]}),release()],members:{see:'图中写着：结论：不通过'}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.deepEqual(x.r.unmet,[]);
  for(const [t,v] of [['PASS\n没有 FAIL 项','PASS'],['FAIL\n两处','FAIL'],['**视觉验收结论：不通过**','FAIL'],['**总体结论：通过**\n| 页脚 | 不通过 |','PASS'],['## 通过/不通过结论\n\n结论：通过','PASS'],['结论：通过率 90%',undefined],['图片清晰，共三处文字',undefined],['验收结论：部分通过','FAIL']])assert.equal(U.verdict(t),v,t);
});
test('a program check that never passed is named in the delivery',async()=>{
  const x=setup({goal:'这份说明讲了什么',desk:[run({id:'w',tool:'save',path:'a.txt',text:'x'},{id:'c',tool:'python',args:['t.py']}),{action:'release',basis:'已读',summary:'讲了内容',deliver:[]}],tools:{run:async()=>({ok:false,code:1,out:'',err:'x',ms:1})}});
  await x.go();assert.equal(x.r.phase,'delivered',x.r.reason);assert.match(require('../src/pi/general/view.cjs').card(x.r).body,/运行 Python t\.py，不通过。退出码 1/);
});
test('a stated refusal is read as people write it, and nothing else is',()=>{
  const U=require('../src/pi/general/unmet.cjs');
  for(const s of ['通过查看截图，表格右侧被裁切。\n\n结论：不通过','通过截图可以看到页脚重叠。\n**结论：不通过**','合格标准：不重叠\n结论：不合格','第一页结论：通过\n第二页结论：不通过\n总体结论：不通过',
    'FAILED\n两处','❌ FAIL','Verdict: FAIL','**Result: FAIL**','Overall: FAIL','结论是不通过','结论为不通过','结论：❌ 不通过','【结论】不通过','结果：不通过','整体不通过','验收不通过。表格被裁','结论：视觉验收不通过','验收结论（通过/不通过）：不通过','| 总体结论 | **不通过** |','结论：桌面端通过，手机端不通过','结论：未能通过','结论：不建议通过','结论：不应通过','结论：需修改后通过','Verdict: NOT PASS','Result: not passed','判断：不合格','验收意见：不通过','结论：无法通过验收','结论：不达标','结论：通过，但手机端不通过'])assert.equal(U.verdict(s),'FAIL',s);
  for(const s of ['不通过项：无\n\n结论：通过','## 不通过项\n\n无\n\n## 结论\n\n通过','没有通过的项目：无\n结论：合格','结论：通过，未发现不通过项','第一页结论：不通过（已修）\n总体结论：通过','PASS\n| 页脚 | 不通过 |','PASS（上一轮 FAIL，本轮已修复）','PASS，没有任何 FAIL','PASS. No FAIL found','通过，未发现任何不合格','结论：通过，没有任何一项不通过'])assert.equal(U.verdict(s),'PASS',s);
  for(const s of ['未通过的检查：0 项。全部清楚','通过截图可以看到三张卡片','| 核心结论区 | 通过 |','这张图无法判断'])assert.equal(U.verdict(s),undefined,s);
  assert.deepEqual(U.points('FAIL\n\n1. 标题：通过\n2. 配色：通过\n3. 表格：不通过，右侧被裁切'),['表格：不通过，右侧被裁切']);
  assert.deepEqual(U.points('1. 表格被裁切\n2. 页脚重叠\n\n结论：不通过\n\n建议：\n1. 缩小列宽'),['表格被裁切','页脚重叠']);
  assert.deepEqual(U.points('FAIL\n- 表格被裁切\n- 页脚太小'),['表格被裁切','页脚太小']);
  assert.deepEqual(U.points('FAIL\n\n## 符合要求\n1. 标题清楚\n2. 图例完整\n\n## 问题\n1. 表格被裁切'),['表格被裁切']);
  assert.deepEqual(U.points('FAIL\n\n表格右侧被裁切，看不到金额。\n\n- 标题清楚\n- 配色一致'),['表格右侧被裁切，看不到金额。']);
  assert.deepEqual(U.points('FAIL\n已核对：\n- 标题正确\n\n问题：\n- 表格被裁'),['表格被裁']);
  const t=Date.now();U.verdict('结论'.repeat(20000));U.verdict('不通过 '.repeat(20000));U.points('1. '+'*'.repeat(40000));assert.ok(Date.now()-t<1500);
  for(const s of ['无','没有','无未通过的检查','没有未通过的检查。','全部检查通过','N/A','不适用'])assert.equal(U.note(s),undefined,s);
  assert.equal(U.note('表格被裁\r\n先交付'),'表格被裁\n先交付');assert.equal(U.note('长'.repeat(1001)).length,1000);assert.ok(U.note('没有检查手机端，表格可能偏宽'));
});
test('only a later look at the same changed thing replaces a refusal',()=>{
  const U=require('../src/pi/general/unmet.cjs');
  const br=(id,at,page,...shots)=>({id,tool:'browser',page,do:shots.flatMap(([w,shot])=>[{size:[w,800]},{shot}]),receipt:{ok:true,at,changed:shots.map(x=>'+ '+x[1])}});
  const see=(id,at,verdict,files)=>({id,tool:'member',seat:'lead',images:Object.keys(files),receipt:{ok:true,at,verdict,reply:verdict+'\n- 坏',files}});
  const rev=(id,at,ok,files,x={})=>({id,tool:'member',seat:'review',review:true,receipt:{ok,at,files,...(ok===undefined?{}:{reply:ok?'PASS':'FAIL\n1. 错'}),...x}});
  const ids=(steps,more={})=>U.unmet({rounds:[{steps}],imported:{},...more}).map(x=>x.id);
  const two=br('b',1,'i.html',[1280,'d.png'],[390,'m.png']);
  assert.deepEqual(ids([two,see('d',2,'FAIL',{'d.png':'1'}),see('m',3,'PASS',{'m.png':'2'})]),['d']);
  assert.deepEqual(ids([two,see('d',2,'FAIL',{'d.png':'1'}),see('again',3,'PASS',{'d.png':'1'})]),['d']);
  assert.deepEqual(ids([two,see('both',2,'FAIL',{'d.png':'1','m.png':'2'}),see('m',5,'PASS',{'m.png':'3'})]),['both']);
  assert.deepEqual(ids([two,see('d',2,'FAIL',{'d.png':'1'}),br('b2',4,'i.html',[1280,'n.png']),see('n',5,'PASS',{'n.png':'9'})]),[]);
  assert.deepEqual(ids([see('c1',2,'FAIL',{'c1.png':'1'}),{id:'py',tool:'python',args:['r.py'],receipt:{ok:true,at:3,changed:['+ c2.png']}},see('c2',4,'PASS',{'c2.png':'2'})]),[]);
  const made={id:'py',tool:'python',args:['r.py'],receipt:{ok:true,at:1,changed:['+ s1.png','+ s2.png']}};
  assert.deepEqual(ids([made,see('s1',2,'FAIL',{'s1.png':'1'}),see('s2',3,'PASS',{'s2.png':'2'})]),['s1']);
  assert.deepEqual(ids([br('b',1,'i.html',[1280,'top.png'],[1280,'end.png']),see('end',2,'FAIL',{'end.png':'1'}),see('top',3,'PASS',{'top.png':'2'})]),['end']);
  const scan=see('scan',2,'FAIL',{'p1.png':'1'});scan.receipt.reply='检验报告\n检验结论：不合格';assert.deepEqual(ids([{...made,receipt:{...made.receipt,changed:['+ p1.png']}},scan]),[]);
  const pic=(x,p)=>({...x,images:[p]});assert.deepEqual(ids([br('b',1,'i.html',[1280,'a.png']),pic(rev('r1',2,false,{'i.html':'1','a.png':'1'}),'a.png'),br('b2',4,'i.html',[1280,'b.png']),pic(rev('r2',5,true,{'i.html':'2','b.png':'2'}),'b.png')]),[]);
  assert.deepEqual(ids([{id:'f',tool:'fetch',save:'web/n.txt',receipt:{ok:true,at:1}},see('n',2,'FAIL',{'web/n.png':'1'})]),[]);
  assert.deepEqual(ids([rev('r1',2,false,{'a.md':'1'}),rev('r2',3,true,{'b.py':'1'})]),['r1']);
  assert.deepEqual(ids([rev('r1',2,false,{'a.md':'1'}),rev('r2',3,true,{'a.md':'2'})]),[]);
  const lost=U.unmet({rounds:[{steps:[rev('r1',2,false,{'a.md':'1'}),{...rev('r2',3,undefined,{}),receipt:{ok:false,at:3,skipped:true}}]}],imported:{}});
  assert.deepEqual(lost.map(x=>[x.id,x.result]),[['r1','不通过'],['r2','没有进行']]);assert.deepEqual(lost[0].points,['错']);
  const save={id:'s',tool:'save',receipt:{ok:true,at:1,changed:['+ a']}},py=(id,at,ok,...args)=>({id,tool:'python',args,receipt:{ok,at,note:ok?undefined:'退出码 1'}}),pg=(id,at,ok,page)=>({id,tool:'browser',page,receipt:{ok,at}});
  assert.deepEqual(ids([save,py('c',2,false,'check.py'),py('d',3,true,'other.py')]),['c']);assert.deepEqual(ids([save,py('c',2,false,'check.py'),py('d',3,true,'check.py','-v')]),[]);
  assert.deepEqual(ids([save,{...py('c',2,false,'-c','x'),receipt:{ok:false,at:2,note:'运行参数无效'}},py('d',3,true,'t.py')]),[]);
  assert.deepEqual(ids([save,pg('a',2,false,'a.html'),pg('b',3,true,'b.html')]),['a']);assert.deepEqual(ids([py('prep',1,false,'conv.py'),{...save,receipt:{...save.receipt,at:2}}]),[]);
});
test('the host keeps PASS and FAIL out of saved files and warns when the upload fails',async()=>{
  const V=require('../src/pi/general/view.cjs');
  const x=pageOrder([run(coder({writes:['site/index.html']}),{...shotStep(),after:['code']},{...look('see','shot'),save:'guide.md'}),release('guide.md','site/index.html')],{see:'FAIL\n\n# 使用说明\n\n1. 表格被裁切'});
  x.g.archive=true;x.io.archive=async()=>{throw Error('offline')};
  Object.assign(x.r,{grant:E.create(x.g,{room:'r',goal:x.r.goal,root:{id:'root',task:'t',number:1}}).grant});
  await x.go();assert.equal(x.r.phase,'decision');assert.match(V.card(x.r).body,/归档到 Drive 没有完成[\s\S]*有 1 项检查没有通过/);
  assert.match(fs.readFileSync(path.join(x.r.base,'deliver/guide.md'),'utf8'),/^# 使用说明/);
});
