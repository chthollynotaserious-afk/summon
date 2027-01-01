'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'desk-orders-'));
const {tx,hash}=require('../src/store.cjs');
const F=require('./fixtures/compute-sample.cjs');
const D=require('../src/pi/desk-drive.cjs'),M=require('../src/pi/compute/members.cjs');
const {manifest,api}=require('../src/pi/compute/drive.cjs');
const {routeKey}=require('../src/pi/control.cjs');
const O=require('../src/pi/compute/orders.cjs'),UI=require('../src/pi/ui.cjs');
const base='root000000000000',parent='parent000000000000',id='folder000000000000',raw='source000000000000';
const folder='application/vnd.google-apps.folder',prefix='https://drive.google.com/drive/folders/';
const line='Desk，请读取材料，汇总后交付 CSV，独立复核，分开归档并回读。 '+prefix+id;
const desk={name:'triage',route:'triage',target:'triage'};
function fixture(){
  const files={'data.csv':'value\n7'};
  const dir=(id,p)=>({id,title:'合成',url:prefix+id,mime_type:folder,parent_ids:[p],shared:false});
  const meta={
    [parent]:dir(parent,base),[id]:dir(id,parent),
    [raw]:{id:raw,title:'data.csv',url:'https://drive.google.com/file/d/'+raw+'/view',
      mime_type:'text/csv',parent_ids:[id],shared:false,sha256_checksum:hash(files['data.csv']),size:7}
  };
  const rows=[meta[raw]],calls=[];
  const call=async(n,a)=>{
    calls.push(n);
    if(n==='get_file_metadata')return meta[a.fileId];
    assert.equal(n,'list_folder_page');assert.equal(a.url,prefix+id);
    return {files:rows};
  };
  return {files,meta,rows,calls,call};
}
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));
test('ordinary messages, commands and unrelated links stay on their own path',()=>{
  for(const x of ['@work '+line,'/drive '+line,'你知道这个地址吗 '+prefix+id,'只对账 '+prefix+id,'请读取 CSV '+prefix+id])assert(!O.handles(x));
  for(const x of ['只在本地','禁止归档','勿传','禁止召集','另一个 https://example.org','单独 @lead','不要读取','先别执行'])assert.throws(()=>O.scope(x+' '+line));
  assert.throws(()=>O.scope(line+'?x=1'));assert.equal(O.scope(line).id,id);
});
test('private one/two level input manifest binds metadata only',async()=>{
  const x=fixture();
  const first=await manifest(x.call,id,base);
  assert.equal(first.inputs['data.csv'].sha,hash(x.files['data.csv']));
  assert.equal(x.calls.length,4);
  x.meta[id].parent_ids=[base];assert.equal((await manifest(x.call,id,base)).parent,base);
  for(const change of [
    x=>x.meta[id].shared=true,x=>x.meta[parent].shared=true,x=>x.meta[parent].parent_ids=['other00000000000'],
    x=>x.meta[raw].shared=undefined,x=>x.meta[raw].trashed=true,x=>x.meta[raw].mime_type=folder,
    x=>x.meta[raw].title='../data.csv',x=>x.meta[raw].size=800001,x=>delete x.meta[raw].sha256_checksum,
    x=>x.rows.push(x.meta[raw]),x=>x.rows.length=0,x=>x.meta[raw].parent_ids=[parent],
    x=>x.meta[id].id=parent,x=>x.meta[id].url='https://example.org',x=>x.meta[raw].title='a.txt'
  ]){
    const y=fixture();change(y);
    await assert.rejects(manifest(y.call,id,base));
  }
});
test('moving the input directory after confirmation prevents reads and directory creation',async()=>{
  const x=fixture(),g={...await manifest(x.call,id,base),base};
  x.meta[parent].parent_ids=['unapproved000000000'];
  const host=api(x.call,g,{effects:{}},()=>{},()=>{});
  await assert.rejects(host.input());await assert.rejects(host.dirs());
  assert.ok(!x.calls.some(n=>['fetch','create_folder','upload_file'].includes(n)));
});
let count=0;
function install(t){
  const x=fixture(),s={parent:base,enabled:true,client:'not-persisted',pin:'opaque-setting'};
  const groups=['abc','def','xyz','default'].map(id=>({id}));
  const board={groups,generation:1,jobs:[],blockedTargets:[]};
  const routes=F.pins().map(p=>({id:p.route,target:p.target,model:p.model,effort:p.effort,location:'local',tools:['text']}));
  const c={board:()=>board,memberRoute:name=>routes.find(r=>r.id===name),positions:()=>[desk],preferences:()=>({})};
  const config={project:'test-'+(++count),routes,budget:8,triage:true};
  const runtime={config,c},index='desk:file-orders:'+hash(config.project),orders=()=>O.attach(runtime,()=>{});
  const pins=()=>F.pins().map(p=>({...p,stamp:routeKey(c.memberRoute(p.name))}));
  tx(()=>{});
  t.mock.method(D,'settings',()=>s);
  t.mock.method(D,'connect',async(_,dir,fn,mode)=>{
    assert.equal(dir,root);assert.equal(mode,'file-list');
    return fn(x.call);
  });
  t.mock.method(M,'inventory',pins);
  const sent=[],writes=[];
  t.mock.method(M,'bridge',(_r,g)=>({pins,quota:F.quota,root,async invoke(p,body,j){
    assert(!body.includes(id));sent.push(j.id);
    return {state:'returned',output:F.answer(j),tokens:{input:1,output:1}};
  },drive:{input:async()=>{assert.equal(g.drive.client,s.client);return x.files},dirs:async()=>({}),put:async(d,kind,name,body)=>{
    writes.push(name);
    return {name,kind,sha:hash(body),bytes:Buffer.byteLength(body),id:name,url:'https://drive.google.com/file/d/fixture/view',verified:true};
  },verify:async()=>{}}}));
  const read=room=>tx(get=>get(index+':'+hash(room)),true);
  const send=(job,room,yes=()=>true,options={})=>UI.execute(runtime,room,line,yes,()=>true,{...options,fileJobs:job});
  return {...x,s,config,board,routes,orders,sent,writes,send,read,index,runtime};
}
const settle=async a=>{
  const end=Date.now()+5000;
  while(a.pending()&&Date.now()<end)await new Promise(r=>setTimeout(r,10));
  assert(!a.pending());
};
test('full/smart access cannot bypass one-shot approval, cancellation makes zero calls',async t=>{
  const x=install(t),a=x.orders();
  for(const access of ['full','smart','ask']){
    let asked=0;
    await assert.rejects(x.send(a,'abc',msg=>{asked++;assert.match(msg,/8 次/);assert.match(msg,/model-work/);return false},{access}),/未授权/);
    assert.equal(asked,1);
  }
  await assert.rejects(x.send(a,'default'));await assert.rejects(x.send(a,'abc',()=>true,{material:{}}));
  await assert.rejects(x.send(a,'abc',()=>{x.board.generation++;return true}));
  await assert.rejects(x.send(a,'abc',()=>{x.routes[1].effort='changed';return true}));
  assert.deepEqual(x.calls,[]);assert.equal(x.read('abc'),null);
});
test('ordinary desktop intake keeps distinct chats, idempotent records and unchanged project title',async t=>{
  const x=install(t),a=x.orders();
  for(const room of ['abc','def']){
    assert.equal(await x.send(a,room),'已登记文件任务');
    await settle(a);
    const r=x.read(room);assert.equal(r.phase,'delivered',r.reason);
    assert.match(a.card(room).body,/已交付/);
    const v={group:room,projectName:'项目',jobs:[]};a.project(v,room,[]);
    assert.equal(v.projectName,'项目');assert.equal(v.jobs.length,1);
    const consent=tx(get=>get(x.index+':'+hash(room)+':consent'),true);
    assert.equal(consent.room,room);assert(!JSON.stringify(consent).includes('not-persisted'));
    assert(!JSON.stringify(consent).includes('opaque-setting'));
    await assert.rejects(x.send(a,room));
  }
  assert.equal(x.sent.length,8);assert.equal(x.writes.length,10);
  assert.notEqual(x.read('abc').task,x.read('def').task);a.close();
  x.s.enabled=false;
  const again=x.orders();again.tick();
  assert(!again.pending());assert(!again.visible('xyz'));assert(!again.detail('def',a.card('abc').key));
  for(const room of ['abc','def'])assert.match(again.card(room).body,/已交付/);
  assert.equal(x.sent.length,8);
});
test('no member or Drive output receives restricted source material',async t=>{
  const x=install(t),a=x.orders();
  x.files['data.csv']='name,token\nx,7';x.meta[raw].sha256_checksum=hash(x.files['data.csv']);
  await x.send(a,'abc');await settle(a);
  assert.equal(x.read('abc').phase,'decision');assert.deepEqual(x.sent,[]);assert.deepEqual(x.writes,[]);
});
test('restart with changed destination preserves task and cannot resume spending',async t=>{
  const x=install(t),a=x.orders();
  await x.send(a,'abc');await settle(a);
  const r=x.read('abc');assert.equal(r.phase,'delivered');a.close();
  tx((_,put)=>put(x.index+':'+hash('abc'),{...r,phase:'running',verified:false}));
  x.s.parent='changed0000000000';
  const next=x.orders();next.tick();await settle(next);
  assert.equal(x.read('abc').phase,'decision');assert.equal(x.sent.length,4);assert.equal(x.writes.length,5);
});

