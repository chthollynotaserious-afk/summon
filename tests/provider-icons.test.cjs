'use strict';
// Only synthetic files, no CLI launched and no account access.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
test('Provider icons are individually mapped and keep their original color',()=>{
  const ui=fs.readFileSync(path.resolve(__dirname,'../desktop/ui/kit.slint'),'utf8').split('export component Avatar')[1].split('export component Member')[0];
  for(const [provider,art] of Object.entries({codex:'codex',agy:'gemini',claude:'claude',kimi:'kimi',ds:'deepseek'})){
    assert(ui.includes('provider == "'+provider+'" ? @image-url("../../ui/logos/'+art+'.svg")'));
    const file=fs.readFileSync(path.resolve(__dirname,'../ui/logos/'+art+'.svg'));
    assert.match(file.toString(), /<svg/);
  }
  assert(!ui.includes('colorize:'));
});
test('legacy Windows review pins are seat-specific and cannot replace an rc.8 manifest',{skip:process.platform!=='win32'},t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'summon-local-pin-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const project='summon-desktop-opt-in';
  const route={id:'astra',target:'codex',model:'test',effort:'medium',location:'local',pinnedOnly:true,
    readOnlyVerified:true,tools:['text'],billing:'subscription',authorized:true,online:true};
  const env={SUMMON_PI_ENABLE:'astra',SUMMON_PI_SUBSCRIPTION:'no-overage',SUMMON_PI_WINDOWS:project,
    SUMMON_PI_PIN_FILE:path.join(dir,'pins.json')};
  const {configure}=require('../src/pi/config.cjs');
  const check=(change={},options={})=>configure({project,routes:[{...route,...change}]},{...env,...options}).routes[0];
  assert.equal(check().pinnedReview,'review.b');
  for(const change of [{pinnedOnly:false},{readOnlyVerified:false},{tools:['execute']},{globalSwitch:true},{manual:true}]){
    assert.equal(check(change).online,false);
  }
  for(const options of [{SUMMON_PI_PIN_FILE:''},{SUMMON_PI_SUBSCRIPTION:''},{SUMMON_PI_WINDOWS:path.join(dir,'unknown.json')}]){
    const denied=check({pinnedReview:'review.b'},options);
    assert.equal(denied.online,false);
    assert.equal(denied.pinnedReview,undefined);
  }
});

test('local Lead plugins are opt-in by deployment and never inherited from route data',{skip:process.platform!=='win32'},()=>{
  const project='summon-desktop-opt-in',env={SUMMON_PI_ENABLE:'neon',SUMMON_PI_SUBSCRIPTION:'no-overage',
    SUMMON_PI_LOCAL_AGY:project,SUMMON_PI_PIN_FILE:path.resolve('pins.json')};
  const route={id:'neon',target:'agy',model:'gemini-4-neon-medium',effort:'medium',location:'local',
    pluginLead:true,readOnlyVerified:true,tools:['text'],billing:'subscription',authorized:true,online:true};
  const read=opts=>require('../src/pi/config.cjs').configure({project,routes:[route]},{...env,...opts}).routes[0];
  assert.equal(read({}).pluginLead,undefined);
  assert.equal(read({SUMMON_PI_LEAD_PLUGINS:project}).pluginLead,true);
  assert.equal(read({SUMMON_PI_LEAD_PLUGINS:project,SUMMON_PI_SUBSCRIPTION:''}).pluginLead,undefined);
});

test('native CLI plugin settings remain isolated from restricted reviews',t=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'native-lead-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const {command}=require('../src/summon.cjs');
  const q={model:'example',effort:'medium',mode:'raw',prompt:'test',disposable:true};
  const cli=(target,on)=>command({...q,target},path.join(temp,target+on),null,on);
  assert.ok(cli('claude',false).args.includes('--restricted'));
  const claude=cli('claude',true);
  assert.ok(!claude.args.includes('--strict-mcp-config')&&!claude.env.CLAUDE_CODE_SAFE_MODE);
  assert.equal(claude.env.DISABLE_EXTRA_USAGE_COMMAND,'1');
  assert.ok(cli('agy',false).args.includes('--disable-slash-commands'));
  const agy=cli('agy',true);
  assert.ok(!agy.args.includes('--disable-slash-commands')&&!agy.args.includes('--dangerously-skip-permissions'));
  assert.equal(JSON.parse(fs.readFileSync(agy.settings)).useG1Credits,false);
  const codex=require('../src/codex.cjs');
  const events=[{type:'item.completed',item:{type:'mcp_tool_call'}},{type:'item.completed',item:{type:'agent_message',text:'ok'}},{type:'turn.completed'}];
  assert.equal(codex.decode(q,events).state,'failed');
  assert.equal(codex.decode(q,events,true).state,'returned');
});
