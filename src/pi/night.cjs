'use strict';
const {randomUUID}=require('node:crypto');
const {check}=require('../store.cjs');
const {bindings}=require('./coordinator.cjs');
const {text,checkedPrompt}=require('./commands.cjs');
const {workCap}=require('./conversation.cjs');

function deadline(raw,now=Date.now()){
  if(/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)){
    const end=new Date(now),[h,m]=raw.split(':').map(Number);
    end.setHours(h,m,0,0);
    if(+end<=now)end.setDate(end.getDate()+1);
    return end;
  }
  const match=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(raw);
  const end=new Date(raw);
  check(match&&Number.isFinite(+end)&&new Date(match[1]).toISOString().slice(0,10)===match[1],
    '停止时间用 HH:MM，或带时区的绝对时间，如 2027-01-01T08:50:00Z');
  check(+end>now,'指定的停止时间已过期，不会顺延到明天。');
  check(+end-now<=25*3600000,'一次值守最长至次日同一时间。');
  return end;
}

async function setup({input,r,runtime,group,options,confirm}){
  const {c}=runtime;
  if(!input.startsWith('/')){
    const v=c.settings();
    const time=/(?:明早|明天早上|早上|上午|到|截止)\s*([01]?\d|2[0-3])(?:[:：点时]([0-5]\d)?)/.exec(input);
    input='/night '+v.night+'+'+v.kimi+' '+(time?time[1].padStart(2,'0')+':'+(time[2]||'00'):'07:00')+' '+input;
  }
  checkedPrompt(input);
  const profile=/^\/skill\s+([\w.-]+)\s+(.+)$/iu.exec(input);
  if(/^\/skill\b/i.test(input)){
    check(profile,'用法 /skill 岗位 一行备注，最多 160 字。用 - 删除。');
    const find=()=>c.positions().find(x=>x.name===profile[1].toLowerCase());
    const seat=find(),notes=runtime.memberNotes,id=require('./member-memory.cjs').identity;
    check(seat?.model&&seat.effort&&notes,'请选择已配置的成员');
    check(options.noteKey===undefined||options.noteKey===id(seat),'模型或档位已变化，请重新打开成员卡');
    const importing=profile[2]==='--legacy';
    const value=importing?notes.previous(seat):profile[2]==='-'?'':profile[2].trim();
    check(value!==undefined,'没有待确认的旧备注');
    check([...value].length<=160,'备注最多 160 字');
    if(value)checkedPrompt(value);
    const label=seat.model+' · '+seat.effort;
    const msg=importing?'旧备注没有档位记录。是否将下列原文转入 '+label+'，替代该档位现有备注？\n'+value:
      value?'为 '+label+' 保存我的印象，仅供 Desk 选人参考。':'删除 '+label+' 的备注？';
    check(await confirm(msg),'未保存');
    check(id(find())===id(seat),'模型或档位已变化，请重新确认');
    notes.save(seat,value,importing);
    return label+(value?' · 已保存备注':' · 已删除备注');
  }
  const amend=/^\/add\s+#?(\d+)\s+([\s\S]{1,2000})$/.exec(input);
  if(amend){
    check(await confirm(/^-\w[\w.-]*$/.test(amend[2])?'取消该岗位的待办，已派发的请求仍可交回。':'补充到原任务，后续只读请求将包含补充内容。'),'未补充');
    options.adjust(+amend[1],amend[2]);return '已补充到原任务。';
  }
  const prefs=c.settings();
  if(/^\/limits\b/.test(input)){
    const change={};
    for(const token of input.split(/\s+/).slice(1)){
      const pair=/^(five|finish|day|night|kimi)=(\d+)$/.exec(token);
      check(pair,'用法 /limits five=10 finish=15 day=20 night=60 kimi=64');change[pair[1]]=+pair[2];
    }
    if(Object.keys(change).length)check(await confirm('调整项目设置，five 为五小时停派线，finish 为周收尾线，day/night 为成员次数，kimi 为主管次数。'),'未修改');
    const v=Object.keys(change).length?c.settings(change):prefs;
    return '五小时 '+v.five+'% · 周收尾 '+v.finish+'% · 白天成员 '+v.day+' · 值守成员 '+v.night+' · Desk '+v.kimi;
  }
  const m=/^\/night\s+(\d+)(?:\+(\d+))?\s+(\S+)\s+([\s\S]+)$/.exec(input);
  const total=m&&!m[2],max=runtime.config.budget??8;
  check(m&&+m[1]>=1&&(total?+m[1]<=max:+m[1]<=prefs.night&&+m[2]>=1&&+m[2]<=prefs.kimi),
    '格式 /night 成员次数+Desk次数 HH:MM [--parallel=2] [--machine] 需求，或使用原总次数上限 '+max);
  const budget=+m[1]+Number(m[2]||0),end=deadline(m[3]);
  let goal=m[4].trim(),machine=false,parallel;
  const backups={};
  while(goal.startsWith('--')){
    const flag=/^(\S+)(?:\s+|$)/.exec(goal)[1];
    if(flag==='--machine'&&!machine)machine=true;
    else if(/^--parallel=[1-6]$/.test(flag)&&!parallel)parallel=Number(flag.at(-1));
    else if(/^--backup=(?:work|lead|review)(?:\.[\w-]+)?:(?:work|lead|review)(?:\.[\w-]+)?$/.test(flag)){
      const [primary,standby]=flag.slice(9).split(':');
      check(primary!==standby&&!backups[primary]&&!Object.values(backups).includes(standby),'备用岗位须独立且不可重复。');
      backups[primary]=standby;
    }
    else check(false,'不支持或重复的值守选项。并发数用 --parallel=1 至 --parallel=6。');
    goal=goal.slice(flag.length).trim();
  }
  check(goal.length<=4000,'值守需求最多 4000 字。');
  const finish=Number(/(?:周(?:额度|余量)?|额度|余量|剩余|收尾线)(?:剩余)?\s*(?:低于|少于|小于|不到|<|为|设为)?\s*(\d{1,3})(?:\s*[%％]|\s*(?:停|收尾|了再))/i.exec(goal)?.[1]??prefs.finish);
  check(finish<=100,'周收尾线须为 0 至 100');
  const limits={members:total?Math.min(budget-1,prefs.night):+m[1],kimi:total?Math.min(budget,prefs.kimi):+m[2],finish};
  parallel=Math.min(parallel||2,limits.members);
  check(require('./coordinator.cjs').requirements(goal).length,'请写明需求');
  const facts=machine?text(await runtime.machine()).slice(0,1200):'';
  const available=r.seats(true);
  const fixed=require('./assignments.cjs').parse(goal,available.map(x=>x.why==='额度不足'?{...x,waitable:true}:x));
  for(const [primary,standby] of Object.entries(backups)){
    const member=available.find(x=>x.name===standby);
    check(fixed?.parts.some(x=>x.seat===primary)&&!fixed.parts.some(x=>x.seat===standby)&&
      member?.free&&!member.meter&&runtime.c.memberRoute(standby)?.noExtraCost,'备用岗位须为空闲的独立订阅席，并明确指定原岗位的职责。');
    const session=require('./control.cjs').sessionKey;
    check(![...fixed.parts.map(x=>x.seat),'triage',...Object.values(backups).filter(x=>x!==standby)]
      .some(n=>session(c.memberRoute(n))===session(c.memberRoute(standby))),'备用岗位与本次其他席位共用会话。');
  }
  if(fixed)check(fixed.parts.length<=limits.members&&limits.kimi>=2&&budget>=fixed.parts.length+2,'指定分工超出值守预算，未派发。');
  const list=available.filter(x=>(!fixed||fixed.extra||fixed.parts.some(p=>p.seat===x.name)||Object.values(backups).includes(x.name))&&(x.free||x.why==='额度不足'||x.waitable&&fixed));
  const desk=c.positions().find(x=>x.name==='triage');
  check(desk?.route,'Desk 未配置');
  const seats=[desk,...list],names=seats.map(x=>x.name);
  const before=bindings(runtime,names);
  const subscriptions=seats.filter(x=>{
    const p=c.positions().find(y=>x.name===y.name);
    const route=runtime.config.routes.find(y=>y.id===p.route);
    return route?.location==='cli'&&!route.meter&&(runtime.config.managed||route.cli?.overnightConsent);
  });
  const deskMeter=runtime.config.routes.find(x=>x.id===desk.route)?.meter;
  const fees=[{name:'Desk',meter:deskMeter},...list].filter(x=>x.meter)
    .map(x=>x.name+' · '+require('./metered.cjs').label(x.meter));
  const oneRound=fixed&&(limits.members===fixed.parts.length||budget===fixed.parts.length+2);
  const drive=!machine&&!fees.length&&require('./desk-outbox.cjs').offer(runtime.config,goal);
  const generation=c.board().generation;
  const msg='只读无人值守 · 成员 ≤ '+limits.members+' · 并发 ≤ '+parallel+' · Desk ≤ '+limits.kimi+' · 合计 ≤ '+budget+' · 周收尾 '+finish+'% · 五小时 '+prefs.five+'% · '+end.toLocaleString()+' 停派，已发请求可晚到。关窗继续，STOP 终止。任务和进度保存在本机。\n'+
    '在总次数内补交未完成项，单项最多自动补交两次，状态未知和按量付费的单不自动重发。服务意外退出可由本次守护进程恢复。\n'+
    (drive?'仅验收合格后把 Desk 最终报告归档到私有 Drive「'+drive.title+'」并回读，原始回件和交接记录留在本机。归档中断可在 24 小时内续传。写“不上传”可关闭。\n':'')+
    (oneRound?'当前成员预算只够一轮，不能自动补交。\n':'')+
    Object.entries(backups).map(([a,b])=>a+' 额度不足、离线或封存后，可由 '+b+' 接手原职责。状态未知不改派。\n').join('')+
    (fixed?'Desk 提前回答时按下列确认过的分工启动，保留顺序和盲审。\n':'')+
    (fixed?'已指定 '+fixed.parts.map(x=>x.seat+' '+x.ask).join('、')+'，盲审不附带其他回件。\n':'Desk 按需选择成员，盲审不转交他人评价。\n')+[desk,...list].map(x=>[x.name,x.model,x.effort,x.web?'可联网':''].join(' ')).join('\n')+'\n电脑配置：'+(facts||'不提供');
  const notice=subscriptions.length?'\n套餐默认不参与值守。逐项勾选前请核实服务商允许自动化及非交互调用。':'';
  check(await confirm(msg+notice+(fees.length?'\n'+fees.join('\n')+'\n默认排除按量付费。':''),undefined,{kind:'night',text:input,subscriptions:subscriptions.map(x=>(x===desk?'Desk':x.name)+' · '+x.model)}),'未授权，未派发');
  check(JSON.stringify(before)===JSON.stringify(bindings(runtime,names)),'绑定已更改，请重新确认。');
  const allowed=x=>!subscriptions.includes(x)||options.subscriptions?.[subscriptions.indexOf(x)]===true;
  check(allowed(desk),'Desk 套餐未勾选本次值守，未派发。');
  const paid=fees.length>0&&options.paid===true;
  check(!deskMeter||paid,'Desk 按量付费，未勾选授权，未派发。');
  const cast=list.filter(x=>allowed(x)&&(!x.meter||paid)).map(x=>x.name);
  if(fixed)check(fixed.parts.every(x=>cast.includes(x.seat)),'指定成员未获本次授权，不改派。');
  check(Object.values(backups).every(x=>cast.includes(x)),'备用席未获本次授权，未派发。');
  const pins=bindings(runtime,['triage',...cast]);
  check(+end>Date.now(),'已到停止时间');
  check(generation===c.board().generation,'项目授权变化');
  options.gathered({group,paid,goal,fixed,drive,archiveGeneration:generation,limits,parallel,backups,continuous:true,root:{task:randomUUID()},facts,parts:[],queue:[],at:0,initial:true,until:+end,
    failed:[],cast,bindings:pins,budget,spent:0,round:0,got:[],missing:[],asked:0,workCap:workCap(goal),desk:desk.route});
  return '已安排，停止时间 '+end.toLocaleString();
}
function bedtime(input){
  return !/^\/|[@＠]|(?:不要|别|无需|取消|不用|不想)(?:开启|安排|启动)?(?:值守|无人值守|派单|执行|叫人)/.test(input)&&
    /(?:我要?睡(?:觉)?了|先睡了|明早.{0,8}(?:看|给我|交|要)|明天早上.{0,8}(?:看|给我|交|要)|睡醒.{0,6}看|(?:请|开|做|整夜)值守|无人值守)/.test(input);
}
module.exports={setup,bedtime,deadline};
