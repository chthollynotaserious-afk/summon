'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../src/pi/relay-review.cjs'),{batches}=require('../src/pi/folder-turn.cjs');
const note=摘要=>({单号:37,批次:1,摘要});
const doc=(...rows)=>[{id:1,body:'片段 1\n'+rows.map((s,i)=>'行'+(i+1)+'  '+s).join('\n')}];
test('verification intent, item count and size come from the user, never from the document',()=>{
  const p=R.policy('逐条核对五句发言 600 字内，只提一项建议');
  assert.deepEqual(p,{review:true,extracts:true,limit:600,count:5});
  assert.equal(R.policy('逐条核实两项报销，最多 200 字').count,2);
  assert.equal(R.policy('讨论 2025 年度，读出 500 字节').limit,3500);
  assert.equal(R.policy('请概括作者的观点').extracts,false);
  assert.equal(R.policy('核查这两项，只给摘要').extracts,false);
  assert.equal(R.policy('核验，不要摘抄原文').extracts,false);
  assert.equal(R.policy('逐条核对，不超过 180 字').limit,180);
  assert.match(R.deskTask(p),/上限 600 字/);
  assert.match(R.deskTask(p),/独立判断/);
});
test('duplicate lines, altered figures and a short ambiguous extract cannot become sourced facts',()=>{
  const x=R.extract(note('主张｜原计划周一执行\n依据｜上月结清 64 笔\n依据｜一\n依据｜状态一致\n缺口｜缺少后半页'),
    doc('原计划周一执行','上月结清 46 笔','状态一致','状态一致','OMITTED'));
  assert.equal(x.exact,1);assert.equal(x.partial,0);assert.equal(x.unmatched,3);
  assert.equal(x.data.本机定位[0].出处,'F1·行1');
  assert.equal(x.data.未定位或缺口.length,4);
  assert(!JSON.stringify(x).includes('46 笔'));
  assert(!JSON.stringify(x).includes('OMITTED'));
});
test('table cell ownership and repeated IDs are kept per row, not inferred as separate calls',()=>{
  const entries=['| 甲组 | #72、#93、#72 |','| 复核 | #93 |','批次三上午有两次配送，但下午没有配送。'];
  const x=R.extract(note('依据｜'+entries[0]+'\n依据｜'+entries[1]+'\n依据｜上午有两次配送'),doc(...entries));
  assert.deepEqual([x.exact,x.partial,x.unmatched],[2,1,0]);
  const a=x.data.本机定位;
  assert.equal(a[0].行内不同井号数,2);
  assert.equal(a[1].行内不同井号数,undefined);
  assert.equal(a[2].定位,'片段');
  assert(!JSON.stringify(x).includes('下午'));
});
const header=['| 计划 | 票号 | 其他 |','| :--- | ---: | --- |'];
const rows=[...header,'| 甲 | #42、#70 | #17 |','| 乙 | #70, #84 | #18 |','| 丙 | #99，已补录 | #19 |'];
const quoteTable=lines=>note(lines.map(x=>'依据｜'+x).join('\n'));
test('table counts use the source order and only the named ID column, removing duplicates across rows',()=>{
  const extract=R.extract(quoteTable([...rows].reverse()),doc(...rows));
  assert.deepEqual(extract.data.表内编号,[{范围:'F1·行1–行5',各行新增:[2,1,1],逐行累计:[2,3,4],重复提及:1}]);
  const message=R.report(R.policy('核实记录'),[],[extract],'');
  assert.match(message,/本机按表序去重 .*2\+1=3，再加 1 共 4 个编号（重复提及 1 次）/);
  assert.match(R.deskTask(R.policy('核实记录')),/表序不代表时间/);
});
test('no subtotal for unquoted, partial, altered or ambiguous rows, ranges or duplicate ID columns',()=>{
  const table=doc(...rows);
  for(const subset of [rows.slice(0,-1),rows.filter((_,i)=>i!==2),[...rows.slice(0,-1),'丙 | #99，已补录']]){
    const item=R.extract(quoteTable(subset),table);
    assert.equal(item.data.表内编号,undefined);
  }
  for(const line of ['#5–#11','#5，6','#8，另见 #99','无','1、2']){
    const input=[...rows.slice(0,-1),'| 丁 | '+line+' | #155 |'];
    assert.equal(R.extract(quoteTable(input),doc(...input)).data.表内编号,undefined);
  }
  const ambiguous=['| 计划 | 票号 | 编号 |',...rows.slice(1)];
  assert.equal(R.extract(quoteTable(ambiguous),doc(...ambiguous)).data.表内编号,undefined);
  const altered=quoteTable(rows.map(r=>r.replace('#84','#48')));
  assert.equal(R.extract(altered,table).data.表内编号,undefined);
  const duplicate=doc(...rows,rows[2]);
  assert.equal(R.extract(quoteTable(rows),duplicate).data.表内编号,undefined);
});
test('each table has its own distinct count and repeated quotes add no rows',()=>{
  const other=['| 新分组 | 工单号 |','| --- | --- |','| 一 | #42 |','| 二 | #42、#13、#54 |'];
  const both=[...rows,'以上均为计划',...other];
  const result=R.extract(quoteTable([...both,rows[2]]),doc(...both));
  assert.deepEqual(result.data.表内编号.map(x=>x.各行新增),[[2,1,1],[1,2]]);
  assert.match(R.report(R.policy('核查数据'),[],[result],''),/1\+2=3 个编号/);
});
test('a line split across batches is not one full record; another batch cannot supply a missing fact',()=>{
  const docs=[{id:1,body:'行1  '+'第一段开头标记'+'abcdefghijklmnopqrstuvwxyz'.repeat(800)+'\n行2  独立的下一条记录'}];
  const groups=batches(docs,7000);
  assert(groups.length>=3);
  const first=groups[0][0].body.split('  ')[1];
  const half=R.extract(note('依据｜'+first+'\n依据｜独立的下一条记录'),groups[0]);
  assert.deepEqual([half.exact,half.partial,half.unmatched],[0,1,1]);
  assert.equal(R.extract(note('依据｜独立的下一条记录'),groups.at(-1)).exact,1);
});
test('integer checking is restricted to literal sums and products',()=>{
  assert.deepEqual(R.arithmetic('甲 7 + 3 ＋ 4 ＝14，乙 6×7=42，两组 2*2=5。'),{checked:3,wrong:1});
  assert.deepEqual(R.arithmetic('1.2+4=5  1+2=3.5 #6+7=8  3+2*4=11 /run 1;alert(2) 3+5=80%'),{checked:0,wrong:0});
  assert.deepEqual(R.arithmetic('大数 999999999999×999999=999998999999000001'),{checked:1,wrong:0});
});
test('postflight warns on a pasted answer, missing items, overflow and a wrong sum without cutting text',()=>{
  const p=R.policy('复核三条，80 字内');
  const response='1. 这段话是重复的证词。'.repeat(16)+'5+3=7';
  const summary=R.report(p,[note(response)],[],response);
  for(const part of ['高度重合','是否齐全','正文超限','算式不符','无可定位'])assert(summary.includes(part));
  assert.equal(R.report(R.policy('请概述'),[note(response)],[],response),'');
  assert.match(R.report(R.policy('核对两句'),[],[],'1. 甲\n2. 乙'),/条号 2\/2/);
});
