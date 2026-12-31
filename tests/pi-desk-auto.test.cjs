'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {hash}=require('../src/store.cjs'),P=require('../src/pi/desk-policy.cjs'),D=require('../src/pi/desk-drive.cjs');
const big=[{body:'|序号|统计|风险|回归测试|\n'.repeat(75)}];
test('planning depends on combined signals, not length alone or fixed recipients',()=>{
  assert(P.complex('请核验并交付报告',big));
  for(const goal of ['只要摘要，给份报告','请勿派单，交付报告','独自分析','请翻译'])assert(!P.complex(goal,big));
  assert(!P.complex('写报告',[{body:'文字'.repeat(2000)}]));
  assert(!P.complex('核对记录',[{body:'一次记录'}]));
  assert(!P.plan([1,2],5).match(/Claude|Kimi|Codex|AGY|"work"/i));
});
test('local-only requests and non-results are never eligible',()=>{
  for(const v of ['先不要上传报告','只在本地完成审计','不用归档报告','交付报告，不上传','review local only'])assert(!P.workProduct(v));
  const j={position:'triage',output:'test',digest:hash('test'),state:'returned'};
  assert(D.eligible(j,'交付正文'));
  for(const change of [{state:'unknown'},{position:'work'},{digest:'bad'},{stopRequested:true},{privateContext:true}])assert(!D.eligible({...j,...change},'最终报告'));
  for(const x of ['BLOCKED','未完成','password=syntheticpass','C:\\Users\\example\\data'])assert(!D.eligible(j,x));
});
function fixture(t){
  const fs=require('node:fs'),path=require('node:path');
  const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'summon-drive-test-')));
  const name='Summon-20261231-Desk-13-0123456789abcdef',s={parent:'private',title:'研发交换区',template:'privateTempl78901'},body='## 核对报告\n已交付';
  const f=D.local(dir,name+'.md',body);
  t.after(()=>{fs.unlinkSync(f);fs.rmdirSync(dir)});
  const parent={id:s.parent,shared:false,title:s.title},file={id:'abc123',title:name,parent_ids:[s.parent],shared:false,url:'https://drive.google.com/file/d/abc123/view'};
  let claimed=false;
  const tpl={id:s.template,url:'https://docs.google.com/document/d/'+s.template+'/edit',mime_type:'application/vnd.google-apps.document',shared:false};
  const data={parent,file,body:'{{SUMMON_REPORT}}',uploads:0,found:[],written:0};
  const call=async(op,args)=>{
    if(op==='search')return {results:args.special_filter_query_str.includes('mimeType')?[parent]:args.special_filter_query_str.includes('模板')?[tpl]:data.found};
    if(op==='copy_file'){
      assert.equal(args.parent_folder,s.parent);assert.equal(args.url,tpl.url);assert.equal(args.new_title,name);
      data.uploads++;data.found=[file];return {id:file.id};
    }
    if(op==='get_document'){
      const content='Summon 成果归档\n'+(args.document_id===s.template?'{{SUMMON_REPORT}}':data.body)+'\n';
      return {documentId:args.document_id,title:name,revisionId:'rev1',tabs:[{tabId:'one',body:{content:[{paragraph:{elements:[{textRun:{content}}]}}]}}]};
    }
    assert.equal(op,'batch_update_document');assert.equal(args.document_id,file.id);
    assert.equal(args.write_control.requiredRevisionId,'rev1');
    assert.equal(args.requests[1].insertText.text,body);
    data.body=body;data.written++;throw Error('lost response');
  };
  data.run=()=>D.transfer(call,s,f,body,()=>{if(claimed)return false;claimed=true;return true},()=>{});
  return data;
}
test('an uncertain upload is reconciled by exact readback and never duplicated',async t=>{
  const x=fixture(t),saved=await x.run();assert.equal(saved.sha256,hash(x.body));await x.run();assert.equal(x.uploads,1);assert.equal(x.written,1);
});
test('a shared destination, a wrong parent, duplicate names and changed contents fail closed',async t=>{
  const x=fixture(t);x.parent.shared=true;await assert.rejects(x.run);
  x.parent.shared=false;x.found=[x.file,x.file];await assert.rejects(x.run);
  x.found=[x.file];x.file.parent_ids=['other'];await assert.rejects(x.run);
  x.file.parent_ids=['private'];x.body='wrong';await assert.rejects(x.run);
  assert.equal(x.uploads,0);
});
test('an existing unfilled copy never authorizes an edit',async t=>{
  const x=fixture(t);x.found=[x.file];await assert.rejects(x.run);assert.equal(x.written,0);
});
