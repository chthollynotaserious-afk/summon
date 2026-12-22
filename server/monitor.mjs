import http from 'node:http';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import monitor from '../src/monitor.cjs';
const html=fs.readFileSync(new URL('./monitor.html',import.meta.url));
import {z} from 'zod';
const report=z.strictObject({provider:z.enum(['claude','agy']),rows:z.array(z.strictObject({
 key:z.string().regex(/^[0-9a-f]{64}$/), state:z.enum(['running','waiting','unread']).optional(),
 model:z.string().regex(/^(Opus|Haiku|Sonnet|Gemini) [0-9]{1,2}(\.[0-9]{1,2})?( Neon)?$/i).optional(),
 effort:z.enum(['低','中','高','超高','最高']).optional(), context:z.number().int().min(0).max(100).optional(),
 goal:z.literal(true).optional(),team:z.enum(['Swarm','Agent Teams']).optional()
})).max(61)});
// Display only. The collector writes fetch-state before publishing quota.json.
// Only an identical earlier sample can be shown in this interval. It stays stale.
const clockSlack=1_000, refreshWindow=150_000, maxQuotaAge=1_200_000;
const validTime=t=>Number.isSafeInteger(t)&&t>0;
const resetDue=(t,now)=>t!==null&&(!Number.isFinite(t)||t<=now);
function cleanBars(raw){
 const bars=[];
 for(const bar of Array.isArray(raw)?raw:[]){
  if(!['5 小时','本周'].includes(bar?.label))continue;
  const {label,used,other,reset}=bar;
  if(!Number.isFinite(used)||used<0||used>100)continue;
  bars.push({label,other:other===true,used,reset:reset===null||typeof reset==='number'?reset:NaN});
  if(bars.length===4)break;
 }
 return bars;
}
const sameBars=(a,b)=>a.length===b.length&&a.every((x,i)=>
 ['label','other','used','reset'].every(k=>Object.is(x[k],b[i][k])));
