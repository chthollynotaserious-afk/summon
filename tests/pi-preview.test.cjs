'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {paginate,approve}=require('../src/pi/preview.cjs');
const segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'});
const width=s=>Array.from(segmenter.segment(s),x=>x.segment.codePointAt(0)>255?2:1).reduce((n,v)=>n+v,0);
const data='首段\n\n'+('文档A e\u0301👨‍👩‍👧‍👧文字'.repeat(101))+'\nEND-999\nvisibility agy';
test('preview wraps by grapheme, preserves all bytes and bounds every page',()=>{
  for(const columns of [30,54,110]){
    const list=paginate(data,columns,28,width);
    assert.equal(list.map(p=>p.raw).join(''),data);assert.ok(list.length>1);
    for(const {display} of list){
      assert.ok(display.split('\n').length<=14);
      for(const line of display.split('\n')){
        assert.ok(width(line)<=columns-6);assert.ok(!/^\p{M}|\u200d$/u.test(line));
      }
    }
  }
});
test('every page is reviewed in order, refusing any page or shrinking the screen cancels',async()=>{
  const screen={columns:54,rows:28},log=[];
  const ok=await approve(data,screen,width,async(title,body)=>{log.push([title,body]);return true});
  assert.ok(ok);assert.ok(log.length>1);assert.ok(log.at(-1)[1].includes('END-999'));
  assert.match(log.at(-1)[0],/确认/);
  let seen=0;
  assert.equal(await approve(data,screen,width,async()=>++seen<2),false);
  assert.equal(seen,2);
  assert.equal(await approve(data,screen,width,async()=>{screen.columns=30;return true}),false);
  assert.equal(await approve('short text',screen,width,async()=>undefined),false);
  assert.equal(await approve('short text',screen,width,async()=>true),true);
});
