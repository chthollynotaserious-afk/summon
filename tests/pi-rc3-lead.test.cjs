'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-rc3-lead-'));
const {runtime}=require('../src/pi/runtime.cjs'),{ask,command,show}=require('../src/pi/commands.cjs');
const {sample}=require('./fixtures/pi-lead-samples.cjs'),wish=require('../src/wish.cjs');
const {hash}=require('../src/store.cjs');
const target='codex',routes=[{id:'primary',target,effort:'low',model:'m',location:'cloud',
  tools:['text'],authorized:true,online:true,billing:'subscription'}];
const host=project=>runtime({project,routes});
const approve=async()=>true;
function close(r,q,output){
  const c=r.c,j=c.reserve(q);assert.ok(c.claim(j.id));assert.ok(c.permit(j.id));
  return c.receive(j.id,{state:'returned',output});
}
const input={chat:'仅讨论可行性',work:'按英国习惯显示金额',mixed:'如果验证成立就交付配置'};
const turn=(r,lead,scenario,extra={})=>close(r,{target,lead,prompt:input[lead],...extra},sample(scenario).output);
const check=j=>({digest:j.digest,version:j.version,tests:{run:'pass'}});
test('lead modes select the tracked skill, keep original paragraphs, and use one existing turn',async()=>{
  const r=host('lead-load'),seen=[];
  const lead={...r,submit:async q=>{const j=r.c.reserve(q);seen.push(j);r.c.claim(j.id);r.c.receive(j.id,{state:'blocked'});return {id:j.id}}};
  for(const mode of ['chat','work','mixed']){
    const goal=input[mode]+'\n  守住空格。';
    await command(lead,'lead '+mode+' '+goal);
    const j=seen.at(-1);
    assert.equal(j.lead.mode,mode);assert.equal(j.lead.goal,hash(goal));
    assert.ok(j.prompt.endsWith(goal));assert.equal(j.lead.protocol,hash(wish.lead(mode)));
    assert.equal(j.target,'codex');
  }
  assert.equal(seen.length,3);
  await ask(lead,'@codex first\nsecond');assert.equal(seen.at(-1).prompt,'first\nsecond');
  await command(lead,'ask 2 + 3');assert.equal(seen.at(-1).prompt,'2 + 3');
  await ask(lead,'用量');assert.equal(seen.length,5);
  await command(lead,'lead work @codex Make a sample');assert.equal(seen.at(-1).target,'codex');
  await assert.rejects(command(lead,'lead mixed @kimi Do it'));
  await assert.rejects(command(lead,'lead work @unapproved raw'));
  assert.equal(seen.length,6);
});
test('discussion, refuted premises, insufficient evidence, missing source and plan-only attempts cannot become product approvals',()=>{
  const r=host('lead-stop'),answer=sample('currency').fields;
  const wrong=[['chat',answer],['mixed',{...answer,decision:'refuted'}],['mixed',{...answer,decision:'uncertain'}],
    ['work',{...answer,s:'PARTIAL'}],['work',{...answer,sources:[]}],['work',{...answer,choice:'build'}],
    ['work',{...answer,artifact:' '}],['work',{...answer,rollback:''}],['work',sample('plan').fields]];
  for(const [lead,data] of wrong){
    const j=close(r,{target,lead,prompt:input[lead]},JSON.stringify(data));
    assert.throws(()=>r.c.stage(j.id,check(j)));assert.throws(()=>r.c.review(j.id,check(j)));
    assert.ok(!j.staged);assert.match(show(j),/未验收|仅讨论|停止实施|待核/);
  }
  const raw=close(r,{prompt:'chat',phase:'discuss'},'unverified');
  assert.throws(()=>r.c.stage(raw.id,check(raw)));
  assert.throws(()=>r.c.review(raw.id,check(raw)));
});
test('paused work, bare pass, staged drift, no actual execution and same-task protocol downgrade fail closed',()=>{
  const r=host('lead-fence'),j=turn(r,'work','currency',{task:'pinned'});
  assert.throws(()=>r.c.review(j.id,check(j)));
  r.c.pause(true);assert.throws(()=>r.c.stage(j.id,check(j)));r.c.pause(false);
  const stage=r.c.stage(j.id,check(j));
  assert.equal(fs.readFileSync(stage.file,'utf8'),sample('currency').fields.artifact);
  assert.equal(stage.sha256,hash(sample('currency').fields.artifact));
  assert.throws(()=>r.c.review(j.id,check(j)));
  assert.throws(()=>r.c.review(j.id,{...check(j),proof:hash('fake')}));
  assert.throws(()=>r.c.reserve({task:j.task,step:'raw',prompt:'skip gates'}));
  fs.appendFileSync(stage.file,'drift');assert.throws(()=>r.c.review(j.id,check(j)));
  r.c.revise(j.task,1);
  assert.throws(()=>r.c.reserve({task:j.task,prompt:'changed',lead:'work',target}));
  assert.throws(()=>r.c.reserve({task:j.task,prompt:input.work,lead:'chat',target}));
  assert.throws(()=>r.c.review(j.id,check(j)));
  const fixed=turn(r,'work','currency',{task:j.task,phase:'rework'});
  assert.equal(fixed.version,2);assert.equal(fixed.task,j.task);
  assert.ok(show(fixed).includes('配置'));assert.ok(!show(fixed).includes('"artifact":'));
});
test('old direct job behavior and named routes remain separate from guided work',async()=>{
  const r=host('normal');
  const j=close(r,{target,prompt:'plain'},'answer');
  assert.equal(j.lead,undefined);assert.equal(r.c.review(j.id,check(j)).accepted,true);
  const s=host('lead-again'),other=turn(s,'mixed','feature-off');
  assert.match(await command(s,'show '+other.id,approve),/保留正确计数目标/);
  assert.throws(()=>s.c.stage(other.id,check(other)));
});
test('receipt metadata cannot consume a response on a separate line',()=>{
  const body=sample('currency').output;
  const split='@work\n'+body;
  assert.equal(wish.receipt(split).output,split);
  assert.equal(wish.receipt('@work \t{"effort":"low"}\r\n'+body).output,body);
  assert.equal(wish.receipt('@work {"model":"test"}\n'+body).reported.model,'test');
  assert.ok(wish.finding({lead:{mode:'work'},output:'@work {"model":"test"}\n'+body}).deliver);
});
test('live notification and saved response both keep development gaps, status and the exact handover',async()=>{
  const r=host('lead-detail');
  for(const [scenario,extra] of [
    ['path-v1',{gap:'only this alias is missing'}],
    ['runs-gap',{gap:'a set merges separated runs'}],
    ['currency',{s:'BLOCKED',handover:'an independent review is still required'}],
    ['currency',{s:'PARTIAL',handover:'only the Windows check remains'}],
    ['currency',{s:'FAIL',handover:'the old loader lost the final line'}]
  ]){
    const data={...sample(scenario).fields,...extra};
    const j=close(r,{target,lead:'work',prompt:input.work},JSON.stringify(data));
    for(const out of [wish.render(j),await command(host('lead-detail'),'show '+j.id,approve)]){
      assert.ok(out.includes(extra.gap||extra.handover),scenario);
      if(data.s!=='OK'){
        assert.ok(out.includes(data.s));assert.ok(!out.includes(data.artifact));
        assert.ok(!out.includes('已验收'));
      }
    }
    if(data.s!=='OK')assert.throws(()=>r.c.stage(j.id,j));
  }
});
test('a revised request may attach new scoped evidence without rewriting the goal or saving private input',async()=>{
  const r=host('lead-supplement'),{c}=r;
  const req={lead:'mixed',prompt:input.mixed,target,task:'same'};
  const evidence='approved measurement v2.2, offline feature disabled',part={...req,phase:'rework',evidence};
  assert.throws(()=>c.reserve(part));
  const earlier=turn(r,'mixed','feature-on',{task:'same'});
  assert.throws(()=>c.reserve(part));
  c.revise('same',1);
  for(const patch of [{lead:'work'},{prompt:'replace the original goal'},{phase:'execute'},{target:'claude'},
    {evidence:123},{evidence:'  '},{evidence:'x'.repeat(3000)}])
    assert.throws(()=>c.reserve({...part,...patch}));
  const sent=[];
  const api={...r,submit:async q=>{
    const j=c.reserve({...q,viaPi:true});assert.ok(c.claim(j.id));sent.push(j);
    return c.receive(j.id,{state:'blocked',reason:'not_sent'});
  }};
  await assert.rejects(command(api,'submit '+JSON.stringify({...part,evidence:'password = example'}),approve));
  await command(api,'submit '+JSON.stringify(part),approve);
  const second=sent[0];
  assert.equal(second.task,earlier.task);assert.equal(second.version,2);
  assert.equal(second.lead.goal,earlier.lead.goal);assert.notEqual(second.material,earlier.material);
  assert.ok(second.prompt.endsWith(input.mixed));assert.ok(second.prompt.includes(evidence));
  assert.ok(!JSON.stringify(c.job(second.id)).includes(evidence));
  assert.equal(c.job(second.id).lead.evidence,hash(evidence));
  assert.throws(()=>c.reserve({...part,retry:true,evidence:'changed again'}));
  const again=c.reserve({...part,retry:true});assert.ok(c.claim(again.id)&&c.permit(again.id));
  const stopped=c.receive(again.id,{state:'returned',output:sample('feature-off').output});
  assert.throws(()=>c.stage(stopped.id,stopped));assert.equal(c.job(earlier.id).state,'stale');
});
test('a skill upgrade requires explicit same-goal revision, never an undelivered retry or a new scope',t=>{
  const r=host('lead-updated-skill'),{c}=r;
  const req={lead:'work',prompt:input.work,target,task:'same'};
  const first=c.reserve(req);assert.ok(c.claim(first.id));c.receive(first.id,{state:'blocked'});
  const old=wish.lead;
  t.mock.method(wish,'lead',mode=>old(mode)+'\nApproved new policy.');
  assert.throws(()=>c.reserve({...req,retry:true}));
  c.revise('same',1);
  assert.throws(()=>c.reserve(req));
  assert.throws(()=>c.reserve({...req,lead:'mixed',phase:'rework'}));
  const ready=c.reserve({...req,phase:'rework'});
  assert.equal(ready.lead.goal,first.lead.goal);assert.notEqual(ready.lead.protocol,first.lead.protocol);
  assert.ok(ready.prompt.includes('Approved new policy.'));
  assert.equal(ready.version,2);
  assert.ok(c.claim(ready.id));c.receive(ready.id,{state:'blocked'});
});

