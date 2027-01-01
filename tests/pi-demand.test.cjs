'use strict';
const {test,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=process.env.SUMMON_ROOM_HOME=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'summon-demand-')));
after(()=>fs.rmSync(root,{recursive:true,force:true}));
const S=require('./fixtures/compute-sample.cjs'),D=require('../src/pi/demand.cjs'),policy=require('../src/pi/desk-policy.cjs');
const M=require('../src/pi/compute/members.cjs'),P=require('../src/pi/compute/plan.cjs'),E=require('../src/pi/compute/engine.cjs');
const {hash}=require('../src/store.cjs'),{create,runJob,usage,checkSummary}=require('../src/pi/compute/workflow.cjs');
const {rule,blocked}=require('../src/pi/gather.cjs');
const {triageDecision}=require('../src/pi/commands.cjs');
const goal='请按材料交付明细 CSV、每日图与中文结论。独立复核实际文件。成果和验收报告分别归档到本单独立目录，不覆盖任何旧文件。';
const inputs={'example.csv':'col\n7','notes.txt':'test.csv，列名 value，附图。'};
const offer=async(pins=S.pins(),quota)=>({remaining:7,candidates:D.snapshot(M.candidates(pins,quota||await S.quota()))
  .map(x=>({...x,identity:x.seat}))});
