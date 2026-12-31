'use strict';
// What the desktop shows for free discussion, and what its buttons do. The
// window only renders these rows and sends back the key that was clicked.
const {check}=require('../store.cjs');
const {spelled}=require('./workspace-discussion.cjs');
const {label}=require('./workspace-tier.cjs');
const path=require('node:path');
const clock=at=>new Date(at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
const STATE={running:['讨论中','Discussing'],paused:['已暂停','Paused'],ended:['已结束','Ended'],idle:['准备中','Not started']};
const item=(key,title,title_en,more={})=>({key,title,title_en,...more});
const refuse=(ok,zh,en)=>{if(!ok){const e=Error(zh);e.en=en;throw e}};

function ui(engine,{open,note=()=>{}}={}){
  // Setup is a draft of this window only. Nothing is sent until "start".
  const drafts=new Map();
  const picked=new Map();
  const draft=room=>drafts.get(room);
  const active=room=>{const m=engine.current(room);return m&&m.state!=='ended'?m:undefined};

  async function prepare(room){
    const old=draft(room);
    const checked=await engine.preflight(room);
    const names=new Set(checked.members.map(x=>x.seat));
    drafts.set(room,{checked,
      chosen:old?old.chosen.filter(x=>names.has(x)):checked.members.filter((x,i,all)=>x.ok&&(!x.role||all.findIndex(y=>y.ok&&y.role===x.role)===i)).map(x=>x.seat),
      moderator:old?.moderator||'',added:old?.added,bundle:old?.bundle,limit:old?.limit||checked.limit,token:old?.token||require('node:crypto').randomUUID()});
  }
  // A dropped or picked file goes into the open meeting, or waits on the preparation page.
  function add(file,room){
    const d=draft(room);
    refuse(!d?.starting,'正在开始讨论，等开场后再加一次。','The discussion is starting. Add the file again once it has opened.');
    if(d){Object.assign(d,engine.stage(d.added||[],d.bundle,engine.readShared(file)));delete d.error;return}
    refuse(active(room),'现在没有进行中的讨论。先点“新讨论”，再加文件。','No open discussion. Start preparing one, then add the file.');
    engine.share(room,file);
  }
  async function act(data,room){
    const d=draft(room);
    if(d)delete d.error;
    try{return await run(data,room)}
    catch(e){const open=draft(room);if(open)open.error={zh:e.message,en:e.en||e.message};throw e}
  }
  async function run(data,room){
    const [op,arg='']=String(data.op||'').split(':');
    const d=draft(room);
    if(op==='discuss'){
      engine.mode(room,'discussion');
      if(!active(room)&&!engine.current(room))await prepare(room);
      return;
    }
    if(op==='work'){engine.mode(room,'work');drafts.delete(room);picked.delete(room);return}
    check(engine.mode(room)==='discussion','请先切到自由讨论');
    // A fresh check while starting would forget that it is starting.
    if(op==='setup'||op==='check')return d?.starting?undefined:prepare(room);
    if(op==='cancel'){engine.cancel(room);drafts.delete(room);picked.delete(room);return}
    if(op==='toggle'){
      check(d,'请重新打开准备页');
      d.chosen=d.chosen.includes(arg)?d.chosen.filter(x=>x!==arg):[...d.chosen,arg];
      if(!d.chosen.includes(d.moderator))d.moderator='';
      return;
    }
    if(op==='moderator'){check(d?.chosen.includes(arg),'先勾选这位');d.moderator=d.moderator===arg?'':arg;return}
    if(op==='limit'){check(d,'请重新打开准备页');d.limit=Math.max(2,Math.min(d.checked.ceiling,d.limit+Number(arg)));return}
    if(op==='start'){
      check(d,'请重新打开准备页');
      const files=String(data.files||'').split(/[,，\n]/).map(x=>x.trim()).filter(Boolean);
      d.starting=true;
      try{await engine.start(room,{seats:d.chosen,topic:String(data.topic||'').trim(),moderator:d.moderator,limit:d.limit,files,added:d.added,bundle:d.bundle,token:d.token})}
      finally{d.starting=false;const fresh=engine.setup(room);if(fresh&&drafts.get(room)===d)d.checked={...d.checked,members:d.checked.members.map(x=>fresh.members.find(y=>y.seat===x.seat)||x)}}
      drafts.delete(room);return;
    }
    if(op==='clearfiles'){check(d&&!d.starting,'请重新打开准备页');d.added=undefined;d.bundle=undefined;return}
    if(op==='pause')return engine.pause(room);
    if(op==='resume')return engine.resume(room);
    if(op==='end')return engine.end(room);
    if(op==='export'){
      const file=engine.exportFile(room);
      note('讨论记录已导出',path.basename(file)+'\n'+file);
      return open?.(file);
    }
    if(op==='pick'){picked.set(room,picked.get(room)===arg?'':arg);return}
    if(op==='join'||op==='join-new'){await engine.join(room,arg,op==='join'?'all':'from-join');picked.delete(room);return}
    if(op==='leave'){engine.leave(room,arg);picked.delete(room);return}
    throw Error('未知操作');
  }
  // A typed line while the chat is in discussion mode. Never goes to Desk.
  function line(words,room){
    const text=String(words).trim();
    const changed=/^\/topic\s+([\s\S]+)$/.exec(text);
    if(!active(room)&&engine.current(room))refuse(false,'这场讨论已经结束，不会再调用模型。纪要点“导出”拿文件；要继续请点“新讨论”。',
      'This discussion has ended and calls no more models. Use Export for the file, or New to go on.');
    refuse(active(room),'讨论还没开始。先点“开始讨论”，或切回普通协作再发。','No discussion yet. Start one, or switch back to Collaborate.');
    if(changed)return engine.topic(room,changed[1]);
    const replyTo=[...text.matchAll(/(?<![\w])#m?(\d+)\b/g)].map(x=>'m'+x[1]);
    const body=text.replace(/^(?:#m?\d+\s+)+/,'');
    refuse(body,'请写下内容','Write something first');
    return engine.say(room,body,{replyTo});
  }
  const takes=(words,room)=>engine.mode(room)==='discussion'&&!/^\/(?!topic\s)/.test(String(words).trim())&&!/^(STOP|急停)$/i.test(String(words).trim());

  function memberRows(m,busy){
    return m.members.map(x=>{
      const speaking=busy.has(x.seat);
      const status=!x.active?['已退出','Left']:speaking?['发言中','Speaking']:x.failed===m.topic.v?['故障','Failed']:
        m.state==='paused'?['已暂停','Paused']:m.state==='ended'?['已结束','Ended']:
        m.messages.filter(y=>y.from===x.seat&&(y.kind==='say'||y.kind==='pass')).at(-1)?.kind==='pass'?['暂无补充','Nothing to add']:['等待','Waiting'];
      const role=x.role==='secretary'?['秘书 · ','Secretary · ']:['',''];
      return item(x.seat,x.title,x.title,{detail:role[0]+status[0],detail_en:role[1]+status[1],
        tone:!x.active?'gone':speaking?'busy':x.failed===m.topic.v?'bad':x.seat===m.moderator?'lead':''});
    });
  }
  function buttons(room,m){
    const out=[];
    if(!m||m.state==='ended'){
      if(!draft(room))out.push(item('setup','新讨论','New',{primary:true}));
      if(m)out.push(item('flow','流程图','Flow'),item('export','导出','Export'));
      return out;
    }
    if(m.state==='running')out.push(item('pause','暂停','Pause'));
    else out.push(item('resume','继续','Resume',{primary:true}));
    out.push(item('flow','流程图','Flow'),item('addfile','加文件','+ File'),item('end','结束','End',{danger:true}),item('export','导出','Export'));
    const who=picked.get(room);
    const seat=who&&engine.seats().find(p=>p.name===who);
    if(who&&m.members.some(x=>x.seat===who&&x.active))out.push(item('leave:'+who,'让 '+who+' 退出',who+' leaves',{danger:true}));
    else if(seat)out.push(item('join:'+who,'加入 '+who+'（可看之前记录和材料）','Add '+who+' (sees earlier record and material)',{primary:true}),
      item('join-new:'+who,'只看之后的内容','Only what follows'));
    else for(const x of m.invites.filter(x=>!m.members.some(y=>y.seat===x.seat&&y.active)).slice(0,2))
      out.push(item('pick:'+x.seat,x.by+' 建议邀请 '+x.seat,x.by+' suggests '+x.seat));
    return out;
  }
  // The same task card and timeline Collaborate uses, filled from the meeting record.
  const DOING={opening:'独立首轮发言中',host:'正在主持',research:'正在查资料',digest:'正在拆资料包',summary:'正在整理纪要',reply:'正在发言'};
  const plain=text=>{const s=String(text).replace(/\*\*|`|^#{1,6}\s+/gm,'').replace(/\s+/g,' ').trim();return s.length>110?s.slice(0,110)+'…':s};
  function flow(m,busy){
    const who=seat=>seat==='user'?'用户':seat==='system'?'Summon':m.members.find(x=>x.seat===seat)?.title||seat;
    const event=(id,at,title,route,more={})=>({key:'meet-'+id,origin:'meet-flow',title,route,subtitle:'',body:'',tag:'',mood:'',stamp:clock(at),enabled:false,provider:'',...more});
    const events=[];
    for(const [i,x] of m.messages.entries()){
      if(x.kind==='system'){if(!i)events.push(event(x.id,x.at,'Summon','开场',{body:plain(x.text),mood:'ok'}));continue}
      const call=m.calls.find(y=>y.id===x.call),provider=m.members.find(y=>y.seat===x.from)?.target||'';
      const more={provider,tag:spelled(x.id,m.seq??Infinity),body:x.kind==='pass'?'':plain(spelled(x.text,m.seq??Infinity)),mood:x.kind==='say'?'ok':x.kind==='fail'?'bad':''};
      let route='插话了';
      if(x.kind==='pass')route='暂无补充';
      else if(x.kind==='fail')route='没有发出有效发言';
      else if(x.from!=='user'){
        route=call?.purpose==='host'&&call?.final?'主持：最终复核':{opening:'独立首轮发言',host:'主持：点出分歧',research:'查了资料',digest:'拆了资料包',summary:'整理了纪要'}[call?.purpose];
        if(!route){
          const to=[...new Set(x.replyTo.map(id=>m.messages.find(y=>y.id===id)?.from).filter(Boolean).map(who))];
          route=to.length?'回应了':'发言';more.subtitle=to.join('、');
        }
      }
      events.push(event(x.id,x.at,who(x.from),route,more));
    }
    for(const call of m.calls.filter(y=>busy.has(y.seat)&&(y.state==='reserved'||y.state==='sent')))
      events.push(event('call-'+call.id,call.at,who(call.seat),call.purpose==='host'&&call.final?'正在最终复核':(DOING[call.purpose]||DOING.reply),
        {provider:m.members.find(y=>y.seat===call.seat)?.target||'',tag:'进行中',mood:'busy'}));
    if(m.state==='paused')events.push(event('paused',m.messages.filter(x=>x.kind==='system').at(-1)?.at||0,'Summon','暂停了',{mood:'wait'}));
    if(m.state==='ended')events.push(event('ended',m.ended||Date.now(),'Summon','讨论结束',{mood:'ok'}));
    const last=events.at(-1),topic=m.topic.text.replace(/^\s*议题[:：]\s*/,'').split('\n')[0];
    const [tag,mood]={running:['进行中','busy'],paused:['已暂停','wait'],ended:['已结束','ok']}[m.state]||['已结束',''];
    return {task:{key:'meet-flow',title:topic.length>18?topic.slice(0,18)+'…':topic,tag,mood,busy:m.state==='running',actual:'',
      origin:last?.title||'Summon',route:last?.route||'开场',subtitle:last?.subtitle||'',provider:last?.provider||''},events:events.slice(-150)};
  }
  // Who is doing what, for the member list beside the chat.
  function roster(room){
    if(engine.mode(room)!=='discussion'||draft(room))return [];
    const m=active(room);
    if(!m)return [];
    const busy=new Set(m.calls.filter(x=>x.state==='reserved'||x.state==='sent').map(x=>x.seat));
    const shown=memberRows(m,busy);
    return m.members.map((x,i)=>({seat:x.seat,title:x.title,active:x.active,speaking:busy.has(x.seat),
      zh:(x.role==='host'?'主持 · ':'')+shown[i].detail,en:(x.role==='host'?'Chair · ':'')+shown[i].detail_en})).filter(x=>x.active);
  }
  function rows(m,busy){
    const title=(seat,zh=true)=>seat==='user'?(zh?'用户':'User'):m.members.find(x=>x.seat===seat)?.title||seat;
    const out=[];
    for(const x of m.messages){
      if(x.kind==='pass')continue;
      const base={key:'meet-'+x.id,local:true,stamp:clock(x.at),tag:'meet',enabled:false};
      if(x.kind==='system'){out.push({...base,title:'Summon',body:x.text,body_en:x.en||x.text,tag:''});continue}
      if(x.from==='user'){out.push({...base,title:'',origin:x.text,said:x.text,body:'',hiddenChat:true,tag:''});continue}
      const member=m.members.find(y=>y.seat===x.from),call=m.calls.find(y=>y.id===x.call);
      const model=call?.requested.model||member?.tier.model||'';
      const marks=(zh,en)=>[
        (member?.role==='host'?(zh?'主持 · ':'Chair · '):member?.role==='secretary'?(zh?'秘书 · ':'Secretary · '):'')+model,
        // A lookup says whether a search really happened.
        x.research?(x.searched==='completed'?(zh?'已联网搜索，来源未经核实':'Searched the web; sources unverified'):x.web?(zh?'没有搜到结果，数据未经核实':'No search results; data unverified'):(zh?'本次没有联网，数据未经核实':'No web access this turn; data unverified')):'',
        call?(zh?'请求档位 ':'Requested level ')+label(call.requested.effort,!zh):'',
        (zh?'回执模型 ':'Reported model ')+(call?.actualModel||(zh?'未核实':'unverified')),
        (zh?'回执档位 ':'Reported level ')+(call?.confirmed||(zh?'未核实':'unverified')),
        x.replyTo.length?(zh?'回应 ':'Re ')+x.replyTo.map(id=>title(m.messages.find(y=>y.id===id)?.from,zh)+' '+spelled(id,m.seq??Infinity,!zh)).join(zh?'、':', '):'',
        x.stale?(zh?'迟到或过时':'Late or outdated'):x.topic!==m.topic.v?(zh?'旧议题 v':'Earlier topic v')+x.topic:'',
        spelled(x.id,m.seq??Infinity,!zh)].filter(Boolean).join(' · ');
      const failed=x.kind==='fail';
      const last=m.seq??Infinity;
      const body=spelled(failed?x.text:x.text+(x.basis?'\n依据：'+x.basis:''),last);
      const body_en=spelled(failed?x.en||x.text:x.text+(x.basis?'\nBasis: '+x.basis:''),last,true);
      out.push({...base,title:title(x.from),provider:member?.target||'',subtitle:marks(true),subtitle_en:marks(false),
        body,body_en,mood:failed?'bad':'',actual:x.kind==='say'?x.id:'',tag:x.kind==='say'?'meet':''});
    }
    for(const call of m.calls.filter(y=>busy.has(y.seat)&&(y.state==='reserved'||y.state==='sent'))){
      const member=m.members.find(x=>x.seat===call.seat);
      const doing=call.purpose==='host'&&call.final?['正在做最终复核…','Doing final review…']:{summary:['正在整理纪要…','Writing the minutes…'],digest:['正在拆资料包…','Reading the bundle…'],research:['正在查资料…','Looking things up…'],host:['正在主持…','Chairing…']}[call.purpose]||['正在发言…','Speaking…'];
      out.push({key:'meet-call-'+call.id,local:true,title:member.title,provider:member.target,
        subtitle:call.requested.model||member.tier.model,subtitle_en:call.requested.model||member.tier.model,
        body:doing[0],body_en:doing[1],stamp:clock(call.at),tag:''});
    }
    return out.slice(-80); // Oldest first; the full record is in the export.
  }
  function view(room){
    const on=engine.mode(room)==='discussion';
    if(!on)return {on:false,state:'',headline:'',headline_en:'',members:[],buttons:[],setup:false,rows:[],checks:[],limit:0};
    const m=engine.current(room),d=draft(room);
    const busy=new Set(m?m.calls.filter(x=>x.state==='reserved'||x.state==='sent').map(x=>x.seat):[]);
    const why=m?.reason&&engine.reasons[m.reason];
    const headline=(en)=>{
      // While the next discussion is being prepared, the last one's figures stay off the bar.
      const state=STATE[d?'idle':m?.state||'idle'][en?1:0];
      if(!m||d)return state;
      return [state,(en?'calls ':'调用 ')+m.spent+' / '+m.limit,
        m.topic.v>1?(en?'topic v':'议题第 ')+m.topic.v+(en?'':' 版'):'',why&&m.state!=='running'?why[en?1:0]:''].filter(Boolean).join(' · ');
    };
    const out={on:true,state:m?.state||'idle',headline:headline(false),headline_en:headline(true),topic:m?.topic.text||'',
      members:m?memberRows(m,busy):[],buttons:buttons(room,m),setup:!!d,checks:[],limit:d?.limit||0,rows:m&&!d?rows(m,busy):[],
      note:'',note_en:''};
    if(m&&m.state!=='ended')for(const p of engine.seats())if(!m.members.some(x=>x.seat===p.name&&x.active))
      out.members.push(item(p.name,'+ '+p.name,'+ '+p.name,{detail:'',detail_en:'',tone:'gone'}));
    if(d){
      const chaired=d.checked.members.some(x=>x.role==='host'&&d.chosen.includes(x.seat));
      out.checks=d.checked.members.map(x=>{
        const chosen=d.chosen.includes(x.seat);
        const duty=x.role==='host'?['主持，不参与辩论','chairs, does not argue']:x.role==='secretary'?(x.canSearch?['会议秘书，查资料、整理纪要（附带文件时不联网）','secretary: looks things up and writes the minutes (no web when files are shared)']:['会议秘书，整理纪要（这条路线不能联网）','secretary: writes the minutes (this route cannot search)']):null;
        const zh=x.ok&&duty?x.title+' · '+x.tier.model+' · '+duty[0]+' · 沿用设置里的档位 '+label(x.tier.effort):x.ok?x.title+' · '+x.tier.model+' · 请求档位 '+label(x.tier.effort):x.title+' · '+(x.model||'未绑定')+' · '+x.problem.zh+'。'+x.fix.zh;
        const en=x.ok&&duty?x.title+' · '+x.tier.model+' · '+duty[1]+' · keeps its own level '+label(x.tier.effort,true):x.ok?x.title+' · '+x.tier.model+' · requested level: '+label(x.tier.effort,true):x.title+' · '+(x.model||'no model')+' · '+x.problem.en+'. '+x.fix.en;
        return item(x.seat,x.title,x.title,{detail:zh,detail_en:en,checked:chosen,ok:x.ok,moderator:d.moderator===x.seat,tone:x.role||(chaired?'chaired':'')});
      });
      const bad=out.checks.filter(x=>x.checked&&!x.ok);
      const talking=out.checks.filter(x=>x.checked&&x.tone!=='host'&&x.tone!=='secretary').length;
      out.ready=talking>=2&&!bad.length;
      out.note=(bad.length?'已勾选的成员里有 '+bad.length+' 位现在不能参会，开始会被拦下。':talking<2?'至少选两位发言成员（主持和秘书不算）。':'点“开始讨论”才会调用模型。')+
        ' 最多 '+d.limit+' 次模型调用，含首轮、回应、pass 和归纳。只讨论，不改文件。'+(d.checked.demo?' 离线演示。':'');
      out.note_en=(bad.length?bad.length+' selected member(s) cannot join; starting is blocked.':talking<2?'Pick at least two members who discuss (chair and secretary do not count).':'No model is called until you start.')+
        ' At most '+d.limit+' model calls, including openings, replies, passes and the summary. Discussion only; no files change.'+(d.checked.demo?' Offline demo.':'');
      const b=d.bundle;
      out.topic=[...(d.added||[]).map(x=>x.name),...(b?[b.name+'（'+b.entries.length+' 个文本文件'+(b.skipped.length?'，跳过 '+b.skipped.length+' 个':'')+'，开场后 DS 先拆）']:[])].join('、');
      if(d.error){out.note=d.error.zh+'\n'+out.note;out.note_en=d.error.en+'\n'+out.note_en}
    }
    return out;
  }
  const on=room=>engine.mode(room)==='discussion';
  const timeline=room=>{
    const m=engine.mode(room)==='discussion'&&!draft(room)?engine.current(room):undefined;
    return m?flow(m,new Set(m.calls.filter(x=>x.state==='reserved'||x.state==='sent').map(x=>x.seat))):undefined;
  };
  return {act,line,takes,add,on,view,timeline,roster,prepare,active};
}
module.exports={ui};
