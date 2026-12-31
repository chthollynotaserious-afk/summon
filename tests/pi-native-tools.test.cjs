'use strict';
const {test,after}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const home=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'tools-test-'));
process.env.SUMMON_LOCAL_CONFIG=path.resolve(__dirname,'empty.json');
process.env.CODEX_CLI=path.join(home,'synthetic.exe');
after(()=>fs.rmSync(home,{recursive:true,force:true}));
const project='summon-desktop-opt-in';
const pins=['claude','codex'].map((target,i)=>({target,name:i?'review.b':'review',route:i?'astra':'opus'}));
const {request,inspect,failure}=require('../src/pi/native-tools.cjs');
const {desktopPair}=require('../src/pi/mentions.cjs');
const {execute}=require('../src/pi/ui.cjs');
const api=require('../src/summon.cjs');
test('native tools parse the screenshot lines and retain negative, subset and conditional blocks',()=>{
  assert.deepEqual(request('@Claude @Codex 你们两个看看你们两可以调用的工具',pins).names,['review','review.b']);
  assert.deepEqual(request('@Codex 检查你可以调用的工具',pins).names,['review.b']);
  assert.deepEqual(request('先检查所有接入agent可以调用的配置',pins),{all:true});
  for(const line of ['@Claude @Codex 不要同时开始','只让 @Claude @Codex 检查','如果同意 @Claude @Codex 检查','@Claude @Codex 先检查后再交给别人','@Claude @Codex 先等我确认','@Claude @Codex 只给前者','“@Claude @Codex 检查”']){
    assert.ok(!request(line,pins)&&!desktopPair(line,pins),line);
  }
  assert.equal(desktopPair('先 @Claude 再 @Codex 复核代码',pins).serial,true);
  assert.equal(desktopPair('@Claude @Codex 这段程序是什么？',pins).serial,false);
  assert.equal(failure({error:'chatgpt_login_unconfirmed'}),'client_login');
  assert.equal(failure({error:'stderr placeholder'}),'inspect_original_windows_turn');
});
test('native tools query requires consent even with a local client',async t=>{
  const routes=pins.map(p=>({target:p.target,id:p.route,pinnedReview:p.name,authorized:true,online:true,location:'local'}));
  const spy=t.mock.method(api,'clientInventory',async(_,r)=>r.target+' example');
  const check=yes=>inspect({config:{routes,project},c:{positions:()=>pins}},{all:true},()=>yes,()=>{});
  assert.match(await check(false),/未授权/);assert.equal(spy.mock.callCount(),0);
  assert.match(await check(true),/codex example/);assert.equal(spy.mock.callCount(),2);
});
test('native scope exposes only WebSearch in Claude and web search in Codex',()=>{
  for(const target of ['codex','claude']){
    const q={disposable:true,model:'test',effort:'medium',mode:'raw',prompt:'sample',target,nativeSearch:true};
    const {args}=api.command(q,home);
    if(target==='codex'){
      assert.ok(args.includes('web_search="live"')&&!args.includes('--web-search'));
      assert.ok(args.includes('read-only')&&args.includes('--ignore-user-config'));
      const decode=require('../src/codex.cjs').decode;
      for(const type of ['web_search','command_execution','mcp_tool_call']){
        const events=[{type:'item.completed',item:{type}},{type:'item.completed',item:{type:'agent_message',text:'ok'}},{type:'turn.completed'}];
        assert.equal(decode(q,events).state,type==='web_search'?'returned':'failed');
        assert.equal(decode({...q,nativeSearch:false},events).state,'failed');
      }
    }else{
      assert.equal(args[args.indexOf('--tools')+1],'WebSearch');
      assert.ok(args.includes('--strict-mcp-config')&&args.includes('--restricted'));
    }
    assert.throws(()=>api.command(q,home,null,true));
  }
});
test('native scope in a fully automatic desktop still requires a one-use search confirmation',{skip:process.platform!=='win32'},async()=>{
  const env={SUMMON_PI_ENABLE:'astra,opus',SUMMON_PI_SUBSCRIPTION:'no-overage',SUMMON_PI_WINDOWS:project,
    SUMMON_PI_PIN_FILE:path.join(home,'example'),SUMMON_PI_CLAUDE:'credits-and-recharge-off'};
  const config=require('../src/pi/config.cjs').configure({project,routes:pins.map(p=>({id:p.route,target:p.target,model:'test',effort:'medium',location:'local',pinnedOnly:true,
    readOnlyVerified:true,tools:['text'],billing:'subscription',authorized:true,online:true}))},env);
  const c=require('../src/pi/control.cjs').controller(config);
  for(const p of pins)c.positions(p.name,p.route);
  const sent=[];
  const host={config,c,async submit(q){
    const j=c.reserve({...q,viaPi:true});sent.push(q);
    assert.equal(j.nativeSearch,true);assert.ok(!j.pluginLead);
    return j;
  }};
  const run=yes=>execute(host,'default','@Claude @Codex 原生搜索：合成样例',async msg=>{
    assert.match(msg,/仅本次开放原生网页搜索/);return yes;
  },()=>true,{access:'full',sequence(){}});
  await assert.rejects(run(false),/未授权/);
  assert.equal(c.board().jobs.length,0);
  await run(true);
  assert.equal(sent.length,2);
  assert.throws(()=>c.reserve({...sent[0],viaPi:true}));
  for(const n of [1,2]){
    const j=c.job(n);
    assert(c.claim(j.id)&&c.permit(j.id));
    const result=c.receive(j.id,{state:'returned',output:'prose',searchEvidence:n===1?'event':'completed'});
    assert.equal(result.state,n===1?'failed':'returned');
    if(n===1)assert.equal(result.output,undefined);
  }
});


test('native search distinguishes a completed action from an unpaired request',()=>{
  const read=(target,events)=>api.decode({target,nativeSearch:true},events.map(e=>JSON.stringify(e)).join('\n')).searchEvidence;
  const codex=(action,status)=>read('codex',[{type:'item.completed',item:{type:'web_search',action,status}},
    {type:'item.completed',item:{type:'agent_message',text:'sample'}},{type:'turn.completed'}]);
  assert.equal(codex({type:'search',query:'example'}),'completed');
  assert.equal(codex({type:'search'}),'event');
  assert.equal(codex({type:'search',query:'example'},'failed'),'event');
  const claude=(id,is_error)=>read('claude',[
    {type:'assistant',message:{content:[{type:'tool_use',id:'call',name:'WebSearch'}]}},
    {type:'user',message:{content:[{type:'tool_result',tool_use_id:id,is_error,content:[{text:'https://example.org/'}]}]}},
    {type:'result',subtype:'success',result:'summary'}]);
  assert.equal(claude('call',false),'completed');
  assert.equal(claude('other',false),'event');
  assert.equal(claude('call',true),'event');
});