async function run(line,reply,options={}){
  const g={project:'dev',inputs:Object.fromEntries(Object.entries(inputs).map(([n,v])=>[n,{sha:hash(v)}])),
    access:{members:true,read:true,workspaceWrite:true,driveWrite:true,execute:true,browser:false},budget:8,expires:Date.now()+60000};
  const r=create(g,'room',line),writes=[],calls=[];
  await runJob(g,r,{save(){},pins:S.pins,quota:S.quota,root,
    invoke:async(pin,prompt,job)=>{
      calls.push([job.role,pin.name,prompt]);
      return {state:'returned',output:job.role==='plan'?reply:S.answer(job),number:calls.length};
    },
    drive:{input:async()=>inputs,dirs:async()=>({}),put:async(_,kind,name,v)=>{
      writes.push(name);return {kind,name,sha:hash(v),bytes:Buffer.byteLength(v),id:name,verified:true};
    },verify:async()=>{}},...options});
  return {r,writes,calls};
}
test('plain question can be answered by Desk alone without calling an executor',async()=>{
  assert.equal(triageDecision('{"action":"chat","reply":"42"}').reply,'42');
  const {r,calls,writes}=await run('列名叫什么？','{"action":"answer","reply":"col"}');
  assert.equal(r.phase,'answered',r.reason);assert.equal(calls.length,1);assert.equal(writes.length,0);
});
test('a missing quota signal is an exclusion, independent of the billing model',async()=>{
  const pins=S.pins(),q=await S.quota();
  delete q.review;
  const o=await offer(pins,q);
  assert.match(P.planPrompt(goal,inputs,o),/free=false 不可选/);
  assert.throws(()=>P.parse(S.plan(),o,goal),/不可用 review/);
  const plan=P.parse(S.plan({review:'lead'}),o,goal);
  assert.equal(plan.parts.review.seat,'lead');
  assert.equal(plan.parts.review.method,'recompute');
  assert.equal(plan.parts.work.seat,'work');
});
test('a detailed Work brief survives validation intact, but oversize fields return targeted replan feedback',async()=>{
  const o=await offer(),p=JSON.parse(S.plan());
  for(const length of [250,386,1024]){
    p.parts[0].ask='细'.repeat(length);
    assert.equal(P.parse(JSON.stringify(p),o,goal).parts.work.ask,p.parts[0].ask);
  }
  p.parts[0].ask+='节';
  assert.throws(()=>P.parse(JSON.stringify(p),o,goal),/work 的 ask.*1024/);
  p.parts[0].ask='做';p.parts[1].why='理'.repeat(241);
  assert.throws(()=>P.parse(JSON.stringify(p),o,goal),/review 的 why.*240/);
  p.parts[1]=null;
  assert.throws(()=>P.parse(JSON.stringify(p),o,goal),/seat/);
});
test('usage separates Desk turns, distinct people, retries and genuinely unknown counts',()=>{
  const jobs=[{seat:'triage',state:'returned',tokens:{input:10,output:5}},{seat:'lead',state:'blocked'},
    {seat:'work',state:'returned',tokens:{input_tokens:30,output_tokens:40}},
    {seat:'work',state:'returned',tokens:{input:20,output:6}},
    {seat:'triage',state:'returned',tokens:{input:1,output:0}}];
  assert.match(usage(jobs),/召集 1 位成员，模型调用 4 次（含 Desk 2 次），输入 61，输出 51/);
  delete jobs[2].tokens.input_tokens;
  assert.match(usage(jobs),/输入 UNKNOWN，输出 51/);
});
test('an obsolete operational status goes back to the author before sealing, not to the user',async()=>{
  const plan=S.plan({review:null});
  const requests=[];
  const {r,writes}=await run('请汇总材料并交付每日图。',plan,{invoke:async(pin,prompt,j)=>{
    requests.push(j.role);
    if(j.role==='work'&&j.attempt===1){
      assert.match(prompt,/业务未决项/);
      return {state:'returned',output:S.program().replace('合成','尚待宿主分别归档，合成')};
    }
    if(j.role==='work')assert.match(prompt,/业务结论包含宿主操作状态/);
    if(j.role==='accept')assert.match(prompt,/"headers":\{"test.csv":"value"\}/);
    return {state:'returned',output:j.role==='plan'?plan:S.answer(j)};
  }});
  assert.equal(r.phase,'delivered',r.reason);
  assert.deepEqual(requests,['plan','work','work','accept']);
  assert.equal(writes.filter(n=>n==='summary.txt').length,1);
  assert.doesNotMatch(r.summary,/尚待宿主/);
  checkSummary('本月有三笔退款等待业务复核。');
  checkSummary('合同约定原始凭证需在年底归档。');
});
test('one executor suffices without an independent obligation',async()=>{
  const {r,calls}=await run('请生成汇总表与每日图。',S.plan({review:null}));
  assert.equal(r.phase,'delivered',r.reason);assert.deepEqual(calls.map(x=>x[0]),['plan','work','accept']);
  assert.deepEqual(r.decisions[0].plan.skip,{lead:'规则清楚',review:'无需复核'});
});
test('one authorised worker handles twelve CSV inputs and 24000 rows while the prompt stays sampled',async()=>{
  const data=Object.fromEntries(Array.from({length:12},(_,i)=>[
    'part'+i+'.csv','id,region\r\n'+Array.from({length:2000},(_,n)=>(i*2000+n)+',r'+((i*2000+n)%8)).join('\r\n')
  ]));
  const profile={project:'batch',inputs:Object.fromEntries(Object.entries(data).map(([name,x])=>[name,{sha:hash(x)}])),
    access:{members:true,read:true,workspaceWrite:true,driveWrite:true,execute:true,browser:false},budget:8,expires:Date.now()+60000};
  const line='将 12 份表格按 region 归类，提取每类数量，给一张 CSV 和中文结论。';
  const r=create(profile,'batch-room',line),events=[],observed={};
  const proposal=JSON.parse(S.plan({review:null}));
  proposal.outputs=['test.csv','summary.txt'];
  // A deterministic fake reply in a test-only ledger. The launcher and
  // main product never import this fixture or see the expected counts.
  function compute(files){
    const by={};
    for(const text of Object.values(files))for(const row of text.trim().split(/\r?\n/).slice(1)){
      const key=row.split(',')[1];by[key]=(by[key]||0)+1;
    }
    return {tables:{'test.csv':[['region','count'],...Object.entries(by)]},points:[],
      summary:'区域数 '+Object.keys(by).length,metrics:{groups:Object.keys(by).length}};
  }
  await runJob(profile,r,{root,pins:S.pins,quota:S.quota,save(){},
    invoke:async(pin,prompt,j)=>{
      events.push(j.role);
      assert.equal(prompt.includes('23999,r7'),false);
      return {state:'returned',number:events.length,output:j.role==='plan'?JSON.stringify(proposal):
        j.role==='work'?compute.toString():S.approve};
    },drive:{input:async()=>data,dirs:async()=>({}),put:async(_,kind,name,v)=>{
      observed[name]=v;return {name,kind,sha:hash(v),bytes:Buffer.byteLength(v),id:name,verified:true};
    },verify:async()=>{}}});
  assert.equal(r.phase,'delivered',r.reason);
  assert.deepEqual(events,['plan','work','accept']);
  assert.deepEqual(observed['test.csv'].split('\r\n').slice(1),Array.from({length:8},(_,i)=>'r'+i+',3000'));
  assert.equal(Object.hasOwn(observed,'daily.svg'),false);
});
test('complex brief delegates design before implementation and review reads the actual version',async()=>{
  const {r,calls}=await run(goal,S.plan({design:true,parallel:false}));
  assert.equal(r.phase,'delivered',r.reason);
  assert.deepEqual(calls.map(x=>x[0]),['plan','lead','work','review','accept']);
  assert.ok(calls[2][2].includes('方案与验收条件'));assert.ok(!calls[3][2].includes('方案与验收条件'));
  const {audit}=Object.values(r.checks)[0];
  assert.equal(audit.version,r.acceptance.version);assert.deepEqual(audit.filesRead.sort(),['daily.svg','summary.txt','test.csv']);
  assert.equal(audit.negativeControl,true);
});
test('applying role priors never grants access or rewrites provider names',()=>{
  for(const [target,key] of Object.entries({kimi:'验收',agy:'视觉',ds:'批量',codex:'终端',claude:'前端',qwen:'本地'})){
    const p=D.profile({target,tools:['text']},{model:'custom',effort:'test'});
    assert.ok(p.倾向.includes(key));assert.equal(p.当前实际型号,'UNKNOWN');assert.match(p.限制,/不适合直接操作/);
    assert.equal(p.边际费用,'UNKNOWN');
  }
  const p=D.profile({target:'other',tools:['text'],meter:{rate:3500,currency:'CNY'}},{model:'unknown'});
  assert.equal(p.倾向,'UNKNOWN');assert.match(p.边际费用,/0.0035 CNY/);
});
test('same model has per-route effort and measured history, stale windows are unknown',()=>{
  const a={model:'alias',route:'one',effort:'low'},ok={...a,dispatched:true,state:'returned',observed:'actual'};
  const p=D.profile({target:'other'},a,[{...ok,number:3,effort:'high',observed:'bad'},ok,{...ok,route:'other',number:4,observed:'bad'}],{fresh:false},2);
  assert.equal(p.服务商上次回报,'actual');assert.equal(p.在途,2);assert.equal(p.周余量,'UNKNOWN');
});
test('a different model may take a domain with specific evidence but cannot change its permissions',async()=>{
  const o=await offer(),p=JSON.parse(S.plan({work:'lead'}));
  delete p.parts[0].cross;
  assert.throws(()=>P.parse(JSON.stringify(p),o,goal),/跨岗/);
  p.parts[0].cross='执行者具备同类验证记录，当前 Work 不支持所需格式';
  assert.equal(P.parse(JSON.stringify(p),o,goal).parts.work.seat,'lead');
  o.candidates.find(c=>c.seat==='lead').tools=[];
  assert.throws(()=>P.parse(JSON.stringify(p),o,goal),/工具/);
});
test('floor, unavailable preferred member, lost permission and missing readings never select a fallback silently',async()=>{
  for(const mutate of [(p,q)=>q.work.week=.12,(p,q)=>q.work.available=false,(p,q)=>delete q.work,p=>p.free=false,p=>p.grant=false,p=>p.tools=[]]){
    const pins=S.pins(),q=await S.quota();
    mutate(pins.find(x=>x.name==='work'),q);
    const o=await offer(pins,q);
    assert.throws(()=>P.parse(S.plan(),o,goal),/成员授权/);
    assert.equal(P.parse(S.plan({work:'lead'}),o,goal).parts.work.seat,'lead');
  }
});
test('under a weekly stop no new model call or upload starts, a low rolling member is excluded',async()=>{
  const q=await S.quota();q.work.week=.12;
  const {r,calls,writes}=await run(goal,S.plan(),{quota:async()=>q});
  assert.equal(r.phase,'stop');assert.equal(calls.length+writes.length,0);
  q.work={week:.7,available:false};
  const fallback=await run(goal,S.plan({work:'lead'}),{quota:async()=>q});
  assert.equal(fallback.r.phase,'delivered',fallback.r.reason);assert.ok(!fallback.calls.some(x=>x[1]==='work'));
});
test('all permutations present equivalent candidate evidence to both decision paths',async()=>{
  const normal=S.pins(),permutations=a=>a.length?a.flatMap((v,i)=>permutations(a.filter((_,j)=>i!==j)).map(xs=>[v,...xs])):[[]];
  const prompts=new Set(),chats=new Set();
  for(const p of permutations(normal)){
    prompts.add(P.planPrompt(goal,inputs,await offer(p)));chats.add(rule(p));
  }
  assert.equal(prompts.size,1);assert.equal(chats.size,1);
});
test('a separate output directory and a waived review do not force new assignments',async()=>{
  const o=await offer();
  for(const goal of ['请生成每日图，归档到独立目录，下载核对。','请生成每日图，无需独立复核。','No independent review.']){
    assert.equal(P.independent(goal),false);
    assert.equal(P.parse(S.plan({review:null}),o,goal).action,'run');
  }
  for(const goal of ['只派一个成员','最多用一人','at most one member']){
    assert.throws(()=>P.parse(S.plan(),o,goal),/只派一人/);
    assert.equal(P.parse(S.plan({review:null}),o,goal).action,'run');
  }
  assert.throws(()=>P.parse(S.plan(),o,'禁止独立复核'),/禁止复核/);
  assert.throws(()=>P.parse(S.plan({review:null}),o,'高风险，但无需独立复核。'),/独立验收/);
  for(const goal of ['独立核查','独立且严格地检查','独立成员二次复核','独立进行复核','独立复算','独立重算','独立验收','独立第三方审计','独立复跑','独立复核实际文件','independent verification']){
    assert.equal(P.independent(goal),true,goal);
  }
});
test('chart gate compares displayed amounts and dates even if the stored series is intact',async()=>{
  const {files,points}=await E.execute(E.replay(S.program(),Object.keys(inputs)),inputs);
  E.checkChart(files,points);
  for(const [from,to] of [['>7</text>','>9</text>'],['>12-15</text>','>12-16</text>'],['data-cents="7"','data-cents="9"']]){
    assert.throws(()=>E.checkChart({...files,'daily.svg':files['daily.svg'].replace(from,to)},points),/图表标签/);
  }
  E.checkChart({},[]);
  assert.throws(()=>E.checkChart(files,[]),/意外图表/);
});
test('explicit independent check cannot use a single, unavailable or aliased implementation seat',async()=>{
  const o=await offer();
  assert.throws(()=>P.parse(S.plan({review:null}),o,goal),/独立验收/);
  assert.throws(()=>P.parse(S.plan({review:'work'}),o,goal),/独立性/);
  o.candidates.forEach(c=>c.identity='same');
  assert.throws(()=>P.parse(S.plan(),o,goal),/独立性/);
  assert.throws(()=>P.parse(S.plan(),o,'仅由你独自完成，禁止协作'),/转交/);
  const {r,calls,writes}=await run(goal,S.plan({review:null}));
  assert.equal(r.phase,'decision');assert.deepEqual(calls.map(c=>c[0]),['plan','plan']);assert.equal(writes.length,0);
});
test('constant inspection and summary-only inspection cannot count as actual verification',async()=>{
  for(const audit of ['return {pass:true,reason:"OK"}','return {pass:!!actual["summary.txt"],reason:"OK"}',
    'Object.values(inputs);Object.values(actual);return {pass:true,reason:"OK"}']){
    await assert.rejects(E.audit('function audit(inputs,actual){'+audit+'}',inputs,{'summary.txt':'ok','test.csv':'val\n7'}));
  }
});
test('path, authorization, role and timing remain host constraints',async()=>{
  const o=await offer(),v=JSON.parse(S.plan());
  assert.throws(()=>P.parse(S.plan(),{...o,remaining:2},goal),/预算/);
  assert.throws(()=>P.parse(JSON.stringify({...v,outputs:['../escape.csv','daily.svg','summary.txt']}),o,goal),/输出/);
  assert.throws(()=>P.parse('{"action":"answer","reply":"已经交付"}',o,goal),/文字/);
  assert.ok(blocked(['review'],[{name:'review',free:false,why:'工具不可用'}]));
  assert.equal(policy.localOnly.test(goal),false);assert.equal(policy.noTeam.test('请分别邀请'),false);
  assert.equal(policy.noTeam.test('这部分别转交'),true);
  for(const s of ['别归档','这部分别上传','这部分别归档','请不要分别归档','不上传','保密处理','禁止外发'])assert.ok(policy.localOnly.test(s));
});
test('changing the simulated Desk decision changes the actual queue, including cross-domain choices',async()=>{
  const x=await run(goal,S.plan()),y=await run(goal,S.plan({work:'lead',review:'work',method:'rerun'}));
  for(const t of [x,y])assert.equal(t.r.phase,'delivered',t.r.reason);
  assert.deepEqual(x.calls.map(c=>c[1]),['triage','work','review','triage']);
  assert.deepEqual(y.calls.map(c=>c[1]),['triage','lead','work','triage']);
  assert.equal(Object.values(y.r.checks)[0].audit.method,'rerun');
});
test('ordinary shortcuts keep the decision note technical, separate Lead design and Work delivery',async t=>{
  const {setup,desktop}=require('./fixtures/pi-rework.cjs');
  for(const action of ['lead','dispatch']){
    const seat=action==='lead'?'lead':'work',memo='技术记录仅限本轮，单人足够';
    const r=setup('r03-'+action,{answers:[{action,memo},{action:'chat',reply:'已收到方案'}],work:'方案和边界'});
    const w=desktop(r);t.after(w.win.close);
    const result=await w.send(action==='lead'?'请设计一份菜单的键盘操作方案。':'按给定要求写一段菜单说明。');
    for(let i=0;i<100&&r.sent.length<2;i++){
      w.win.refresh(true);await new Promise(f=>setTimeout(f,15));
    }
    assert.deepEqual(r.sent.slice(0,2).map(j=>j.position),['triage',seat]);
    const prompt=r.sent[1].prompt;
    if(action==='lead'){
      assert.match(prompt,/只负责设计/);
      assert.doesNotMatch(prompt,/按用户目标交付结果/);
    }else assert.match(prompt,/按给定要求写一段菜单说明/);
    assert.ok(!prompt.includes(memo));
    assert.ok(![...result.jobs,...result.notes].some(x=>String(x.body).includes(memo)));
    const j=r.c.job(r.sent[0].id),trace=D.read(j);
    assert.equal(trace.action,action);assert.equal(trace.note,memo);
    assert.equal(trace.chosen[0].why,memo);
    assert.deepEqual(trace.actual.map(x=>x.seat),[seat]);
    assert.equal(trace.replanned,false);
  }
  for(const v of [{action:'pause',memo:'x'},{action:'lead',memo:'x',target:'foo'},
    {action:'dispatch',memo:'x'.repeat(241)},{action:'dispatch',memo:{action:'lead'}},{action:'dispatch',memo:' x ',limits:{mixed:true}}])
    assert.throws(()=>triageDecision(JSON.stringify(v)));
});
test('summary replies and actual replans have distinct evidence without speculative reasons',()=>{
  const seats=[{name:'work',free:true},{name:'lead',free:false,why:'授权失效'}];
  for(const step of ['main','summary','replan']){
    const j={project:'decision',task:'job-'+step,id:'sample-'+step,number:44,state:'returned',position:'triage',step,digest:hash(step)};
    D.record(j,seats,{action:'chat',reply:'42'},'6 × 7');
    const trace=D.read(j);
    assert.equal(trace.replanned,step==='replan');
    assert.equal(trace.need,'Desk 直接答复');
    assert.deepEqual(trace.unselected,[['lead','授权失效'],['work','本轮直接答复，未请求协作']]);
    assert.equal(trace.note,'UNKNOWN');assert.equal(trace.estimate.requested,0);
    assert.equal(JSON.stringify(trace).includes('6 × 7'),false);
  }
});
test('a bare chat action at the desktop never becomes an unrequested Lead assignment',async t=>{
  const {setup,desktop}=require('./fixtures/pi-rework.cjs');
  const r=setup('r03-chat-empty',{answers:[{action:'chat'}]}),w=desktop(r);t.after(w.win.close);
  await w.send('你最喜欢哪一个季节？');
  assert.deepEqual(r.sent.map(j=>j.position),['triage']);
  assert.deepEqual(D.read(r.c.job(r.sent[0].id)).actual,[]);
});
test('the same source brief retains the requested responsibility across providers and roles',t=>{
  const {requests}=require('../src/pi/gather.cjs'),{routeKey}=require('../src/pi/control.cjs');
  const sourceReader=require('../src/pi/workspace-group.cjs');
  t.mock.method(sourceReader,'boundFiles',()=>[['index.txt','1 alpha']]);
  const task='synthetic',root={id:'parent',task};
  for(const ask of ['根据资料分析方案，给出判断。','只提取事实并注明出处。','事实盘点后独立复核。']){
    const prompts=[];
    for(const [seat,target] of [['work','ds'],['work','claude'],['lead','agy'],['review','custom']]){
      const route={id:'trial',target,tools:['text']};
      const source={task,bindings:{[seat]:routeKey(route)},material:{paths:['index.txt'],bytes:7}};
      const [q]=requests([{seat,ask}],{root,list:[],source,goal:'核对合成材料。'},
        {config:{},c:{memberRoute:()=>route}});
      assert.equal(q.position,seat);
      assert.equal(q.prompt.includes('本次是事实盘点'),ask.startsWith('只提取事实'));
      prompts.push(q.prompt);
    }
    assert.equal(new Set(prompts).size,1);
  }
});
test('single-role cards also preview only the requested design or implementation',async t=>{
  const {setup,desktop}=require('./fixtures/pi-rework.cjs');
  for(const action of ['lead','dispatch']){
    const r=setup('card-'+action,{answers:[{action,memo:'内部简记'}]});
    const w=desktop(r);t.after(w.win.close);
    await w.act('access',{id:'kimi'});
    await w.act('send',{line:'整理一份简短菜单规范。',teamCards:true});
    w.win.refresh(true);
    const draft=w.last('state').jobs.find(j=>j.draft)?.draft;
    assert.ok(draft);
    const body=JSON.stringify(draft);
    assert.ok(body.includes(action==='lead'?'只负责设计':'按用户目标交付结果'));
    assert.ok(!body.includes('内部简记'));
    assert.deepEqual(r.sent.map(j=>j.position),['triage']);
  }
});
test('a constrained Desk planning turn retains limits and cannot stage an implementation as Lead',async t=>{
  const {setup,desktop}=require('./fixtures/pi-rework.cjs'),wish=require('../src/wish.cjs');
  const limits={mixed:true,existingOnly:true,independent:true};
  const output=JSON.stringify({s:'OK',decision:'supported',choice:'use',goal:'需求',result:'提案',basis:'文档',
    why:'选择',limit:'未实施',next:'按方案评估',sources:['v1'],artifact:'假装交付成品',rollback:'不可采纳'});
  const r=setup('constrained-design',{answers:[{action:'lead',limits}],work:output});
  const w=desktop(r);t.after(w.win.close);
  await w.send('先核对前提，再按现有方案设计，限定只用现有能力，需独立复核。');
  assert.deepEqual(r.sent.map(x=>x.position),['triage','lead']);
  const first=r.sent[1],j=r.c.job(first.id);
  assert.equal(j.phase,'plan');assert.equal(j.lead.mode,'design');
  assert.deepEqual(j.limits,limits);assert.equal(j.independent,true);
  assert.match(first.prompt,/只负责设计/);assert.doesNotMatch(first.prompt,/Work · 已请求交付/);
  assert.equal(wish.finding(j).deliver,false);
  assert.match(wish.render(j),/设计方案 · 未实施/);assert.doesNotMatch(wish.render(j),/假装交付成品/);
  assert.equal(j.pluginLead,undefined);
});