test('desktop progress in a file room is local and does not change the grant, queue, or saved state',async t=>{
  const x=install(t),a=x.orders();
  await x.send(a,'abc');await settle(a);
  const before=x.read('abc'),calls=x.calls.length;
  const canary=()=>{throw Error('no new confirmation')};
  for(const line of ['进度？','任务完成了吗？','汇报工程总进度','百分比','现在总进度是？','目前总进度是多少？','进度是多少？','现在进度多少','当前项目总进度是多少?','目前任务总进度','请问现在总进度是？']){
    const msg=await UI.execute(x.runtime,'abc',line,canary,()=>true,{fileJobs:a});
    assert.match(msg,/任务完成，已交付/);assert.doesNotMatch(msg,/function|https:|\\uFEFF/);
    if(line==='百分比')assert.match(msg,/100%/);
    else assert.doesNotMatch(msg,/%/);
  }
  assert.equal(x.sent.length,4);assert.equal(x.writes.length,5);
  assert.deepEqual(x.read('abc'),before);assert.equal(x.calls.length,calls);
  a.close();
});

test('desktop progress with an appended percent format is local and changes nothing',async t=>{
  const x=install(t),a=x.orders();
  await x.send(a,'abc');await settle(a);
  const before=x.read('abc'),calls=x.calls.length,sent=x.sent.length,writes=x.writes.length;
  const canary=()=>{throw Error('no new confirmation')};
  for(const line of [
    '请报告工程总进度，百分比格式。',
    '说下进度, 百分比',
    '总进度（百分比）',
    '进度(百分比)？',
    '报告项目进度， 百分比格式?',
    '告诉我本次任务总进度,百分比。',
    '汇报当前工程进度（百分比）',
    '请说下本单总进度，百分比格式？','给我进度百分比','请问现在总进度百分比是多少？'
  ]){
    const msg=await UI.execute(x.runtime,'abc',line,canary,()=>true,{fileJobs:a});
    assert.match(msg,/任务完成，已交付/);assert.match(msg,/100%/);
    assert.doesNotMatch(msg,/function|https:|\\uFEFF/);
    assert.doesNotMatch(msg,/继续|是否|需要|更多|[？?]/);
  }
  assert.equal(x.sent.length,sent);assert.equal(x.writes.length,writes);
  assert.deepEqual(x.read('abc'),before);assert.equal(x.calls.length,calls);
  a.close();
});