export function createQuotaWindow(){
 const cache=new Map();
 return function read(now,published,rows){
  const out=[],seen=new Set();
  for(const row of Array.isArray(rows)?rows:[]){
   if(!['claude','antigravity'].includes(row?.id)||seen.has(row.id))continue;
   const {id,status,at}=row;
   seen.add(id);
   const bars=status==='ok'?cleanBars(row.bars):[];
   const last=cache.get(id);
   const valid=bars.length>0&&validTime(now)&&validTime(published)&&validTime(at)&&
    published<=now+clockSlack&&at<=now;
   const rollback=last&&(now<last.readAt||published<last.published||at<last.seenAt);
   if(valid&&!rollback&&at<=published+clockSlack){
    cache.set(id,{published,at,readAt:now,seenAt:at,bars});
    out.push({id,at,bars:bars.map(b=>({...b,stale:now-at>maxQuotaAge||resetDue(b.reset,now)}))});
   }else if(valid&&!rollback&&last&&published===last.published&&sameBars(last.bars,bars)&&
            now-(last.pendingAt??at)<=refreshWindow&&now-last.at<=maxQuotaAge){
    last.pendingAt??=at;
    last.seenAt=at;last.readAt=now;
    out.push({id,at:last.at,refreshing:true,bars:last.bars.map(b=>({
     ...b,stale:true,previousValid:!resetDue(b.reset,now)
    }))});
   }else{
    cache.delete(id);
    out.push({id,at:null,bars:bars.map(b=>({...b,stale:true}))});
   }
  }
  return out;
 };
}
const defaultQuotaDir=process.env.SUMMON_QUOTA_DIR||path.join(store.root,'quota');
export function quotas(now=Date.now(),dir=defaultQuotaDir,windowRead=createQuotaWindow()){
 try{
  const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f+'.json'),'utf8').replace(/^\uFEFF/,''));
  const q=read('quota'),stamps=read('fetch-state'),published=Date.parse(q.generated_at_utc);
  const rows=['claude','antigravity'].map(id=>{
   const p=q.providers.find(x=>x?.id===id),bars=[];
   if(p?.status==='ok'&&Array.isArray(p.bars))for(const b of p.bars){
    if(!b||id==='antigravity'&&!['Gemini Models','Claude and GPT models'].includes(b.group))continue;
    const reset=b.reset==null?null:typeof b.reset==='string'?Date.parse(b.reset):NaN;
    bars.push({label:b.label,other:id==='antigravity'&&b.group==='Claude and GPT models',used:b.used,reset});
   }
   return {id,at:stamps[id],status:p?.status,bars};
  });
  return windowRead(now,published,rows);
 }catch{
  // A missing or torn file breaks continuity for both providers.
  windowRead(now,NaN,[{id:'claude'},{id:'antigravity'}]);
  return [];
 }
}
export function views({quotaDir}={}){
 const readQuota=createQuotaWindow();
 const cache={claude:new Map(),agy:new Map()},seen={};
 return {
  receive(input,at=Date.now()){
   const {provider,rows}=report.parse(input);
   if(!validTime(at))throw Error('invalid observation time');
   const m=cache[provider];
   seen[provider]=Math.max(seen[provider]??at,at);
   for(const {key,...v} of rows){
    const fields=m.get(key)??new Map();
    let changed=false;
    for(const [name,value] of Object.entries(v)){
     if(value===undefined||fields.get(name)?.at>at)continue;
     if(name==='team'&&value!==(provider==='claude'?'Agent Teams':'Swarm'))continue;
     fields.set(name,{at,value});changed=true;
    }
    if(!changed)continue;
    m.delete(key);m.set(key,fields);
    if(m.size>128)m.delete(m.keys().next().value);
   }
  },
  snapshot(now=Date.now()){
   // A partial scan only renews the fields that were actually observed in this tab.
   const fresh=x=>validTime(x)&&now>=x&&now-x<=90000;
   const sync={},visible={};
   for(const p of Object.keys(cache)){
    visible[p]=new Map();
    for(const [key,fields] of cache[p]){
     const row={at:0};
     for(const [name,{at,value}] of fields){
      if(!fresh(at)){fields.delete(name);continue}
      row[name]=value;row.at=Math.max(row.at,at);
     }
     if(fields.size)visible[p].set(key,row);
     else cache[p].delete(key);
    }
    sync[p]=fresh(seen[p])?'online':seen[p]?'expired':'offline';
    if(seen[p]>now)delete seen[p];
   }
   return {...monitor.snapshot((p,k)=>visible[p].get(k)),sync,quotas:quotas(now,quotaDir,readQuota)};
  }
 };
}
import {execFile} from 'node:child_process';
import store from '../src/store.cjs';
import path from 'node:path';
// The scanner emits lifecycle metadata only. Limit reads per tick, including
// when a long answer moves the last event outside the old 256 KiB window.
const lifecycle=String.raw`
import json,os,pathlib,re,sqlite3,sys
from datetime import datetime,timezone
CHUNK = 65536
STATES = {"task_started": "started", "task_complete": "turn_end", "turn_aborted": "stopped"}
# 仅作廉价预筛，命中后仍须完整解析；后一分支覆盖用 \u00XX 转义字母的写法。
HINT = re.compile(rb'"(?:task_started|task_complete|turn_aborted)"|\\u00[567]')
STAMP = re.compile(r"(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,9}))?(?:Z|\+00:00)", re.ASCII)


def _millis(value):
    match = STAMP.fullmatch(value) if isinstance(value, str) else None
    if not match:
        return None
    try:
        moment = datetime(*map(int, match.groups()[:6]), tzinfo=timezone.utc)
    except ValueError:
        return None
    delta = moment - datetime(1970, 1, 1, tzinfo=timezone.utc)
    return (delta.days * 86400 + delta.seconds) * 1000 + int((match[7] or "0")[:3].ljust(3, "0"))


def _absorb(line, state, at):
    if at is not None and not HINT.search(line):
        return state, at
    try:
        row = json.loads(line.decode("utf-8"))
    except (ValueError, RecursionError):
        return state, at
    if not isinstance(row, dict):
        return state, at
    if at is None:
        at = _millis(row.get("timestamp"))
    payload = row.get("payload")
    if state == "unknown" and row.get("type") == "event_msg" and isinstance(payload, dict):
        kind = payload.get("type")
        state = STATES.get(kind, state) if isinstance(kind, str) else state
    return state, at


def _read_at(stream, start, size):
    stream.seek(start)
    data = bytearray()
    while len(data) < size:
        piece = stream.read(size - len(data))
        if not piece:
            return None
        data += piece
    return data


def scan(stream, budget=2097152):
    state, at = "unknown", None
    stream.seek(0, 2)
    pos = stream.tell()
    left = min(pos, budget)
    parts, sealed = [], False  # sealed：当前片段右侧已见到换行符
    while left > 0:
        size = min(CHUNK, left)
        chunk = _read_at(stream, pos - size, size)
        if chunk is None:
            return {"state": "unknown", "at": None}
        pos, left, end = pos - size, left - size, size
        while (cut := chunk.rfind(b"\n", 0, end)) >= 0:
            if sealed:
                state, at = _absorb(b"".join([chunk[cut + 1:end], *reversed(parts)]), state, at)
                if state != "unknown" and at is not None:
                    return {"state": state, "at": at}
            parts, sealed, end = [], True, cut
        if sealed and end:
            parts.append(chunk[:end])
    if pos == 0 and sealed:  # 只有真正到达文件开头，首行才算完整
        state, at = _absorb(b"".join(reversed(parts)), state, at)
    return {"state": state, "at": at}
local=len(sys.argv)==3 and sys.argv[2]=='local'
home=pathlib.Path(os.environ['CODEX_HOME']).resolve() if local else (pathlib.Path.home()/'.codex').resolve()
c=sqlite3.connect((home/'state_5.sqlite').as_uri()+'?mode=ro',uri=True,timeout=2)
try:
 r=c.execute('SELECT model,reasoning_effort,archived,updated_at,rollout_path FROM threads WHERE id=?',(sys.argv[1],)).fetchone()
finally:
 c.close()
if not r:sys.exit(2)
model,effort,archived,updated,filename=r
f=pathlib.Path(filename).resolve()
if not f.is_relative_to(home/'sessions') or sys.argv[1] not in f.name:sys.exit(3)
if archived:
 v=dict(at=updated*1000,state='archived')
else:
 with f.open('rb',buffering=0) as handle:
  v=scan(handle)
print(json.dumps(dict(model=model,effort=effort or 'unknown',at=v['at'] or updated*1000,state=v['state'])))
`;
const threadInfo=z.strictObject({
 model:z.string().regex(/^[a-z0-9._-]{1,80}$/i),effort:z.string().regex(/^[a-z-]{1,20}$/),
 at:z.number().int().positive(),state:z.enum(['unknown','started','archived','turn_end','stopped'])
});
function observeThread(config,local,run){
 const shape={id:z.string().uuid(),title:z.string().min(1).max(50)};
 const parsed=z.strictObject(local?shape:{...shape,host:z.literal('summon-monitor')}).safeParse(config);
 if(!parsed.success)return ()=>undefined;
 const {id,title,host}=parsed.data;
 let due=0,pending=false,latest,failed=false;
 return (now=Date.now())=>{
  if(!pending&&now>=due){
   pending=true;due=now+(local?10000:60000);
   const done=(err,out)=>{
     pending=false;
     try{
      if(err)throw err;
      const v=threadInfo.parse(JSON.parse(out));
      if(v.at>Date.now()+60000)throw Error('future');
      latest={...v,checked:Date.now()};failed=false;
     }catch{failed=true;due=Date.now()+(local?30000:180000)}
   };
   try{
    const child=run(local?'python':'ssh.exe',local?
      ['-I','-B','-X','utf8','-',id,'local']:
      ['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=6','-o','ClearAllForwardings=yes','-o','ForwardAgent=no',host,'python3','-I','-B','-',id],
      {windowsHide:true,timeout:local?5000:12000,maxBuffer:4096},done);
    child.stdin.on('error',()=>{});child.stdin.end(lifecycle);
   }catch(e){done(e)}
  }
  return {id:local?'codex-lead':id,title,...latest,failed,stale:!latest||failed||now-latest.at>300000};
 };
}
export const remoteWatch=(config,run=execFile)=>observeThread(config,false,run);
export const leadWatch=(config,run=execFile)=>observeThread(config,true,run);
export function withLead(data,t){
 if(!t||['turn_end','stopped','archived'].includes(t.state))return data;
 const state=t.failed?'lost':!t.checked?'syncing':t.stale?'idle':'recent';
 const row={id:'codex-lead',title:t.title,target:'codex',route:'local',state,
  at:t.at||0,stale:t.stale,closed:false,profile:{effort:t.effort,model:t.model}};
 return {...data,rows:[row,...data.rows].sort((a,b)=>b.at-a.at),total:(data.total??data.rows.length)+1};
}
export function serve(port=47631,config,leadConfig){
 const lead=leadWatch(leadConfig);
 const thread=remoteWatch(config);
 const feed=views();
 let last=Date.now();
 const server=http.createServer((req,res)=>{
  const origin='http://127.0.0.1:'+server.address().port;
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  const send=(status,body='',type='text/plain')=>{res.writeHead(status,{'Content-Type':type+'; charset=utf-8'});res.end(body)};
  if(req.url==='/cloud-view'&&req.method==='POST'){
   if('http://'+req.headers.host!==origin||req.headers.origin!=='chrome-extension://kkepnoedmdgoakpppgibdhceifhdmbam'||
      req.headers['x-summon-view']!=='1'||req.headers['content-type']!=='application/json')return send(403);
   const len=Number(req.headers['content-length']);
   if(!Number.isInteger(len)||len<1||len>24576)return send(413);
   let body='';req.setEncoding('utf8');req.on('data',s=>body+=s);
   req.on('end',()=>{try{feed.receive(JSON.parse(body));send(204)}catch{send(400)}});
   return;
  }
  if(req.method!=='GET'||'http://'+req.headers.host!==origin||req.headers.origin&&req.headers.origin!==origin)return send(403);
  if(req.url==='/')return send(200,html,'text/html');
  if(req.url!=='/snapshot'||req.headers['x-summon-read']!=='1')return send(404);
  try{last=Date.now();send(200,JSON.stringify({...withLead(feed.snapshot(),lead()),thread:thread()}),'application/json')}catch{send(503)}
 });
 const timer=setInterval(()=>{if(Date.now()-last>1800000)server.close()},60000);
 timer.unref();server.on('close',()=>clearInterval(timer));
 return server.listen(port,'127.0.0.1');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let config;
 try{config=JSON.parse(fs.readFileSync(path.join(store.root,'monitor-thread.json'),'utf8').replace(/^\uFEFF/,''))}catch{}
 let lead;
 try{lead=JSON.parse(fs.readFileSync(path.join(store.root,'monitor-lead.json'),'utf8').replace(/^\uFEFF/,''))}catch{}
 serve(47631,config,lead);
}