test('a confirmed weekly balance is independent of a different five-hour pool',async()=>{
  const q=await S.quota();
  q.codex={week:.71,short:0,available:false,fresh:true};
  const unaffected=await run(goal,S.plan(),{quota:async()=>q});
  assert.equal(unaffected.r.phase,'delivered',unaffected.r.reason);
  assert.equal(unaffected.calls.length,4);
  for(const data of [{week:.14,short:.88,available:true,fresh:true},{week:.71,short:0,available:false,fresh:false},
    {week:NaN,short:0,available:false,fresh:true},{week:.72,available:false}]){
    q.codex=data;
    const blocked=await run(goal,S.plan(),{quota:async()=>q});
    assert.equal(blocked.calls.length,0);assert.equal(blocked.writes.length,0);
    assert.equal(blocked.r.phase,data.week<.15?'stop':'decision');
  }
});
test('current five-hour information overrides a stale profile and never grants a depleted seat',async()=>{
  const pins=S.pins(),q=await S.quota();
  pins.find(p=>p.name==='work').profile={五小时余量:.94};
  q.work={week:.66,short:0,available:true,fresh:true};
  const c=M.candidates(pins,q).find(p=>p.name==='work');
  assert.equal(c.free,false);assert.equal(c.profile.五小时余量,0);assert.match(c.why,/五小时/);
  q.work={week:.66,short:.5,available:true,fresh:false};
  assert.equal(M.candidates(pins,q).find(p=>p.name==='work').free,false);
  q.work={week:.66,short:.5,available:true,fresh:true};
  assert.equal(M.candidates(pins,q).find(p=>p.name==='work').free,true);
});

