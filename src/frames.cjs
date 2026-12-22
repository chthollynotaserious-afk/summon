'use strict';
// Local MP4 -> one frozen, time-ordered manifest for all recipients.
const {execFileSync,spawnSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {hash,check}=require('./store.cjs');
const {locate}=require('./paths.cjs');
const cap=20, maxBytes=32*1024*1024;
const bin=name=>{
  const value=locate(name);
  if(value)return value;
  if(name==='ffprobe'&&process.env.FFMPEG)
    return path.join(path.dirname(bin('ffmpeg')),process.platform==='win32'?'ffprobe.exe':'ffprobe');
  return name;
};
const opts={encoding:'utf8',timeout:60000,maxBuffer:24*1024*1024,windowsHide:true,stdio:['ignore','pipe','pipe']};
const local=['-protocol_whitelist','file','-f','mov','-threads','2'];
function probe(input){
  // V excludes attached pictures. Do not substitute nominal FPS for decoded PTS.
  const raw=execFileSync(bin('ffprobe'),['-v','error',...local,'-select_streams','V:0',
    '-show_entries','stream=index,width,height,time_base,duration:frame=best_effort_timestamp,duration:program_version=version',
    '-of','json','-i',input],opts);
  return JSON.parse(raw);
}
function plan({streams,frames,program_version},{seconds,fps}){
  const stream=streams?.[0];
  check(stream&&frames?.length&&Number.isInteger(stream.index),'no decoded video');
  const [a,b]=stream.time_base.split('/').map(Number);
  check(Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a>0&&b>0,'invalid time base');
  const tick=a/b;
  const pts=frames.map(f=>f.best_effort_timestamp);
  check(pts.every((p,i)=>Number.isSafeInteger(p)&&(!i||p>pts[i-1])),'ambiguous presentation timestamps');
  const time=i=>(pts[i]-pts[0])*tick;
  const lastDuration=Number(frames.at(-1).duration);
  const duration=lastDuration>0?time(pts.length-1)+lastDuration*tick:Number(stream.duration);
  check(Number.isFinite(duration)&&duration>time(pts.length-1),'unknown video duration');
  const automatic=fps===undefined&&seconds===undefined;
  if(automatic)fps=Math.min(1,cap/duration);
  if(fps!==undefined){
    check(seconds===undefined&&Number.isFinite(fps)&&fps>0&&fps<=1000,'specify either seconds or positive fps up to 1000');
    const count=Math.max(1,Math.ceil(duration*fps-1e-9));
    check(count<=cap,'frame budget exceeded: '+count+' requested, limit '+cap+'; try fps <= '+(Math.floor(cap/duration*1e6)/1e6));
    seconds=Array.from({length:count},(_,i)=>i/fps);
  }
  check(Array.isArray(seconds)&&seconds.length&&seconds.length<=cap&&
    seconds.every(t=>Number.isFinite(t)&&t>=0&&t<duration),'invalid position or outside video');
  let frame=0;
  // Select the frame on screen at t. Multiple positions can refer to one decoded frame.
  const positions=[...seconds].sort((x,y)=>x-y).map((requested,i)=>{
    while(frame+1<pts.length&&time(frame+1)<=requested+1e-10)frame++;
    return {position:i+1,requested,frame,pts:pts[frame],actual:time(frame)};
  });
  return {stream:stream.index,time_base:stream.time_base,origin_pts:pts[0],duration,
    probe:program_version?.version,mode:automatic?'auto':fps===undefined?'manual':'fps',fps,positions};
}
function extract(input,dir,meta){
  const indices=[...new Set(meta.positions.map(p=>p.frame))];
  const select=indices.map(n=>'eq(n,'+n+')').join('+');
  const filter="select='"+select+"',showinfo,scale=w=min(iw\\,1280):h=min(ih\\,1280):force_original_aspect_ratio=decrease";
  const result=spawnSync(bin('ffmpeg'),['-nostdin','-loglevel','info','-copyts',...local,'-i',input,
    '-map','0:'+meta.stream,'-an','-sn','-dn','-vf',filter,'-fps_mode','passthrough',
    '-frames:v',String(indices.length),'-threads','2','-start_number','0','%d.png'],{...opts,cwd:dir});
  if(result.error)throw result.error;
  check(result.status===0,'frame extraction failed');
  const stderr=result.stderr;
  const times=Array.from(stderr.matchAll(/\[Parsed_showinfo_[^\]]+\]\s+n:\s*\d+\s+pts:\s*(-?\d+)/g),m=>Number(m[1]));
  check(stderr.match(/config in time_base:\s*([\d/]+)/)?.[1]===meta.time_base&&
    times.length===indices.length&&meta.positions.every(p=>times[indices.indexOf(p.frame)]===p.pts),
    'decoder timestamp mismatch');
  meta.decoder=stderr.match(/ffmpeg version ([^\s]+)/)?.[1];
  return meta.positions.map(p=>path.join(dir,indices.indexOf(p.frame)+'.png'));
}
function frames(q,background=false){
  const {file,authorized,include_original=false,include_audio=false}=q;
  check(authorized===true&&typeof include_original==='boolean'&&typeof include_audio==='boolean');
  const st=fs.lstatSync(file);
  check(st.isFile()&&st.size<=512*1024*1024&&path.extname(file).toLowerCase()==='.mp4','invalid input');
  const bytes=fs.readFileSync(file),source=hash(bytes);
  check(bytes.length===st.size&&bytes.toString('ascii',4,8)==='ftyp','invalid mp4');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'room-frames-'));
  const input=path.join(dir,'source.mp4'),audio=path.join(dir,'audio.wav');
  try{
    fs.writeFileSync(input,bytes,{flag:'wx',mode:0o600});
    const meta=plan(probe(input),q);
    const paths=extract(input,dir,meta);
    const files=paths.map((f,i)=>({file:f,kind:'frame',source,seconds:meta.positions[i].requested}));
    if(include_original)files.push({file:input});
    if(include_audio){
      execFileSync(bin('ffmpeg'),['-nostdin','-loglevel','error',...local,'-i',input,
        '-map','0:a:0','-vn','-ac','1','-ar','16000','-c:a','pcm_s16le','-fs',String(maxBytes+1),audio],opts);
      check(fs.statSync(audio).size<maxBytes,'audio exceeds byte budget');
      files.push({file:audio});
    }
    return require('./room.cjs').publish({authorized,files,work:q.work,budget:q.budget,required_rules:q.required_rules,project:q.project,project_pin:q.project_pin},{...meta,source},background);
  }finally{
    for(const f of [input,audio,...Array.from({length:cap},(_,i)=>path.join(dir,i+'.png'))])
      fs.rmSync(f,{force:true});
    fs.rmdirSync(dir);
  }
}
module.exports=Object.assign(frames,{plan});
if(require.main===module){
  try{console.log(JSON.stringify(frames(JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,'')))));}
  catch(e){console.error(e.code||e.status?'media tool or file error: '+(e.code||e.status):e.message);process.exitCode=1;}
}