test('advice alone is not an order for a file when marked discussion',async()=>{
  const r=host('advice-scope'),seen=[],api={...r,submit:async q=>{
    const j=close(r,{...q,viaPi:true},sample('currency').output);seen.push(j);return j;
  }};
  for(const text of ['给我两条修复建议即可，不要生成配置文件。','给两条修复建议就行。','只列出可行的实现方法，别生成脚本。',
    '评估一下怎么修复，不需要生成补丁。','给我一份修复思路就好，不要生成文件。']){
    {
      await ask(api,text,approve,'chat');const j=seen.at(-1);
      assert.equal(j.lead?.mode,'chat',text);assert.ok(j.discussion);
      assert.throws(()=>r.c.stage(j.id,j));assert.throws(()=>r.c.review(j.id,check(j)));
    }
  }
});
test('a prohibition on building a new tool allows direct configuration but cannot admit an explicit build',async()=>{
  const r=host('no-extra-build'),base=sample('currency').fields;
  const responses=['configure','build'];
  for(const text of ['交付离线 TSV 配置，输出里保留“，。”；用配置就能做，不要开发新工具。',
    '请交付一份 TSV 配置，不要开发任何新模块。','不要再编写一个新工具，交付离线配置。',
    '交付一份本地配置，不允许从头开发。','不新增模块，给我一份能用的配置。','请交付配置，禁止从零开发。',
    '不允许创建任何新模块，交付离线配置。','给我一份 TSV 配置，不允许自行开发。',
    '交付一份本地配置，别写新脚本。','不要另写工具，给我一份可用的配置。','请用内置开关交付配置，禁止自研。',
    '本机离线筛选已结清的订单，直接给现有筛选器的配置，不另造工具。','别再造一个新工具，请交付一份配置。',
    '给我一份现成配置，禁止从头造程序。','只给配置，不要另起一个模块。','请交付现成配置，不重复造轮子。']){
    for(const choice of responses){
      let j;
      j=close(r,{target,prompt:text,lead:'work',viaPi:true,limits:{noBuild:true}},JSON.stringify({...base,choice,gap:'missing'}));
      assert.equal(j.lead?.mode,'work',text);
      const after=host('no-extra-build').c.job(j.id);
      if(choice==='build'){
        assert.throws(()=>r.c.stage(j.id,j));assert.match(show(after),/选路.*限制/);assert.ok(!wish.finding(after).deliver);
      }else assert.equal(r.c.stage(j.id,j).sha256,hash(base.artifact));
    }
  }
  const own=close(r,{target,lead:'work',prompt:'缺口已确认，交付最小工具。'},JSON.stringify({...base,choice:'build',gap:'supported'}));
});

