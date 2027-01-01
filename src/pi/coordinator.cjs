'use strict';
const {tx,check,hash}=require('../store.cjs');
const {active,routeKey}=require('./control.cjs');
const policy=require('./desk-policy.cjs');
const quality=require('./desk-quality.cjs');
const gather=require('./gather.cjs');
const {gate}=require('./desk-quota.cjs');
const approval=require('./approval.cjs');
const {summaryDecision}=require('./commands.cjs');
const handoff=require('./desk-handoff.cjs');
const memory=require('./desk-memory.cjs');
const night=require('./night-progress.cjs');
const {friendly}=require('./chat-view.cjs');

function bindings(runtime,names){
  const {c,config}=runtime;
  return Object.fromEntries(c.positions().filter(x=>names.includes(x.name)).map(x=>{
    const route=x.state==='unavailable'?null:(c.memberRoute?.(x.name)||config.routes.find(r=>r.id===x.route));
    return [x.name,route&&routeKey(route)];
  }));
}
const requirements=goal=>goal.split(/[\n；;。！？]+/).map(x=>x.trim()
  .replace(/^(?:(?:你好|早安|晚安|辛苦了|麻烦你了|谢谢你?|我要?睡(?:觉)?了|先睡了|明早(?:我)?看(?:结果)?|睡醒再看)[，,、\s]*)+/,'')
  .replace(/[，, ]*(?:谢谢你?|晚安|辛苦了|明早(?:我)?看(?:结果)?)$/,'')).filter(Boolean);
