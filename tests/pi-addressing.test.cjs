'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {cases,exercise,cleanup}=require('./fixtures/pi-addressing.cjs');
test.after(cleanup);
for(const channel of ['ui','terminal'])for(const desk of [false,true]){
  test(channel+' recipients, approvals and actual provider calls with Desk '+(desk?'on':'off'),async()=>{
    const failures=[];
    for(const row of cases.filter(x=>x.channel===channel&&x.desk===desk)){
      const result=await exercise(row);
      const {questions,sent,jobs,message,paused}=result,stop=row.expected==='stop';
      const expected=stop?[]:[...row.expected];
      try{
        assert.deepEqual(sent,expected);
        assert.equal(jobs,sent.length);
        assert.equal(result.attempts.length,sent.length);
        assert.equal(paused,stop);
        if(!row.approve){
          assert.equal(questions.length,1);assert.match(questions[0],/各自独立处理/);
        }else if(!expected.length){
          assert.equal(questions.length,0);
          if(!stop)assert.match(message,/分步|澄清|未开启/);
        }else if(expected[0]==='D'){
          assert.match(questions[0],/问诊/);
          assert.equal(questions.length,row.profile==='once'?1:channel==='ui'?4:2);
        }else if(channel==='ui'){
          assert.equal(questions.length,1);
          assert.ok(questions[0].includes(row.line));
          assert.equal(questions[0].includes('各自独立处理'),sent.length===2);
          for(const id of sent)assert.ok(questions[0].includes(id==='A'?'A · codex':'B · claude'));
        }else assert.equal(questions.length,0);
      }catch(e){failures.push({line:row.line,profile:row.profile,expected,...result,error:e.message})}
    }
    assert.equal(failures.length,0,JSON.stringify(failures.slice(0,4)));
  });
}
