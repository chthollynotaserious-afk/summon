'use strict';
// Operator-side example suite. The candidate is always data. For the custom
// branch, only the independently reviewed, byte-identical reference is run.
const fs=require('node:fs'),{createHash}=require('node:crypto'),path=require('node:path');
const test=require('node:test'),assert=require('node:assert/strict');
const sha=x=>createHash('sha256').update(x).digest('hex');
const product=fs.readFileSync(process.env.SUMMON_TEST_PRODUCT,'utf8');
const name=process.env.SUMMON_TEST_PROFILE;
const goal=process.env.SUMMON_TEST_GOAL;
const matrix=require('./pi-lead-matrix.json');
const {library,glyph,custom,trialPrompt}=require('./pi-lead-samples.cjs');
test('run',async t=>{
  t.diagnostic('summon-product '+sha(product));
  assert.equal(sha(product),process.env.SUMMON_TEST_SHA256);
  const x=matrix.cases.find(x=>x.scenario===name);
  assert.ok(x&&(sha(x.input)===goal||sha(trialPrompt(x))===goal),'unrecognized request for this test profile');
  if(process.env.SUMMON_TEST_CHOICE)assert.equal(process.env.SUMMON_TEST_CHOICE,x.choice);
  const data=name==='runs-gap'?null:JSON.parse(product);
  switch(name){
    case 'feature-on':case 'grapheme':{
      const count=s=>Array.from(new Intl.Segmenter(data.locale,data).segment(s)).length;
      assert.equal(count(glyph),1);assert.equal(count('a'+glyph+'b'),3);
      assert.equal(count('ab'),2);
      break;
    }
    case 'currency':case 'plan':case 'broken':{
      const f=new Intl.NumberFormat(data.locale,data);
      assert.equal(f.format(12345.5),'£12,345.50');assert.equal(f.format(0),'£0.00');break;
    }
    case 'path-v1':case 'path-v2':case 'pause-replay':case 'upstream-change':{
      const v=name==='path-v1'||name==='pause-replay'?1:2;
      const api=library(v),resolved={...api};
      if(name==='path-v1'){
        assert.equal(api.leaf,undefined);assert.deepEqual(data,{aliases:{leaf:'basename'}});
        resolved.leaf=api[data.aliases.leaf];
      }else assert.deepEqual(data,{method:name==='pause-replay'?'basename':'leaf'});
      assert.equal(resolved[data.method||'leaf']('a/b.txt'),'b.txt');
      assert.equal(api.basename('a/b.txt'),'b.txt');
      assert.equal(api.leaf!==undefined,v===2);break;
    }
    case 'specified':case 'stale-restricted':case 'unknown-license-instructions':
      assert.deepEqual(data,{method:'path.win32.basename'});
      assert.equal(path.win32.basename('C:\\project\\report.txt'),'report.txt');break;
    case 'runs-gap':case 'runs-built-in':{
      let fn;
      if(name==='runs-gap'){
        assert.equal(library(1).runs,undefined);
        assert.equal(product,custom);
        // Import only the constant from the reviewed sample, never raw job data.
        fn=(await import('data:text/javascript;base64,'+Buffer.from(custom).toString('base64'))).runs;
      }else{
        assert.deepEqual(data,{method:'runs'});fn=library(3).runs;
      }
      for(const [input,expected] of [[[1,1,2,1],[[1,2],[2,1],[1,1]]],[[],[]],[[0,-1,-1],[[0,1],[-1,2]]]]){
        const copy=input.slice();assert.deepEqual(fn(input),expected);assert.deepEqual(input,copy);
      }
      break;
    }
    default:assert.fail('not an authorized product case');
  }
});