function instructions(p){
  if(!p.until)return '';
  if(night.active(p)&&(p.initial||p.replan)&&p.fixed)return '\n本轮只输出 gather，岗位和职责由本次确认的分工锁定。';
  const items=requirements(p.goal);
  return (night.active(p)?'\n本次为只读值守。尚有缺口时在剩余额度内用 gather 或 read。工具请求、PARTIAL、BLOCKED 和已替代的回件不能当作完成依据。仅在形成结论或必须收尾时用 ':'\n本次只读值守，最终答复严格使用 ')+'{"action":"chat","reply":"结论\\n建议：下一步\\n待决定：问题\\n未核实：缺口","basis":["第一项的依据和局限","第二项的依据和局限"]}。'
    +'示例仅说明格式。basis 必须恰好 '+items.length+' 个非空短字符串，按下列要求顺序逐一对应，不写状态或要求编号。没有证据就写缺少什么。'
    +(p.got.length>1?'依据中用 A1、A2 等指向以下回件，覆盖全部指定成员最新有效回答。不能编造。'+JSON.stringify(p.got.map((x,i)=>['A'+(i+1),x.number,x.issue||'文本'])):'只有一份成员回件时程序自动关联，不用写单号。')
    +'reply 不写编号、状态、次数、时间或额度，只给结论和建议。未运行测试，不能声称已验证或通过。要求清单：'+JSON.stringify(items.map((x,i)=>[i+1,x]));
}
// Evidence positions and original ticket numbers are assigned by the host.
function evidence(p,d){
  if(!d.basis)return d.reply;
  if(d.basis.length!==requirements(p.goal).length)return '';
  return d.basis.map((s,i)=>{
    const links=[...s.matchAll(/\bA(\d+)\b/g)].map(m=>p.got[Number(m[1])-1]?.number);
    if(links.some(n=>!n))return '';
    if(!links.length&&p.got.length===1)links.push(p.got[0].number);
    const reason=s.replace(/[#＃]\d+|\bA\d+\b/g,'').trim();
    if(!reason)return '';
    const refs=links.length?links.map(n=>'#'+n).join(' '):p.got.length?'缺少关联回件':'本人判断';
    return 'R'+(i+1)+' '+refs+' '+reason;
  }).join('\n');
}
function gaps(p,reply){
  const known=new Set(p.got.map(x=>x.number));
  return requirements(p.goal).flatMap((_,i)=>{
    const id='R'+(i+1),rows=reply.split('\n').filter(x=>x.startsWith(id+' '));
    if(rows.length!==1||!/^R\d+ \S/.test(rows[0]))return [id];
    const refs=[...rows[0].matchAll(/#(\d+)/g)].map(m=>+m[1]);
    return refs.some(n=>!known.has(n))||!refs.length&&!/ (?:未完成|缺少|无法|没做到)/.test(rows[0])&&(known.size||!rows[0].includes('本人判断'))?[id]:[];
  });
}

// One owner per desktop service. Each transition is saved before launching a
// worker. The ledger's task/step uniqueness fences even a lost launch reply.
function coordinator(runtime,key,{schedule,skip,done,note,reading}){
  const {c,config}=runtime,pk=key+':panels',rk=key+':outcomes';
  const panels=tx(get=>get(pk))||[],results=tx(get=>get(rk))||[];
  for(const p of panels)delete p.writeFailed;
  let stored=JSON.stringify([panels,results]),closed=false;
  function record(started){
    if(closed)return;
    const now=JSON.stringify([panels.map(({busy,...p})=>p),results]);
    if(now===stored)return;
    const [next,end]=JSON.parse(now);
    tx((get,put,del)=>{
      if(started?.proposalId)c.recordTeam(get,put,started);
      const W=require('./watch-run.cjs'),project=W.project(runtime);
      for(const p of get(pk)||[])if(p.watchLock&&!next.some(n=>n.root.task===p.root.task)&&get(p.watchLock)?.task===p.root.task)del(p.watchLock);
      if(started?.until){
        const k=W.lock(project,started.goal);
        check(!get(k),'同一事项已有执行权');
        const ids=get('pi:groups04:'+require('../store.cjs').hash(project))||[];
        check(!ids.some(id=>{const g=get('pi:group04:'+id);return g.goal===started.goal&&!g.result&&g.phase!=='archived'}),'同一事项正在组队');
        put(k,{task:started.root.task});
        next.find(n=>n.root.task===started.root.task).watchLock=started.watchLock=k;
      }
      if(next.length)put(pk,next);else del(pk);
      if(end.length){
        const old=new Set((get(rk)||[]).map(x=>x.task));
        for(const x of end)if(x.archiveRef?.file&&!old.has(x.task))
          require('./desk-outbox.cjs').commit(get,put,config.project,x.archiveRef);
        put(rk,end);
      }
    });
    stored=now;
  }
  const rows=p=>c.board().jobs.filter(x=>x.task===p.root.task);
  function finish(p,reason){
    if(!panels.includes(p)||closed)return;
    if(p.until){
      // Persist the endpoint before publishing. Recovery never runs the plan again.
      if(!p.ending){
        if(night.active(p)&&!p.verification)audit(p,'');
        memory.snapshot(p);
        night.event(p,reason?'未完成交接':'只读结论交接');
        p.ending=handoff.stop(c,p,reason);
        p.ending.blocked=!!reason;
        record();
      }
      let file;
      try{file=handoff.publish(c,p,requirements,record)}catch{
        p.wait='交接文件保存失败，现场已保留。请核对本机目录权限后重新打开。';
        p.writeFailed=true;p.writeAttempts=(p.writeAttempts||0)+1;
        p.retryWrite=Date.now()+Math.min(60000,1000*2**Math.min(6,p.writeAttempts));
        record();schedule();return;
      }
      if(night.active(p)){
        p.verdict=p.ending.blocked?(/已停止|取消|拒绝/.test(p.ending.reason)?quality.stop:quality.bad):quality.ok;
        if(p.conclusion&&!p.ending.blocked)done(p,summaryDecision(c.job(p.conclusion).output).reply);
      }
      panels.splice(panels.indexOf(p),1);
      results.unshift({group:p.group,at:p.at,task:p.root.task,body:file.title,time:file.time,handoff:true,
        awaited:night.active(p)?rows(p).filter(j=>active(j)||j.state==='returned'&&!j.closed&&
          j.position!=='triage'&&!p.got.some(x=>x.number===j.number)).map(j=>quality.ticket(c.job(j.number))):undefined,
        verdict:p.verdict,verification:p.verification,archiveRef:p.archiveRef,fileDigest:p.ending.digest,archiveNote:p.archiveNote,
        blocked:p.ending.blocked,...(p.stopReason||night.active(p)&&p.ending.blocked?{checkpoint:{goal:p.goal,queue:p.queue,received:p.got.map(x=>x.number),missing:p.missing,memo:p.memo,
          pending:p.pending,reason:p.ending.reason,parts:p.parts}}:{})});
      record();schedule();return;
    }
    panels.splice(panels.indexOf(p),1);
    if(!p.until&&p.managed){
      if(!p.verification)audit(p,'');
      const verdict=p.verdict||(reason&&/已停止|取消|拒绝/.test(reason)?'该任务不建议继续':'任务需要你决策');
      const body=[verdict,p.sourceReport,reason||p.explain||('正文见 Desk #'+p.conclusion),...p.missing,...p.failed].filter(Boolean).join('\n');
      const awaiting=rows(p).filter(active).map(j=>quality.ticket(c.job(j.number)));
      results.unshift({group:p.group,at:p.at,task:p.root.task,body,verdict,verification:p.verification,
        ...(awaiting.length?{awaited:awaiting}:{}),archiveRef:p.archiveRef,archiveNote:p.archiveNote});
      record();return;
    }
    if(reason||p.missing.length||p.failed.length){
      const jobs=rows(p);
      const names={ds:'DS',kimi:'Kimi',agy:'Gemini',codex:'Codex',claude:'Claude'};
      const labels={returned:'已交回',failed:'失败',cancelled:'已取消',blocked:'未发出',running:'进行中',waiting:'等待中',unknown:'未收到回件',reserved:'已排队',stale:'已过期'};
      const progress=jobs.map(j=>'#'+j.number+' '+(names[j.target]||j.position)+' '+(labels[j.state]||'待核对')).reverse().join('、');
      const body=[reason,p.sourceReport,progress,[...p.missing,...p.failed].join('、')].filter(Boolean).join('\n');
      results.unshift({group:p.group,at:p.at,task:p.root.task,body,blocked:!!reason});
      record();
      if(reason)note('还没能汇总',body);
    }else record();
  }
  function adopt(p,j){
    const x=p.intent;
    if(p.ticketIndex)p.ticketIndex.push(quality.ticket(c.job(j.number)));
    p.at=j.number;p.spent++;
    night.event(p,'登记单号',x.position,j.number);
    if(x.position==='triage')p.wakes++;else p.workers++;
    if(x.position==='triage'){
      if(x.step==='main'){p.root.id=c.job(j.number).id;p.initial=false}
      else {
        p.asked++;
        // The ledger advances deskParent only when the old root actually
        // failed. A returned chat or malformed JSON still owns the root.
        if(x.replan&&c.job(p.root.id).state!=='returned')p.root.id=c.job(j.number).id;
      }
      p.final=j.number;
    }else{
      const part=p.queue.find(a=>a.seat===x.position);
      if(p.ticketIndex&&part?.repairsTicket)p.ticketIndex.at(-1).repairs=part.repairsTicket;
      p.parts.push({...part,number:j.number});
      p.queue.splice(p.queue.indexOf(part),1);
    }
    delete p.intent;
    record();
  }
  function recover(p){
    const extra=rows(p).filter(j=>j.number>p.at);
    if(!extra.length)return;
    const [j]=extra;
    check(extra.length===1&&p.intent&&j.step===p.intent.step&&j.position===p.intent.position&&j.group===p.group,'存在未核对的单号，未重发。');
    adopt(p,j);
  }
  const listed=p=>{
    const list=gather.roster(runtime,skip,p.cast,p.paid);
    // Never substitute a metered recipient for an exhausted subscription.
    if(p.paid&&list.some(x=>!x.meter&&x.why==='额度不足'))p.noPaidFallback=true;
    return p.noPaidFallback?list.filter(x=>!x.meter):list;
  };
  async function send(p,q){
    if(closed||p.ending||!panels.includes(p)||c.preferences().paused)return;
    delete p.wait;
    if(p.limits)q.panelLimits=p.limits;
    const {position,step}=q;
    if(p.proposalId)q.teamTurn={id:p.proposalId,pin:p.approvedPins[position],generation:p.approvedGeneration};
    check(!p.bindings||p.bindings[position]&&bindings(runtime,[position])[position]===p.bindings[position],'成员绑定已变化，请重新确认。');
    if(p.until)check(Date.now()<p.until,'已到停止时间');
    p.intent={position,step,...(p.replan?{replan:true}:{})};record();
    try{
      const auth={...approval.scope(p.group,p.approvedGeneration??c.board().generation),seatOnly:true};
      const plan=approval.prepare(runtime,q,undefined,auth);
      const result=await runtime.submit(plan.q);
      if(!closed&&!p.ending&&panels.includes(p)){adopt(p,result);schedule()}
    }catch(e){
      if(closed||!panels.includes(p))return;
      recover(p);
      if(!p.intent)return;
      delete p.intent;
      if(c.preferences().paused||c.board().blockedTargets.includes(c.positions().find(x=>x.name===position)?.target))return;
      if(position==='triage')throw e;
      const seat=listed(p).find(x=>x.name===position);
      if(seat?.waitable){p.wait=position+' 排队等待 · '+seat.why;schedule();return}
      const part=p.queue.find(x=>x.seat===position);
      if(part)night.fail(p,part,'未发出');
      p.queue=p.queue.filter(x=>x.seat!==position);p.failed.push(position+' 未发出'+(/余额|按量付费/.test(e.message)?'，请核对余额和底线':''));schedule();
    }
  }
  function audit(p,reply){
    try{p.verification=quality.panel(c,config,p,reply,rows(p))}
    catch{p.verification={pairs:[],references:[],issues:['原单无法回读，未能完成核对']}}
    return p.verification.issues;
  }
  function decide(p,j){
    if(p.sealedSummary){
      // This is strictly the last handover turn. Ignore requests to
      // dispatch, read, change an assignment or promote the old ticket.
      if(j.state==='returned')try{
        const d=summaryDecision(j.output);
        if(d.action==='chat'&&d.reply&&!quality.claimedExecution(d.reply)&&
           !/任务完成|已交付/.test(d.reply))p.conclusion=j.number;
      }catch{}
      return finish(p,'原汇总 #'+p.sealedSummary+' 状态未知，已封存。请核对原单和交接记录。');
    }
    let d;
    try{if(j.state==='returned')d=(j.step==='main'||p.invalid?require('./commands.cjs').triageDecision:summaryDecision)(j.output)}
    catch{
      if(p.problem?.includes('额度不足'))return finish(p,p.problem+'，Desk 重排未成功，已停止。');
      if(p.invalid||p.spent>=p.budget||p.wakes>=p.limits?.kimi)return finish(p,'Desk 计划格式错误，无法继续。');
      p.invalid=true;p.final=undefined;p.problem='计划格式错误，只返回符合要求的 JSON 对象。';
      p.replan=j.step==='main';return;
    }
    if(p.demandList&&['gather','chat'].includes(d?.action))
      require('./demand.cjs').record(j,p.demandList,d,p.goal,!!(p.replan||p.invalid||p.problem&&d.action==='gather'));
    delete p.demandList;
    delete p.invalid;
    if(j.state!=='returned'){
      if(j.funds)return finish(p,'按量付费请求未交回，未自动重试。');
      // A time-boxed night may use one remaining Desk wake to prepare a
      // different handover after the previous summary was sealed. The
      // missing receipt stays in the ledger. No member action is repeated.
      const handover=night.active(p)&&j.step==='summary'&&j.reason==='desk_unknown_expired'&&j.closed&&
        j.state==='cancelled'&&!p.retryUsed&&p.spent<p.budget;
      if(j.reason==='desk_unknown_expired'&&!handover)return finish(p,'Desk #'+j.number+' 未能核对原单，已封存，未重发。');
      if(j.reason==='go_continued')return finish(p,'Desk #'+j.number+' 首次回件没有可见正文，客户端自动续答未采纳。请核对原单，未重派。');
      if(!p.quotaFailure&&p.retryUsed||p.spent>=p.budget||!['failed','blocked','cancelled'].includes(j.state)||
        j.state==='cancelled'&&j.reason!=='desk_timeout'&&!handover)return finish(p,'Desk 未交回有效结果，已停止。');
      if(j.step==='main')p.replan=true;
      if(!p.quotaFailure)p.retryUsed=true;
      delete p.quotaFailure;p.final=undefined;
      if(handover){
        p.last=true;p.retryUsed=true;p.sealedSummary=j.number;
        p.missing.push('Desk #'+j.number+' 原汇总状态未知，已封存。');
        p.problem='仅交接尚存的回件和未决问题。上一张汇总单状态未知，禁止重派原任务、再请成员或宣称交付完成。';
      }else p.problem='上次汇总未成功，请根据原有回件继续。';
      return;
    }
    p.final=undefined;
    delete p.replan;
    const previous=p.readNext;
    delete p.readNext;
    let problem='没有给出可用的 JSON';
    if(d?.action==='read'&&!p.last&&p.spent<p.budget){
      const x=p.got.find(x=>x.number===d.number);
      const offset=previous===d.number?(p.offset||0)+15999:0;
      if(x&&offset<(x.size||x.output?.length)&&!p.pages?.includes(d.number+'-'+offset)){
        (p.pages??=[]).push(d.number+'-'+offset);
        p.readNext=d.number;p.offset=offset;delete p.problem;return;
      }
      problem='单号不存在或已读完，请根据现有回件收尾。';
    }
    if(night.active(p)&&!p.fixed&&!p.round&&d?.action==='chat'&&!p.rechecked&&p.cast.length&&
      p.limits.kimi-p.wakes>=2&&p.budget-p.spent>=3&&!j.funds&&night.canReview(p)){
      p.rechecked=true;p.replan=true;p.problem='尚未取得任何交付依据。先用 gather 安排可做的部分，不能把安排当交付。';
      night.event(p,'无回件，要求重新规划','triage',j.number);
      return;
    }
    if(p.fixed&&p.round===0&&d?.action!=='gather'){
      if(!night.active(p)||d?.action!=='chat'||!night.canReview(p))return finish(p,'Desk 未按指定分工生成计划，未改派。');
      night.event(p,'Desk 提前回答，恢复指定分工','triage',j.number);
      d={action:'gather',parts:[]};
    }
    if(d?.reply&&d.action!=='note'){
      const rows=p.until?evidence(p,d):'';
      const missing=p.until?gaps(p,rows):[];
      if(night.active(p)&&!missing.length){
        const issues=night.assessAll(p,d,rows,requirements(p.goal));
        for(const n of new Set([...rows.matchAll(/#(\d+)/g)].map(m=>Number(m[1])))){
          const receipt=p.got.find(x=>x.number===n);
          if(receipt&&!receipt.issue&&!receipt.blocked){
            try{memory.read(c,p,receipt)}catch{issues.push('#'+n+' 原件已变化或不可读取')}
          }
        }
        if(issues.length){
          p.quality=issues;
          const why=issues.slice(0,8).join('、');
          night.event(p,'逐项验收未完成','triage',j.number);
          if(!p.reviewed&&!j.funds&&night.canReview(p)&&!p.pending?.length&&(p.stalled||0)<2&&
            (!p.fixed||p.got.some(a=>!a.issue)&&!requirements(p.goal).some(night.needsExecution))){
            p.reviewed=true;p.problem='结论需要复核，请对照最新有效回件补足依据。'+why;
            return;
          }
          p.conclusion=j.number;p.basis=rows;
          return finish(p,'未完成 · '+why);
        }
        delete p.quality;
      }
      if(!missing.length){
        p.conclusion=j.number;
        if(p.until&&d.basis)p.basis=rows;
        if(night.active(p)){
          const issues=audit(p,d.reply);
          if(issues.length)return finish(p,'未完成 · '+issues.slice(0,6).join('、'));
        }
        if(p.managed){
          const issues=audit(p,d.reply);
          // Authorised team budget permits one local citation correction
          // by Desk. Do not re-dispatch members or revive uncertain work.
          if(issues.length&&issues.every(x=>/^引用未匹配|^引用缺使用行|^缺可复查/.test(x))&&
             p.source?.material?.indexDigest&&!p.referenceRepair&&p.proposalId&&
             !p.missing.length&&!p.failed.length&&!j.funds&&p.spent<p.budget&&
             (!p.limits||p.wakes<p.limits.kimi)&&policy.verdict(d.reply)===quality.ok){
            p.referenceRepair=true;
            const correction=issues.some(x=>x.startsWith('引用缺使用行'))?
              '请还原原回件中的适用对象、条件与例外，规则定义和实际使用行在同一句列明。不能确认适用范围就明确标未核实，不要只补行号。':'仅更正引用后重新交付完整报告。';
            p.problem=correction+issues.join('、')+'。逐一使用主机复核命中的单行行号，不可连写范围。';
            delete p.conclusion;delete p.verification;return;
          }
          if(issues.length){
            const gaps=p.got.filter(x=>!x.replaced&&x.blocked);
            const attempted=gaps.some(x=>x.retried);
            p.explain=issues.join('、')+'。'+(attempted?'原清单内已补查一次。请在项目文件页补选缺少的实现或测试后再发起审查，也可以保留这份受限草稿。':
              issues.some(x=>/引用未匹配|引用缺使用行|原文件行号/.test(x))?'请核对标出的原行或补充对应文件，当前草稿未归档。':'请核对所列原单和可用材料，当前草稿未归档。');
          }
          const gap=issues.length||p.missing.length||p.failed.length||p.got.some(x=>x.blocked&&!x.replaced)||p.noProof;
          p.verdict=policy.verdict(d.reply,gap);
          if(p.candidate||p.source?.native?.mode==='execute')p.explain='隔离候选需你核对后另行应用，未写回。';
          if(gap&&!p.explain)p.explain='仍有未核实项，请核对所选材料或补充证据。详情见 #'+j.number;
        }
        if(!night.active(p)&&(!p.verdict||p.verdict.includes('完成')))done(p,gather.qualify(d.reply,p.sourceReport));
        try{c.closePosition(p.root.id)}catch{}
        return finish(p);
      }
      problem='以下要求缺少状态或有效依据：'+missing.join('、');
    }else if(d?.action==='gather'){
      if((p.fixed||p.source||p.proposalId)&&p.round>0)return finish(p,'指定分工已结束，未授权追加或替换成员。');
      const list=listed(p);
      if(p.fixed)d.parts=require('./assignments.cjs').enforce(p.fixed,d.parts,night.active(p)?list.map(x=>x.why==='额度不足'?{...x,waitable:true}:x):list);
      if(night.active(p)&&d.parts.some(x=>Object.values(p.backups||{}).includes(x.seat)))return finish(p,'备用席只用于接手指定的原职责。');
      if(night.active(p)&&p.pending?.some(x=>x.issue.includes('状态未知')))return finish(p,'仍有状态未知的原单，已保留现场，未重发。');
      problem=gather.blocked(d.parts.map(x=>x.seat),list.map(x=>p.until&&x.why==='额度不足'?{...x,free:true}:x),p.left,true)||
        (d.parts.some(x=>x.see?.some(n=>!p.got.some(y=>y.number===n)))?'see 里有不存在的单号':'');
      if(!problem){
        const keys=d.parts.map(x=>require('./control.cjs').sessionKey(c.memberRoute(x.seat)));
        if(new Set(keys).size!==keys.length||d.parts.some((x,i)=>x.blind&&keys[i]===j.sessionKey))
          return finish(p,'共用客户端会话，不能独立处理或盲审。请调整本次分工。 / Shared client session.');
        p.assessment=d.memo||d.say||p.assessment;
        p.queue=d.parts;p.round++;delete p.problem;
        if(night.active(p)){p.completedParts={};delete p.reviewed;delete p.quality;night.event(p,'开始分工')}
        return;
      }
    }
    if(p.last||p.spent>=p.budget)return finish(p,p.stalled>=2?p.problem:problem);
    if(p.retried||d?.action!=='gather')p.last=true;
    p.retried=true;p.problem=problem;
  }
  async function tick(p){
    if(p.ending)return finish(p);
    p.deskTarget??=config.routes.find(r=>r.id===p.desk)?.target;
    check(p.deskTarget,'Desk 绑定失效');
    recover(p);
    p.queue??=[];p.wakes??=1+p.asked;p.workers??=p.spent-p.wakes;
    if(p.until&&Date.now()>=p.until){
      if(p.final){
        const j=c.job(p.final);
        if(j.state==='returned'&&j.finished<=p.until)decide(p,j);
      }
      return finish(p,'已到停止时间，未再派发。');
    }
    const prefs=c.preferences();
    if(prefs.paused||prefs.holds?.some(h=>h.task===p.root.task&&h.demo===!!config.demo)){p.wait='已暂停';return}
    if(p.approvedGeneration!==undefined&&p.approvedGeneration!==c.board().generation)
      return finish(p,'组队授权版本已变化，请重新确认 / Team approval changed');
    if(p.need&&!p.stopReason){p.wait=p.need.message;return}
    if(p.wait==='已暂停')delete p.wait;
    if(p.final){
      const j=c.job(p.final);
      if(j.stopRequested)return finish(p,'已停止');
      if(active(j)){
        // An owned Desk ticket may be fenced by expireDesk. An orphaned
        // worker with an unknown dispatch must be inspected, never replayed.
        if(p.managed&&!p.until&&j.state==='unknown')
          return finish(p,'Desk #'+j.number+' 状态未知。请核对原单，未重发。已收到的材料保留在本机。');
        if(night.active(p)&&j.state==='unknown'){
          if(!j.deskWatch)return finish(p,'Desk 原单状态未知，未重发。');
          p.wait='Desk 原单待核对，等待原单交回或超时封存';
        }
        return;
      }
      if(j.state!=='returned'&&p.until&&!p.stopReason&&!j.funds){
        const hold=await gate(runtime,p,p.deskTarget,!p.quotaFailure,true);
        if(hold){
          p.quotaFailure=true;
          if(hold.reset){p.wait='Desk '+hold.reason;return}
          p.stopReason='Desk '+hold.reason;
        }
      }
      if(p.stopReason)return finish(p,p.stopReason);
      decide(p,j);
      if(!panels.includes(p))return;
    }
    for(const x of [...p.parts]){
      const j=c.job(x.number);
      if(j.stopRequested)return finish(p,'已停止');
      if(['reserved','running','waiting'].includes(j.state))continue;
      if((p.source&&!p.source.web&&!p.source.textOnly)||x.retrySource&&!x.retrySource.web){
        if(p.managed&&j.nativeGrant&&(!j.nativeEvidence?.sourceVerified||j.nativeGrant.mode==='execute'))(p.unverified??={})[x.seat]=true;
        if(p.managed&&j.nativeGrant?.mode!=='execute'&&(j.nativeEvidence?.sourceVerified||j.sourceScope)&&p.unverified)delete p.unverified[x.seat];
        p.noProof=!!Object.keys(p.unverified||{}).length;
        (p.visibility??=[]).push('#'+j.number+' '+x.seat+' · '+(gather.sourceStatus(j)||gather.unseen('无材料回执')));
        p.sourceReport=p.visibility.join('\n');
      }
      if(j.state==='returned'&&j.output){
        memory.index(p,x,j);
        let report;
        try{report=require('../strict-json.cjs').parseStrictJson(j.output)}catch{}
        const issue=p.until||p.managed?night.problem(j.output):undefined;
        if(p.until)night.received(p,x,p.got.at(-1),issue,j);
        if(issue||['BLOCKED','PARTIAL'].includes(report?.s)||policy.blocked(j.output)){
          const partial=issue==='PARTIAL'||report?.s==='PARTIAL'||/编译器|无法编译|缺少编译|未安装|空工作区|工作区为空|目录为空|compiler|empty workspace/i.test(j.output);
          p.problem='#'+j.number+(partial?' 有子步骤未完成，区分交付和运行验证。':' 报告阻塞，核对是否确实阻止整单。')+
            '先核对用户给定的目标、约束和最新补充，检查当前可用成员与只读替代路径，能继续就完成可做部分。不能用成员自述代替授权或要求用户重述已有信息。';
          if(report?.s!=='PARTIAL'||p.managed)p.got.at(-1).blocked=true;
          p.assessBlock=true;
        }
        try{if(!j.closed)c.closePosition(j.id)}catch{}
        if(p.managed&&!p.until){
          if(x.retryOf)p.got.at(-1).retried=true;
          if(x.retryOf&&j.sourceScope?.supplement&&!policy.success(j.output)){
            const ids=j.sourceScope.supplement.groups.map(g=>g.id);
            const unresolved=ids.filter(id=>new RegExp('(?:^|\\n)[^\\n]{0,12}'+id+'(?:[\\s：:*\\-]*)(?:仍缺|仍未|未解决|未核实|缺少|缺失)').test(j.output));
            p.failed.push('#'+j.number+' 补读后仍有缺口'+(unresolved.length?' '+unresolved.join('、'):'')+'，请核对原单。');
          }
          if(x.retrySource?.native?.mode==='execute')p.candidate=true;
          const scopedPartial=!!(p.source?.retryPartial&&j.sourceScope?.indexDigest&&policy.sourceGap(j.output));
          const mode=scopedPartial?'read':policy.request(p.goal,j.output);
          if(x.retryOf&&policy.success(j.output)&&j.dispatched&&j.digest===hash(j.output)&&c.job(j.number).closed){
            const old=p.got.find(a=>a.number===x.retryOf&&a.seat===x.seat&&a.blocked&&!a.replaced);
            const before=old&&c.job(old.number);
            let valid=before&&before.task===j.task&&before.group===j.group&&before.routeHash===j.routeHash&&before.closed&&!before.stopRequested;
            if(valid&&j.sourceScope){
              try{
                const fresh=require('./workspace-group.cjs').boundFiles(j.sourceScope,j.task,x.seat,j.routeHash,config.projectRoot);
                const d=j.sourceScope.supplement;
                if(d){
                  const S=require('./desk-supplement.cjs');
                  S.prior(c,j.sourceScope,j.task,x.seat,j.routeHash,config.projectRoot,x.retryOf);
                  const gaps=S.unresolved(j.output,d.groups,quality.filesInto(new Map(),fresh),quality.citations);
                  if(gaps.length){
                    valid=false;
                    const entry=p.got.at(-1);entry.blocked=true;entry.issue='补读未核实 '+gaps.join('、');
                    p.failed.push('#'+j.number+' '+entry.issue+'，请核对新增原行');
                  }
                }
              }catch{valid=false}
            }
            if(valid&&j.nativeGrant)valid=j.nativeEvidence?.sourceVerified&&j.nativeGrant.until>Date.now();
            if(valid)old.replaced=j.number;
          }
          if(mode&&!p.stopReason&&!x.retryOf&&!j.funds&&!p.selections?.[x.seat]&&!p.facts&&!p.context&&
             !(mode==='web'&&(p.source&&!p.source.textOnly||p.fixed||x.blind||j.web))&&
             p.spent+p.queue.length+2<=p.budget&&(!p.limits||p.workers+p.queue.length<p.limits.members&&p.wakes<p.limits.kimi)){
            const title={read:'项目只读，请先在项目中选择所需文件或检查自动范围',execute:'指定文件的隔离修改，请先选择文件',web:'公开网页搜索'}[mode];
            const message='任务需要你决策 · #'+j.number+' '+x.seat+' 缺少工具。申请'+title+'。回复「补充授权 #'+j.number+'」查看范围，确认后仅重派一次；回复「拒绝补权 #'+j.number+'」停止。';
            p.need={number:j.number,x,mode,message,generation:c.board().generation};
            p.parts.splice(p.parts.indexOf(x),1);p.wait=message;
            // Conditional consent covers only a larger search of the same
            // immutable snapshot for this seat. Never renew an expired grant.
            const m=p.source?.material;
            if(mode==='read'&&p.source?.retryWithinScope&&m?.indexDigest&&!m.expanded&&
               j.sourceScope?.indexDigest===m.indexDigest&&j.routeHash===p.bindings[x.seat]&&
               p.source.generation===p.need.generation&&c.job(j.number).closed){
              try{
                const X=require('./workspace-group.cjs');
                const rows=X.boundFiles(m,p.root.task,x.seat,j.routeHash,config.projectRoot);
                const hints=X.revisit(rows,j.output);
                const delta=scopedPartial&&m.deltaConsent===1&&X.supplement(m,j,rows);
                const extended=delta||X.indexSources({plan:m.selection,terms:m.indexTerms,hints,version:m.indexVersion},p.source,true);
                extended.until=m.until;
                check(JSON.stringify(extended.base)===JSON.stringify(m.base)&&extended.until>Date.now(),'原文件或授权变化');
                if((delta||extended.bytes>m.bytes)&&extended.indexDigest!==m.indexDigest){
                  queueRepair(p,{...p.source,material:extended,retryWithinScope:false});
                  return;
                }
              }catch(e){
                // Never echo unknown paths, commands or client exceptions.
                if(scopedPartial){
                  const why=['必需缺口过多，需确认评审范围','没有可补充的原行','补读内容过大','原文件或授权变化'].includes(e.message)?
                    e.message:'未能核对原单与授权材料';
                  p.failed.push('#'+j.number+' 未能补读，'+why+'。未扩大权限。');
                }
              }
            }
            if(scopedPartial){delete p.need;delete p.wait}
            record();schedule();return;
          }
        }
      }else{
        const reason=night.failed(p,x,j);
        p.failed.push(x.seat+' #'+x.number+' '+reason);
        if(p.managed&&!p.until&&(j.state==='unknown'||j.reason==='go_continued'))
          p.stopReason='请核对原单 #'+x.number+'，其余回件保留在本机。';
      }
      p.parts.splice(p.parts.indexOf(x),1);
    }
    if(p.until&&!p.stopReason){
      const hold=await gate(runtime,p,p.deskTarget,false,true);
      if(hold){
        if(hold.reset){p.wait='Desk '+hold.reason;return}
        p.stopReason='Desk '+hold.reason;
      }
    }
    if(p.stopReason){
      if(p.parts.length){p.wait=p.stopReason+'，等在途回件';return}
      p.missing.push(...p.queue.map(x=>x.seat+' 未开始'));
      if(p.managed)try{c.closePosition(p.root.id)}catch{}
      return finish(p,p.stopReason);
    }
    if(p.until&&!p.initial&&Date.now()>=p.wrapAt&&!p.closing){
      p.closing=p.last=true;
      p.missing.push(...p.parts.map(x=>x.seat+' #'+x.number+' 收尾时仍在途'),...p.queue.map(x=>x.seat+' 收尾前未开始'));
      p.parts=[];p.queue=[];p.problem='即将到停止时间，只根据已经交回的材料给出结论和缺口。';
    }
    for(const x of [...p.queue]){
      if(night.active(p)&&p.parts.length>=p.parallel){p.wait='等待在途成员交回';return}
      const deps=x.after||[];
      if(deps.some(n=>p.parts.concat(p.queue).some(a=>night.label(a)===n)))continue;
      const prior=night.active(p)?night.prior(p,deps):p.got.filter(a=>!a.blocked&&a.round===p.round&&deps.includes(a.seat));
      if(prior.length!==deps.length){
        night.fail(p,{...x,deferred:true},'依赖失败',true);
        p.failed.push(x.seat+' 因依赖失败未开始');p.queue.splice(p.queue.indexOf(x),1);schedule();continue;
      }
      const list=listed(p),seat=list.find(a=>a.name===x.seat);
      if(p.until&&seat){
        const hold=await gate(runtime,p,seat.target);
        if(hold){
          if(night.backup(p,x,list)){schedule();return}
          if(hold.reset&&hold.reset<p.wrapAt){p.wait=x.seat+' '+hold.reason;continue}
          night.fail(p,x,hold.reason);
          p.failed.push(x.seat+' 未开始，'+hold.reason);p.queue.splice(p.queue.indexOf(x),1);
          if(!seat.meter)p.noPaidFallback=true;
          p.problem='该成员额度不足，请改派或收尾。';schedule();continue;
        }
      }
      if(seat?.waitable){p.wait=x.seat+' 排队等待 · '+seat.why;continue}
      if(!seat?.free&&!(p.until&&seat?.why==='额度不足'&&listed(p).find(a=>a.name===x.seat)?.free)){
        if(seat&&!/原单|未知|没收到|授权|绑定/.test(seat.why)&&night.backup(p,x,list)){schedule();return}
        night.fail(p,x,seat?.why||'成员不可用');
        p.failed.push(x.seat+' 未开始，'+(seat?.why||'成员不可用'));
        p.queue.splice(p.queue.indexOf(x),1);schedule();continue;
      }
      const see=x.blind?[]:[...(x.see||[]),...prior.map(a=>a.number)];
      let q;
      try{[q]=gather.requests([{...x,ask:night.ask(x),see}],{...p,source:x.retrySource||p.source,list,got:p.got.filter(a=>see.includes(a.number)).map(a=>memory.read(c,p,a))},runtime)}
      catch(e){
        if(!p.source)throw e;
        const why=x.seat+' · '+gather.unseen(friendly(e.message));
        (p.visibility??=[]).push(why);p.sourceReport=p.visibility.join('\n');
        p.failed.push(why);p.queue.splice(p.queue.indexOf(x),1);schedule();continue;
      }
      return send(p,q);
    }
    if(p.queue.length||p.parts.length||reading()&&!p.until)return;
    if(p.alone)return finish(p,p.failed.length?'未派发，原任务待核对。':undefined);
    p.missing.push(...p.failed);p.failed=[];
    memory.snapshot(p);
    if(night.active(p)&&p.pending?.length){
      if(night.repair(p,listed(p))){delete p.wait;schedule();return}
      p.problem='待核对的交付缺口 '+p.pending.map(a=>a.seat+' '+a.issue).join('、')+'。原单状态未知时不可重发。';
    }
    if(!p.initial&&!p.got.length&&!p.problem&&!p.until)return finish(p,'没有人交回结果，未自动重发。');
    const desk=c.positions().find(x=>x.name==='triage');
    if(!p.until&&c.board().blockedTargets.includes(desk?.target))return finish(p,'Desk 额度不足，已保留回件。');
    if(desk?.state==='busy'||c.board().blockedTargets.includes(desk?.target)){p.wait='等待 Desk 空闲或额度恢复';return}
    check(p.spent<p.budget,'task budget spent');
    if(p.limits&&p.wakes>=p.limits.kimi)return finish(p,'Desk 唤醒次数已到上限');
    if((p.fixed||p.proposalId)&&p.round>0)p.last=true;
    p.left=p.last||p.limits&&p.wakes+1>=p.limits.kimi?0:Math.max(0,Math.min(p.budget-p.spent-2,(p.limits?.members??Infinity)-p.workers));
    const list=p.left?listed(p):[];
    p.demandList=list.map(({name,route,model,effort,free,why,capability,profile,history})=>
      ({name,route,model,effort,free,why,capability,profile,history}));
    if(p.assessBlock){
      const state=gather.roster(runtime,skip).map(x=>[x.name,x.why||'空闲',list.some(y=>y.name===x.name&&y.free)?'可选':'本轮不可派']);
      p.problem+=' 当前岗位状态（不扩大授权）'+JSON.stringify(state)+'。如无需工具即可补足正文，直接交付，单列未运行项。';
      delete p.assessBlock;
    }
    if(p.managed&&p.source?.material?.indexDigest){
      const m=quality.material(c,config,p);
      p.crosscheck={说明:'只核对到以下原行位置，不代表主张为真。已替代回件不可再作依据。',已摘取:[...m.map.keys()],引用:m.anchors,问题:m.issues};
    }
    const optional=night.active(p)&&p.fixed?'':' 无需协作可直接 {"action":"chat","reply":"结论"}。';
    const prompt=(p.initial||p.replan?'你是 Summon 的 Desk。'+(p.problem||'')+'只输出 JSON。需要协作时最多请 '+p.left+' 人次。'+gather.rule(list)+require('./assignments.cjs').hint(p.fixed)+optional+'以下是资料：'+JSON.stringify({需求:p.goal,本机信息:p.facts}):gather.nextPrompt({...p,list,...memory.context(c,p)}))+instructions(p);
    return send(p,{position:'triage',phase:'plan',task:p.root.task,expectRoute:p.desk,prompt,
      ...(p.sourceReport?{sourceNote:p.sourceReport}:{}),
      ...(p.initial?{step:'main',night:{calls:p.budget,until:p.until,paid:p.paid}}:{parent:p.root.id,background:true,step:'summary'+(p.asked?'-'+(p.asked+1):'')})});
  }
  // An immutable handoff describes what was known at the cutoff. Keep
  // later receipts in the local ledger only. They never reopen a task or
  // promote a partial delivery, even if a previously unknown job returns.
  function late(snapshot){
    for(const entry of results){
      if(!entry.awaited?.length)continue;
      for(const e of [...entry.awaited]){
        const row=snapshot.jobs.find(x=>x.number===e.number);
        if(!row||active(row))continue;
        try{
          const j=c.job(e.number);
          if(j.id!==e.id||j.task!==entry.task||j.group!==entry.group||j.step!==e.step||
             j.routeHash!==e.routeHash||j.version!==e.version)continue;
          const ok=j.state==='returned'&&j.dispatched&&!j.stopRequested&&j.output&&hash(j.output)===j.digest;
          if(ok&&!j.closed)c.closePosition(j.id);
          (entry.late??=[]).push({number:e.number,state:j.state,digest:ok?j.digest:undefined,finished:j.finished});
          entry.awaited=entry.awaited.filter(x=>x.number!==e.number);
        }catch{/* Check again on the next ledger change. */}
      }
    }
  }
  function advance(snapshot){
    late(snapshot);
    let alarm=Infinity;
    for(const j of snapshot.jobs){
      if(!active(j)||!j.started||!j.deskWatch)continue;
      const at=j.started+720000;
      if(Date.now()>=at)c.expireDesk(j.number);
      else alarm=Math.min(alarm,at);
    }
    for(const p of [...panels]){
      if(night.active(p))alarm=Math.min(alarm,Date.now()+2500);
      for(const w of Object.values(p.waits||{}))if(w.reset>Date.now())alarm=Math.min(alarm,w.reset);
      if(p.until&&!p.wrapAt)p.wrapAt=p.until-180000;
      if(p.wrapAt>Date.now())alarm=Math.min(alarm,p.wrapAt);
      if(p.until>Date.now())alarm=Math.min(alarm,p.until);
      if(p.writeFailed&&night.active(p)&&Date.now()>=p.retryWrite)delete p.writeFailed;
      if(p.busy||p.writeFailed||p.need&&!p.stopReason)continue;
      p.busy=true;
      tick(p).catch(e=>finish(p,friendly(e.message))).finally(()=>{
        p.busy=false;record();

      });
    }
    record();return alarm;
  }
  function start(p){
    p.deskTarget=config.routes.find(r=>r.id===p.desk)?.target;
    p.wakes=p.spent;p.workers=0;
    if(p.managed||night.active(p))p.ticketIndex=quality.details(c,rows(p).map(x=>x.number)).map(quality.ticket);
    if(p.until)p.wrapAt=p.until-Math.min(180000,Math.floor((p.until-Date.now())/4));
    check(!panels.some(x=>x.root.task===p.root.task),'已有同一任务，未重复提交 / Already started');
    panels.push(p);
    try{record(p)}catch(e){panels.pop();throw e}
    if(night.active(p))runtime.nightGuard?.sync();
    schedule();
  }
  async function repair(group,number,authorize){
    const p=panels.find(v=>v.group===group&&v.need?.number===number);
    check(p&&!p.busy&&!p.stopReason&&!closed,'补权请求已失效或正在处理');
    const need=p.need,{x,mode}=need;
    if(!authorize){delete p.need;delete p.wait;p.stopReason='已拒绝补充授权，不再派单';record();schedule();return p.stopReason}
    const valid=()=>{
      const j=c.job(number);
      check(!closed&&panels.includes(p)&&p.need===need&&!p.stopReason&&!c.preferences().paused&&
        need.generation===c.board().generation&&j.state==='returned'&&j.closed&&!j.stopRequested&&j.task===p.root.task&&j.position===x.seat&&
        bindings(runtime,[x.seat])[x.seat]===p.bindings[x.seat]&&policy.request(p.goal,j.output)===mode,'原单或绑定已变化，未重发');
    };
    valid();
    const source=await authorize(p.root,[x],p.goal,mode);
    valid();
    if(source?.note)return source.note+'。仍在等待补充授权。';
    check(mode==='web'?source?.web:source?.native?.mode===mode||mode==='read'&&source?.material,'范围不匹配');
    return queueRepair(p,source);
  }
  function queueRepair(p,source){
    const need=p.need,{x,number}=need;
    const step=x.seat+'-'+(p.round+1);
    const retry={...x,retryOf:number,retryStep:step,retrySource:source};
    delete retry.number;
    p.queue.unshift(retry);delete p.need;delete p.wait;
    try{record(p.proposalId?{...p,regrant:{number,step,source}}:undefined)}
    catch(e){p.queue.shift();p.need=need;p.wait=need.message;throw e}
    schedule();return '已确认 #'+number+' 的补充授权，按原分工重派一次。';
  }
  return {advance,start,repair,record,panels,results,stop(){for(const p of [...panels])finish(p,'已停止')},close(){closed=true}};
}
module.exports={coordinator,bindings,requirements,gaps};