test('text-only Desk cannot confirm physical work or send a text worker in place of missing tools',async t=>{
  const {setup,desktop}=require('./fixtures/pi-rework.cjs');
  const cases=[
    ['run','请在项目运行单元测试。','已运行测试，全部通过。'],
    ['edit','设计交互并修改本地前端源码，实测键盘导航。','已修改源码并完成测试。'],
    ['browser','请在浏览器打开页面，检查图片，实际点击按钮。','已经打开浏览器并点击了按钮。']
  ];
  for(const [operation,goal,reply] of cases)for(const action of ['dispatch','chat']){
    const answer=action==='chat'?{action,reply}:{action};
    const r=setup('proof-'+operation+action,{answers:[answer],work:reply});
    const w=desktop(r);t.after(w.win.close);
    const result=await w.send(goal);
    assert.deepEqual(r.sent.map(j=>j.position),['triage']);
    const j=r.c.job(r.sent[0].id),trace=D.read(j);
    assert.equal(j.operation,operation);assert.equal(trace.hold,j.actionHold);
    assert.equal(j.digest,hash(JSON.stringify(answer)));assert.deepEqual(trace.actual,[]);
    assert(!require('../src/pi/desk-drive.cjs').eligible(j,reply));
    assert.ok(result.jobs.some(x=>x.body.includes('任务需要你决策')));
    assert.ok(!result.jobs.some(x=>x.body.includes(reply)));
    assert.equal(r.sent.length,1);
  }
});
test('a text draft, quoted request, explanation, discussion or permitted project plan still works',()=>{
  for(const s of ['用 Python 写一段示例代码','请告诉我怎么运行 pytest。','仅讨论打开浏览器的方案',
    '只写示例，不要修改项目文件','写一个可以离线复跑的脚本','帮我写一个可在浏览器打开的网页',
    '翻译“修改前端源码并运行测试”','设计一份菜单键盘导航方案','Write a script to count file names.'])
    assert.equal(policy.operation(s),undefined,s);
  assert.equal(policy.operation('请实际运行 \x60pytest\x60。'),'run');
  for(const reply of ['无法运行测试，缺少终端。','如果测试通过，还要核对输出。','尚未修改文件。','I did not run the tests.'])
    assert.equal(policy.evidenceHold('run',false,JSON.stringify({action:'chat',reply})),undefined);
  assert.equal(policy.evidenceHold('edit',true,'{"action":"dispatch"}'),undefined);
  assert.equal(policy.evidenceHold('edit',true,JSON.stringify({action:'plan',reply:'先审查文件',steps:[{title:'定位',ask:'查看获准项目',kind:'read'}]})),undefined);
});