function correction(project,budget=8){
  const r=runtime({project,routes,budget}),sent=[];
  return {...r,sent,submit:async(q,revision)=>{
    const j=r.c.reserve({...q,viaPi:true},revision);sent.push(j);
    assert.ok(r.c.claim(j.id)&&r.c.permit(j.id));
    r.c.receive(j.id,{state:'returned',output:sample('currency').output});
    return {id:j.id,number:j.number,task:j.task};
  }};
}
test('short revision after restart keeps a single goal, route, budget and scoped evidence without JSON',async()=>{
  for(const mode of ['work','mixed']){
    const project='short-'+mode,prior=correction(project),text=input[mode]+' -- 保留原文';
    await ask(prior,text,approve,mode);const first=prior.sent[0];
    const r=correction(project);const line='revise #'+first.number+' '+text;
    const note='本机已验证第二版接口';
    const answer=JSON.parse(await command(r,line+' -- '+note,async msg=>{
      assert.ok(msg.includes(text)&&msg.includes(note)&&msg.includes(target)&&msg.includes('1'));return true;
    }));
    assert.equal(answer.task,first.task);
    const second=r.sent[0];
    assert.equal(second.route,first.route);assert.equal(second.lead.mode,mode);
    assert.equal(second.phase,'rework');assert.equal(second.version,2);assert.equal(second.lead.goal,first.lead.goal);
    assert.ok(second.prompt.includes(note)&&second.prompt.endsWith(text));
    assert.equal(r.c.job(first.id).state,'stale');assert.equal(second.lead.evidence,hash(note));
    assert.ok(!JSON.stringify(r.c.job(second.id)).includes(note));
    await assert.rejects(command(r,line,approve));
    await command(r,'revise #'+second.number+' '+text,approve);
    assert.equal(r.sent[1].version,3);assert.equal(r.sent[1].lead.evidence,undefined);
    assert.equal(r.sent.length,2);
  }
});
test('short revision cannot spend a turn or invalidate the prior product on invalid request, pause, cancellation or an unaffordable correction',async()=>{
  const r=correction('guard-revise'),{c}=r;
  const first=turn(r,'work','currency'),direct=close(r,{target,prompt:'abc'},'xyz'),chat=turn(r,'chat','currency');
  const line='revise #'+first.number+' '+input.work;
  let asked=0;
  const ok=async()=>{asked++;return true};
  for(const q of [line+' altered',line+' -- ',line+' -- '+'a'.repeat(2049),'revise #'+chat.number+' '+input.chat,
    'revise #'+direct.number+' abc',line+' -- v2\u202e']){
    await assert.rejects(command(r,q,ok));
  }
  assert.equal(asked,0);
  await assert.rejects(command(r,line,async()=>false));assert.equal(c.job(first.id).state,'returned');
  await assert.rejects(command(r,line,async()=>{c.pause(true,first.id);return true}));
  c.pause(false,first.id);assert.equal(c.job(first.id).state,'returned');assert.equal(r.sent.length,0);
  const limited=correction('guard-budget',1),prior=turn(limited,'work','currency');
  await assert.rejects(command(limited,'revise #'+prior.number+' '+input.work,approve));
  assert.equal(limited.c.job(prior.id).state,'returned');assert.equal(limited.sent.length,0);
  await command(r,line,approve);assert.equal(r.sent[0].version,2);
});
test('short revision rejects a changed route and two simultaneous confirmations reserve once',async()=>{
  const r=correction('guard-race'),j=turn(r,'work','currency');
  const line='revise #'+j.number+' '+input.work+' -- 原检查未通过';
  const changed=runtime({project:'guard-race',routes:[{...routes[0],model:'other'}]});
  await assert.rejects(command({...changed,submit:async()=>assert.fail('unchanged route required')},line,approve),/route|revis/);
  assert.equal(r.c.job(j.id).state,'returned');
  const both=await Promise.allSettled([command(r,line,approve),command(r,line,approve)]);
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(r.sent.length,1);assert.equal(r.sent[0].version,2);
});

