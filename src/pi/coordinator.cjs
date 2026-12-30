'use strict';
const {tx,check}=require('../store.cjs');
const {active,routeKey}=require('./control.cjs');
const gather=require('./gather.cjs');
const {gate}=require('./desk-quota.cjs');
const approval=require('./approval.cjs');
const {summaryDecision}=require('./commands.cjs');
const handoff=require('./desk-handoff.cjs');
const memory=require('./desk-memory.cjs');
const {friendly}=require('./chat-view.cjs');

function bindings(runtime,names){
  const {c,config}=runtime;
  return Object.fromEntries(c.positions().filter(x=>names.includes(x.name)).map(x=>{
    const route=config.routes.find(r=>r.id===x.route);
    return [x.name,route&&routeKey(route)];
  }));
}
const requirements=goal=>goal.split(/[\n；;。！？]+/).map(x=>x.trim()
  .replace(/^(?:(?:你好|早安|晚安|辛苦了|麻烦你了|谢谢你?|我要?睡(?:觉)?了|先睡了|明早(?:我)?看(?:结果)?|睡醒再看)[，,、\s]*)+/,'')
  .replace(/[，, ]*(?:谢谢你?|晚安|辛苦了|明早(?:我)?看(?:结果)?)$/,'')).filter(Boolean);
