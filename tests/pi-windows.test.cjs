'use strict';
// Windows CI and Wine both use an actual Windows Node child per CLI operation.
// The test creates a new project, ledger, private programs and synthetic homes.
// It never asks a real CLI or an OS account store for anything.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'Summon Windows review ')));
const save=(file,obj)=>fs.writeFileSync(file,typeof obj==='string'?obj:JSON.stringify(obj),{mode:0o600});
const mkdir=name=>{const p=path.join(root,name);fs.mkdirSync(p,{recursive:true,mode:0o700});return p};
const win=process.platform==='win32';
const file=path.join(mkdir('Approvals'),'review.json');
const project='five-roles';
const config=path.join(mkdir('Project'),'original.json');
const interpreter=fs.realpathSync.native(process.execPath);
const executable=win?path.join(mkdir('Private Runtime'),'node.exe'):interpreter;
if(win)fs.copyFileSync(interpreter,executable,fs.constants.COPYFILE_EXCL);
const base={location:'local',authorized:true,billing:'subscription',online:true,tools:['text'],readOnlyVerified:true};
const go={...base,pool:'go',pinnedOnly:true,expiresAt:Date.now()+3600000};
const raw={project,routes:[
  {...base,id:'chief',target:'agy',model:'gemini-4-neon-high',effort:'high'},
  {...go,id:'hands',target:'ds',model:'opencode-go/deepseek-v4-pro',effort:'low'},
  {...go,id:'desk',target:'kimi',model:'opencode-go/kimi-k3.2-flash',effort:'medium'},
  {...base,id:'check-a',target:'claude',model:'claude-unit',effort:'medium'},
  {...base,id:'check-b',target:'codex',model:'gpt-unit',effort:'high'}
]};
save(config,raw);
const env={HOME:root,USERPROFILE:root,SUMMON_ROOM_HOME:mkdir('Ledger'),SUMMON_PI_CONFIG:config,
  SUMMON_PI_ENABLE:raw.routes.map(x=>x.id).join(','),SUMMON_PI_SUBSCRIPTION:'no-overage',
  SUMMON_PI_LOCAL_AGY:project,SUMMON_PI_GO:'balance-off',SUMMON_PI_CLAUDE:'credits-and-recharge-off',
  SUMMON_PI_LEVELS:JSON.stringify({[raw.routes[1].model]:['low'],[raw.routes[2].model]:['low','medium']}),
  SUMMON_PI_OPENCODE:interpreter,SUMMON_LOCAL_CONFIG:path.join(root,'NEVER-CONFIG'),
  SUMMON_PROJECT_ROOT:path.dirname(config),SUMMON_PI_WINDOWS:file,SUMMON_TEST_TOKEN:'NEVER-INHERIT',OPENAI_API_KEY:'NEVER-INHERIT',ANTHROPIC_API_KEY:'NEVER-INHERIT',
  CODEX_HOME:path.join(root,'other codex'),CLAUDE_CONFIG_DIR:path.join(root,'other claude')};
for(const key of Object.keys(process.env))if(key.startsWith('SUMMON_'))delete process.env[key];
Object.assign(process.env,env);
const {hash}=require('../src/store.cjs');
const {configure,readConfig}=require('../src/pi/config.cjs');
const {runtime}=require('../src/pi/runtime.cjs');
const {execute}=require('../src/pi/ui.cjs');
const {command,ask}=require('../src/pi/commands.cjs');
const local=require('../src/pi/windows-text.cjs');
const {routeKey}=require('../src/pi/control.cjs');
const yes=async()=>true;
test.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:150}));