test('short revision stops if a different window changes facts during confirmation, then keeps shared memory private',async()=>{
  const project='guard-memory',r=correction(project),original=turn(r,'work','currency');
  const line='revise #'+original.number+' '+input.work+' -- note1';
  await assert.rejects(command(r,line,async()=>{
    require('../src/pi/memory.cjs').run(project,{action:'add',kind:'fact',topic:'format',source:'pi',
      visibility:[target],text:'sample-format-v3',evidence:['verified']},{confirmed:true});
    return true;
  }),/revision changed/);
  assert.equal(r.sent.length,0);assert.equal(r.c.job(original.id).state,'stale');
  await command(r,line,approve);
  assert.equal(r.sent[0].version,2);assert.ok(!r.sent[0].prompt.includes('sample-format-v3'));
  assert.ok(r.sent[0].prompt.includes('note1'));
  assert.equal(r.sent[0].task,original.task);
});

test('a separator inside an observation is data and cannot change the request digest',async()=>{
  const r=correction('guard-split');
  for(const text of ['请交付只打印 85 的本机示例。','交付一条 -- 本地 -- 配置。']){
    const j=close(r,{target,lead:'work',prompt:text},sample('currency').output);
    const note='本机记录 预期 85 -- 实际 84 -- 保留 --expected';
    const line='revise #'+j.number+' ';
    await assert.rejects(command(r,line+text+'错误 -- '+note,approve));
    await command(r,line+text+' -- '+note,async msg=>msg.includes('原话 '+text+'\n本次新证据 '+note));
    const next=r.sent.at(-1);
    assert.equal(next.lead.goal,hash(text));assert.equal(next.lead.evidence,hash(note));
    assert.equal(next.task,j.task);assert.equal(next.version,2);
  }
  assert.equal(r.sent.length,2);
});

