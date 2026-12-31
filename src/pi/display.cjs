'use strict';
// Pure UI formatting shared by Pi's live page and the offline tests. Only
// translate known interface fields. No pass over a prompt or reply body.
(function expose(root){
  const pairs=typeof module==='object'?require('./ui-strings.json'):root.SummonTerms;
  const en=new Map(pairs);
  const zh=new Map(pairs.filter(([, ,cn])=>cn).map(([k,,cn])=>[k,cn]));
  const t=(key,...args)=>(en.get(key)??key).replace(/\{(\d+)\}/g,(match,i)=>args[i]??match);
  function error(message,english){
    if(typeof message!=='string')return message;
    const low=/^weekly quota below stop line: ([\w-]+)$/.exec(message);
    if(low){
      const key='{0} 的周余量低于停派线。请点名其他空闲成员，或等额度恢复。';
      return (english?en:zh).get(key).replace('{0}',()=>low[1]);
    }
    if(english)return t(message);
    return zh.get(message)??message;
  }
  function details(raw,english){
    // The very first materials line belongs to the preview envelope. The
    // remainder, including any look-alike envelopes, is opaque.
    if(!english||typeof raw!=='string')return raw;
    return raw.replace(/^([^\n]+ · v\d+)\n材料　(仅文本|\[[^\n]*\])\n/u,(_,route,material)=>
      route+'\n'+t('材料')+'  '+(material==='仅文本'?t('仅文本'):material)+'\n');
  }
  function heading(value){
    return t(value)
      .replace(/^项目 (.+) · 仅本次 Pi 会话只读，不自动发送$/u,(_,project)=>t('项目 {0} · 仅本次 Pi 会话只读，不自动发送',project))
      .replace(/^确认结束该组任务并释放岗位，不标记产物验收通过 · (.+)$/u,(_,id)=>t('确认结束该组任务并释放岗位，不标记产物验收通过 · {0}',id))
      .replace(/^周额度剩余低于 (.+)% 时停止派发？只影响本项目$/u,(_,n)=>t('周额度剩余低于 {0}% 时停止派发？只影响本项目',n))
      .replace(/^恢复派发 #(\d+)？不会重发原任务$/u,(_,n)=>t('恢复派发 #{0}？不会重发原任务',n))
      .replace(/^确认绑定空闲岗位 ([\w.-]+) · 不派发任务$/u,(_,name)=>t('确认绑定空闲岗位 {0} · 不派发任务',name))
      .replace(/^仅本次只读文本 · 最多调用 Kimi 一次、(Lead 一次|Work 一次|Lead 两次、Work 一次)。允许转交本次原文、计划和结果，仅释放本单岗位，产物另行验收。$/u,
        (_,cap)=>t('仅本次只读文本 · 最多调用 Kimi 一次、{0}。允许转交本次原文、计划和结果，仅释放本单岗位，产物另行验收。',t(cap)))
      .replace(/^(Kimi #\d+ · (?:pause|resume) · )确认改变项目暂停状态？$/u,(_,prefix)=>prefix+t('确认改变项目暂停状态？'))
      .replace(/^((?:take|release) [\w .-]+ · )已核实原生 IDE 和其他入口状态$/u,(_,prefix)=>prefix+t('已核实原生 IDE 和其他入口状态'));
  }
  function question(value,groupName,english,isDefault=false){
    const prefix=groupName+' · ';
    if(!english||!groupName||!value.startsWith(prefix))return value;
    const label=(isDefault&&groupName==='默认群 · 终端与旧单'?t(groupName):groupName)+' · ';
    const msg=value.slice(prefix.length);
    const first=msg.split('\n',1)[0];
    const head=heading(first);
    if(first===head)return label+msg;
    const marker='\n原话　',end=msg.indexOf(marker);
    const lines=(end<0?msg:msg.slice(0,end)).split('\n');
    lines[0]=head;
    if(first.startsWith('请用原始证据')&&lines[1])lines[1]=t(lines[1]);
    if(first.startsWith('确认已核对原文')||first.startsWith('请用原始证据')&&lines[1]===t('确认已核对原文和摘要，必测项覆盖目标、方法和版本')){
      // The JSON object itself is part of the exact acceptance record.
      const foot=lines.lastIndexOf('}')+1;
      if(foot>1&&/^已核本地模块 \d+ 项 · 另请核对外部依赖、数据和环境未变$/u.test(lines[foot])){
        lines[foot]=t('已核本地模块 {0} 项 · 另请核对外部依赖、数据和环境未变',lines[foot].split(' ')[1]);
        for(let i=foot+1;i<lines.length;i++){
          lines[i]=lines[i].replace(/^(产物|测试|通过|独立复核证据) /u,(_,k)=>t(k)+' ')
            .replace(/ · (口径|记录) /u,(_,k)=>' · '+t(k)+' ').replace(/ · Profile 默认$/u,' · Profile Default');
        }
      }
    }
    if(first.startsWith('确认绑定空闲岗位 ')&&lines.length===5){
      lines[1]=lines[1].replace(/^原绑定  (.+)$/u,(_,v)=>t('原绑定')+'  '+(v==='无'?t('无'):v));
      lines[2]=lines[2].replace(/^新绑定  /u,t('新绑定')+'  ').replace(/授权层级 (\d+)$/u,(_,n)=>t('授权层级 {0}',n));
      lines[4]=t(lines[4]);
    }
    if(first.startsWith('仅本次只读文本 · 最多调用 Kimi ')){
      const i=lines.findIndex((s,index)=>index>0&&!/^(triage|lead|work(?:\.[\w.-]+)?) /.test(s));
      if(i>0){
        lines[i]=lines[i].replace(/^本次不授权 (lead|work)( 忙 #(\d+)| 暂不可用)，需要时暂停本单，不改派。$/u,
          (_,role,_state,id)=>t('本次不授权 {0}，需要时暂停本单，不改派。',id?t('{0} 忙 #{1}',role,id):t('{0} 暂不可用',role)));
        if(lines[i+1])lines[i+1]=lines[i+1].replace(/^保留前台原单 #(\d+)，本次独立后台处理。$/u,(_,n)=>t('保留前台原单 #{0}，本次独立后台处理。',n));
      }
    }
    return label+lines.join('\n')+(end<0?'':'\n'+t('原话')+'  '+msg.slice(end+marker.length));
  }
  const fragments=pairs.filter(([, , ,kind])=>kind).sort(([a],[b])=>b.length-a.length);
  function reportText(kind,line){
    if(en.has(line))return t(line);
    for(const [text,replacement,,scope] of fragments){
      if(scope===kind&&line.includes(text))line=line.replaceAll(text,replacement);
    }
    return line;
  }
  function usage(line){
    const model=/^(.* · )(\d+) 次  Input (.*)$/.exec(line);
    if(model)return model[1]+model[2]+(model[2]==='1'?' call  Input ':t(' 次  Input '))+reportText('usage',model[3]);
    return reportText('usage',line);
  }
  function status(raw){
    let routes=false;
    return raw.split('\n').map((line,index)=>{
      const floor=/^周剩余停工线 ([0-9.]+)%$/u.exec(line);
      if(floor){routes=true;return t('周剩余停工线 {0}%',floor[1])}
      if(!routes){
        const at=index===0?line.lastIndexOf(' · '):-1;
        return at<0?reportText('status',line):line.slice(0,at)+reportText('status',line.slice(at));
      }
      const at=line.lastIndexOf(' pool=');
      return at<0?t(line):line.slice(0,at)+reportText('meta',line.slice(at));
    }).join('\n');
  }
  function quota(line){
    const floor=/^周余量低于 ([0-9.]+)% 时仅暂停对应订阅池$/u.exec(line);
    return floor?t('周余量低于 {0}% 时仅暂停对应订阅池',floor[1]):reportText('quota',line);
  }
  function result(raw,english,op='',lead=false){
    if(!english||typeof raw!=='string')return raw;
    if(op==='usage')return raw.split('\n').map(usage).join('\n');
    if(op==='quota')return raw.split('\n').map(quota).join('\n');
    if(op==='status')return status(raw);
    if(op==='show'||op==='check'){
      const separator='\n\n任务记录\n',start=raw.lastIndexOf(separator);
      if(start<0)return raw;
      const hint='\n看完后可点「结束」释放岗位。结束不会标记为验收通过。';
      let answer=raw.slice(0,start);
      if(answer.endsWith(hint))answer=answer.slice(0,-hint.length)+'\n'+t(hint.slice(1));
      const disclaimer='回复待核 · 未验收 · 不能直接用作产物';
      if(lead&&answer.startsWith(disclaimer+'\n'))answer=t(disclaimer)+answer.slice(disclaimer.length);
      const record=raw.slice(start+separator.length).split('\n').map(line=>line
        .replace(/^(群|岗位|请求|材料) /u,(_,title)=>t(title)+' ')
        .replace(/ · (路线|实际|人工报告|回执|原单) /gu,(_,title)=>' · '+t(title)+' ')
        .replace(/ · 已结束$/u,' · '+t('已结束'))).join('\n');
      return answer+'\n\n'+t('任务记录')+'\n'+record;
    }
    if(op==='clients'){
      const lines=raw.split('\n');
      lines[0]=t(lines[0]);
      if(lines.at(-1)==='没有匹配的路线')lines[lines.length-1]=t(lines.at(-1));
      return lines.join('\n');
    }
    if(op==='floor')return raw.replace(/^周剩余停工线 ([\d.]+)%$/u,(_,floor)=>t('周剩余停工线 {0}%',floor));
    if(op==='context')return raw.replace(/^(已启用本地只读|已撤销) · /u,(_,label)=>t(label)+' · ');
    return raw;
  }
  // Only server-designated, locally generated status lines. Never use this
  // formatter for an assistant's own reply or for a user's text.
  function local(value,english){
    const end=value.indexOf('\n\n');
    const header=end<0?value:value.slice(0,end);
    return header.split('\n').map(line=>error(line,english)).join('\n')+(end<0?'':value.slice(end));
  }
  const api=Object.freeze({question,details,error,result,local});
  if(typeof module==='object')module.exports=api;
  else root.SummonDisplay=api;
})(globalThis);
