'use strict';
// Carries out the graph which Desk designed and records what really happened.
// Member calls go through the same seats, permits, quota and ledger as chat.
// This module never decides who works, how many, or in which stages.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {hash,check,tx}=require('../../store.cjs');
const S=require('./space.cjs'),L=require('./plan.cjs'),A=require('./ability.cjs'),U=require('./unmet.cjs');
const M=require('../compute/members.cjs'),P=require('../compute/plan.cjs');
const N=require('../workspace-native.cjs'),E=require('../workspace-edit.cjs');
const json=JSON.stringify,sha=v=>hash(json(v));
const CODE=/\.(?:[cm]?[jt]sx?|vue|py|html?|css|s[ac]ss|rs|go|java|kt|c|h|cc|cpp|hpp|cs|rb|php|sql)$/i;
const stopWork=(message,kind='decision')=>{throw Object.assign(Error(message),{kind})};
function create(g,{room,goal,root}){
  const id=randomUUID();
  return {id:id.slice(0,13),room,goal,task:root.task,rootId:root.id,rootNumber:root.number,phase:'running',label:'准备材料',
    grant:sha(g),budget:g.budget,spent:g.spent,jobs:[],rounds:[],events:[],links:[],effects:{},started:Date.now()};
}
const ends=(s,n)=>s.length<=n?s:s.slice(0,Math.floor(n*.35))+'\n…（中间省略 '+(s.length-n)+' 字）…\n'+s.slice(-Math.floor(n*.65));
// The same wording filter applies to every provider-bound prompt.
function sendable(text){
  try{require('../commands.cjs').checkedPrompt(text);return !N.sensitive(text)}catch{return false}
}
// Local account paths and lines that look like credentials never leave with
// a program's output. The rest of the receipt stays useful.
function mask(s){
  s=s.replace(/(?:[a-z]:)?(?:[\\/]+)Users(?:[\\/]+)[^\s'"<>|:*?]*/ig,m=>'<本机>/'+m.split(/[\\/]+/).at(-1));
  return sendable(s)||!s.trim()?s:s.split('\n').map(l=>!l.trim()||sendable(l)?l:'（此行含疑似敏感内容，已隐藏）').join('\n');
}
function usage(r,details=[]){
  const all=[...details.filter(d=>!r.jobs.some(j=>j.number===d.number)),...r.jobs].filter(j=>j.state==='returned'||j.state==='rejected'||j.tokens);
  const total=k=>{
    const rows=all.map(j=>j.tokens?.[k]??j.tokens?.[k+'_tokens']);
    return rows.length&&rows.every(x=>Number.isSafeInteger(x)&&x>=0)?rows.reduce((a,b)=>a+b,0):'UNKNOWN';
  };
  const seats=new Set(r.jobs.filter(j=>j.seat!=='triage'&&j.state==='returned').map(j=>j.seat)).size;
  return {calls:all.length,members:seats,input:total('input'),output:total('output'),cost:'UNKNOWN',seconds:Math.round(((r.ended||Date.now())-r.started)/1000)};
}
async function runOrder(g,r,io){
  const {save,notify=()=>{},current=()=>true}=io;
  if(r.phase!=='running')return;
  const ws=path.join(r.base,'ws');
  const tools=io.tools||{run:require('./run.cjs').run,visit:require('./browser.cjs').visit,download:require('./browser.cjs').download};
  const host=io.host||{...A.host(),python:''};
  const log=note=>{r.events.push({at:Date.now(),note:String(note).slice(0,400)});save();notify()};
  const guard=()=>check(r.grant===sha(g)&&!!current()&&Date.now()<g.expires&&!r.cancelled,'授权已变化、到期或已停止');
  const receipt=id=>'work:receipt:'+r.id+':'+id;
  // Blocked tickets never reached a provider. Everything else counts.
  const used=()=>r.spent+r.jobs.filter(j=>j.state!=='blocked').length;
  const left=()=>r.budget-used();
  // Two writers never touch the workspace at once.
  let turn=Promise.resolve();
  const exclusive=fn=>{const p=turn.then(fn);turn=p.catch(()=>{});return p};
  const seats=new Map();
  const inSeat=(key,fn)=>{const p=(seats.get(key)||Promise.resolve()).then(fn);seats.set(key,p.catch(()=>{}));return p};
  const codeVersion=()=>sha(S.list(ws).filter(x=>CODE.test(x.path)).map(x=>[x.path,x.sha]));
  const text=p=>{
    try{
      const b=fs.readFileSync(S.locate(ws,p,true).abs);
      return b.length<=2*1024*1024&&require('node:buffer').isUtf8(b)&&!b.includes(0)?b.toString('utf8').replace(/^\uFEFF/,''):undefined;
    }catch{}
  };
  let q,at=0,sampling;
  async function capacity(){
    if(!q||Date.now()-at>15000){
      sampling??=Promise.resolve(io.quota(g.project)).finally(()=>{sampling=undefined});
      q=await sampling;at=Date.now();r.quota=q;
    }
    return q;
  }
  const pins=()=>io.pins().filter(p=>r.seats[p.name]===p.stamp);
  async function call(tag,role,seat,prompt,scope){
    guard();
    let j=r.jobs.find(x=>x.tag===tag);
    const recovering=!!j;
    if(j){
      const kept=tx(get=>get(receipt(j.id)),true);
      if(kept){check(kept.digest===hash(kept.output||''),'原件已变化');return {job:j,...kept}}
      check(j.state==='sent'&&io.recover,'原单 '+(j.number||j.id)+' 结果未知，未重发');
      prompt=fs.readFileSync(path.join(r.base,'calls',j.id+'.txt'),'utf8');
    }
    const pin=pins().find(p=>p.name===seat);
    check(pin,'成员绑定已变化 '+seat);
    if(!recovering){
      await capacity();guard();
      // A reading can lapse while its collector runs. Read again for a while. An
      // exhausted or reserved quota still stops the ticket at once.
      for(let n=0;n<4&&pin.free&&!M.eligible(pin,q)&&!((q[pin.pool]||q[pin.target])?.fresh);n++){
        await (io.wait||(ms=>new Promise(f=>setTimeout(f,ms))))(12000);guard();
        q=undefined;await capacity();guard();
      }
      if(!M.eligible(pin,q))return {blocked:M.candidates([pin],q)[0]?.why||'额度、权限或占用变化'};
      if(left()<(seat==='triage'?1:2))return {blocked:'剩余调用次数要留给验收'};
      const visit=r.jobs.filter(x=>x.seat===seat).length;
      const step=seat==='triage'?'summary'+(visit?'-'+(visit+1):''):seat+(visit?'-'+(visit+1):'');
      j={tag,id:r.id+'-'+(r.jobs.length+1),role,seat,step,state:'sent',at:Date.now(),model:pin.model,effort:pin.effort,target:pin.target,
        quota:q[pin.pool]||q[pin.target]};
      fs.mkdirSync(path.join(r.base,'calls'),{recursive:true});
      // A file without a journal entry belongs to a call that never started.
      fs.writeFileSync(path.join(r.base,'calls',j.id+'.txt'),prompt);
      r.jobs.push(j);log('派发 '+tag+' → '+seat);
    }
    let out;
    try{out=await (recovering?io.recover:io.invoke)(pin,prompt,j,recovering,scope)}
    catch(e){out={state:'unknown',reason:String(e.message).slice(0,180)}}
    if(out.state==='unknown'&&out.reason==='stopped'){guard();stopWork('任务已停止')}
    Object.assign(j,{state:out.state,number:out.number||j.number,original:out.original||j.original,remote:out.remoteId,provider:out.provider,tokens:out.tokens,
      source:out.source,ended:Date.now(),reason:out.detail||out.reason,digest:hash(out.output||''),evidence:out.evidence,closed:out.closed});
    const kept={output:out.output,edits:out.edits,evidence:out.evidence,digest:j.digest,...(out.state==='blocked'?{blocked:j.reason||'未发出'}:{}),
      ...(['returned','blocked'].includes(out.state)?{}:{lost:j.reason||out.state})};
    tx((get,put)=>{check(!get(receipt(j.id)));put(receipt(j.id),kept)});
    log(tag+' #'+(j.number||'-')+' '+j.state+(j.reason?' '+j.reason:''));
    return {job:j,...kept};
  }
  const findings=()=>r.rounds.flatMap(x=>x.steps||[]).filter(s=>s.receipt);
  function describe(s,full){
    const {files,version,...a}=s.receipt;
    const row={id:s.id,tool:s.tool,...(s.seat?{seat:s.seat}:{}),...(s.args?{args:s.args}:{}),...(s.page?{page:s.page}:{}),...(s.url?{url:s.url}:{}),...a};
    for(const k of ['out','err','reply','text'])if(typeof row[k]==='string')row[k]=ends(row[k],full?2600:240);
    return row;
  }
  // Show new contents once. Later rounds get names, sizes and receipts only.
  // Small files stay visible in later rounds, so nobody is asked to reread them.
  function excerpts(paths,room,rest=[]){
    const out={};
    for(const p of paths){
      if(!S.TEXT.test(p))continue;
      const body=text(p);
      if(body===undefined)continue;
      if(!sendable(body)){out[p]='（含疑似敏感内容，未提供）';continue}
      if(room<400){out[p]='（未展示，共 '+body.length+' 字，可交给成员阅读）';continue}
      out[p]=ends(body,Math.min(room,14000));room-=out[p].length;
    }
    for(const p of rest){
      const body=p in out||!S.TEXT.test(p)?undefined:text(p);
      if(body===undefined||body.length>room||!sendable(body))continue;
      out[p]=body;room-=body.length;
    }
    return out;
  }
  async function decide(problem){
    const index=r.rounds.length;
    const rows=S.list(ws),available=pins();
    await capacity();
    const candidates=M.candidates(available,q);
    const members=require('../demand.cjs').snapshot(candidates).map(x=>{
      const pin=available.find(p=>p.name===x.seat),lost=r.jobs.find(j=>j.seat===x.seat&&!j.closed&&['unknown','rejected'].includes(j.state));
      const {限制,...profile}=x.profile||{};
      return {seat:x.seat,model:x.model,effort:x.effort,free:x.free&&!lost,restriction:lost?'本单已有未核实的原单':x.restriction,can:A.seat(io.route(x.seat),pin.stamp),profile,history:x.history};
    });
    const last=r.rounds.at(-1);
    const fresh=index?[...new Set((last.steps||[]).flatMap(s=>s.receipt?.changed||[]).filter(x=>!x.startsWith('- ')).map(x=>x.slice(2)))]:rows.map(x=>x.path);
    const view={用户要求:r.goal,...(left()-1<1?{这是最后一次调用:'只能 release 或 hold，不能再安排成员或下一轮'}:{}),本轮之后剩余调用次数:left()-1,可读网址:g.urls,需要独立复核:P.independent(r.goal)||undefined,宿主归档到私人Drive:g.archive?'交付后由宿主完成，无需安排步骤':'未授权',
      成员:members,工作区文件:rows.slice(0,250).map(x=>x.path+' · '+x.bytes+' B'+(S.TEXT.test(x.path)&&x.bytes>256*1024?'（过大，成员只能看到开头，统计和核对请用程序）':'')),...(rows.length>250?{未列出:rows.length-250}:{}),
      ...(r.notes?.length?{材料说明:r.notes}:{}),文件内容:excerpts(fresh,26000,rows.map(x=>x.path)),
      已执行:r.rounds.flatMap(x=>(x.steps||[]).filter(s=>s.receipt).map(s=>describe(s,x===last))),...(problem?{上次安排被退回:problem}:{})};
    const options={host,seats:members,urls:g.urls,goal:r.goal,remaining:left()-1,images:rows.map(x=>x.path).filter(p=>S.IMAGE.test(p)&&!r.rounds.some(x=>x.steps?.some(s=>s.receipt?.changed?.some(c=>c.slice(2)===p)))),seen:findings().filter(s=>s.tool==='member'&&s.receipt.ok).flatMap(s=>s.images||[]),
      done:findings().map(s=>s.id),failed:findings().filter(s=>!s.receipt.ok&&s.receipt.version).map(s=>({id:s.id,tool:s.tool})),authors:findings().filter(s=>s.tool==='member'&&s.writes.length&&s.receipt.ok).map(s=>s.id),
      invited:[...new Set(r.jobs.filter(j=>j.seat!=='triage').map(j=>j.seat))]};
    let body=L.prompt({host,view});
    // Markup grows when escaped, so shorten the excerpts until the order fits.
    for(let room=18000;body.length>=58000&&room>=2000;room=Math.floor(room*.6)){
      view.文件内容=excerpts(fresh,room);body=L.prompt({host,view});
    }
    check(body.length<58000,'工单材料过长，请缩小范围');
    check(sendable(body),'工单内容含疑似敏感信息，未发送');
    const round={at:Date.now(),offer:members.map(({seat,free,restriction,can})=>({seat,free,restriction,can})),problem};
    r.rounds.push(round);save();
    const a=await call('desk'+index,'desk','triage',body);
    if(a.blocked||a.lost)stopWork('Desk 没有可用回件 '+(a.blocked||a.lost),'stop');
    round.ticket=a.job.number;
    try{round.plan=L.parse(a.output,options)}
    catch(e){round.invalid=String(e.message).slice(0,300);log('分工需纠正 '+round.invalid);return round}
    if(round.plan.steps)round.steps=round.plan.steps;
    save();return round;
  }
  async function member(s,attempt,feedback){
    const pin=pins().find(p=>p.name===s.seat),route=io.route(s.seat);
    check(pin,'成员绑定已变化 '+s.seat);
    const write=s.writes.length>0;
    // A file which the assignment names is part of the assignment.
    const all=S.list(ws),bytes=Object.fromEntries(all.map(x=>[x.path,x.bytes]));
    const named=all.map(x=>x.path).filter(p=>S.TEXT.test(p)&&p.length>4&&s.ask.includes(p));
    const asked=[...new Set([...s.reads,...named].map(p=>p.replaceAll('\\','/')))].slice(0,write?Math.max(1,32-s.writes.length):32);
    for(const p of asked)S.locate(ws,p,true);
    // A file too large to send or to copy is described by its size and its first
    // lines. Programs still see it whole, and the member is told so.
    let room=640*1024;
    for(const p of s.writes)room-=bytes[p]||0;
    const big=asked.filter(p=>!s.writes.includes(p)&&S.TEXT.test(p)&&(text(p)===undefined&&bytes[p]>256*1024||!s.images.length&&(bytes[p]>256*1024||(room-=bytes[p])<0)));
    const samples=big.map(p=>{
      const fd=fs.openSync(S.locate(ws,p,true).abs,'r'),b=Buffer.alloc(1500),n=fs.readSync(fd,b,0,1500,0);fs.closeSync(fd);
      const head=new TextDecoder().decode(b.subarray(0,n),{stream:true}).split(/\r?\n/).slice(0,6).join('\n');
      return {文件:p,字节:bytes[p],开头:sendable(head)?head:'（含疑似敏感内容，未提供）'};
    });
    const want=asked.filter(p=>!big.includes(p));
    const clientFile=p=>{try{E.chk(ws,p);return true}catch{return false}};
    let inline=want,native=false;
    // Count what is really sent. Markup grows when it is escaped.
    const sent=x=>L.esc(json(x)).length,size=want.reduce((n,p)=>n+sent(text(p)||''),0);
    if(write||size>42000&&!s.images.length){
      const can=!N.capability(route,write?'execute':'read');
      check(can,write?s.seat+' 不能直接改文件':'材料共 '+size+' 字，超过该成员一次可读的范围');
      native=true;inline=want.filter(p=>!clientFile(p));
    }
    const bodies=inline.map(p=>{
      const body=text(p);
      check(body!==undefined,p+' 不是可直接阅读的文本，请改用图片或提取后的文字');
      check(sendable(body),p+' 含疑似敏感内容，未发送');
      return [p,body];
    });
    const replies=s.after.map(id=>findings().find(x=>x.id===id)).filter(x=>x?.tool==='member'&&x.receipt.reply&&!s.review).map(x=>({步骤:x.id,成员:x.seat,正文:ends(x.receipt.reply,5000)}));
    const checks=s.review?r.rounds.flatMap(x=>x.steps||[]).filter(x=>x.receipt&&['python','node','browser'].includes(x.tool)).slice(-6).map(x=>describe(x)):[];
    const compose=files=>L.member({...s,native,inspect:U.inspects(r,s)},{goal:r.goal,feedback,replies,files,checks,samples,listing:write||native?all.slice(0,200).map(x=>x.path):[],copied:write?[...new Set([...want.filter(clientFile),...s.writes.filter(p=>bytes[p]!==undefined)])]:undefined});
    // Pictures and a file grant cannot share one call, so such a call may carry
    // more text. Long files are cut in the middle only when they still do not fit.
    const limit=s.images.length?140000:58000;
    let body=compose(bodies.map(([文件,内容])=>({文件,内容})));
    for(let keep=40000;body.length>=limit&&keep>=1000;keep=Math.floor(keep*.7))
      body=compose(bodies.map(([p,x])=>x.length>keep?{文件:p,节选:'全文 '+x.length+' 字，只含首尾 '+keep+' 字',内容:ends(x,keep)}:{文件:p,内容:x}));
    check(body.length<limit,'发给成员的材料过长 '+body.length+' 字');
    check(sendable(body),'发给成员的内容含疑似敏感信息，未发送');
    const G=require('./grant.cjs');
    const grants=()=>{
      const orderGrant=G.issue(ws,s.images,s.seat,route);
      if(!native)return {orderGrant};
      const scope=N.isolated(ws,write?'execute':'read',[...new Set([...want.filter(clientFile),...s.writes])]);
      return {orderGrant,nativeGrant:N.issue(scope,s.seat,route)};
    };
    grants(); // A scope problem is found here, before any ticket exists.
    const before=S.index(S.list(ws));
    const a=await inSeat(pin.session,()=>call(s.id+(attempt?'~'+attempt:''),s.review?'review':'member',s.seat,body,grants));
    const fail=note=>({ok:false,note,number:a.job?.number});
    if(a.blocked)return fail('未发出 '+a.blocked);
    const used=write?'files':s.images.length?'images':undefined;
    if(a.lost){
      if(used)A.note(pin.stamp,used,false,a.job.number);
      return fail('没有可采纳的回件 '+a.lost+'，未重发');
    }
    // Pictures travel under a temporary name. Give members' words the real one.
    if(s.images.length)a.output=a.output.replace(/(?:file:\/\/\/)?(?:[a-z]:)?(?:[\\/][^\s\\/()\[\]`'"<>|]+)*[\\/]?\basset([1-6])\.png\b/ig,(m,n)=>s.images[n-1]||m);
    const row={ok:true,number:a.job.number,reply:a.output,tools:a.evidence?.tools,...(s.images.length?{images:s.images}:{}),
      files:Object.fromEntries([...want,...s.images].map(p=>[p.replaceAll('\\','/'),before[p.replaceAll('\\','/')]]))};
    if(/^\W*BLOCKED\b/i.test(a.output))return {...row,ok:false,note:write?'成员说明无法完成，他的修改没有采纳':'成员说明无法完成'};
    if(s.review){
      const verdict=/^[\s#*>]*(PASS|FAIL)\b/i.exec(a.output)?.[1].toUpperCase();
      if(verdict!=='PASS')return {...row,ok:false,verdict,note:verdict?'复核未通过':'复核没有给出明确结论'};
    }
    if(write){
      const edits=a.edits||[];
      A.note(pin.stamp,'files',edits.length>0,a.job.number);
      if(!edits.length)return {...row,ok:false,note:'没有产生可核实的文件修改'};
      row.changed=await exclusive(()=>{
        const old=S.list(ws);
        const next=E.rehearse(edits.map(e=>[e.path,text(e.path)||null]),edits);
        for(const e of edits){
          const b=next.get(e.path.replaceAll('\\','/').toLowerCase());
          check(b,'成员不能删除文件');S.write(ws,e.path,b);
        }
        return S.changes(old,S.list(ws));
      });
      const absent=s.writes.filter(p=>text(p)===undefined);
      if(absent.length)return {...row,ok:false,note:'缺少约定文件 '+absent.join('、')};
    }else{
      if(s.images.length)A.note(pin.stamp,'images',true,a.job.number);
      // His work is done, but his opinion of the result may still be a refusal.
      const verdict=!s.review&&U.inspects(r,s)&&U.opinion(r,s,a.output);
      if(verdict)row.verdict=verdict;
      if(s.save)row.changed=await exclusive(()=>{
        const old=S.list(ws),words=(verdict&&U.body(a.output))||a.output,fenced=/^\s*```[\w-]*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(words);
        S.write(ws,s.save,fenced?fenced[1]:words);
        return S.changes(old,S.list(ws));
      });
    }
    return row;
  }
  // Host tools. Each returns observations, not a judgement of quality.
  async function tool(s){
    guard();
    const old=S.list(ws);
    let row;
    if(s.tool==='save'){S.write(ws,s.path,s.text);row={ok:true}}
    else if(s.tool==='browser'){
      const v=await tools.visit({ws,temp:r.base,page:s.page,size:s.size,steps:s.do,shot:s.shot});
      row={...v,text:mask(v.text).slice(0,2000),shots:v.shots.map(x=>x.path)};
      if(!v.ok)row.note=v.actions.find(x=>x.failed)?.failed||'页面没有正常打开';
    }else if(s.tool==='fetch')row=await fetchPage(s);
    else{
      const x=await tools.run(ws,s.tool,s.args,{timeout:180000,signal:io.signal});
      for(const k of ['out','err'])x[k]=x[k].replaceAll(ws+path.sep,'').replaceAll(ws.replaceAll('\\','/')+'/','');
      row={ok:x.ok,code:x.code,ms:x.ms,out:ends(mask(x.out),6000),err:ends(mask(x.err),6000),...(x.ok?{}:{note:x.why||'退出码 '+x.code})};
    }
    row.changed=S.changes(old,S.list(ws));
    if(['python','node','browser'].includes(s.tool))row.version=codeVersion();
    return row;
  }
  async function fetchPage(s){
    const base=s.save.replace(/\.txt$/i,'');
    for(const x of ['.txt','.html','.png','.pdf'])check(!r.imported?.[base+x],'保存位置与用户材料重名，请换一个文件名 '+base+x);
    const got=await tools.download(s.url),when=new Date().toISOString();
    const kind=path.extname(new URL(got.url).pathname).slice(1).toLowerCase();
    let title='',body,note,status;
    if(/html/.test(got.type)){
      S.write(ws,base+'.html',got.body);
      const v=await tools.visit({ws,temp:r.base,url:got.url,shot:base+'.png'});
      const site=u=>new URL(u).hostname.replace(/^www\./,'');
      check(site(v.url)===site(got.url),'网页跳转到了其他网站');
      title=v.title;body=v.text;status=v.status;
      if(body.trim().length<80)note='正文很少，网页可能需要登录或拒绝自动读取';
    }else if(/^text\/|json|xml/.test(got.type))body=new TextDecoder('utf-8').decode(got.body);
    else{
      const name=base+'.'+(/^[a-z0-9]{2,5}$/.test(kind)?kind:got.type==='application/pdf'?'pdf':'bin');
      S.write(ws,name,got.body);
      if(S.DOCUMENT.test(name))body=(await require('../folder-reader.cjs').decode(path.extname(name).slice(1).toLowerCase(),got.body)).rows.map(x=>x.join('  ')).join('\n');
      else note='已保存原件，没有可提取的文字';
    }
    S.write(ws,s.save,['来源: '+got.url,'读取时间: '+when,title&&'标题: '+title,'',body||''].filter(x=>x!==false&&x!==''||x==='').join('\n'));
    return {ok:!!body?.trim(),source:got.url,when,title,status,bytes:got.body.length,sha:hash(got.body),text:(body||'').slice(0,2600),...(note?{note}:{})};
  }
  const tool1=s=>tool(s);
  async function perform(steps){
    const work=new Map(),redo=new Map(),CHECKS=['python','node','browser'];
    const attempt=async fn=>{
      try{return await fn()}catch(e){
        guard();
        return {ok:false,note:String(e.message||e).slice(0,300)};
      }
    };
    const record=(s,row)=>{
      if(s.receipt&&!s.receipt.ok)(s.earlier??=[]).push({note:s.receipt.note,number:s.receipt.number,code:s.receipt.code});
      s.receipt={...row,at:Date.now()};log(s.id+' '+L.TOOLS[s.tool]+' '+(row.ok?'完成':'未通过 '+(row.note||'')));return s.receipt;
    };
    const again=a=>({...a,reads:[...new Set([...a.reads,...a.writes.filter(x=>text(x)!==undefined)])]});
    const author=s=>s.tool==='save'||s.tool==='member'&&s.writes?.length>0;
    const leads=(a,b,seen=new Set())=>b.after.some(id=>id===a.id||!seen.has(id)&&(seen.add(id),steps.some(x=>x.id===id&&leads(a,x,seen))));
    // A program that an author waited for prepared the work. Running it again
    // could put the old files back over the author's changes.
    const prepares=s=>!pure(s)&&steps.some(x=>author(x)&&leads(s,x));
    const measures=s=>pure(s)||!prepares(s)&&steps.some(x=>author(x)&&leads(x,s));
    // Every check this step stands on, in the order they must run.
    const before0=s=>{
      const seen=new Set(),out=[];
      const visit=id=>{if(seen.has(id))return;seen.add(id);const x=steps.find(y=>y.id===id);if(!x)return;x.after.forEach(visit);if(CHECKS.includes(x.tool)&&!prepares(x))out.push(x)};
      s.after.forEach(visit);return out;
    };
    const check1=s=>exclusive(()=>attempt(()=>tool(s)));
    async function once(s){
      if(s.receipt&&!s.receipt.skipped)return s.receipt;
      const before=await Promise.all(s.after.map(id=>go(steps.find(x=>x.id===id))));
      guard();
      if(before.some(x=>!x.ok))return record(s,{ok:false,skipped:true,note:'前置步骤未完成'});
      r.label=s.tool==='member'?'成员处理中':L.TOOLS[s.tool];r.active=[...(r.active||[]),s.id];save();notify();
      try{
        const author=steps.find(x=>x.id===s.retry)||s.retry&&findings().find(x=>x.id===s.retry);
        if(s.tool==='member'){
          let row=await attempt(()=>member(s,0));
          // A refused review goes to the author, then through the same checks.
          // One call stays back for Desk, who still decides the delivery.
          for(let n=1;s.review&&author&&!row.ok&&row.verdict==='FAIL'&&n<=2&&left()>=3;n++){
            record(s,row);author.tries=(author.tries||0)+1;
            const a=await attempt(()=>member(again(author),author.tries,{检查:'独立复核 '+s.id,结果:'未通过',输出:ends(row.reply,6000)}));
            if(!a.ok){log(author.id+' 返工未完成 '+a.note);break}
            record(author,a);
            let sound=true;
            for(const c of before0(s)){const x=await check1(c);record(c,x);if(!x.ok){sound=false;break}}
            if(!sound)break;
            row=await attempt(()=>member(s,n));
          }
          return record(s,row);
        }
        let row=await check1(s);
        // Return a failed check to its own author with the real evidence.
        // Desk chose this link. The order's call limit still applies.
        while(!row.ok&&author&&(author.tries||0)<2&&left()>=2){
          const seen=row.version;
          const fixed=await (redo.get(author.id)||Promise.resolve()).then(()=>{
            const p=(async()=>{
              if(codeVersion()!==seen)return {ok:true};
              author.tries=(author.tries||0)+1;record(s,row);
              const a=await attempt(()=>member(again(author),author.tries,
                {检查:s.tool+' '+(s.args||[s.page]).join(' '),结果:row.note,输出:ends([row.out,row.err,row.actions&&json(row.actions),row.problems?.join('\n')].filter(Boolean).join('\n'),5000)}));
              // The first delivery stays valid evidence if the repair was not sent.
              if(a.ok)record(author,a);else log(author.id+' 返工未完成 '+a.note);
              return a;
            })();
            redo.set(author.id,p.catch(()=>{}));return p;
          });
          if(!fixed.ok)break;
          row=await check1(s);
        }
        return record(s,row);
      }finally{r.active=(r.active||[]).filter(x=>x!==s.id)}
    }
    const go=s=>{if(!work.has(s.id))work.set(s.id,once(s));return work.get(s.id)};
    const all=await Promise.allSettled(steps.map(go));
    const broken=all.find(x=>x.status==='rejected');
    if(broken)throw broken.reason;
    // A later edit makes an earlier pass stale. Checks cost no model call.
    for(const s of steps)if(CHECKS.includes(s.tool)&&s.receipt.ok&&s.receipt.version!==codeVersion()&&measures(s))record(s,await check1(s));
  }
  // A check that changed no code may be repeated at any time.
  const pure=s=>!(s.receipt?.changed||[]).some(x=>s.tool==='browser'?CODE.test(x):true);
  // Before a refusal for stale evidence, the host repeats the last passing
  // checks by itself. Their result counts either way.
  async function renew(d){
    const version=codeVersion(),passed=findings().filter(s=>s.receipt.ok&&s.receipt.version&&pure(s));
    if(version===r.initial||!passed.length)return;
    const fresh=passed.filter(s=>s.receipt.version===version);
    const page=d.deliver.length&&host.browser&&!fresh.some(s=>s.tool==='browser');
    if(fresh.length&&!page)return;
    for(const tool of ['python','node','browser']){
      if(fresh.some(s=>s.tool===tool))continue;
      const mine=passed.filter(s=>s.tool===tool),last=mine.at(-1)?.receipt.version;
      for(const s of mine.filter(s=>s.receipt.version===last)){
        let row;try{row=await exclusive(()=>tool1(s))}catch(e){guard();row={ok:false,version,note:String(e.message||e).slice(0,300)}}
        s.receipt={...row,at:Date.now()};log(s.id+' 代码变动后重查 '+(row.ok?'完成':'未通过 '+(row.note||'')));
      }
    }
    save();
  }
  // Facts that must hold before Desk's approval counts as a delivery.
  function gate(d){
    const rows=S.list(ws),now=S.index(rows),done=findings();
    // A folder stands for the files inside it.
    d.deliver=[...new Set(d.deliver.map(p=>p.replace(/\/+$/,'')).flatMap(p=>now[p]?[p]:rows.map(x=>x.path).filter(x=>x.startsWith(p+'/')).concat(rows.some(x=>x.path.startsWith(p+'/'))?[]:[p])))];
    check(d.deliver.length<=200,'交付文件超过 200 份');
    // A stated length for the answer itself is counted, punctuation included.
    const most=!d.deliver.length&&L.limit(r.goal),length=[...d.summary.replace(/\s/g,'')].length;
    check(!most||length<=most,'结论有 '+length+' 字，超过用户限定的 '+most+' 字，请压缩后再交付');
    // A new file which the closing text or a delivered document names is part
    // of the delivery. Otherwise the user would follow a dead reference.
    const told=[d.summary,...d.deliver.filter(p=>/\.(?:md|txt|html?)$/i.test(p)&&now[p]).map(p=>fs.readFileSync(S.locate(ws,p,true).abs,'utf8'))].join('\n');
    for(const {path:p} of rows)if(d.deliver.length&&d.deliver.length<60&&p.length>4&&!d.deliver.includes(p)&&r.imported?.[p]!==now[p]&&told.includes(p))d.deliver.push(p);
    for(const p of d.deliver)check(now[p],'交付文件不存在 '+p);
    check(d.deliver.length||!P.requiresFiles(r.goal)||!/交付|归档|上传|写入|制作|生成|导出|文件/.test(r.goal),'用户要求交付文件，deliver 不能为空');
    check(d.deliver.every(p=>rows.find(x=>x.path===p).bytes>0),'交付文件为空');
    const version=codeVersion();
    if(version!==r.initial){
      const checks=done.filter(s=>s.receipt.version===version);
      check(checks.some(s=>s.receipt.ok),'代码在最后一次修改后还没有通过实际运行或浏览器检查');
      // The same check passes again, or a declared correction of it passes.
      const cleared=s=>s.receipt.ok||checks.some(x=>x.receipt.at>s.receipt.at&&x.tool===s.tool&&(x.replaces===s.id||json([x.args,x.page])===json([s.args,s.page]))&&cleared(x));
      const failed=checks.find(s=>!cleared(s));
      check(!failed,'当前版本的检查 '+failed?.id+' 未通过。成果有问题就退回修改。若是检查本身写错，用改好的同类检查重跑，并写 "replaces":"'+failed?.id+'" 和 why');
      const pages=d.deliver.filter(p=>/\.(?:html?|css|vue|[jt]sx)$/i.test(p)&&r.imported?.[p]!==now[p]);
      check(!pages.length||!host.browser||checks.some(s=>s.tool==='browser'&&s.receipt.ok),'界面文件有改动，但没有同版的浏览器检查。请用 run 加一步 browser 重查，宿主工具不占次数');
    }
    if(P.independent(r.goal)){
      const authors=new Set(done.filter(s=>s.tool==='member'&&!s.review&&s.receipt.ok).map(s=>io.route(s.seat).target));
      check(done.some(s=>s.review&&s.receipt.ok&&!authors.has(io.route(s.seat).target)&&Object.entries(s.receipt.files).every(([p,h])=>now[p]===h)),
        '用户要求独立复核，还没有非作者成员对当前版本给出 PASS');
    }
  }
  const record=()=>JSON.stringify({order:r.id,phase:r.phase==='running'&&r.acceptedBy?'accepted':r.phase,reason:r.reason,goal:r.goal,task:r.task,desk:{accepted:r.acceptedBy,basis:r.basis,summary:r.summary,open:r.open},corrected:r.corrected,unmet:r.unmet,
      rounds:r.rounds,calls:r.jobs,products:r.products,changed:r.changed,usage:r.usage,events:r.events},null,2);
  async function deliver(round){
    const d=round.plan,out=path.join(r.base,'deliver');
    r.summary=d.summary;r.basis=d.basis;r.open=d.open;r.acceptedBy=round.ticket;
        r.corrected=findings().filter(s=>s.replaces&&s.receipt.ok).map(s=>({from:s.replaces,to:s.id,why:s.why}));
    const index=S.index(S.list(ws));
    r.products=d.deliver.map(p=>({path:p,bytes:fs.statSync(S.locate(ws,p,true).abs).size,sha:index[p]}));
    // Disclosure must never stop an accepted delivery.
    try{r.unmet=U.unmet(r)}catch(e){r.unmet=[];r.open=[r.open,'没通过的检查没能自动整理出来，请看技术记录。'].filter(Boolean).join('\n');log('未能整理没通过的检查 '+e.message)}
    fs.mkdirSync(out,{recursive:true});
    for(const p of r.products){
      const b=fs.readFileSync(S.locate(ws,p.path,true).abs);
      check(hash(b)===p.sha,'成果在验收后发生变化');S.write(out,p.path,b);
    }
    r.changed=S.changes(Object.entries(r.imported).map(([path,sha])=>({path,sha})),S.list(ws)).slice(0,400);
    r.ended=Date.now();r.usage=usage(r,io.details?.()||[]);
    // A retried upload must carry the same report as the first attempt.
    const file=path.join(r.base,'report.json');
    let report=r.report&&fs.existsSync(file)?fs.readFileSync(file,'utf8'):undefined;
    if(!report||hash(report)!==r.report.sha){report=record();fs.writeFileSync(file,report)}
    r.report={bytes:Buffer.byteLength(report),sha:hash(report)};
    if(g.archive&&r.products.length){
      r.retry=true;
      r.label='归档到 Drive';save();notify();guard();
      r.links=await io.archive(r,out,report);for(const x of r.links)delete x.back;
      check(r.links.every(x=>x.verified)&&r.links.length===r.products.length+1,'Drive 归档未全部核对');
      delete r.retry;
    }
    r.phase='delivered';log('已交付 '+r.products.length+' 份文件');
  }
  try{
    guard();
    if(!r.ready){
      await io.materials(ws,r,log);
      const found=[];
      for(const f of S.list(ws).filter(x=>S.DOCUMENT.test(x.path))){
        try{
          const {rows,notes}=await (io.decode||require('../folder-reader.cjs').decode)(path.extname(f.path).slice(1).toLowerCase(),fs.readFileSync(path.join(ws,f.path)));
          const body=rows.map(x=>x.join('  ')).join('\n');
          check(body.trim(),'没有文字层，可能是扫描件');
          const name='text/'+f.path.replaceAll('/','-')+'.txt';
          S.write(ws,name,body);found.push(f.path+' 已提取文字到 '+name+(notes.length?'，'+notes.join('；'):''));
        }catch(e){found.push(f.path+' 未能提取文字 '+String(e.message).slice(0,100))}
      }
      r.notes=[...(r.notes||[]),...found];
      r.imported=S.index(S.list(ws));r.initial=codeVersion();r.ready=true;log('材料就绪 '+Object.keys(r.imported).length+' 份');
    }
    let problem,refused=0;
    for(;;){
      guard();
      let round=r.rounds.at(-1);
      const open=round&&(!round.ticket||round.steps&&!round.finished||round.plan?.action==='release'&&!round.refused);
      if(!open){
        if(left()<1)stopWork('调用次数已用完，进度和文件都已保留','stop');
        r.label=r.rounds.length?'Desk 核对回执':'Desk 安排分工';save();notify();
        round=await decide(problem);problem=undefined;
      }else if(!round.ticket){
        // Interrupted while Desk was answering. Adopt the original ticket.
        r.rounds.pop();round=await decide(round.problem);
      }
      if(round.invalid){
        problem=round.invalid;
        if(++refused>2)stopWork('Desk 多次没有给出可执行的安排 '+problem);
        continue;
      }
      if(round.plan.action==='hold')stopWork(round.plan.reason);
      if(round.plan.action==='release'){
        try{await renew(round.plan);gate(round.plan)}catch(e){
          round.refused=problem=String(e.message).slice(0,300);log('暂不能交付 '+problem);
          if(++refused>2)stopWork('验收条件未满足 '+problem);
          continue;
        }
        await deliver(round);return;
      }
      await perform(round.steps);
      round.finished=Date.now();refused=0;save();
    }
  }catch(e){
    r.phase=e.kind==='stop'?'stop':'decision';r.reason=String(e.message||e).slice(0,1500);r.ended=Date.now();r.usage=usage(r,io.details?.()||[]);
    delete r.active;log(r.reason);
    // Keep the same evidence for an order which did not finish.
    if(r.retry){r.reason='成果已验收并保存在本机，归档到 Drive 没有完成。'+r.reason+'。发送“重试归档 #'+r.rootNumber+'”只重试上传，不再调用模型。';save();notify()}
    else try{fs.writeFileSync(path.join(r.base,'report.json'),record())}catch{}
  }
}
module.exports={create,runOrder,usage,sendable,mask};