test('short, standalone questions omit unrelated protocols without taking the decision away from Desk',async t=>{
  const {setup,desktop}=require('./fixtures/pi-rework.cjs');
  for(const [i,question] of ['17 × 18 是多少？','什么是等边三角形？','What is a haiku?','为什么天空是蓝色的？'].entries()){
    const r=setup('quick-q-'+i,{answers:[{action:'chat',reply:'简短答复'}]});
    const w=desktop(r);t.after(w.win.close);
    await w.send(question);
    assert.equal(r.sent.length,1);const j=r.c.job(r.sent[0].id),p=r.sent[0].prompt;
    assert.ok(p.includes(question));assert.match(p,/gather/);assert.match(p,/chat/);
    assert.ok(p.length<1400,'long input '+p.length);
    assert.doesNotMatch(p,/grant|revoke|夜间|night|暂停新任务|派单配置非实测/);
    const trace=D.read(j);assert.equal(trace.chosen.length,0);assert.equal(trace.candidates.length,2);
  }
});
test('compact question still permits a real handoff when the Desk names a missing capability',async t=>{
  const {setup,desktop}=require('./fixtures/pi-rework.cjs');
  const r=setup('quick-handoff',{answers:[{action:'gather',parts:[{seat:'work',why:'补充专业材料',ask:'补充必要概念。'}]}],work:'补充回答'});
  const w=desktop(r);t.after(w.win.close);await w.send('什么是超流体？');
  for(let i=0;i<100&&r.sent.length<2;i++){w.win.refresh(true);await new Promise(f=>setTimeout(f,15))}
  assert.deepEqual(r.sent.slice(0,2).map(j=>j.position),['triage','work']);
  assert.match(r.sent[1].prompt,/补充必要概念/);
});
test('work, status, references, delegation, tools and ambiguous requests retain the complete protocol',()=>{
  for(const text of ['如何修改本地代码？','能否帮我运行 pytest？','查找今天的新闻。','请替我联系同事。','为什么没有独立复核？','请查 #2 的进度',
    '什么是项目的执行计划？','为什么要暂停派发？','What is the current account quota?','什么是 1+2？另外保存成文件','这个是什么意思？',
    '请让 Claude 解释误差。','谁需要协作？','为什么我说“不要外发”？','请读取 Drive 文档并写报告。','为什么要让其他成员一起复核？'])
    assert.equal(D.shortQuestion(text),false,text);
});