function standIn(target){
  const fs=require('node:fs'),path=require('node:path');
  const e=process.env,args=process.argv.slice(2),home=target==='codex'?e.CODEX_HOME:e.CLAUDE_CONFIG_DIR;
  if(!home||e.HOME!==home||e.USERPROFILE!==home||e.SUMMON_ROOM_HOME||e.SUMMON_LOCAL_CONFIG||
    e.SUMMON_PI_CONFIG||e.SUMMON_PI_WINDOWS||e.SUMMON_PROJECT_ROOT||e.SUMMON_TEST_TOKEN||e.OPENAI_API_KEY||e.ANTHROPIC_API_KEY||
    e.NODE_OPTIONS||e.NODE_PATH||target==='codex'&&e.CLAUDE_CONFIG_DIR||target==='claude'&&e.CODEX_HOME)process.exit(70);
  const profile=e.SUMMON_CLI_PROFILE;
  if(!/^summon-(?:turn|account)-/.test(path.basename(process.cwd()))||fs.existsSync(path.join(process.cwd(),'original.json')))process.exit(71);
  const log=(kind,data={})=>fs.appendFileSync(path.join(home,'events'),JSON.stringify({kind,target,profile,pid:process.pid,args,...data})+'\n');
  const mode=fs.readFileSync(path.join(home,'test-mode'),'utf8');
  const email=(mode==='swap'?'wrong':profile)+'@example.invalid';
  const out=x=>console.log(JSON.stringify(x));
  if(target==='claude'&&args.join(' ')==='auth status --json'){
    log('account');
    if(mode==='pause'){
      const until=Date.now()+12000,wait=new Int32Array(new SharedArrayBuffer(4));
      while(!fs.existsSync(path.join(home,'release'))&&Date.now()<until)Atomics.wait(wait,0,0,40);
    }
    out({email,loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:mode==='free'?'free':'pro'});
  }else if(target==='codex'&&args.join(' ')==='app-server'){
    require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
      const {id,method,params}=JSON.parse(line);
      if(method==='initialize')out({id,result:{userAgent:'synthetic'}});
      else if(method==='account/read'&&params.refreshToken===false){
        log('account');
        out({id,result:{account:{type:'chatgpt',email,planType:mode==='free'?'free':'plus'}}});
      }else if(method!=='initialized')process.exit(72);
    });
  }else{
    const input=fs.readFileSync(0,'utf8');
    log('turn',{input});
    const model=mode==='wrong-model'?'unrequested':args[args.indexOf('--model')+1];
    const answer=mode==='echo'?email+' '+home:target+' acknowledged '+profile;
    console.error('NEVER-PUBLISH '+email+' '+input);
    if(target==='codex'){
      out({type:'item.completed',item:{type:'agent_message',text:answer}});
      out({type:'turn.completed',usage:{output_tokens:3},model,profile});
    }else{
      out({type:'result',subtype:'success',result:answer,usage:{output_tokens:4},
        model,profile,effort:args[args.indexOf('--effort')+1],num_turns:1});
    }
  }
}
const clients=['claude','codex'].map((target,i)=>{
  const profile=i?'blue':'green',home=mkdir('Home '+profile);
  const script=path.join(mkdir('Approved programs'),target+' stand in.cjs');
  save(script,'('+standIn.toString()+')("'+target+'")');
  save(path.join(home,'test-mode'),'ok');
  return {route:raw.routes[i+3].id,target,position:i?'review.b':'review',profile,home,executable,script,
    accountSha256:hash(profile+'@example.invalid')};
});
const [a,b]=clients,manifest={version:1,project,clients};
save(file,manifest);
const events=c=>{
  const log=path.join(c.home,'events');
  return fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split(/\n/).map(x=>JSON.parse(x)):[];
};
const turns=c=>events(c).filter(x=>x.kind==='turn');
const operator=(args,input)=>spawnSync(interpreter,[path.resolve(__dirname,'../scripts/pi-windows.cjs'),...args],
  {encoding:'utf8',input,timeout:45000,windowsHide:true});
