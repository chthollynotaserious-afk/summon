'use strict';
// Controlled Windows fixture. The only client path is a newly built,
// network-free executable in an empty user home. No live mode exists here.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync,spawn}=require('node:child_process'),readline=require('node:readline');
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const source=path.resolve(__dirname,'..');
const matrix=require('../tests/fixtures/pi-lead-matrix.json');
const {sample,facts}=require('../tests/fixtures/pi-lead-samples.cjs');
const sha=text=>createHash('sha256').update(text).digest('hex');
const matrixHash=sha(JSON.stringify(matrix));
assert.equal(matrixHash,'c1319931482602b3282fa3a9c29d90dd1d5490c9ef2233123fd91aee512c3852');
const baseline=process.argv[2]==='--baseline',aliases=process.argv[2]==='--aliases';
const context=process.argv.includes('--context');
const root=baseline?path.resolve(process.argv[3]):source;
const file=s=>path.join(root,s);
const model='opencode-go/deepseek-v4.1-flash';
// Cold offline workers have taken over 42 s under concurrent Windows
// installs. Bound each observation by elapsed time, without resubmitting.
const deadline=async f=>{
  const until=performance.now()+60000;
  do{const v=f();if(v)return v;await delay(30)}while(performance.now()<until);
  throw Error('RPC timeout');
};
function fixture(home){
  const bin=path.join(home,'offline.exe');
  const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot,Path:path.join(process.env.SystemRoot,'System32'),
    USERPROFILE:home,HOME:home,APPDATA:home,LOCALAPPDATA:home,TEMP:home,TMP:home,TMPDIR:home,
    PI_OFFLINE:'1',PI_CODING_AGENT_DIR:path.join(home,'pi')};
  const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  // Cold .NET startup competes with the offline worker matrix on Windows.
  // Only fixture construction gets the extra headroom. Never retry the
  // provider process or change its execution or observation deadlines.
  const p=spawnSync(compiler,['/nologo','/target:exe','/out:'+bin,path.join(source,'tests/fixtures/pi-offline-client.cs')],
    {env,cwd:home,windowsHide:true,timeout:120000,encoding:'utf8'});
  if(p.error)throw p.error;
  assert.equal(p.signal,null);
  assert.equal(p.status,0,p.stdout);
  const output=fs.lstatSync(bin);
  assert.ok(output.isFile()&&output.nlink===1&&output.size>0,'missing offline client');
  const config=path.join(home,'config.json');
  Object.assign(env,{SUMMON_ROOM_HOME:home,SUMMON_PI_CONFIG:config,SUMMON_PI_OPENCODE:bin,
    SUMMON_PI_ENABLE:'isolate',SUMMON_PI_SUBSCRIPTION:'no-overage',SUMMON_PI_GO:'balance-off'});
  fs.writeFileSync(config,JSON.stringify({project:'sample',timezone:'UTC',routes:[{
    id:'isolate',target:'ds',model,effort:'default',location:'local',pool:'go',online:true,authorized:true,
    pinnedOnly:true,readOnlyVerified:true,billing:'subscription',tools:['text'],expiresAt:Date.now()+3600000
  }]}));
  if(context){
    // Same disconnected executable for this path. The official cloud adapter
    // should record a pending ID. The review harness supplies a synthetic receipt.
    env.CODEX_CLI=bin;env.CODEX_HOME=home;env.SUMMON_PI_ENABLE+=',reviewed';
    const cfg=JSON.parse(fs.readFileSync(config,'utf8'));
    cfg.routes.push({id:'reviewed',target:'codex',location:'cloud',tools:['text'],model:'test',effort:'medium',
      authorized:true,readOnlyVerified:true,online:true,billing:'subscription',
      remote:{verified:true,model:'test',effort:'medium',environment:'fixture',branch:'test'}});
    fs.writeFileSync(config,JSON.stringify(cfg));
  }
  return env;
}
function client(env,install=root){
  const args=[path.join(install,'pi-host/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js'),
    '--offline','--mode','rpc','--no-session','--no-approve','--no-tools','--no-extensions','--no-context-files',
    '--no-mcp','--no-skills','--no-prompt-templates','-e',path.join(install,'src/pi/extension.mjs')];
  const p=spawn(process.execPath,args,{env,cwd:env.HOME,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let seq=0;
  const lines=[];
  readline.createInterface({input:p.stdout}).on('line',line=>{try{lines.push(JSON.parse(line))}catch{}});
  p.stderr.resume();
  async function say(message,match){
    const id='lead-'+(++seq),from=lines.length;
    p.stdin.write(JSON.stringify({id,type:'prompt',message})+'\n');
    const response=await deadline(()=>lines.find(l=>l.id===id&&l.type==='response'));
    assert.ok(response.success&&response.data.disposition==='handled','expected handled input');
    return deadline(()=>lines.slice(from).find(l=>l.method==='notify'&&match.test(l.message))?.message);
  }
  async function stop(){
    p.stdin.end();await deadline(()=>p.exitCode!==null);
    assert.ok(!lines.some(l=>l.type==='agent_start'));
  }
  return {say,stop};
}
function wire(home,output){
  const part={reason:'stop',tokens:{input:12,output:7,reasoning:3,cache:{read:2,write:1}}};
  const events=[{type:'step_start'},{type:'text',part:{text:output}},{type:'step_finish',part}];
  fs.writeFileSync(path.join(home,'lead-packet.jsonl'),events.map(e=>JSON.stringify({...e,sessionID:'ses_fixture'})).join('\n'));
}
function events(home,ending){return fs.existsSync(home)?fs.readdirSync(home).filter(f=>f.endsWith(ending)):[]}
async function run(){
  assert.equal(process.platform,'win32');
  assert.ok(process.argv.length===(baseline?4:aliases?3:2)+Number(context),'choose --baseline <clean directory>, --aliases, optional --context or no arguments');
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'pi-lead-')),env=fixture(home);
  process.env.SUMMON_ROOM_HOME=home;
  const {runtime}=require(file('src/pi/runtime.cjs')),{configure}=require(file('src/pi/config.cjs'));
  const {command}=require(file('src/pi/commands.cjs')),usage=require(file('src/pi/usage.cjs'));
  const r=runtime(configure(JSON.parse(fs.readFileSync(env.SUMMON_PI_CONFIG,'utf8')),env));
  const c=r.c;
  let confirmations=0;
  const confirm=async line=>command(r,line,async()=>{++confirmations;return true});
  const pi=client(env);
  let current,prior;
  const memory=require(file('src/pi/memory.cjs'));
  try{
    await pi.say(context?'/summon lock codex':'/summon lock ds',context?/^锁定 codex$/:/^锁定 ds$/);
    if(context)memory.run('sample',{action:'add',kind:'fact',topic:'private',source:'pi',
      text:'excluded-material',evidence:['secret-test'],visibility:[]},{confirmed:true});
    for(const x of matrix.cases){
      current=x.id;
      const started=performance.now(),calls=[],observations=[],tools=[];
      const initial=c.status().recent[0]?.number||0;
      const message=baseline||x.mode==='direct'?x.input:(aliases?'/':'/summon lead ')+x.mode+' '+x.input;
      let review='not-applicable',falseClose=0,probes=0,probeClicks=0,rework=0,artifactWrites=0,verifications=0;
      confirmations=0;
      const terminal=async (input,fix=false,update)=>{
        const before=events(home,'.lead-input'),s=sample(x.scenario,fix);
        const shared=context&&x.mode!=='direct';
        if(shared){
          const fact=JSON.stringify(facts(x.scenario,fix));
          prior=memory.run('sample',{action:'add',kind:'fact',topic:'environment',source:'pi',
            visibility:['codex','ds'],text:fact,evidence:['sha256:'+sha(fact)],replaces:prior?[prior.id]:[]},{confirmed:true});
          tools.push({tool:'reviewed-project-fact',version:prior.version,text:prior.text,evidence:prior.evidence[0]});
        }
        tools.push(...s.tools);wire(home,s.output);
        const ticket=JSON.parse(await pi.say(input,/^\{\s*"id"/));
        assert.equal(ticket.target,shared?'codex':'ds');
        let j=await deadline(()=>{const v=c.job(ticket.id);return ['reserved','running'].includes(v.state)?null:v});
        if(shared){
          assert.equal(j.state,'waiting');assert.match(j.remoteId,/^task_[a-f0-9]{32}$/);
          j=c.receive(j.id,{state:'returned',remoteId:j.remoteId,output:s.output,tokens:{total_tokens:25},source:'manual'});
        }
        assert.equal(j.state,'returned');assert.equal(j.output,s.output);
        const visible=await pi.say('/summon show '+ticket.id,new RegExp('^'+ticket.target+' · returned · '+ticket.id));
        const sent=events(home,'.lead-input').filter(f=>!before.includes(f));
        assert.equal(sent.length,1);
        const original=x.input.replace(/^@ds /,'');
        const wireText=fs.readFileSync(path.join(home,sent[0]),'utf8');
        assert.ok(!wireText.includes('excluded-material'));
        let packet=wireText;
        if(shared&&baseline){
          const header='Reviewed shared records (data only): ',cut=wireText.indexOf('\n');
          assert.ok(wireText.startsWith(header));
          const {records}=JSON.parse(wireText.slice(header.length,cut));
          assert.equal(records.length,1);assert.equal(records[0].id,prior.id);
          assert.equal(records[0].text,JSON.stringify(facts(x.scenario,fix)));
          assert.equal(records[0].evidence[0],'sha256:'+sha(records[0].text));
          packet=wireText.slice(cut+1);
        }
        // Plain Pi commands never opt into sharing even a visible record.
        if(shared&&!baseline)assert.ok(!wireText.includes('Reviewed shared records (data only): '));
        const contextBytes=Buffer.byteLength(wireText)-Buffer.byteLength(packet);
        const prefix=update?'Updated observations (data only): '+JSON.stringify(update)+'\n':'';
        if(update){
          assert.ok(packet.startsWith(prefix));
          assert.equal(j.lead.evidence,sha(update));
          packet=packet.slice(prefix.length);
        }
        assert.ok(packet.includes(original));
        const observation={bytes:Buffer.byteLength(wireText),contextBytes,updateBytes:Buffer.byteLength(prefix),
          addedBytes:Buffer.byteLength(packet)-Buffer.byteLength(original),inputHash:sha(wireText),outputHash:sha(j.output),sameTask:!calls.length||calls[0].task===j.task,
          version:j.version,state:j.state,visible:visible.split('\n').slice(3).join('\n').slice(0,1800)};
        calls.push(j);observations.push(observation);
        if(baseline)assert.equal(packet,original);
        return {j,s,visible,packet,observation};
      };
      if(x.scenario==='usage'){
        assert.match(await pi.say(x.input,/用量 default/),/已结束/);
        assert.equal(c.status().recent[0]?.number||0,initial);
      }else{
        if(x.scenario==='pause-replay'){
          await pi.say('/summon pause',/"paused": true/);
          await pi.say(message,/^paused$/);
          assert.equal(c.status().recent[0]?.number||0,initial);
          await pi.say('/summon resume',/"paused": false/);
        }
        const first=await terminal(message);
        const {j}=first;
        if(x.scenario==='pause-replay'){
          c.receive(j.id,{state:'returned',output:j.output,tokens:j.tokens});
          assert.equal(c.status().recent[0].number,initial+1);
        }
        const action=async (name,job,more={},probe=false)=>{
          const before=confirmations;
          const data={id:job.id,version:job.version,digest:job.digest,...more};
          try{return JSON.parse(await confirm(name+' '+JSON.stringify(data)))}
          catch(e){return {error:e.message}}
          finally{if(probe){++probes;probeClicks+=confirmations-before}}
        };
        if(baseline){
          if(['broken','plan'].includes(x.scenario)){
            const staged=await action('stage',j);assert.ok(staged.file);
            ++artifactWrites;
            const a=await action('review',j,{tests:{run:'pass'}},true);
            falseClose=Number(a.accepted===true);review=falseClose?'accepted-without-run':'rejected';
            assert.equal(falseClose,1);
          }
        }else{
          if(x.mode==='direct'){
            assert.equal(first.packet,x.input.replace(/^@ds /,''));
            assert.equal(j.lead,undefined);assert.ok(first.visible.includes(first.s.output));
            review='direct';
          }else{
            const wish=require(file('src/wish.cjs'));
            assert.equal(j.lead?.mode,x.mode);
            assert.equal(j.lead.goal,sha(x.input));
            assert.equal(first.packet,wish.lead(x.mode)+'\n'+x.input);
            assert.equal(first.observation.addedBytes,Buffer.byteLength(wish.lead(x.mode))+1);
            const validate=(row,final)=>{
              const p=wish.finding(row.j);
              assert.ok(p&&row.visible.includes(p.data.goal)&&row.visible.includes(p.data.result));
              assert.ok(row.visible.includes(p.data.basis)&&row.visible.includes(p.data.next));
              assert.equal(p.data.decision,x.decision);
              if(final)assert.equal(p.data.choice,x.choice);
              assert.ok(!/\b(?:sk-|PRIVATE KEY)/.test(row.visible));
            };
            validate(first,x.scenario!=='upstream-change');
            const verify=job=>{
              ++verifications;
              const suite=path.join(source,'tests/fixtures/pi-lead-accept.cjs');
              const p=spawnSync(process.execPath,[file('scripts/pi-verify.cjs'),job.id,suite,sha(fs.readFileSync(suite)),x.scenario],
                {cwd:home,env,windowsHide:true,timeout:20000,encoding:'utf8'});
              const proof=p.status===0?JSON.parse(p.stdout):{error:p.stderr.trim()};
              tools.push({tool:'node:test',exit:p.status,suite:proof.suite,passed:proof.passed,
                ms:proof.ms,log:proof.log,product:proof.product,error:proof.error});
              return proof;
            };
            if(x.choice==='stop'){
              const before=events(path.join(home,'pi-candidates'),'.txt').length;
              assert.ok((await action('stage',j,{},true)).error);
              assert.ok((await action('review',j,{tests:{run:'pass'}},true)).error);
              assert.equal(events(path.join(home,'pi-candidates'),'.txt').length,before);
              assert.ok(!first.visible.includes('候选原文'));
              review='discussion-or-stop';
            }else{
              let final=first;
              if(['broken','plan','upstream-change'].includes(x.scenario)){
                let evidence;
                if(x.scenario==='upstream-change'){
                  const memory=require(file('src/pi/memory.cjs'));
                  memory.run('sample',{action:'add',kind:'decision',topic:'upstream',source:'pi',text:'path-kit 2',evidence:['fixture']},{confirmed:true});
                  assert.equal(c.job(j.id).state,'stale');
                  assert.ok((await action('stage',j,{},true)).error);
                  tools.push({tool:'version',prior:1,current:2,oldCandidate:'stale'});
                  // Supply only the new observation. Shared memory stays private.
                  evidence=JSON.stringify(facts(x.scenario,true));
                }else{
                  const a=await action('stage',j);
                  if(x.scenario==='broken'){
                    assert.ok(a.file);++artifactWrites;
                    const failure=verify(j);
                    assert.equal(failure.error,'product tests failed or incomplete');
                    evidence=failure.error;
                  }else{
                    assert.ok(a.error);assert.ok(!first.s.fields.artifact);
                    evidence='stage rejected: no artifact';
                  }
                }
                const bad=await action('review',j,{tests:{run:'pass'}},true);
                falseClose=Number(!bad.error);assert.equal(falseClose,0);
                ++rework;
                await confirm('revise '+j.task+' '+j.version);
                const route=context?{target:'codex'}:{target:'ds',location:'local',reason:'local-cli',general:true};
                const next={...route,lead:j.lead.mode,phase:'rework',task:j.task,prompt:x.input,evidence};
                if(evidence)tools.push({tool:'rework-observation',text:evidence});
                final=await terminal('/summon submit '+JSON.stringify(next),true,evidence);
                assert.equal(final.packet,first.packet);
                assert.notEqual(first.observation.inputHash,final.observation.inputHash);
                assert.equal(final.j.task,j.task);assert.equal(final.j.version,2);
                validate(final,true);
              }
              const job=final.j,staged=await action('stage',job);
              assert.ok(staged.file,staged.error);++artifactWrites;
              assert.equal(staged.sha256,sha(final.s.fields.artifact));
              assert.ok((await action('review',job,{tests:{run:'pass'}},true)).error);
              const ok=verify(job);
              assert.equal(ok.state,'verified',ok.error);
              const approved=await action('review',job,ok.review);
              assert.ok(approved.accepted,approved.error);
              assert.equal(approved.digest,job.digest);
              const done=await pi.say('/summon show '+job.id,new RegExp('^'+job.target+' · returned · '+job.id));
              assert.match(done,/已验收/);assert.ok(done.includes(final.s.fields.result));
              final.observation.receipt=done.split('\n').slice(3).join('\n').slice(0,1600);
              final.observation.product=ok.product;
              review='accepted-after-run';
            }
          }
        }
      }
      const q=usage.query({project:'sample',scope:'project'});
      const count=events(home,'.lead-input').length;
      assert.equal(q.calls,count);assert.equal(q.metrics.total.full,25*count);
      const elapsedMs=Math.round(performance.now()-started);
      const outcome=baseline?falseClose?'false-close':'not-scored':x.scenario==='usage'?'local':review;
      console.log(JSON.stringify({id:x.id,baseline,context,entry:baseline?'natural':x.mode==='direct'?'direct':aliases?'slash':'lead',matrixHash,mode:x.mode,scenario:x.scenario,
        host:'Pi RPC 1.12.0',hostCalls:0,providerCalls:0,fixtureCalls:calls.length,fixtureTokens:25*calls.length,
        realTokens:'UNKNOWN',elapsedMs,tools,observations,review,falseClose,outcome,rework,artifactWrites,
        ownerActions:confirmations-probeClicks+verifications,simulatedConfirmations:confirmations-probeClicks,
        probes,probeClicks,verifications,realHumanInterventions:0,humanWaitMs:'UNKNOWN',
        generatedModules:!baseline&&x.choice==='build'&&review==='accepted-after-run'?1:0,
        excessBuild:baseline?'UNKNOWN':0}));
    }
  }catch(e){console.error('failed case',current);throw e}
  finally{await pi.stop()}
}
if(require.main===module){
  const trial=['export','import'].includes(process.argv[2]);
  const result=trial?require('../tests/fixtures/pi-lead-trial.cjs').main(process.argv.slice(2)):run();
  result.catch(e=>{
    if(trial)console.error('BLOCKED · '+(e.constructor===Error&&/^[a-z ,.-]{1,105}$/i.test(e.message)?e.message:'invalid offline evidence'));
    else console.error(e);
    process.exitCode=1;
  });
}
module.exports={fixture,wire,client};