test('a project window retains the lightweight question path without dropping actual workspace actions',async t=>{
  const {setup,desktop}=require('./fixtures/pi-rework.cjs');
  for(const [id,line,brief] of [['ordinary','18 × 24 是多少？',true],['local','为什么项目中保存按钮是灰色的？',false],
      ['source','What is package.json?',false],['test','请实际运行本项目测试并汇报结果。',false]]){
    const r=setup('project-query-'+id,{answers:[{action:'chat',reply:'示例回复'}]});
    r.config.projectRoot=root;
    const w=desktop(r);t.after(w.win.close);await w.send(line);
    assert.equal(r.sent.length,1);
    assert.equal(r.sent[0].prompt.includes('"action":"plan"'),!brief,id);
    assert.equal(r.sent[0].prompt.length<1400,brief,id);
  }
});

test('strong recomputation gates require an independent recompute offer and accept both parallel modes',async()=>{
  const o=await offer();
  const yes=['独立重算','独立复算','要求另一人从头重算','independently recompute','independent recalculation','high-risk'];
  const no=['否定独立重算','不必复算','No independent recomputation','not high-risk','非高风险','并非高风险'];
  for(const g of yes){
    assert.equal(P.requiresRecompute(g),true,g);
    assert.equal(P.independent(g),true,g);
    assert.equal(P.parse(S.plan({method:'recompute'}),o,g).parts.review.method,'recompute');
    assert.equal(P.parse(S.plan({method:'recompute',parallel:false}),o,g).parts.review.parallel,false);
    assert.throws(()=>P.parse(S.plan({method:'rerun'}),o,g),/recompute/);
    assert.throws(()=>P.parse(S.plan({review:null}),o,g),/缺少独立验收/);
  }
  for(const g of no){
    assert.equal(P.requiresRecompute(g),false,g);
    assert.equal(P.independent(g),false,g);
    assert.equal(P.parse(S.plan({review:null}),o,g).action,'run',g);
  }
  for(const g of ['非高风险，但必须独立重算','否定独立重算，但高风险']){
    assert.equal(P.requiresRecompute(g),true,g);
    assert.equal(P.parse(S.plan(),o,g).parts.review.method,'recompute',g);
  }
  assert.throws(()=>P.parse(S.plan(),o,'高风险，但无需独立复核。'),/禁止复核/);
  assert.throws(()=>P.parse(S.plan(),o,'只派一个成员，独立重算'),/只派一人/);
  for(const method of ['rerun','recompute']){
    assert.equal(P.requiresRecompute('独立复跑'),false);
    assert.equal(P.parse(S.plan({method}),o,'独立复核').parts.review.method,method);
    assert.equal(P.parse(S.plan({method,parallel:false}),o,'独立复核').parts.review.parallel,false);
    assert.throws(()=>P.parse(S.plan({review:null}),o,'独立复核'),/缺少独立验收/);
  }
});
test('missing or blank skip becomes UNKNOWN while explicit restrictions and invalid values keep their behavior',async()=>{
  const o=await offer(),bare={...o,candidates:o.candidates.map(c=>({...c,restriction:undefined}))};
  const d=JSON.parse(S.plan());delete d.skip;
  const missing=P.parse(JSON.stringify(d),bare,goal);
  assert.ok(Object.keys(missing.skip).length&&Object.values(missing.skip).every(v=>v==='UNKNOWN'));
  d.skip=Object.fromEntries(bare.candidates.map(c=>[c.seat,'']));
  assert.ok(Object.values(P.parse(JSON.stringify(d),bare,goal).skip).every(v=>v==='UNKNOWN'));
  const restricted={...bare,candidates:bare.candidates.map(c=>({...c,restriction:'仅做当前任务'}))};
  assert.ok(Object.values(P.parse(JSON.stringify(d),restricted,goal).skip).every(v=>v==='仅做当前任务'));
  for(const bad of ['x'.repeat(241),7]){
    d.skip=Object.fromEntries(bare.candidates.map(c=>[c.seat,bad]));
    assert.throws(()=>P.parse(JSON.stringify(d),bare,goal),/未列出未选择原因/);
  }
});
test('offers carry requiredReviewMethod only when work must be independently recomputed',async()=>{
  const a=await run('请独立重算并交付报告。',S.plan({method:'recompute',parallel:false}));
  assert.equal(a.r.phase,'delivered',a.r.reason);
  assert.equal(a.r.decisions[0].offer.requiredReviewMethod,'recompute');
  const b=await run(goal,S.plan({method:'rerun'}));
  assert.equal(b.r.phase,'delivered',b.r.reason);
  assert.equal('requiredReviewMethod' in b.r.decisions[0].offer,false);
  const c=await run('请独立复核并交付报告。',S.plan({method:'recompute'}));
  assert.equal(c.r.phase,'delivered',c.r.reason);
  assert.equal('requiredReviewMethod' in c.r.decisions[0].offer,false);
});

