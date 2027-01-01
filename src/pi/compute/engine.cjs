'use strict';
// Pure, portable presentation layer. Business rules belong to the member's program.
const {check}=require('../../store.cjs');
const {getQuickJS}=require('quickjs-emscripten');
const canon=s=>'\uFEFF'+s.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trimEnd().replace(/\n/g,'\r\n');
function render(value){
  const {tables,points,summary,metrics}=value;
  function assert(x,msg){if(!x)throw Error(msg)}
  const files=Object.create(null);
  assert(tables&&Object.keys(tables).length>0&&Object.keys(tables).length<=8,'tables');
  function cell(x){
    assert(typeof x==='string'||Number.isSafeInteger(x),'cell type');
    const s=String(x);
    assert(!/[\r\n\0]/.test(s)&&(!/^\s*[=+@-]/.test(s)||/^-\d+$/.test(s)),'unsafe CSV');
    return /[",]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;
  }
  for(const name of Object.keys(tables).sort()){
    const rows=tables[name];
    assert(/^[a-z][a-z0-9_-]{0,40}\.csv$/.test(name)&&Array.isArray(rows)&&rows.length&&Array.isArray(rows[0])&&rows[0].length,'table schema');
    const lines=rows.map(r=>{
      assert(Array.isArray(r)&&r.length===rows[0].length,'ragged table');
      return r.map(cell).join(',');
    });
    files[name]=canon([lines[0],...lines.slice(1).sort()].join('\n'));
  }
  assert(Array.isArray(points)&&points.length<=370,'points');
  assert(typeof summary==='string'&&/[\u4e00-\u9fa5]/.test(summary)&&summary.length<=3500&&!/https?:|<|!\[/.test(summary),'summary');
  assert(metrics&&Object.keys(metrics).length&&Object.values(metrics).every(Number.isSafeInteger),'metrics');
  if(points.length){
  const title=value.title||'每日统计';
  assert(typeof title==='string'&&title.length<=80&&!/[<>&\r\n]/.test(title),'chart title');
  const series=points.map((p,i)=>{
    assert(Array.isArray(p)&&p.length===2&&/^\d{4}-\d{2}-\d{2}$/.test(p[0])&&Number.isSafeInteger(p[1]),'invalid day');
    assert(!i||points[i-1][0]<p[0],'day order');
    return p[1];
  });
  const lo=Math.min(0,...series),hi=Math.max(0,...series),y=v=>Math.round(355-280*(v-lo)/(hi-lo||1)),base=y(0);
  const width=points.length*82+100;
  const parts=['<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="435" viewBox="0 0 '+width+' 435">',
    '<rect width="100%" height="100%" fill="#f7f6f0"/>',
    '<g font-family="sans-serif" fill="#173846"><text x="36" y="38" font-size="23" font-weight="bold">'+title+' · '+points[0][0].slice(0,7)+'</text>',
    '<path stroke="#536b74" d="M32 '+base+'H'+(width-32)+'"/>'];
  points.forEach(([date,v],i)=>{
    const x=91+82*i;
    parts.push('<g data-date="'+date+'" data-cents="'+v+'" text-anchor="middle"><rect x="'+(x-25)+'" y="'+Math.min(y(v),base)+'" width="50" height="'+Math.abs(y(v)-base)+'" fill="'+(v<0?'#bc5437':'#16796d')+'"/><text x="'+x+'" y="'+(y(v)+(v<0?18:-8))+'" font-size="14">'+v+'</text><text x="'+x+'" y="405">'+date.slice(5)+'</text></g>');
  });
  files['daily.svg']=canon(parts.join('\n')+'\n</g></svg>');
  }
  files['summary.txt']=canon(summary);
  return files;
}
function replay(code,names){
  // Never run provider text as host JS. The portable entry uses a restricted Node
  // child for standalone replay. Summon evaluates the same payload in QuickJS.
  const payload='(function(files){"use strict";\n'+code+'\n;return compute(files)})';
  return canon(["'use strict';","// Node 26+ : node replay.cjs INPUT_DIRECTORY NEW_OUTPUT_DIRECTORY",
    'const canon='+canon.toString()+';',render.toString(),
    'const payload='+JSON.stringify(payload)+';',
    'const names='+JSON.stringify(names)+';',
    portable.toString(),'portable();'].join('\n'));
}
function portable(){
  if(typeof globalThis.deskIO==='object'){
    const val=(0,eval)(payload)(deskIO.input);
    deskIO.result={files:render(val),value:val};
    return;
  }
  const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
  if(Number(process.versions.node.split('.')[0])<26||process.argv.length!==4)throw Error('node >=26 replay.cjs INPUT NEW_OUTPUT');
  const input=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(process.argv[2],n),'utf8')]));
  const js='const files=JSON.parse(require("fs").readFileSync(0,"utf8"));process.stdout.write(JSON.stringify('+payload+'(files)))';
  const val=JSON.parse(cp.execFileSync(process.execPath,['--permission','--disable-proto=throw','-e',js],
    {input:JSON.stringify(input),env:{},timeout:6000,maxBuffer:2000000,windowsHide:true,encoding:'utf8'}));
  const files=render(val);
  fs.mkdirSync(process.argv[3]);
  for(const [n,body] of Object.entries(files))fs.writeFileSync(path.join(process.argv[3],n),body,{flag:'wx'});
}
async function execute(source,input){
  const engine=await getQuickJS();
  const limit=Date.now()+4000;
  const data=JSON.stringify(input);
  check(data.length<1000000&&source.length<90000,'program/input limit');
  const result=engine.evalCode('globalThis.deskIO={input:JSON.parse('+JSON.stringify(data)+')};\n'+source+'\n;JSON.stringify(deskIO.result)',
    {memoryLimitBytes:48*1024*1024,shouldInterrupt:()=>Date.now()>limit});
  check(typeof result==='string'&&result.length<2000000,'invalid result');
  const {files,value}=JSON.parse(result);
  const verified=render(value);
  check(JSON.stringify(verified)===JSON.stringify(files),'renderer mismatch');
  return {files:verified,points:value.points,metrics:value.metrics};
}
// Our renderer owns this exact SVG layout. Check labels independently of
// data attributes so a matching machine-readable series cannot mask a typo.
function checkChart(files,points){
  const body=files['daily.svg'];
  if(!points.length){check(body===undefined,'意外图表');return}
  check(typeof body==='string','缺少逐日图');
  const bars=body.split(/\r?\n/).filter(x=>x.startsWith('<g data-date='));
  check(bars.length===points.length,'图表天数不一致');
  for(const [i,[date,value]] of points.entries()){
    const labels=[...bars[i].matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map(m=>m[1]);
    check(bars[i].startsWith('<g data-date="'+date+'" data-cents="'+value+'" ')&&labels.length===2&&
      labels[0]===String(value)&&labels[1]===date.slice(5),'图表标签或数值不一致 '+date);
  }
}
function compare(a,b){
  const diff=[];
  for(const name of new Set([...Object.keys(a.files),...Object.keys(b.files)])){
    if(name==='summary.txt'||name==='daily.svg'||a.files[name]===b.files[name])continue;
    const x=a.files[name]?.split('\r\n')||[],y=b.files[name]?.split('\r\n')||[];
    const at=x.findIndex((v,i)=>y[i]!==v);
    diff.push({name,rows:[x.length,y.length],first:[x[at]?.slice(0,130),y[at]?.slice(0,130)]});
  }
  if(JSON.stringify(a.points)!==JSON.stringify(b.points))diff.push('point mismatch');
  // Independently written checkers need not use the same names for metrics.
  for(const k of Object.keys(a.metrics))if(Object.hasOwn(b.metrics,k)&&a.metrics[k]!==b.metrics[k])diff.push({metric:k,values:[a.metrics[k],b.metrics[k]]});
  return diff;
}
// A checker is a pure text program from the independent ticket. Each probe
// starts in a fresh engine with no host or previous checker's state.
async function audit(code,inputs,actual,pairProof=false){
  check(code.length<=48000&&/\bfunction\s+audit\s*\(/.test(code),'缺少独立 audit 函数');
  const engine=await getQuickJS();
  const literal=value=>'JSON.parse('+JSON.stringify(JSON.stringify(value))+')';
  async function inspect(files){
    const until=Date.now()+4000;
    const source='(function(invoke){"use strict";const seen=[[],[]];'+
      'const track=(obj,i)=>new Proxy(obj,{get(t,k){if(Object.hasOwn(t,k)&&!seen[i].includes(k))seen[i].push(k);return t[k]}});'+
      'const verdict=invoke(track('+literal(inputs)+',0),track('+literal(files)+',1));return JSON.stringify({verdict,seen})'+
      '})((function(){"use strict";\n'+code+'\n;return audit})())';
    check(source.length<=2400000,'检查材料过大');
    const raw=engine.evalCode(source,{memoryLimitBytes:48*1024*1024,shouldInterrupt:()=>Date.now()>until});
    check(typeof raw==='string'&&raw.length<6000,'审查回件过长');
    const {verdict:result,seen}=JSON.parse(raw);
    check(typeof result?.pass==='boolean'&&typeof result.reason==='string'&&result.reason.trim(),'缺少复核结论或依据');
    return {pass:result.pass,reason:result.reason.slice(0,1500),inputsRead:seen[0],filesRead:seen[1]};
  }
  const verified=await inspect(actual);
  if(verified.pass){
    const missing=Object.keys(actual).filter(n=>n!=='replay.cjs'&&!verified.filesRead.includes(n));
    const unread=Object.keys(inputs).filter(n=>n.endsWith('.csv')&&!verified.inputsRead.includes(n));
    check(!missing.length&&!unread.length,'审查没有读到 '+[...missing,...unread].join(','));
    // A constant PASS cannot establish that this version was read.
    const broken={...actual,'summary.txt':''};
    for(const key of Object.keys(broken))if(key.endsWith('.csv'))broken[key]='';
    let negative;
    try{negative=await inspect(broken)}catch(e){
      if(/interrupt|out of memory|过大/i.test(e.message))throw e;
      negative={pass:false,reason:'拒绝缺漏文件'};
    }
    check(negative.pass===false,'校验程序未发现成果内容全空');
    verified.negativeControl=true;
    if(pairProof===true){
      const text=actual['summary.txt'];
      const groups=new Map();
      let picked=null;
      const qty=/(?<![\dA-Za-z_.,\/／+-])(-?[1-9]\d*|0)[ \t]*(笔|条|行|件|份|项|个|分)(?!成|钟|比|组|之|百分点|百|秒|月|小时|钟头|星期|周|天|季度|年|半|元|角|钱|[A-Za-z0-9_.\/／-])/g;
      if(typeof text==='string'){
        for(const m of text.matchAll(qty)){
          const n=Number(m[1]);
          if(!Number.isSafeInteger(n))continue;
          const unit=m[2];
          const before=text.slice(Math.max(0,m.index-8),m.index);
          const after=text.slice(m.index+m[0].length,m.index+m[0].length+8);
          if(/(?:约|近|大约|大概|超过|不足|至少|最多|不少于|不超过|逾|第|编号|[至到~～])[ \t]*$/.test(before))continue;
          if(/^[ \t]*(?:左右|上下|前后|以上|以下|以内|以外|余|多|来|几|至|到|~|～|月|小时|钟头|钟|秒|星期|周|天|季度|年|半|工作日|百分点|百|%|％|组|比|之|成)/.test(after))continue;
          if(unit==='分'&&/(?:元|角)[ \t]*$/.test(before))continue;
          if(unit==='分'&&/^[ \t]*[\/／]?[ \t]*元/.test(after))continue;
          const token={start:m.index,end:m.index+m[1].length,raw:m[1],num:n};
          let group=groups.get(unit);
          if(!group)groups.set(unit,group={first:token,pair:null});
          else if(!group.pair&&group.first.num!==n)group.pair=[group.first,token];
        }
      }
      for(const unit of ['笔','条','行','件','份','项','个','分']){
        const group=groups.get(unit);
        if(group&&group.pair){picked=group.pair;break;}
      }
      if(picked){
        const [a,b]=picked;
        const variant=text.slice(0,a.start)+b.raw+text.slice(a.end,b.start)+a.raw+text.slice(b.end);
        const control=await inspect({...actual,'summary.txt':variant});
        check(control.pass===false,'校验程序未识别数量归属');
        verified.pairControl=true;
      }else verified.pairControl='UNKNOWN';
    }
  }
  return verified;
}
function checkFigures(value,pairProof=false){
  const figureAmbig={};
  const figureBind=pairProof===true&&value&&value.metrics&&typeof value.metrics==='object'&&!Array.isArray(value.metrics)?new Map():null;
  if(figureBind)for(const [k,v] of Object.entries(value.metrics)){const n=k.toLowerCase();figureBind.set(n,figureBind.has(n)?figureAmbig:v);}
  const files=value&&value.files||{},metrics=value&&value.metrics;
  check(metrics&&typeof metrics==='object'&&!Array.isArray(metrics)&&Object.values(metrics).every(Number.isSafeInteger),'metrics 须为安全整数映射');
  const text=String(files['summary.txt']||'').replace(/^\uFEFF/,''),vals=Object.values(metrics);
  const amount=/(?<![\dA-Za-z_.,\/-])(-?\d+)\s*分\s*[（(]\s*(-?\d+(?:\.\d+)?)\s*元\s*[）)]/g;
  const yuan=s=>{
    const neg=s[0]==='-';if(neg)s=s.slice(1);
    let [a,b='']=s.split('.');
    if(b.length>2){if(!/^0*$/.test(b.slice(2)))return null;b=b.slice(0,2)}
    b=(b+'00').slice(0,2);
    const n=BigInt(a+b);return neg?-n:n;
  };
  const amounts=[...text.matchAll(amount)];
  for(const m of amounts){
    const n=Number(m[1]);
    check(yuan(m[2])===BigInt(m[1]),'分与元换算不一致');
    check(Number.isSafeInteger(n)&&vals.includes(n),'金额分值未由 metrics 支持');
  }
  const qty=/(?<![\dA-Za-z_.,\/-])(-?\d+)\s*(笔|条|行|件|份|项|个|分)(?!成|钟|比|组|之|百分点|[A-Za-z0-9_.-])/g;
  for(const m of text.matchAll(qty)){
    const n=Number(m[1]);
    check(Number.isSafeInteger(n)&&vals.includes(n),'精确数量未由 metrics 支持');
  }
  const category=/\b([A-Z][A-Z0-9_]+)[ \t]+(-?\d+)(?![\d.A-Za-z_])(?=[ \t]*(?:[、，。]|\r?\n|$|(?:笔|条|行|件|份|项|个|分)(?!成|钟|比|组|之|百分点|[A-Za-z0-9_.-])))/g;
  for(const m of text.matchAll(category)){
    const n=Number(m[2]);
    check(Number.isSafeInteger(n)&&vals.includes(n),'分类整数未由 metrics 支持');
    if(pairProof===true&&figureBind){
      const base=m[1].toLowerCase(),hits=[];
      if(figureBind.has(base))hits.push(figureBind.get(base));
      if(figureBind.has(base+'_count'))hits.push(figureBind.get(base+'_count'));
      if(hits.length===1&&hits[0]!==figureAmbig)check(n===hits[0],'分类对应不一致');
    }
  }
  const pts=value?.points;
  if(Array.isArray(pts)&&pts.length){
    const dim=(y,m)=>m===2?((y%4===0&&y%100!==0)||y%400===0?29:28):[31,0,31,30,31,30,31,31,30,31,30,31][m-1]||0;
    let y=0,mo=0,full=true;
    for(let i=0;i<pts.length;i++){
      const p=pts[i],dm=Array.isArray(p)&&/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(p[0]));
      if(!dm||!Number.isSafeInteger(p[1])){full=false;break}
      const yy=Number(dm[1]),mm=Number(dm[2]),dd=Number(dm[3]),last=dim(yy,mm);
      if(!last||dd<1||dd>last||(i===0?dd!==1:(yy!==y||mm!==mo||dd!==i+1))){full=false;break}
      if(i===0){y=yy;mo=mm}
    }
    if(full&&pts.length===dim(y,mo)){
      const first=text.split(/\r?\n/,1)[0].trim();
      const ym=/(?<!\d)(?:(\d{4})\s*年\s*(0?[1-9]|1[0-2])\s*月(?!\s*\d{1,2}\s*日)|(\d{4})-(0[1-9]|1[0-2])(?!-\d))/g;
      const ms=[...first.matchAll(ym)];
      if(ms.length===1){
        const m=ms[0],ty=Number(m[1]||m[3]),tm=Number(m[2]||m[4]);
        check(ty===y&&tm===mo,'首行年月须与完整逐日图月份一致');
      }
    }
  }
  const tables=[];
  for(const [name,raw] of Object.entries(files)){
    if(!name.endsWith('.csv')||typeof raw!=='string'||raw.includes('"'))continue;
    const lines=raw.replace(/^\uFEFF/,'').replace(/\r?\n$/,'').split(/\r?\n/);
    if(lines.length<2||lines.some(l=>l.split(',').length!==2))continue;
    const map=new Map();let ok=true;
    for(const line of lines.slice(1)){
      const [k,v]=line.split(',');
      if(!k||map.has(k)||!/^-?(?:0|[1-9]\d*)$/.test(v)){ok=false;break}
      const n=Number(v);
      if(!Number.isSafeInteger(n)){ok=false;break}
      map.set(k,n);
    }
    if(ok)tables.push(map);
  }
  const eq=/(?<![\p{L}\p{N}_.=-])([\p{L}_][\p{L}\p{N}_.-]*)\s*[=＝]\s*(-?\d+)(?![\d.]|,\d)/gu;
  for(const m of text.matchAll(eq)){
    const key=m[1],n=BigInt(m[2]);
    if(Object.hasOwn(metrics,key))check(BigInt(metrics[key])===n,'显式键值与 metrics 不一致');
    const hits=tables.filter(t=>t.has(key));
    if(hits.length===1)check(BigInt(hits[0].get(key))===n,'显式键值与两列表不一致');
  }
}
module.exports={canon,render,replay,execute,compare,audit,checkChart,checkFigures};