async function finish(c,id){
  const until=Date.now()+40000;
  while(Date.now()<until){
    const j=c.job(id);
    if(!['reserved','running'].includes(j.state))return j;
    await delay(80);
  }
  assert.fail('worker did not issue a terminal receipt for '+id);
}
test('project flags alone cannot supply a Windows capability. Linux and Go keep their own gates',()=>{
  const forged={...raw,routes:raw.routes.map(r=>({...r,windowsText:true}))};
  const disabled=configure(forged,{...env,SUMMON_PI_WINDOWS:''});
  assert.ok(disabled.routes.slice(3).every(x=>!x.online&&!x.windowsText));
  assert.ok(disabled.routes.slice(0,3).every(x=>x.online&&!x.windowsText));
  const linux={...raw.routes[4],location:'linux'};
  assert.equal(configure({project,routes:[linux]},{...env,SUMMON_PI_LINUX:project}).routes[0].online,process.platform==='linux');
  if(!win)assert.throws(()=>local.inspect(env),/Windows required/);
  assert.equal(local.fingerprint('Blue@EXAMPLE.invalid'),b.accountSha256);
});
test('Windows local review, five seats, approved programs and isolated accounts',{skip:!win},async t=>{
  const original=fs.readFileSync(config);
  assert.ok(readConfig().routes.slice(3).every(x=>!x.online));
  const preview=operator(['review']);
  assert.equal(preview.status,0,preview.stderr);
  const {view,proof}=local.inspect().review;
  assert.ok(preview.stdout.includes(proof)&&preview.stdout.includes(hash(original)));
  assert.equal(view[0].exeSha256,hash(fs.readFileSync(interpreter)));
  assert.equal(view[1].scriptSha256,hash(fs.readFileSync(b.script)));
  assert.doesNotMatch(preview.stdout,/@example\.invalid|NEVER-INHERIT/);
  assert.equal(operator(['fingerprint'],'BLUE@example.invalid\n').stdout.trim(),b.accountSha256);
  assert.throws(()=>local.trust('0'.repeat(64)),/review/);
  assert.equal(operator(['trust',proof]).status,0);
  assert.throws(()=>local.trust(proof),/EEXIST/);
  const doctor=spawnSync(interpreter,[path.resolve(__dirname,'../scripts/pi-doctor.cjs'),'--json'],
    {encoding:'utf8',timeout:45000,windowsHide:true});
  assert.doesNotMatch(doctor.stdout,/@example\.invalid|NEVER-|PI_WINDOWS|\.exe|\.cjs|stand in|--model|Home blue|Home green/);
  const report=JSON.parse(doctor.stdout);
  assert.equal(report.externalCalls,0);
  assert.ok(report.routes.slice(3).every(x=>x.login==='UNVERIFIED'&&x.protocol==='windows-text'&&x.reason==='eligible'));
  assert.equal(events(a).length+events(b).length,0);
  const r=runtime(readConfig()),{c}=r;
  const say=(line,confirm=yes)=>command(r,line,confirm);
  const chat=(line,confirm=yes)=>execute(r,'default',line,confirm,()=>true);
  const terminal=async(line,confirm=yes)=>JSON.parse(await ask(r,line,confirm));
  const flags=r.config.routes.map(x=>x.online?x.id:x.blocker);
  assert.deepEqual(flags,raw.routes.map(x=>x.id));
  for(const id of ['claude','codex']){
    assert.match(await say('quota '+id),/暂不可用/);
    assert.ok(!configure(raw,{...env,SUMMON_PI_SUBSCRIPTION:''}).routes.find(r=>r.target===id).online);
  }
  assert.equal(configure(raw,{...env,SUMMON_PI_CLAUDE:''}).routes[3].blocker,'verify_credits');
  for(const [seat,id] of [['lead','chief'],['work','hands'],['triage','desk']])await say('slot set '+seat+' '+id);
  for(const who of clients){
    const bind='slot set '+who.position+' '+who.route;
    await assert.rejects(say(bind,async()=>false),/confirmation/);
    await say(bind,async msg=>{assert.ok(msg.includes('profile '+who.profile));return true});
  }
  assert.deepEqual(c.positions().map(p=>p.state),Array(5).fill('idle'));
  assert.deepEqual(c.status().routes.map(x=>x.state),Array(5).fill('idle'));
  assert.throws(()=>c.positions('work.b',a.route));
  assert.throws(()=>c.positions('review',b.route));
  assert.throws(()=>c.reserve({position:'review',prompt:'unconfirmed'}),/confirmation/);
  assert.throws(()=>c.reserve({target:'codex',location:'local',reason:'local-cli',prompt:'unconfirmed'}));
  await assert.rejects(chat('@Review denied',async()=>false));
  assert.equal((await terminal('@Review.b denied',async()=>false)).state,'blocked');
  assert.equal(events(a).length+events(b).length,0);
  await t.test('a discussion can ask the approved program for another level, in its argv and nowhere else',async()=>{
    const route=r.config.routes.find(x=>x.id===a.route),ask=effort=>local.send(r.config.project,route,
      {signal:new AbortController().signal,permit:()=>true,preflight:()=>true,prompt:'tier check',effort});
    const before=turns(a).length;
    const raised=await ask('xhigh');
    assert.equal(raised.state,'returned',JSON.stringify(raised));
    const plain=await ask(undefined);
    assert.equal(plain.state,'returned',JSON.stringify(plain));
    const [first,second]=turns(a).slice(before).map(x=>x.args[x.args.indexOf('--effort')+1]);
    assert.deepEqual([first,second,raised.provider.effort,route.effort],['xhigh','medium','xhigh','medium']);
    fs.rmSync(path.join(a.home,'events'),{force:true});
  });
  await t.test('two real worker processes, UTF-8 stdin, no ambient account, exact tickets and no redelivery',async()=>{
    for(const who of clients){
      const line='@'+who.position+' 核对金额 $ 42 & echo "原文"';
      let prompts=0;
      const confirm=async(msg,details)=>{
        prompts++;
        assert.ok(msg.includes(who.route)&&msg.includes('profile '+who.profile)&&msg.includes(line));
        if(details)assert.ok(details.includes(line));
        return true;
      };
      const before=c.board().jobs.length;
      if(who===a)await chat(line,confirm);else await terminal(line,confirm);
      assert.equal(prompts,1);
      const j=await finish(c,before+1);
      assert.equal(j.state,'returned',JSON.stringify([j.state,j.reason]));
      assert.equal(j.output,who.target+' acknowledged '+who.profile);
      assert.deepEqual([j.route,j.position,j.target,j.profile,j.source,j.location],
        [who.route,who.position,who.target,who.profile,'windows-cli','local']);
      assert.equal(j.provider.model,raw.routes[before+3].model);
      assert.ok(j.dispatched&&j.tokens.output_tokens>0);
      assert.doesNotMatch(JSON.stringify(j),/NEVER-|@example\.invalid|Home blue|Home green|--model|stand in\.cjs|核对金额/);
      assert.deepEqual(events(who).map(x=>x.kind),['account','turn']);
      const [{pid,input,args}]=turns(who);
      assert.ok(pid!==process.pid&&input===line&&!args.join(' ').includes('原文'));
      assert.deepEqual(args,view[before].args);
      if(who===a){
        for(const flag of ['--restricted','--strict-mcp-config','--disable-slash-commands','--no-session-persistence'])assert.ok(args.includes(flag));
        assert.equal(args[args.indexOf('--tools')+1],'');
        assert.equal(args[args.indexOf('--max-turns')+1],'1');
        assert.equal(args[args.indexOf('--effort')+1],j.effort);
      }else{
        for(const flag of ['--json','--ephemeral','--ignore-user-config','--ignore-rules','forced_login_method="chatgpt"'])assert.ok(args.includes(flag));
        assert.equal(args[args.indexOf('--sandbox')+1],'read-only');
        assert.ok(args.includes('model_reasoning_effort="'+j.effort+'"'));
      }
      await assert.rejects(say('slot drop '+who.position),/busy/);
      const reopened=runtime(readConfig());
      assert.deepEqual(await reopened.recover(),[]);
      assert.equal(reopened.c.job(j.id).digest,j.digest);
      assert.ok((await command(reopened,'check '+j.number,yes)).includes(j.output));
      assert.equal(turns(who).length,1);
      await say('close '+j.number);
    }
  });
  await t.test('one account changes in the same directory or ceases to be a subscription',async()=>{
    for(const who of clients){
      save(path.join(who.home,'test-mode'),who===a?'swap':'free');
      const j=await finish(c,(await terminal('@'+who.position+' account-guard')).id);
      assert.equal(j.state,'blocked');
      assert.equal(j.reason,'windows_account_unverified');
      assert.ok(!j.dispatched);
      assert.equal(turns(who).length,1);
      save(path.join(who.home,'test-mode'),'ok');
    }
  });
  await t.test('configuration drift during account validation does not release the text',async()=>{
    const before=events(a).length;
    save(path.join(a.home,'test-mode'),'pause');
    const start=await terminal('@review fresh account check');
    const until=Date.now()+20000;
    while(events(a).length===before&&Date.now()<until)await delay(50);
    assert.equal(events(a).length,before+1);
    fs.appendFileSync(file,'\n');
    save(path.join(a.home,'release'),'release');
    const j=await finish(c,start.id);
    assert.equal(j.state,'blocked');
    assert.equal(j.reason,'windows_review_unavailable_or_changed');
    assert.ok(!j.dispatched);
    assert.equal(turns(a).length,1);
    save(file,manifest);
  });
  await t.test('invalid model or private account data cannot become an accepted receipt',async()=>{
    for(const who of clients){
      save(path.join(who.home,'test-mode'),who===a?'wrong-model':'echo');
      const j=await finish(c,(await terminal('@'+who.position+' reply-guard')).id);
      assert.equal(j.state,'failed');
      assert.equal(j.reason,'cli_invalid_receipt');
      assert.ok(j.dispatched&&!j.output);
      assert.doesNotMatch(JSON.stringify(j),/NEVER-|@example\.invalid|Home blue|Home green|--model|stand in\.cjs|reply-guard/);
      assert.equal(turns(who).length,2);
      save(path.join(who.home,'test-mode'),'ok');
    }
  });
  await t.test('program, path, arguments, account, project and approval drift fail closed',async()=>{
    const count=()=>events(a).length+events(b).length;
    const start=count();
    for(const item of [{home:b.home},{script:b.script},{executable:'cmd.exe'},{accountSha256:b.accountSha256},
      {args:['--dangerously-skip-permissions']},{position:'lead'}]){
      save(file,{...manifest,clients:[{...a,...item},b]});
      assert.ok(readConfig().routes.slice(3).every(r=>!r.online));
      assert.throws(()=>local.trust(proof));
    }
    save(file,manifest);
    const shell=path.join(root,'cmd.exe');
    save(shell,'synthetic');
    save(file,{...manifest,clients:[{...a,executable:shell,script:undefined}]});
    assert.throws(()=>local.inspect(),/shell clients forbidden/);
    save(file,manifest);
    const other=path.join(root,'hard link.cjs');
    fs.linkSync(a.script,other);
    assert.throws(()=>local.inspect(),/invalid client file/);
    fs.unlinkSync(other);
    const forbidden=path.join(path.dirname(config),'mapping.json');
    save(forbidden,manifest);
    assert.throws(()=>local.inspect({...env,SUMMON_PI_WINDOWS:forbidden}),/outside the project/);
    const git=mkdir(path.join('Approvals','.git'));
    save(path.join(git,'HEAD'),'ref: refs/heads/main');
    assert.throws(()=>local.inspect(),/outside repositories/);
    fs.unlinkSync(path.join(git,'HEAD'));
    const size=fs.statSync(executable).size;
    fs.appendFileSync(executable,'tampered');
    assert.ok(readConfig().routes.slice(3).every(r=>!r.online));
    await assert.rejects(terminal('@review changed',assert.fail),/unavailable_or_changed/);
    fs.truncateSync(executable,size);
    const program=fs.readFileSync(b.script);
    fs.appendFileSync(b.script,'\n// changed');
    assert.throws(()=>local.trust(proof));
    await assert.rejects(chat('@review.b changed',assert.fail),/unavailable_or_changed/);
    fs.writeFileSync(b.script,program);
    const jobs=c.board().jobs.length;
    assert.match(await chat('@review changed during review',async()=>{
      save(config,{...raw,budget:100});return true;
    }),/unavailable_or_changed/);
    fs.writeFileSync(config,original);
    const seal=routeKey(r.config.routes[3]);
    assert.match(await chat('@review revoke before sending',async()=>{
      local.revoke();local.trust(proof);return true;
    }),/unavailable_or_changed/);
    assert.notEqual(routeKey(readConfig().routes[3]),seal);
    assert.equal(count(),start);
    assert.equal(c.board().jobs.length,jobs);
    const at=Date.now()-100;
    require('../src/pi/quota.cjs').save('codex',project,'fixture',[{id:'weekly',remaining:.07,resetAt:at+600000}],at);
    assert.equal(c.status().codexQuota,null);
    assert.equal(c.status().routes.find(x=>x.target==='codex').quota.available,'UNKNOWN');
    assert.ok(c.board().blockedTargets.includes('codex'));
    assert.equal(operator(['revoke']).status,0);
    assert.ok(readConfig().routes.slice(3).every(x=>!x.online&&!x.windowsText));
    assert.ok(readConfig().routes.slice(0,3).every(x=>x.online));
    const blocked=runtime(readConfig());
    blocked.submit=assert.fail;
    assert.match(await ask(blocked,'@Claude no fallback',assert.fail),/分步|澄清/);
    assert.deepEqual(fs.readFileSync(config),original);
  });
});
