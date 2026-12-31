'use strict';
// Windows worker + desktop + SQLite + real child processes. No account or inference.
const fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path');
const assert=require('node:assert/strict'),test=require('node:test');
const f=require('./fixtures/pi-clients.cjs').fixture();
const root=f.home('selected workspace'),cfg=path.join(f.root,'local.json');
const script=path.join(f.root,'native-fixtures.cjs'),log=path.join(f.root,'argv.jsonl');
const exe=x=>path.join(f.root,x+'.exe');
f.write(cfg,JSON.stringify({claude:{executable:exe('claude')}}));
Object.assign(process.env,f.env,{TEMP:f.root,TMP:f.root,TMPDIR:f.root,CODEX_CLI:exe('codex'),
  SUMMON_LOCAL_CONFIG:cfg,SUMMON_PI_PIN_FILE:path.join(f.root,'fake.pin'),SUMMON_PI_OPENCODE:exe('opencode')});
delete process.env.SUMMON_PI_CLIENTS;
const original='function sum(a,b){ return a + b; }\n';
f.write(path.join(root,'unit.js'),original);
f.write(path.join(root,'unselected.txt'),'must not be copied');
function cli(){
  const [name,...args]=process.argv.slice(2),fs=require('fs'),p=require('path'),assert=require('assert/strict');
  const arg=k=>args[args.indexOf(k)+1],out=v=>console.log(JSON.stringify(v));
  if(args[0]==='--version')return console.log({codex:'codex-cli 0.172.0',claude:'2.1.336 (Claude Code)',opencode:'opencode v2.6.7'}[name]);
  if(args[0]==='login')return console.log('Logged in using ChatGPT');
  if(args[0]==='models')return console.log('opencode-go/deepseek-v4.1-flash\nopencode-go/kimi-k3.2-flash');
  if(args[0]==='session')return;
  const input=fs.readFileSync(0,'utf8'),[model,variant]=arg('--model').split('#');
  const native=fs.existsSync('unit.js');
  assert(!fs.existsSync('unselected.txt'));
  const spec=name==='opencode'?JSON.parse(fs.readFileSync(p.join(process.env.XDG_CONFIG_HOME,'opencode/opencode.json'))):null;
  if(!native&&spec)assert(!spec.permissions.some(x=>x.effect==='allow'));
  const effort=name==='codex'?args.find(x=>x.startsWith('model_reasoning_effort='))?.split('=')[1]:
    name==='opencode'?variant:args.includes('--effort')?arg('--effort'):null;
  fs.appendFileSync(p.join(__dirname,'argv.jsonl'),JSON.stringify({name,model,effort,native,copy:/^summon-native-/.test(p.basename(process.cwd()))})+'\n');
  const proof=native?{evidence:{path:'unit.js',line:1,quote:fs.readFileSync('unit.js','utf8').trim()}}:{};
  if(input.includes('bad-quote')&&native&&name==='opencode')proof.evidence.quote='does not exist';
  const author=input.includes('只编辑指定副本');
  if(author)fs.writeFileSync('unit.js','function sum(a,b){ return b + a; }\n');
  const x=input.lastIndexOf('{"goal":'),body=x===-1?{}:JSON.parse(input.slice(x));
  if(body.digest&&body.goal==='交换两个操作数'){
    const ref=body.items[0].source;
    assert.ok(ref.sourceVerified&&ref.path==='unit.js'&&ref.line===1&&ref.sha256.length===64);
    assert.equal(ref.quote,undefined);
  }
  const reject=body.goal==='night-reject-once'&&body.digest&&name==='codex'&&!fs.existsSync(p.join(__dirname,'rejected.once'));
  if(reject)fs.writeFileSync(p.join(__dirname,'rejected.once'),'ok');
  const message=JSON.stringify({...proof,...(body.digest?{digest:body.goal==='night-stale-digest'?'other':body.digest,coverage:body.items.map(i=>i.id),pass:!reject,note:reject?'please revise':'checked'}:
    input.includes('你是 Desk，只负责交接')?{summary:'plan',items:body.pinned?.length?[]:[{id:'inventory',ask:'盘点源码'}]}:
    {status:'done',text:name+' finished',messages:[]})});
  if(name==='opencode'){
    const emit=(type,part)=>out({type,part,sessionID:'ses_native'+process.pid});
    if(native)for(const tool of author?['read','edit']:['read']){
      emit('step_start',{model,variant});emit('tool_use',{tool,state:{status:'completed'}});
      emit('step_finish',{reason:'tool-calls',tokens:{input:2}});
    }
    emit('step_start',{model,variant});emit('text',{text:message});emit('step_finish',{reason:'stop',tokens:{input:1}});
  }else if(name==='claude'){
    if(native){
      assert.ok(arg('--tools').startsWith('Read'));
      out({type:'assistant',message:{content:[{type:'tool_use',id:'r',name:'Read'}]}});
      out({type:'user',message:{content:[{type:'tool_result',tool_use_id:'r',is_error:false,content:'hidden'}]}});
    }
    out({type:'result',subtype:'success',result:message,model,effort});
  }else{
    if(native){
      assert.equal(arg('--cd'),process.cwd());
      out({type:'item.completed',item:{type:'command_execution',status:'completed',exit_code:0}});
    }
    out({type:'item.completed',item:{type:'agent_message',text:message}});
    out({type:'turn.completed',model,effort:effort?JSON.parse(effort):undefined,usage:{input_tokens:1,output_tokens:2}});
  }
}
f.write(script,'('+cli.toString()+')()');
const execFile=cp.execFile;
cp.execFile=(name,args,opts,cb)=>{
  const client=path.basename(name,'.exe');
  assert(['codex','claude','opencode'].includes(client)&&name===exe(client));
  return execFile(process.execPath,[script,client,...args],opts,cb);
};
test.after(()=>{cp.execFile=execFile;f.cleanup()});
const pin=require('../src/pi/windows-pin.cjs');
pin.executable=t=>exe(['ds','kimi'].includes(t)?'opencode':t);
pin.approved=t=>['ds','kimi','claude','codex'].includes(t);
const {desktop}=require('./fixtures/pi-rework.cjs'),N=require('../src/pi/workspace-native.cjs');
const {controller}=require('../src/pi/control.cjs'),{worker}=require('../src/pi/runtime.cjs');
const {configure}=require('../src/pi/config.cjs'),G=require('../src/pi/group.cjs');
const project='summon-desktop-opt-in',ds='opencode-go/deepseek-v4.1-flash',kimi='opencode-go/kimi-k3.2-flash';
const shared={location:'local',tools:['text'],billing:'subscription',readOnlyVerified:true,authorized:true,pinnedOnly:true,online:true};
const routes=[{id:'desk',target:'kimi',pool:'go',expiresAt:Date.now()+3600000,model:kimi,effort:'high'},
  {id:'work',target:'ds',pool:'go',expiresAt:Date.now()+3600000,model:ds,effort:'low'},
  {id:'opus',target:'claude',model:'opus',effort:'medium'},{id:'astra',target:'codex',model:'unit-codex',effort:'high'}].map(r=>({...shared,...r}));