test('independent recompute and review boundaries',()=>{
  const cases=[
    ['另一位成员从头重算',true,true],
    ['请独立从头重算',true,true],
    ['独立成员二次复算',true,true],
    ['独立复核并重算',true,true],
    ['请独立按订单号重算',true,true],
    ['独立核查并从头重算',true,true],
    ['independent full recalculation',true,true],
    ['recompute independently',true,true],
    ['independently recalculate and verify',true,true],
    ['不必设计，但请独立从头重算',true,true],
    ['非高风险，但必须独立重算',true,true],
    ['高风险且禁止独立复核',true,true],
    ['独立复核',false,true],
    ['独立复跑',false,true],
    ['independent verification',false,true],
    ['无需独立重算，只要独立复核',false,true],
    ['请勿独立复算。',false,false],
    ['不需要独立重算',false,false],
    ['不要独立重算',false,false],
    ['不属于高风险，不要求独立复核',false,false],
    ['不必独立从头重算',false,false],
    ['非高风险，无需独立复核。',false,false],
    ['无须独立复算',false,false],
    ['不要求独立重算',false,false],
    ['no need for independent recomputation',false,false],
    ['Do not independently recompute totals',false,false],
    ['no independent review',false,false],
    ['否定独立重算',false,false],
    ['独立目录+下载核对',false,false]
  ];
  for(const [goal,recompute,review] of cases)assert.deepEqual([P.requiresRecompute(goal),P.independent(goal)],[recompute,review],goal);
});

const figuresValue=(summary,metrics,files={})=>({files:{'summary.txt':'\uFEFF'+summary+'\r\n',...files},metrics});

test('figures: exact quantities, negatives and adjacent cent-yuan conversions',()=>{
  assert.doesNotThrow(()=>E.checkFigures(figuresValue('完成 7 笔，退回 -2 件，重复 7 项，金额 123 分（1.23 元），冲回 -5 分（-0.05 元）。',{net:7,refund:-2,amount:123,reverse:-5})));
  assert.throws(()=>E.checkFigures(figuresValue('完成 8 笔',{net:7})),/精确数量/);
  assert.throws(()=>E.checkFigures(figuresValue('完成 -2 件',{net:7,refund:2})),/精确数量/);
  assert.throws(()=>E.checkFigures(figuresValue('金额 123 分（1.24 元）',{net:7,amount:123})),/换算/);
  assert.throws(()=>E.checkFigures(figuresValue('金额 123 分（-1.23 元）',{net:7,amount:123})),/换算/);
  assert.doesNotThrow(()=>E.checkFigures(figuresValue('金额 100 分（1.00 元）',{net:7,amount:100})));
  assert.doesNotThrow(()=>E.checkFigures(figuresValue('合成 7 异常0',{net:7,exceptions:0})));
});

test('figures: ordinary Chinese and non-quantity numeric forms are left alone',()=>{
  const text='本表分成三段，耗时 3 分钟，占 5.5%，日期 2020-12-15，文件 report3.csv，版本 v2.1，区间 1,234 笔，增长 3.5 个。';
  assert.doesNotThrow(()=>E.checkFigures(figuresValue(text,{net:7})));
});