test('an exclusive existing mechanism survives restart and rejects adaptation and custom work before staging',async()=>{
  const r=host('only-existing'),base=sample('currency').fields;
  for(const [text,limit] of [
    ['交付日期配置，只能用已有开关。','existing'],['只允许使用现成配置，给出日期配置。','existing'],
    ['请交付一个日期配置，只准用内置功能。','existing'],['交付一份日期配置，禁止自研。','build'],
    ['交付一份日期配置，优先用已有开关。','none'],['交付一份日期配置，注释写“只能用已有开关”。','none']]){
    for(const choice of ['build','adapt','use','configure']){
      let j;
      j=close(r,{target,prompt:text,lead:'work',viaPi:true,limits:limit==='existing'?{existingOnly:true}:limit==='build'?{noBuild:true}:undefined},JSON.stringify({...base,choice,gap:'missing'}));
      assert.equal(j.lead?.mode,'work',text);
      const cold=host('only-existing').c,after=cold.job(j.id),denied=choice==='build'&&limit!=='none'||choice==='adapt'&&limit==='existing';
      assert.equal(wish.finding(after).deliver,!denied,text+' '+choice);
      if(denied){
        assert.throws(()=>cold.stage(j.id,j));assert.match(show(after),/选路.*限制/);
        assert.throws(()=>cold.review(j.id,check(after)));assert.ok(!cold.job(j.id).staged);
      }else assert.equal(cold.stage(j.id,j).sha256,hash(base.artifact));
    }
  }
});
test('the product contract describes the shape the real stager accepts without burdening plain text',async()=>{
  const r=host('protocol-strings');
  const config=sample('currency').fields;
  assert.equal(typeof config.artifact,'string');
  for(const mode of ['work','mixed']){
    const reply=JSON.stringify({...config,artifact:JSON.parse(config.artifact)});
    const q={prompt:input[mode],target,viaPi:true,lead:mode};
    const bad=close(r,q,reply);
    assert.equal(wish.finding(bad).deliver,false);
    assert.throws(()=>r.c.stage(bad.id,bad));
    const next=r.c.reserve(q);
    assert.match(next.prompt,/artifact[^。]{0,24}字符串/);
    assert.match(next.prompt,/JSON[^。]{0,24}转义/);
    assert.ok(next.prompt.endsWith(q.prompt)&&Buffer.byteLength(next.prompt)-Buffer.byteLength(q.prompt)<=2100);
    assert.ok(r.c.claim(next.id)&&r.c.permit(next.id));
    const good=r.c.receive(next.id,{state:'returned',output:JSON.stringify(config)});
    assert.equal(r.c.stage(good.id,good).sha256,hash(config.artifact));
    assert.ok(!r.c.job(good.id).accepted);
  }
  const raw=r.c.reserve({target,prompt:'2+3',viaPi:true});assert.equal(raw.prompt,'2+3');
  assert.ok(r.c.claim(raw.id));r.c.receive(raw.id,{state:'blocked'});
  assert.doesNotMatch(wish.lead('chat'),/artifact/);
});
test('a short revision keeps the approved constraints across restart, even without echoing them',async()=>{
  const project='fixed-constraints',r=correction(project),prompt=input.work;
  const limits={noBuild:true,reviewers:['agy','claude']};
  const j=await r.submit({target,prompt,lead:'work',limits});
  const next=correction(project);
  await command(next,'revise #'+j.number+' '+prompt,approve);
  const revised=next.c.job(next.sent[0].id);
  assert.ok(revised.lead.noBuild&&revised.independent);
  assert.equal(revised.reviewers,'agy,claude');assert.deepEqual(revised.limits,limits);
  next.c.revise(revised.task,revised.version);
  for(const parent of [undefined,'fake'])assert.throws(()=>next.c.reserve({target,prompt,lead:'work',
    phase:'rework',task:revised.task,parent}),/constraints changed/);
});