const config=configure({project,routes,budget:12},{...process.env,SUMMON_PI_WINDOWS:project,SUMMON_PI_GO:'balance-off',
  SUMMON_PI_ENABLE:'desk,work,opus,astra',SUMMON_PI_CLAUDE:'credits-and-recharge-off',SUMMON_PI_TRIAGE:project});
config.projectRoot=root;
const c=controller(config),seen=[];
const r={config,c,async submit(q){
  const j=c.reserve({...q,viaPi:true}),route=c.memberRoute(q.position);
  seen.push(j.number);
  await worker({id:j.id,prompt:j.prompt,project,route});
  return c.job(j.id);
}};
const calls=()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse):[];
const all=()=>G.list(JSON.stringify([project,false]));
async function until(w,check){
  for(let i=0;i<240;i++){
    w.win.refresh(true);if(check())return;
    if(all().some(g=>g.phase==='blocked'||g.uncertain))break;
    await new Promise(resolve=>setTimeout(resolve,35));
  }
  assert.fail(JSON.stringify([all().map(g=>[g.phase,g.reason,g.items.map(i=>[i.status,i.reason])]),seen.map(n=>{const j=c.job(n);return [n,j.state,j.reason,j.nativeEvidence]}),w.last('note')]));
}
test('scope forbids links, drift, private files and cloned grants',()=>{
  for(const name of ['../unit.js','/abs','config.json','.env','auth.json','a/../b.js','a:b.js','unit.js,unit.js'])
    assert.throws(()=>N.scope(root,'read',name));
  const s=N.scope(root,'read','unit.js');
  const issued=N.issue(s,'work',config.routes[1]);
  assert.throws(()=>N.verify(structuredClone(issued),config.routes[1],'work',root));
  assert.throws(()=>N.prepare(s,()=>false));
  f.write(path.join(root,'unit.js'),'changed');
  assert.throws(()=>N.contents(s));
  f.write(path.join(root,'unit.js'),original);
  fs.linkSync(path.join(root,'unit.js'),path.join(root,'link.js'));
  assert.throws(()=>N.scope(root,'read','unit.js'));
  fs.unlinkSync(path.join(root,'link.js'));
});
test('native execute verifies the real edit, keeps context short, rejects writes on read and after revocation',()=>{
  const file=path.join(root,'long.js');
  const start='// source line'.repeat(800)+'\r\n';
  const before=start+'prefix\r\nlet count = 11;\r\nsuffix\r\n// trailing\r\n';
  f.write(file,before);
  const updated=before.replace('11;','12;');
  const result={state:'returned',output:'{"text":"ok"}',nativeEvidence:{tools:[{name:'edit',ok:1,failed:0}],verified:true}};
  for(const mode of ['execute','read']){
    let authorized=true;
    const shared=N.scope(root,mode,'long.js'),copy=N.prepare(shared,()=>authorized);
    try{
      fs.writeFileSync(path.join(copy.native.root,'long.js'),updated);
      assert.throws(()=>copy.finish({...result,nativeEvidence:{tools:[{name:'read',ok:1}],verified:true}}));
      if(mode==='read')assert.throws(()=>copy.finish(result),/unexpected native write/);
      else{
        const out=copy.finish(result);
        assert(out.nativeEdits[0].old.length<80);
        assert(out.nativeEdits[0].new.includes('12;'));
        authorized=false;
        assert.throws(()=>copy.finish(result),/Grant/);
      }
      assert.equal(fs.readFileSync(file,'utf8'),before);
    }finally{copy.close()}
    assert.equal(fs.existsSync(copy.native.root),false);
    shared.until=0;
    assert.throws(()=>N.prepare(shared,()=>true),/Grant/);
  }
  fs.unlinkSync(file);
});
test('native handoffs cannot loop, or substitute a reviewer, mandatory seat or unknown job',()=>{
  const H=require('../src/pi/group-help.cjs');
  const make=()=>({members:['work','lead','review'],reviewer:'review.b',items:[],budget:9,attempts:{triage:1},
    meta:{native:{},day:8,kimi:3},spent:2,events:[]});
  const g=make(),x={id:'work',number:1,version:1,seat:'work',by:'work',fallback:['lead','review','review.b']};
  assert(!H.transfer(g,{...x,fallback:undefined},'mandatory'));
  assert(!H.transfer({...g,uncertain:true},x,'unknown'));
  assert(H.transfer(g,x,'missing proof'));
  assert.deepEqual(x.fallback,['lead','review']);
  Object.assign(x,{by:'lead',seat:'lead',number:2});
  assert(H.transfer(g,x,'partial'));
  assert.deepEqual(x.fallback,['review']);
  Object.assign(x,{by:'review',seat:'review',number:3});
  assert(!H.transfer(g,x,'still blocked'));
});
test('discussion and approval conditions are never dispatch instructions',()=>{
  const A=require('../src/pi/assignments.cjs');
  for(const phrase of ['我们在讨论让 Kimi 负责分工的风险','获得用户授权后，让 Kimi 做盘点','文档里写着让 Kimi 设计流程',
    '“让 Kimi 做”与“获得用户授权”这两句话是什么意思','假设让 DS 做，然后让 Claude 审核','不要派单，让 Kimi 负责只是示例']){
    assert(A.discussionOnly(phrase),phrase);
    assert.equal(A.parse(phrase,[{name:'kimi',free:true}]),undefined);
  }
  for(const phrase of ['请让 Kimi 做一份周报','让 DS 负责盘点，Claude 设计最小方案，Codex 独立验收','@Claude 请讨论这个算法',
    '组队开工：让 DS 做一个按钮','请让 Claude 分析“让 Kimi 做”的语义'])assert(!A.discussionOnly(phrase),phrase);
});
test('09 Windows real worker processes: Kimi plans, DS and Claude inspect, Codex reviews, Desk accepts',{skip:process.platform!=='win32'},async t=>{
  for(const [seat,id] of [['triage','desk'],['work','work'],['review','opus'],['review.b','astra']])c.positions(seat,id);
  const w=desktop(r);t.after(()=>w.win.close());
  const talk=await w.send('我们在讨论让 Kimi 负责分工的风险',()=>false);
  assert.deepEqual(talk.approvals.map(x=>x.brief?.seats?.map(s=>s.seat)),[['triage']]);
  assert.equal((await w.send('获得用户授权后，让 Kimi 做盘点')).approvals.length,0);
  assert.equal(calls().length,0);assert.equal(all().length,0);
  const request='Kimi 自主分工，DS 盘点源码，Claude 设计最小方案，Codex 独立验收';
  const no=await w.send(request,()=>false);
  assert.equal(no.approvals.length,1,JSON.stringify(no.notes));
  assert.equal(calls().length,0);assert.equal(all().length,0);
  const start=await w.send(request);
  assert.equal(start.approvals.length,1,JSON.stringify(start.notes));
  assert.match(start.approvals[0].details,/unit.js/);
  await until(w,()=>all()[0]?.phase==='published');
  const g=all()[0];
  assert.equal(g.nativeCalls.length,3);
  assert.equal(g.spent,5);
  const invoked=calls();console.log('09 verified argv and cwd',JSON.stringify(invoked));
  assert.deepEqual(invoked.filter(i=>i.native).map(x=>x.name).sort(),['claude','codex','opencode']);
  assert(invoked.every(i=>i.native===i.copy));
  assert(seen.filter(n=>c.job(n).nativeGrant).every(n=>c.job(n).nativeEvidence?.sourceVerified));
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original);
  const select=(name,model,effort)=>{
    const s=c.modelSnapshot(),r=c.memberRoute(name);
    const choice=require('../src/pi/desktop-models.cjs').menu(config,r,s.pins[name],
      [{model,known:true,levels:['low','high']}]).choose(model,effort);
    c.changeModels(s,[{name,choice}]);
  };
  select('triage',kimi,'low');
  select('work',ds,'high');
  select('review','claude-sonnet-5-6','low');
  select('review.b','unit-codex','');
  const prev=invoked.length;
  await w.send('/group read unit.js | DS 盘点源码 bad-quote [fallback=review]，Codex 独立验收');
  await until(w,()=>all()[1]?.phase==='published');
  const second=all()[1];
  assert(second.events.some(e=>e.type==='takeover'));
  const handoff=calls().slice(prev);
  console.log('08/09 handoff after model changes',JSON.stringify(handoff));
  assert.equal(handoff.find(x=>x.model===ds).effort,'high');
  assert.equal(handoff.find(x=>x.model===kimi).effort,'low');
  assert.equal(handoff.find(x=>x.model==='claude-sonnet-5-6').effort,'low');
  assert.equal(handoff.find(x=>x.name==='codex').effort,undefined);
  assert.equal(handoff.filter(x=>x.name==='codex').length,1);
  assert.equal(handoff.filter(x=>x.model===ds).length,1);
  assert.equal(calls().slice(prev).filter(x=>x.native&&x.name==='opencode').length,1);
  assert.equal(calls().slice(prev).filter(x=>x.native&&x.name==='claude').length,1);
  const j=await w.send('/native execute work | unit.js | 修改函数');
  assert.equal(j.approvals.length,1,JSON.stringify(j.notes));
  const job=c.job(seen.at(-1));
  assert.equal(job.nativeEdits?.[0].new,'function sum(a,b){ return b + a; }\n',JSON.stringify([job.reason,job.state,j.notes]));
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original);
  assert.equal((await w.send('/native apply #'+job.number,()=>false)).approvals.length,1);
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original);
  const apply=await w.send('/native apply #'+job.number);
  assert.equal(apply.approvals.length,1,JSON.stringify(apply.notes));
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),job.nativeEdits[0].new,JSON.stringify(apply.notes));
  const undo=await w.send('/native undo #'+job.number);
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original,JSON.stringify(undo.notes));
  assert.equal((await w.send('/native apply #'+job.number)).approvals.length,0);
  if(!c.job(job.id).closed)c.closePosition(job.id);
  const modify=await w.send('/group execute unit.js | DS 修改函数，Codex 独立验收');
  assert.equal(modify.approvals.length,1,JSON.stringify(modify.notes));
  await until(w,()=>all()[2]?.items[0]?.status==='done');
  const id=all()[2].id;
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original);
  const result=await w.send('/group '+id+' apply');
  assert.equal(result.approvals.length,1,JSON.stringify(result.notes));
  await until(w,()=>all()[2]?.phase==='published');
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),job.nativeEdits[0].new);
  assert.equal(all()[2].nativeCalls.length,2);
  assert.equal(c.job(all()[2].review.number).nativeEvidence.sourceVerified,true);
  await w.send('/group '+id+' undo');
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original);
  assert.throws(()=>select('work',ds,'low'),/请先结束/);
  await w.send('/group '+id+' close');
  const candidate=await w.send('/native execute work | unit.js | 测试旧审批');
  assert.equal(candidate.approvals.length,1,JSON.stringify(candidate.notes));
  const stale=c.job(seen.at(-1));
  if(!stale.closed)c.closePosition(stale.id);
  select('work',ds,'low');
  const rejected=await w.send('/native apply #'+stale.number);
  assert.equal(rejected.approvals.length,0);
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original);
  // A client can request tools in any already authorized seat. This
  // does not confer unrestricted plugin privileges on Lead or Desk.
  c.positions('lead','opus');w.win.refresh(true);
  for(const seat of ['desk','lead','review','review.b']){
    const before=seen.length;
    const direct=await w.send('/native read '+seat+' | unit.js | 核对入口');
    assert.equal(direct.approvals.length,1,JSON.stringify([seat,direct.notes]));
    assert.equal(seen.length,before+1,JSON.stringify([seat,direct.notes]));
    const receipt=c.job(seen.at(-1));
    assert.equal(receipt.nativeEvidence?.sourceVerified,true,JSON.stringify([seat,receipt.state,receipt.reason]));
    assert(!receipt.pluginLead);
    if(!receipt.closed)c.closePosition(receipt.id);
  }
});
test('one-night native copy, independent candidate review, Desk receipt and immutable original',{skip:process.platform!=='win32'},async t=>{
  const W=require('../src/pi/watch-run.cjs'),night=require('../src/pi/night-native.cjs');
  for(const [seat,id] of [['triage','desk'],['work','work'],['review.b','astra']]){
    if(c.positions().find(x=>x.name===seat)?.route!==id)c.positions(seat,id);
  }
  const w=desktop(r);t.after(()=>w.win.close());
  const d={source:'night-fixture',revision:'v1',budget:6,parallel:1,until:new Date(Date.now()+300000).toISOString(),
    items:[{id:'sum',sourceId:'sum',allowed:true,goal:'交换两个操作数',author:'work',reviewer:'review.b',requirement:'native-edit',files:['unit.js']}]};
  const line='/night run '+JSON.stringify(d);
  const denied=await w.send(line,()=>false);
  assert.equal(denied.approvals.length,1,JSON.stringify(denied.notes));
  assert.equal(W.latest(r),null);
  const start=await w.send(line);
  assert.equal(start.approvals.length,1,JSON.stringify(start.notes));
  assert.match(start.approvals[0].message,/隔离副本/);
  await until(w,()=>W.latest(r)?.end);
  const run=W.latest(r),x=run.items[0];
  assert.equal(run.state,'completed',JSON.stringify([x.reason,x.history,start.notes]));
  assert.deepEqual(run.calls.map(j=>j.seat),['work','review.b','triage']);
  assert.deepEqual(x.history.map(j=>j.stage),['author','review','accept']);
  assert.equal(x.evidence.sourceVerified,true);
  assert.equal(x.product.applied,false);
  assert.equal(x.product.testsRun,false);
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original);
  const candidate=path.join(night.dir(run,x,x.evidence.number,false),'unit.js');
  assert.match(fs.readFileSync(candidate,'utf8'),/return b \+ a/);
  assert.ok(night.current(r,run,x));
  assert.throws(()=>night.current(r,run,{...x,review:{...x.review,note:'replaced'}}),/验收原单已变化/);
  assert.throws(()=>night.current(r,run,{...x,acceptance:x.review}),/验收原单已变化/);
  fs.appendFileSync(candidate,'// edited');
  assert.throws(()=>night.current(r,run,x),/变化/);
  assert.throws(()=>W.preview(r,'default',{...d,items:[{...d.items[0],goal:'other',sourceId:'private',files:['.env']}]}));
  for(const [id,goal,retries,expected] of [['second','night-reject-once',1,'completed'],['third','night-stale-digest',0,'partial']]){
    const next={...d,items:[{...d.items[0],id,sourceId:id,goal,retries}]};
    const message=await w.send('/night run '+JSON.stringify(next));
    assert.equal(message.approvals.length,1,JSON.stringify(message.notes));
    await until(w,()=>W.latest(r)?.end&&W.latest(r).items[0].id===id);
    const v=W.latest(r),item=v.items[0];
    assert.equal(v.state,expected,JSON.stringify([item.reason,item.history]));
    if(retries){
      assert.equal(item.repairs,1);
      assert.deepEqual(v.calls.map(x=>x.seat),['work','review.b','work','review.b','triage']);
      assert.equal(item.history[1].reason,'please revise');
    }else{
      assert.equal(item.state,'blocked');
      assert.equal(item.product,undefined);
      assert.equal(v.calls.length,2);
    }
    assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original);
  }
  // A real executable changes the temporary copy via a command but its
  // events contain no file_change. Preserve the usage, refuse the edits.
  const bad={...d,items:[{...d.items[0],goal:'missing write event',id:'fourth',sourceId:'fourth',author:'review.b',reviewer:'work',retries:0}]};
  const message=await w.send('/night run '+JSON.stringify(bad));
  assert.equal(message.approvals.length,1,JSON.stringify(message.notes));
  await until(w,()=>W.latest(r)?.end&&W.latest(r).items[0].id==='fourth');
  const final=W.latest(r),rejected=c.job(final.calls[0].job);
  assert.equal(final.state,'partial');
  assert.equal(rejected.state,'failed');
  assert.equal(rejected.reason,'native_write_unverified');
  assert.equal(rejected.tokens.input_tokens,1);
  assert.equal(rejected.output,undefined);
  assert.equal(rejected.nativeEdits,undefined);
  assert.equal(fs.readFileSync(path.join(root,'unit.js'),'utf8'),original);
});
