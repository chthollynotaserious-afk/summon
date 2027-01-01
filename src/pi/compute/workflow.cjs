'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {hash,check,root,tx}=require('../../store.cjs');
const E=require('./engine.cjs'),M=require('./members.cjs');
const json=JSON.stringify,sha=v=>hash(json(v));
const P=require('./plan.cjs');
function create(g,room,goal){
  return {id:randomUUID().slice(0,12),task:randomUUID(),room,goal,phase:'running',done:0,total:7,label:'读取材料',access:g.access,figures:1,pairProof:2,
    version:sha(g.inputs),grant:sha(g),jobs:[],links:[],effects:{},events:[],decisions:[],checks:{},budget:g.budget,started:Date.now()};
}
function error(message,kind='decision'){throw Object.assign(Error(message),{kind})}
function directory(base,name){
  check(/^[a-z0-9_-]{1,55}$/.test(name),'工作区越界');
  const f=path.join(base,name);
  if(!fs.existsSync(f))fs.mkdirSync(f,{mode:0o700});
  const st=fs.lstatSync(f);
  check(st.isDirectory()&&!st.isSymbolicLink()&&fs.realpathSync.native(f)===path.join(fs.realpathSync.native(base),name),'工作区重定向');
  return f;
}
function local(dir,name,body){
  check(/^[a-z][a-z0-9_-]{0,40}\.(csv|txt|svg|cjs|json)$/.test(name),'未授权写目录');
  const file=path.join(dir,name);
  if(!fs.existsSync(file))fs.writeFileSync(file,body,{flag:'wx',mode:0o600,flush:true});
  const s=fs.lstatSync(file);
  check(s.isFile()&&s.nlink===1&&s.size===Buffer.byteLength(body)&&fs.readFileSync(file).equals(Buffer.from(body)),'本地成果不符 '+name);
  return fs.readFileSync(file,'utf8');
}
function toolOnlyRejected(j){
  return !!j&&j.state==='rejected'&&j.reason==='tool_request_unexecuted'&&
    Number.isInteger(j.number)&&j.number>0&&!!j.original&&!!j.remote;
}
function usage(jobs){
  const sent=jobs.filter(j=>j.state==='returned'||toolOnlyRejected(j));
  const desk=sent.filter(j=>j.seat==='triage').length;
  const invited=new Set(sent.filter(j=>j.seat!=='triage').map(j=>j.seat)).size;
  function total(key){
    const counts=sent.map(j=>j.tokens?.[key]??j.tokens?.[key+'_tokens']);
    return counts.every(x=>Number.isSafeInteger(x)&&x>=0)?counts.reduce((s,v)=>s+v,0):'UNKNOWN';
  }
  return '召集 '+invited+' 位成员，模型调用 '+sent.length+' 次（含 Desk '+desk+' 次），输入 '+total('input')+'，输出 '+total('output')+' tokens（缓存与推理见报告），账单 UNKNOWN';
}
// This text is archived verbatim. A pending host operation will be stale
// at delivery. Return it to its author. Never rewrite a sealed result.
function checkSummary(s){
  // Require both a handoff subject and a transfer status. A business
  // exception such as an outstanding refund or receipt is still legitimate.
  const affected=s.normalize('NFKC').split(/[。！？；;，,\r\n]/).some(line=>{
    const host=/宿主|本单的?(?:交付|归档|上传|下载|费用|用量|消耗|报告)|交付文件|验收报告|成果(?:文件|和|与|及|归档|上传|下载|[已尚待仍正需])/.test(line);
    const pending=/(?:等?待|尚未|还没|仍需|需要|后续由|交由|正在|已(?:经)?|未完成)/.test(line);
    const transfer=/归档|下载核对|上传|(?:费用|用量|消耗|宿主).{0,18}结算/.test(line);
    return host&&pending&&transfer;
  });
  check(!affected,'业务结论包含宿主操作状态。请只保留计算结果与业务未决事项，归档与消耗由宿主报告');
}
async function runJob(g,r,io){
  const {save,notify=()=>{},current=()=>true}=io;
  if(r.phase!=='running')return;
  const log=note=>{r.events.push({at:Date.now(),note});save();notify()};
  function guard(scope){
    check(r.grant===sha(g)&&!!current()&&Date.now()<g.expires&&!r.cancelled,'授权已变化或已停止');
    check(g.access[scope]===true&&scope!=='browser','缺少授权 '+scope);
  }
  function step(done,label){
    r.done=Math.max(done,r.done);r.label=label;log(label);
  }
  const drive=io.drive||require('./drive.cjs').drive(g,r,save,guard);
  const receipt=id=>'compute:receipt:'+r.id+':'+id;
  const readReceipt=id=>tx(get=>get(receipt(id)),true);
  // Count every pending, sent or uncertain attempt. Only the bridge can
  // attest that its local client check failed before queue reservation.
  // Keep the journal entry and unique id, but do not spend a model call.
  const budgetUsed=()=>r.jobs.filter(j=>!(j.state==='blocked'&&j.gate==='client'&&
    [j.original,j.number,j.remote,j.tokens,j.provider,j.source].every(v=>v===undefined))).length;
  const pins=()=>io.pins();
  let q,inputs,folder,reading;
  async function capacity(){
    guard('members');
    reading??=Promise.resolve(io.quota(g.project)).finally(()=>{reading=undefined});
    q=await reading;
    r.quota=q;r.sampledAt=Date.now();save();
    if(Object.values(q).some(x=>x.week<Math.max(.15,r.floor||0)))error('周余量低于保留线，已保存进度','stop');
    // Preserve the installation's weekly reserve even when the pool is not
    // a candidate. Only that pool is excluded by its own rolling-window limit.
    const reserve=q.codex;
    check(reserve&&Number.isFinite(reserve.week)&&reserve.week<=1&&reserve.fresh!==false&&
      (reserve.available===true||reserve.fresh===true&&reserve.short===0),'周额度待核实');
  }
  const materialKey=(role,seat,request)=>sha([role,r.version,seat,request]);
  const match=(role,key)=>r.jobs.find(x=>x.material===key&&x.state==='returned'&&x.role===role);
  // Estimate only savings the executor can actually obtain from sealed
  // receipts. A changed design makes the dependent work a fresh charge.
  function estimate(plan){
    let extra=0,design;
    for(const role of ['lead','work','review']){
      const part=plan.parts[role];
      if(!part)continue;
      if(role==='work'&&plan.parts.lead&&!design){extra++;continue}
      const prompt=P.member(role,part,r.goal,inputs,plan,undefined,role==='work'?design:undefined,r.figures,r.pairProof);
      const prior=match(role,materialKey(role,part.seat,prompt));
      if(!prior){extra++;continue}
      const receipt=readReceipt(prior.id);
      check(receipt&&prior.fingerprint===receipt.fingerprint&&hash(receipt.output)===prior.digest,'原件已改变');
      if(role==='lead')design=extract(receipt.output).slice(0,1200);
    }
    return extra;
  }
  // A stable step plus material digest binds both ledgers. Never call a
  // provider from this executor. Only the chat controller can issue a ticket.
  async function call(tag,role,seat,request,depends=[]){
    guard('members');
    const fingerprint=sha([tag,r.version,seat,request]);
    // Reuse a successful branch if the replacement plan leaves the exact
    // assignment, prompt, version and recipient unchanged.
    const material=materialKey(role,seat,request);
    let j=r.jobs.find(x=>x.tag===tag);
    if(!j&&['lead','work','review'].includes(role)){
      const prior=match(role,material);
      if(prior){
        const cached=readReceipt(prior.id);
        check(cached&&prior.fingerprint===cached.fingerprint&&hash(cached.output)===prior.digest,'原件已改变');
        (r.reused??={})[tag]=prior.id;save();
        return {job:prior,body:cached.output};
      }
    }
    const recover=!!j;
    if(j){
      check(j.fingerprint===fingerprint,'原单材料或分工已变化 '+j.id);
      const cached=readReceipt(j.id);
      if(cached){
        check(cached.fingerprint===fingerprint&&cached.info.digest===hash(cached.output||'')&&
          (!j.digest||j.digest===cached.info.digest),'原件已变化');
        Object.assign(j,cached.info);save();
        if(j.state==='blocked'||toolOnlyRejected(j))return {job:j,blocked:true};
        check(j.state==='returned'&&cached.output,'原单 '+j.id+' 待核实，未重发');
        return {job:j,body:cached.output};
      }
      check(j.state==='sent'&&io.recover,'原单 '+j.id+' 回件未知，未重发');
    }
    const pin=pins().find(p=>p.name===seat);
    check(pin&&pin.stamp===r.bindings[seat],'成员绑定已变化');
    if(!recover){
      if(!q||role!=='plan'&&Date.now()-(r.sampledAt||0)>15000)await capacity();
      guard('members');
      if(budgetUsed()>=r.budget)error('达到原单预算上限','stop');
      if(!M.eligible(pin,q))return {blocked:true,job:{seat,reason:'额度、权限或占用变化',tag}};
      const visit=r.jobs.filter(x=>x.seat===seat).length;
      const step=seat==='triage'?(visit?'summary'+(visit===1?'':'-'+visit):'main'):seat+(visit?'-'+(visit+1):'');
      j={tag,id:r.id+'-'+(r.jobs.length+1),role,seat,step,depends,fingerprint,material,state:'sent',at:Date.now(),
        attempt:r.jobs.filter(x=>x.role===role).length+1,model:pin.model,effort:pin.effort,target:pin.target,quota:q[pin.pool]||q[pin.target]};
      r.jobs.push(j);log('准备派发 '+j.id+' '+role+' → '+seat);
    }
    let result;
    try{result=await (recover?io.recover:io.invoke)(pin,request,j,recover)}
    catch(e){result={state:'unknown',reason:String(e.message||'interrupted').slice(0,180)}}
    const info={state:result.state,...(result.state==='blocked'&&result.gate==='client'?{gate:'client'}:{}),tokens:result.tokens,provider:result.provider,remote:result.remoteId,
      original:result.original||j.original,number:result.number||j.number,source:result.source,
      digest:hash(result.output||''),ended:Date.now(),reason:result.detail||result.reason};
    tx((get,put)=>{check(!get(receipt(j.id)));put(receipt(j.id),{fingerprint,info,output:result.output})});
    Object.assign(j,info);log(j.id+' '+j.state);
    if(j.state==='blocked'||toolOnlyRejected(j))return {job:j,blocked:true};
    check(j.state==='returned'&&result.output,'原单 '+(j.number||j.id)+' 待核实，未重发');
    return {job:j,body:result.output};
  }
  async function decide(index,problem){
    let d=r.decisions[index];
    if(!d){
      if(index&&P.requiresFiles(r.goal)){
        const missing=role=>!r.jobs.some(j=>j.role===role&&j.state==='returned');
        const min=2+Number(missing('work'))+Number(P.independent(r.goal)&&missing('review'));
        if(budgetUsed()+min>r.budget)error('剩余预算不足以重排、实施与验收，已保留原单','stop');
      }
      await capacity();
      const available=pins(),desk=available.find(x=>x.name==='triage');
      check(desk&&M.eligible(desk,q),'Desk 授权或额度不可用');
      r.bindings??=Object.fromEntries(available.map(x=>[x.name,x.stamp]));
      const list=M.candidates(available,q);
      for(const p of list)if(r.jobs.some(j=>j.seat===p.name&&j.state==='blocked'&&j.gate==='client')){
        p.free=false;p.why='本单客户端核对失败，未派发';
      }
      for(const p of list)if(r.jobs.some(j=>j.seat===p.name&&toolOnlyRejected(j))){
        p.free=false;p.why='仅收工具请求未执行';
      }
      // Only this grant and input version. The candidate is not approved
      // for delivery and no source text or prior group's data is in the offer.
      const prev=index&&r.decisions[index-1].plan;
      const prior=prev&&!prev.parts?.lead&&!Object.keys(r.checks).length&&
        r.jobs.find(j=>j.tag==='p0-work0'&&j.hashes&&j.state==='returned'&&j.number&&
          !r.jobs.some(other=>other.role==='work'&&other!==j)&&available.some(p=>p.name===j.seat&&p.grant&&p.stamp===r.bindings[p.name]));
      const offer={candidates:require('../demand.cjs').snapshot(list).map((x,i)=>({...x,identity:list[i].target+'@'+list[i].session.slice(0,12)})),
        ...prior?{reusable:{ticket:prior.number,work:prev.parts.work,outputs:prev.outputs}}:{},
        remaining:r.budget-budgetUsed()-1,host:g.access,independent:P.independent(r.goal),problem,
        ...P.requiresRecompute(r.goal)?{requiredReviewMethod:'recompute'}:{},
        prior:r.jobs.filter(j=>j.role!=='plan').map(j=>[j.role,j.seat,j.state,j.reason])};
      d={offer,at:Date.now(),quota:q,replan:index>0};r.decisions.push(d);save();
    }
    const turn=await call('plan'+index,'plan','triage',P.planPrompt(r.goal,inputs,d.offer));
    check(!turn.blocked,'Desk 未能启动 '+(turn.job.reason||''));
    d.ticket=turn.job.number;d.source=turn.job.digest;
    try{
      d.plan=P.parse(turn.body,d.offer,r.goal,index?estimate:undefined);
      if(d.plan.parts?.review){
        const chosen=Object.values(d.plan.parts).map(x=>pins().find(s=>s.name===x.seat));
        check(new Set(chosen.map(x=>x.target)).size===chosen.length&&new Set(chosen.map(x=>x.session)).size===chosen.length,'独立岗位不能共用执行来源');
      }
      save();return d.plan;
    }catch(e){d.invalid=String(e.message).slice(0,180);log('分工需纠正 '+d.invalid)}
  }
  function extract(body){
    const code=P.clean(body.replace(/^@work [^\n]*\n/,''));
    if(/^(?:BLOCKED\b|\{\s*"s"\s*:\s*"BLOCKED")/i.test(code)){
      const hold=/费用|付费|扩权|上传|外部|授权|权限|未知/.test(code);
      error('成员阻塞 '+code.slice(0,200),hold?'decision':'blocked');
    }
    return code;
  }
  async function execute(plan,part,tag,depends,feedback,design){
    const prompt=P.member(part.role,part,r.goal,inputs,plan,feedback,design,r.figures,r.pairProof);
    if(plan.reuseWork&&part.role==='work'&&tag.endsWith('-work0')){
      const cached=match('work',materialKey('work',part.seat,prompt));
      check(cached?.number===plan.reuseWork&&cached.hashes,'复用的原单不匹配，未重派');
    }
    const turn=await call(tag,part.role,part.seat,prompt,depends);
    if(turn.blocked)error(part.seat+' '+(toolOnlyRejected(turn.job)?'已计调用，仅收到工具请求，未执行':'确认未启动 '+(turn.job.reason||'')),'blocked');
    const {job,body}=turn,code=extract(body);
    if(part.role==='lead')return {job,design:code.slice(0,1200)};
    guard('execute');
    if(part.role==='review')return {job,code};
    let value,source;
    try{
      check(code.length<=48000&&/\bfunction\s+compute\s*\(/.test(code),'请只交 function compute(files) 源码');
      source=E.replay(code,Object.keys(inputs));
      value=await E.execute(source,inputs);
      E.checkChart(value.files,value.points);
      checkSummary(value.files['summary.txt']);
      if(r.figures===1)E.checkFigures(value,r.pairProof===1||r.pairProof===2);
      check(Object.keys(value.files).length<=10&&Object.values(value.files).every(x=>typeof x==='string'&&Buffer.byteLength(x)<450000),'文件格式或大小');
      check(plan.outputs.every(n=>Object.hasOwn(value.files,n))&&plan.outputs.length===Object.keys(value.files).length,'缺少约定文件 '+plan.outputs.join(','));
    }catch(e){return {job,error:String(e.message||e).slice(0,200)}}
    guard('workspaceWrite');
    const dest=directory(folder,job.id),actual={};
    for(const [name,text] of Object.entries({...value.files,'replay.cjs':source}))actual[name]=local(dest,name,text);
    job.hashes=Object.fromEntries(Object.entries(actual).map(([n,v])=>[n,hash(v)]));save();
    return {job,value};
  }
  function reread(id,hashes){
    guard('read');
    const dir=directory(folder,id);
    const files={};
    for(const [name,sha] of Object.entries(hashes)){
      check(/^[a-z][a-z0-9_-]{0,40}\.(csv|txt|svg|cjs|json)$/.test(name),'未授权写目录');
      const f=path.join(dir,name),s=fs.lstatSync(f);
      check(s.isFile()&&s.nlink===1&&s.size<800000,'本地文件已改变');
      const data=fs.readFileSync(f);
      check(hash(data)===sha,'本地散列不符 '+name);files[name]=data.toString('utf8');
    }
    return files;
  }
  async function produce(plan,index){
    const {lead,work,review}=plan.parts;
    const before='p'+index+'-',parent=r.jobs.find(j=>j.tag==='plan'+index);
    let design,a,b,workFix,reviewFix;
    if(lead){
      step(1,'Lead 设计与验收条件');
      design=await execute(plan,lead,before+'lead',[parent.id]);
    }
    const deps=[parent.id,...design?[design.job.id]:[]];
    for(let round=0;round<3;round++){
      // Do not start part of a correction if its minimum remaining cost,
      // including independent checks and Desk acceptance, exceeds the cap.
      // A restart must still be able to read every already-issued ticket.
      if(round){
        const required=[!a&&'work',review&&!b&&'review','release'].filter(Boolean);
        const remaining=required.filter(role=>!r.jobs.some(j=>j.tag===before+role+round));
        if(budgetUsed()+remaining.length>r.budget)error('剩余预算不足以完成返工与验收，已保留原单','stop');
      }
      step(2,round?'按差异返工':review?.parallel?'实施与独立核验准备':'执行文件任务');
      const later=review&&!review.parallel;
      const branches=await Promise.allSettled([
        a||execute(plan,work,before+'work'+round,deps,workFix,design?.design),
        b||(!later&&review?execute(plan,review,before+'review'+round,[parent.id],reviewFix):undefined)
      ]);
      const failed=branches.filter(x=>x.status==='rejected');
      if(failed.length)throw (failed.find(x=>x.reason.kind!=='blocked')||failed[0]).reason;
      [a,b]=branches.map(x=>x.value);
      if(!a.error&&later&&!b){
        b=await execute(plan,review,before+'review'+round,[parent.id,a.job.id],reviewFix);
      }
      let reason=a.error,actual,proof,checker=false;
      if(!reason){
        step(3,'读回实际文件并离线复跑');
        guard('execute');
        actual=reread(a.job.id,a.job.hashes);
        const repeated=await E.execute(actual['replay.cjs'],inputs);
        check(sha(repeated)===sha(a.value)&&Object.entries(repeated.files).every(([n,v])=>actual[n]===v),'复跑不一致');
        E.checkChart(actual,repeated.points);
        const proofId=sha(a.job.hashes);
        proof={version:proofId,replayed:true,chartLabelsChecked:repeated.points.length,files:a.job.hashes,summary:actual['summary.txt'].replace(/^\uFEFF/,''),
          headers:Object.fromEntries(Object.entries(actual).filter(([n])=>n.endsWith('.csv')).map(([n,v])=>{
            const first=v.replace(/^\uFEFF/,'').split('\r\n',1)[0];
            return [n,first.length<=512?first:'UNKNOWN'];
          })),
          metrics:repeated.metrics,days:repeated.points.length,rows:Object.fromEntries(Object.entries(actual).filter(([n])=>n.endsWith('.csv')).map(([n,v])=>[n,v.split('\r\n').length-1]))};
        if(review){
          guard('execute');
          try{
            if(review.method==='recompute'){
              const independent=await E.execute(E.replay(b.code,Object.keys(inputs)),inputs);
              const diff=E.compare(repeated,independent);
              r.comparison={work:a.job.id,review:b.job.id,diff,replay:sha(repeated),version:proofId};
              if(diff.length)reason='独立重算不一致，请分别按口径复查 '+json(diff).slice(0,420);
            }
            const audit=await E.audit(b.code,inputs,reread(a.job.id,a.job.hashes),!!review&&((r.pairProof===1&&review.method==='recompute')||(r.pairProof===2&&(review.method==='rerun'||review.method==='recompute'))));
            proof.audit={...audit,version:proofId,method:review.method,ticket:b.job.number,review:b.job.id};
            if(!audit.pass)reason=reason||audit.reason;
          }catch(e){reason='复核程序错误 '+String(e.message||e).slice(0,200);checker=true}
        }
        r.checks[before+round]=proof;save();
        if(!reason){
          step(4,'Desk 核对验收证据');
          const last=await call(before+'release'+round,'accept','triage',P.acceptance(r.goal,plan,proof),[a.job.id,...b?[b.job.id]:[]]);
          check(!last.blocked,'Desk 验收未启动');
          const d=P.json(last.body);
          check(['release','hold','repair'].includes(d?.action)&&typeof d.reason==='string'&&d.reason.trim(),'Desk 未给出验收依据');
          if(d.action==='hold')error('Desk 暂停 '+d.reason.slice(0,300));
          if(d.action==='release'){
            r.acceptance={ticket:last.job.number,id:last.job.id,source:last.job.digest,version:proofId,reason:d.reason.slice(0,500)};
            return {a,proof};
          }
          reason=d.reason;
        }
      }
      log('退回 '+String(reason).slice(0,240));
      if(round===2)error('复验仍有差异','stop');
      const delta=(j,reason)=>({原单:j.number||j.id,问题:String(reason).slice(0,460),上版:P.clean(readReceipt(j.id).output).slice(0,3700)});
      if(checker||r.comparison?.diff.length&&r.comparison.work===a.job.id){
        reviewFix=delta(b.job,checker?reason:'重算不一致，只按原始口径独立核查，禁止推测另一方数据');b=undefined;
      }
      if(!checker){workFix=delta(a.job,reason);a=undefined}
    }
  }
  try{
    guard('read');guard('workspaceWrite');guard('execute');guard('driveWrite');
    folder=directory(io.root||root,r.id);
    r.location=folder;
    if(!r.sealed){
      step(0,'读取授权材料');
      for(let attempt=0;attempt<3;attempt++){
        try{inputs=await drive.input();break}catch(e){
          if(attempt===2||!/缺少已准材料|Drive connection|Drive RPC/.test(e.message))throw e;
          log('重新核对获准材料 '+(attempt+1));await new Promise(f=>setTimeout(f,300*(attempt+1)));
        }
      }
      check(Object.entries(g.inputs).every(([n,x])=>hash(inputs[n])===x.sha)&&Object.keys(inputs).length===Object.keys(g.inputs).length,'材料版本不一致');
      if(g.base){
        const {SECRET}=require('../workspace-group.cjs'),{safeBody}=require('../desk-drive.cjs');
        check(json(inputs).length<1000000,'原件展开后超过隔离执行上限');
        for(const [name,body] of Object.entries(inputs)){
          const s=body.normalize('NFKC').replace(/\r\n/g,'\n');
          const sensitive=/(?:^|[,;\t])\s*["']?(?:password|token|cookie|credential|secret|api[ _-]?key|密钥|密码|口令|令牌|凭证)["']?\s*(?:[,;\t]|\n|$)/i;
          check(!sensitive.test(s)&&!SECRET.test(s)&&!require('../desk-policy.cjs').localOnly.test(s),
            '文件内容或共享范围需要核对，未发送 '+name);
        }
        check(safeBody(P.context(r.goal,inputs)),'材料预览未通过外发检查');
      }
      let output,problem;
      for(let i=0;i<2;i++){
        step(1,i?'Desk 重新判断可行方案':'Desk 判断需求与分工');
        const plan=await decide(i,problem);
        if(!plan){problem=r.decisions[i].invalid;continue}
        if(plan.action==='answer'){r.phase='answered';r.summary=plan.reply;log('Desk 直接答复，无文件交付');return}
        if(plan.action!=='run')error(plan.reply,plan.action==='stop'?'stop':'decision');
        try{output=await produce(plan,i);break}
        catch(e){
          if(e.kind!=='blocked'||i===1)throw e;
          problem=e.message;log('退回 Desk 重排 '+problem);
        }
      }
      if(!output)error('未获有效可行分工 '+problem);
      const {a,proof}=output;
      r.summary=proof.summary;r.usage=usage(r.jobs);
      guard('workspaceWrite');
      const report=E.canon(json({id:r.id,inputs:g.inputs,task:r.task,jobs:r.jobs,decisions:r.decisions,
        evidence:proof,desk:r.acceptance,comparison:r.comparison,reused:r.reused,usage:r.usage,run:'node replay.cjs INPUT NEW_OUTPUT'},null,2));
      const reportDir=directory(folder,'reports');
      local(reportDir,'audit.json',report);
      r.sealed={work:a.job.id,products:a.job.hashes,reports:{'audit.json':hash(report)}};save();
    }
    const {work,products,reports}=r.sealed;
    check(r.acceptance?.version===sha(products),'缺少同版 Desk 验收');
    const items=[...Object.entries(reread(work,products)).map(([n,v])=>['products',n,v]),
      ...Object.entries(reread('reports',reports)).map(([n,v])=>['reports',n,v])];

    r.expected=items.length;
    step(5,'归档成果和验收报告');
    guard('driveWrite');
    // After acceptance finish the already verified bundle even at a quota cutoff.
    async function reconcile(op){
      for(let i=0;i<3;i++){
        guard('driveWrite');
        try{return await op()}catch(e){
          if(i===2||!/Drive RPC|Drive connection/.test(e.message))throw e;
          log('只读重查已登记的归档操作');
          await new Promise(f=>setTimeout(f,1500*(i+1)));
        }
      }
    }
    const dirs=await reconcile(()=>drive.dirs());
    for(const [kind,n,v] of items){
      guard('driveWrite');
      if(r.links.some(x=>x.name===n&&x.sha===hash(v)))continue;
      const link=await reconcile(()=>drive.put(dirs,kind,n,v));
      check(link.sha===hash(v)&&link.bytes===Buffer.byteLength(v)&&link.verified,'归档核对失败');
      r.links.push(link);log('回读一致 '+n);
    }
    step(6,'下载并逐件核对');
    guard('read');
    check(r.links.length===items.length&&new Set(r.links.map(x=>x.id)).size===items.length,'重复交付');
    await reconcile(()=>drive.verify(dirs,r.links));
    guard('read');r.verified=true;r.done=7;r.phase='delivered';log('核准版本与下载原件一致');
  }catch(e){
    r.phase=e.kind==='stop'?'stop':'decision';r.reason=String(e.message||e).slice(0,300);
    r.ask=/权限|授权/.test(r.reason)?'请核对操作范围，未扩大权限':/原单|未知/.test(r.reason)?'请核对原单结果，未重复提交':'请查看详情中的待核事项';
    log(r.reason);
  }
}
module.exports={create,runJob,local,usage,checkSummary};