function instructions(p){
  if(!p.until)return '';
  const items=requirements(p.goal);
  return '\n本次只读值守，最终答复严格使用 {"action":"chat","reply":"结论\\n建议：下一步\\n待决定：问题\\n未核实：缺口","basis":["第一项的依据和局限","第二项的依据和局限"]}。'
    +'示例仅说明格式。basis 必须恰好 '+items.length+' 个非空短字符串，按下列要求顺序逐一对应，不写状态或要求编号。没有证据就写缺少什么。'
    +(p.got.length>1?'依据中用 A1、A2 等指向以下回件，不能编造。'+JSON.stringify(p.got.map((x,i)=>['A'+(i+1),x.number])):'只有一份成员回件时程序自动关联，不用写单号。')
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
      if(end.length)put(rk,end);
    });
    stored=now;
  }
  const rows=p=>c.board().jobs.filter(x=>x.task===p.root.task);
  function finish(p,reason){
    if(!panels.includes(p)||closed)return;
    if(p.until){
      // Persist the endpoint before publishing. Recovery never runs the plan again.
      if(!p.ending){
        memory.snapshot(p);
        p.ending=handoff.stop(c,p,reason);
        p.ending.blocked=!!reason;
        record();
      }
      let file;
      try{file=handoff.publish(c,p,requirements,record)}catch{
        p.wait='交接文件保存失败，现场已保留。请核对本机目录权限后重新打开。';
        p.writeFailed=true;record();return;
      }
      panels.splice(panels.indexOf(p),1);
      results.unshift({group:p.group,at:p.at,task:p.root.task,body:file.title,time:file.time,handoff:true,
        blocked:p.ending.blocked,...(p.stopReason?{checkpoint:{goal:p.goal,queue:p.queue,received:p.got.map(x=>x.number),missing:p.missing,memo:p.memo}}:{})});
      record();schedule();return;
    }
    panels.splice(panels.indexOf(p),1);
    if(reason||p.missing.length){
      const jobs=rows(p);
      const names={ds:'DS',kimi:'Kimi',agy:'Gemini',codex:'Codex',claude:'Claude'};
      const labels={returned:'已交回',failed:'失败',cancelled:'已取消',blocked:'未发出',running:'进行中',waiting:'等待中',unknown:'未收到回件',reserved:'已排队',stale:'已过期'};
      const progress=jobs.map(j=>'#'+j.number+' '+(names[j.target]||j.position)+' '+(labels[j.state]||'待核对')).reverse().join('、');
      const body=[reason,progress,[...p.missing,...p.failed].join('、')].filter(Boolean).join('\n');
      results.unshift({group:p.group,at:p.at,task:p.root.task,body,blocked:!!reason});
      record();
      if(reason)note('还没能汇总',body);
    }else record();
  }
  function adopt(p,j){
    const x=p.intent;
    p.at=j.number;p.spent++;
    if(x.position==='triage')p.wakes++;else p.workers++;
    if(x.position==='triage'){
      if(x.step==='main'){p.root.id=c.job(j.number).id;p.initial=false}
      else {p.asked++;if(x.replan)p.root.id=c.job(j.number).id}
      p.final=j.number;
    }else{
      const part=p.queue.find(a=>a.seat===x.position);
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
    check(!p.bindings||p.bindings[position]&&bindings(runtime,[position])[position]===p.bindings[position],'成员绑定已变化，请重新确认。');
    if(p.until)check(Date.now()<p.until,'已到停止时间');
    p.intent={position,step,...(p.replan?{replan:true}:{})};record();
    try{
      const auth={...approval.scope(p.group,c.board().generation),seatOnly:true};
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
      p.queue=p.queue.filter(x=>x.seat!==position);p.failed.push(position+' 未发出'+(/余额|按量付费/.test(e.message)?'，请核对余额和底线':''));schedule();
    }
  }
  function decide(p,j){
    let d;
    try{if(j.state==='returned')d=(j.step==='main'||p.invalid?require('./commands.cjs').triageDecision:summaryDecision)(j.output)}
    catch{
      if(p.problem?.includes('额度不足'))return finish(p,p.problem+'，Desk 重排未成功，已停止。');
      if(p.invalid||p.spent>=p.budget||p.wakes>=p.limits?.kimi)return finish(p,'Desk 计划格式错误，无法继续。');
      p.invalid=true;p.final=undefined;p.problem='计划格式错误，只返回符合要求的 JSON 对象。';
      p.replan=j.step==='main';return;
    }
    delete p.invalid;
    if(j.state!=='returned'){
      if(j.funds)return finish(p,'按量付费请求未交回，未自动重试。');
      if(!p.quotaFailure&&p.retryUsed||p.spent>=p.budget||!['failed','blocked','cancelled'].includes(j.state)||
        j.state==='cancelled'&&j.reason!=='desk_timeout')return finish(p,'Desk 未交回有效结果，已停止。');
      if(j.step==='main')p.replan=true;
      if(!p.quotaFailure)p.retryUsed=true;
      delete p.quotaFailure;p.final=undefined;p.problem='上次汇总未成功，请根据原有回件继续。';return;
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
    if(p.fixed&&p.round===0&&d?.action!=='gather')return finish(p,'Desk 未按指定分工生成计划，未改派。');
    if(d?.reply&&d.action!=='note'){
      const rows=p.until?evidence(p,d):'';
      const missing=p.until?gaps(p,rows):[];
      if(!missing.length){
        p.conclusion=j.number;
        if(p.until&&d.basis)p.basis=rows;
        done(p,d.reply);
        try{c.closePosition(p.root.id)}catch{}
        return finish(p);
      }
      problem='以下要求缺少状态或有效依据：'+missing.join('、');
    }else if(d?.action==='gather'){
      if(p.fixed&&p.round>0)return finish(p,'指定分工已结束，未授权追加或替换成员。');
      const list=listed(p);
      if(p.fixed)d.parts=require('./assignments.cjs').enforce(p.fixed,d.parts,list);
      problem=gather.blocked(d.parts.map(x=>x.seat),list.map(x=>p.until&&x.why==='额度不足'?{...x,free:true}:x),p.left)||
        (d.parts.some(x=>x.see?.some(n=>!p.got.some(y=>y.number===n)))?'see 里有不存在的单号':'');
      if(!problem){
        p.assessment=d.memo||d.say||p.assessment;
        p.queue=d.parts;p.round++;delete p.problem;return;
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
    if(p.wait==='已暂停')delete p.wait;
    if(p.final){
      const j=c.job(p.final);
      if(j.stopRequested)return finish(p,'已停止');
      if(active(j))return;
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
      if(j.state==='returned'&&j.output){
        memory.index(p,x,j);
        let report;
        try{report=require('../strict-json.cjs').parseStrictJson(j.output)}catch{}
        if(['BLOCKED','PARTIAL'].includes(report?.s)||/^BLOCKED\b/.test(j.output.trim())){
          const partial=report?.s==='PARTIAL'||/编译器|无法编译|缺少编译|未安装|空工作区|工作区为空|目录为空|compiler|empty workspace/i.test(j.output);
          p.problem='#'+j.number+(partial?' 有子步骤未完成，区分交付和运行验证。':' 报告阻塞，核对是否确实阻止整单。')+
            '先核对用户给定的目标、约束和最新补充，检查当前可用成员与只读替代路径，能继续就完成可做部分。不能用成员自述代替授权或要求用户重述已有信息。';
          if(report?.s!=='PARTIAL')p.got.at(-1).blocked=true;
          p.assessBlock=true;
        }
        try{if(!j.closed)c.closePosition(j.id)}catch{}
      }else p.failed.push(x.seat+' #'+x.number+' 未交回');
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
      return finish(p,p.stopReason);
    }
    if(p.until&&!p.initial&&Date.now()>=p.wrapAt&&!p.closing){
      p.closing=p.last=true;
      p.missing.push(...p.parts.map(x=>x.seat+' #'+x.number+' 收尾时仍在途'),...p.queue.map(x=>x.seat+' 收尾前未开始'));
      p.parts=[];p.queue=[];p.problem='即将到停止时间，只根据已经交回的材料给出结论和缺口。';
    }
    for(const x of [...p.queue]){
      const deps=x.after||[];
      if(deps.some(n=>p.parts.concat(p.queue).some(a=>a.seat===n)))continue;
      const prior=p.got.filter(a=>!a.blocked&&a.round===p.round&&deps.includes(a.seat));
      if(prior.length!==deps.length){
        p.failed.push(x.seat+' 因依赖失败未开始');p.queue.splice(p.queue.indexOf(x),1);schedule();continue;
      }
      const list=listed(p),seat=list.find(a=>a.name===x.seat);
      if(p.until&&seat){
        const hold=await gate(runtime,p,seat.target);
        if(hold){
          if(hold.reset&&hold.reset<p.wrapAt){p.wait=x.seat+' '+hold.reason;continue}
          p.failed.push(x.seat+' 未开始，'+hold.reason);p.queue.splice(p.queue.indexOf(x),1);
          if(!seat.meter)p.noPaidFallback=true;
          p.problem='该成员额度不足，请改派或收尾。';schedule();continue;
        }
      }
      if(!seat?.free&&!(p.until&&seat?.why==='额度不足'&&listed(p).find(a=>a.name===x.seat)?.free)){
        p.failed.push(x.seat+' 未开始，'+(seat?.why||'成员不可用'));
        p.queue.splice(p.queue.indexOf(x),1);schedule();continue;
      }
      const see=x.blind?[]:[...(x.see||[]),...prior.map(a=>a.number)];
      const [q]=gather.requests([{...x,see}],{...p,list,got:p.got.filter(a=>see.includes(a.number)).map(a=>memory.read(c,p,a))});
      return send(p,q);
    }
    if(p.queue.length||p.parts.length||reading()&&!p.until)return;
    p.missing.push(...p.failed);p.failed=[];
    memory.snapshot(p);
    if(!p.initial&&!p.got.length&&!p.problem&&!p.until)return finish(p,'没有人交回结果，未自动重发。');
    const desk=c.positions().find(x=>x.name==='triage');
    if(!p.until&&c.board().blockedTargets.includes(desk?.target))return finish(p,'Desk 额度不足，已保留回件。');
    if(desk?.state==='busy'||c.board().blockedTargets.includes(desk?.target)){p.wait='等待 Desk 空闲或额度恢复';return}
    check(p.spent<p.budget,'task budget spent');
    if(p.limits&&p.wakes>=p.limits.kimi)return finish(p,'Desk 唤醒次数已到上限');
    if(p.fixed&&p.round>0)p.last=true;
    p.left=p.last||p.limits&&p.wakes+1>=p.limits.kimi?0:Math.max(0,Math.min(p.budget-p.spent-2,(p.limits?.members??Infinity)-p.workers));
    const list=p.left?listed(p):[];
    if(p.assessBlock){
      const state=gather.roster(runtime,skip).map(x=>[x.name,x.why||'空闲',list.some(y=>y.name===x.name&&y.free)?'可选':'本轮不可派']);
      p.problem+=' 当前岗位状态（不扩大授权）'+JSON.stringify(state)+'。如无需工具即可补足正文，直接交付，单列未运行项。';
      delete p.assessBlock;
    }
    const prompt=(p.initial||p.replan?'你是 Summon 的 Desk。'+(p.problem||'')+'只输出 JSON。需要协作时最多请 '+p.left+' 人次。'+gather.rule(list)+require('./assignments.cjs').hint(p.fixed)+' 无需协作可直接 {"action":"chat","reply":"结论"}。以下是资料：'+JSON.stringify({需求:p.goal,本机信息:p.facts}):gather.nextPrompt({...p,list,...memory.context(c,p)}))+instructions(p);
    return send(p,{position:'triage',phase:'plan',task:p.root.task,expectRoute:p.desk,prompt,
      ...(p.initial?{step:'main',night:{calls:p.budget,until:p.until,paid:p.paid}}:{parent:p.root.id,background:true,step:'summary'+(p.asked?'-'+(p.asked+1):'')})});
  }
  function advance(snapshot){
    let alarm=Infinity;
    for(const j of snapshot.jobs){
      if(!active(j)||!j.started||!j.deskWatch)continue;
      const at=j.started+720000;
      if(Date.now()>=at)c.expireDesk(j.number);
      else alarm=Math.min(alarm,at);
    }
    for(const p of [...panels]){
      for(const w of Object.values(p.waits||{}))if(w.reset>Date.now())alarm=Math.min(alarm,w.reset);
      if(p.until&&!p.wrapAt)p.wrapAt=p.until-180000;
      if(p.wrapAt>Date.now())alarm=Math.min(alarm,p.wrapAt);
      if(p.until>Date.now())alarm=Math.min(alarm,p.until);
      if(p.busy||p.writeFailed)continue;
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
    if(p.until)p.wrapAt=p.until-Math.min(180000,Math.floor((p.until-Date.now())/4));
    panels.push(p);try{record(p)}catch(e){panels.pop();throw e}schedule();
  }
  return {advance,start,record,panels,results,stop(){for(const p of [...panels])finish(p,'已停止')},close(){closed=true}};
}
module.exports={coordinator,bindings,requirements,gaps};