test('figures: explicit keys bind to metrics or one unambiguous simple two-column CSV',()=>{
  const table={'table.csv':'\uFEFFkey,val\r\na,1\r\nb,2\r\n'};
  assert.doesNotThrow(()=>E.checkFigures(figuresValue('net=7，a=1，b＝2',{net:7},table)));
  assert.throws(()=>E.checkFigures(figuresValue('net=8',{net:7})),/metrics/);
  assert.throws(()=>E.checkFigures(figuresValue('a=2',{net:7},table)),/两列表/);
  assert.throws(()=>E.checkFigures(figuresValue('b=1',{net:7},table)),/两列表/);
  assert.doesNotThrow(()=>E.checkFigures(figuresValue('a=9',{net:7},{'dup.csv':'key,val\r\na,1\r\na,2'})));
  assert.doesNotThrow(()=>E.checkFigures(figuresValue('a=9',{net:7},{'quoted.csv':'key,val\r\na,"1"'})));
  assert.doesNotThrow(()=>E.checkFigures(figuresValue('a=9',{net:7},{'decimal.csv':'key,val\r\na,1.0'})));
});

test('new work alone gets the figures evidence contract; old prompts stay unchanged',()=>{
  const part={ask:'汇总',method:'work'},plan={outputs:['summary.txt']};
  const old=P.member('work',part,'汇总材料',{},plan);
  const oldAgain=P.member('work',part,'汇总材料',{},plan,undefined,undefined,undefined);
  assert.equal(old,oldAgain);
  assert.doesNotMatch(old,/证据契约/);
  const fresh=P.member('work',part,'汇总材料',{},plan,undefined,undefined,1);
  assert.match(fresh,/证据契约/);
});

test('a new work with an unsupported quantity returns to its author before one seal',async()=>{
  const plan=S.plan({review:null});
  const requests=[];
  const {r,writes}=await run('请汇总材料并交付每日图。',plan,{invoke:async(pin,prompt,j)=>{
    requests.push(j.role);
    if(j.role==='work'&&j.attempt===1)return {state:'returned',output:S.program().replace('合成 7 异常0','合成 8 笔 异常0')};
    if(j.role==='work')assert.match(prompt,/精确数量/);
    return {state:'returned',output:j.role==='plan'?plan:S.answer(j)};
  }});
  assert.equal(r.phase,'delivered',r.reason);
  assert.deepEqual(requests,['plan','work','work','accept']);
  assert.equal(writes.filter(n=>n==='summary.txt').length,1);
});

test('explicit no-recompute instructions block recompute and conflict with high risk',async()=>{
  const o=await offer();
  for(const goal of ['禁止独立重算','不得独立复算','请勿独立复算','do not independently recompute','never independently recompute']){
    assert.equal(P.independent(goal),false);
    assert.throws(()=>P.parse(S.plan({method:'recompute'}),o,goal),/重算|复算|禁止|不得/);
    assert.doesNotThrow(()=>P.parse(S.plan({method:'rerun'}),o,goal));
  }
  assert.doesNotThrow(()=>P.parse(S.plan({method:'rerun'}),o,'不需要重算，但要独立复核'));
  assert.equal(P.independent('不需要重算，但要独立复核'),true);
  assert.throws(()=>P.parse(S.plan({method:'rerun'}),o,'高风险，禁止独立重算'),/风险|重算|复算/);
});

test('金额换算与分值指标',()=>{
  assert.doesNotThrow(()=>E.checkFigures(figuresValue('合计 120 分（1.20 元）',{n:120})));
  assert.throws(()=>E.checkFigures(figuresValue('合计 120分（1.20元）',{n:1})),/分值|数量/);
  assert.throws(()=>E.checkFigures(figuresValue('合计 120分（1.21元）',{n:120})),/换算/);
});
test('中文逗号前数量仍校验',()=>{
  assert.doesNotThrow(()=>E.checkFigures(figuresValue('已完，8笔',{n:8})));
  assert.throws(()=>E.checkFigures(figuresValue('已完，8笔',{n:7})),/精确数量/);
});
test('分类标识符后的整数计数',()=>{
  const s='分类计数  ABC_DEF 12、XYZ 6';
  assert.doesNotThrow(()=>E.checkFigures(figuresValue(s,{a:12,b:6})));
  assert.throws(()=>E.checkFigures(figuresValue(s,{a:12})),/分类整数|精确数量/);
});
test('完整月标题须与逐日图一致',()=>{
  const points=Array.from({length:29},(_,i)=>[`2024-02-${String(i+1).padStart(2,'0')}`,i]);
  assert.doesNotThrow(()=>E.checkFigures({...figuresValue('2024年2月',{n:0}),points}));
  assert.doesNotThrow(()=>E.checkFigures({...figuresValue('2024-02',{n:0}),points}));
  assert.throws(()=>E.checkFigures({...figuresValue('2024-03',{n:0}),points}),/首行年月/);
});
test('短图与跨月不限制首行月份',()=>{
  const short=Array.from({length:5},(_,i)=>[`2024-02-${String(i+1).padStart(2,'0')}`,i]);
  const cross=[['2024-01-31',1],['2024-02-01',2]];
  assert.doesNotThrow(()=>E.checkFigures({...figuresValue('2024年3月',{n:0}),points:short}));
  assert.doesNotThrow(()=>E.checkFigures({...figuresValue('2024年3月',{n:0}),points:cross}));
});
test('正文月份、首行多个年月或具体日期不限制',()=>{
  const points=Array.from({length:29},(_,i)=>[`2024-02-${String(i+1).padStart(2,'0')}`,i]);
  assert.doesNotThrow(()=>E.checkFigures({...figuresValue('2024年2月\n正文 2024年3月',{n:0}),points}));
  assert.doesNotThrow(()=>E.checkFigures({...figuresValue('2024年2月 2024年3月',{n:0}),points}));
  assert.doesNotThrow(()=>E.checkFigures({...figuresValue('2024年2月1日',{n:0}),points}));
});
