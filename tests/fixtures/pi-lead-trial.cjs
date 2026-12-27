'use strict';
// Offline evidence intake for the owner. No client startup, session access,
// live mode, stored user input or automatic approval. Only synthetic goals.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createHash}=require('node:crypto');
const {parseStrictJson}=require('../../src/strict-json.cjs');
const wish=require('../../src/wish.cjs');
const matrix=require('./pi-lead-matrix.json'),{trialPrompt,sample}=require('./pi-lead-samples.cjs');
const root=path.resolve(__dirname,'../..'),model='opencode-go/deepseek-v4.1-flash';
const sha=data=>createHash('sha256').update(data).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const check=(ok,why)=>{if(!ok)throw Error(why)};
const body=name=>fs.readFileSync(path.join(root,name),'utf8').replace(/\r\n/g,'\n');
function fingerprint(){
  const files=fs.readdirSync(path.join(root,'src'),{recursive:true}).filter(s=>/\.(?:mjs|cjs)$/.test(s))
    .map(s=>'src/'+s.replaceAll('\\','/')).concat(['pi-host/package-lock.json','scripts/pi-start.cjs',
      'scripts/pi-verify.cjs','scripts/pi-lead.cjs','plugins/summon/skills/delegate/SKILL.md',
      'tests/fixtures/pi-lead-matrix.json','tests/fixtures/pi-lead-trial.cjs','tests/fixtures/pi-lead-samples.cjs',
      'tests/fixtures/pi-lead-accept.cjs']).sort();
  return sha(JSON.stringify(files.map(name=>[name,sha(body(name))])));
}
async function entries(){
  // CLI-only. Resolve the actual input handler, but supply only a collector,
  // never a worker. No client can run from this path.
  process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-trial-'));
  const {command,ask}=require('../../src/pi/commands.cjs');
  const {controller}=require('../../src/pi/control.cjs');
  const config={project:'sanitized',timezone:'UTC',routes:[{id:'probe',target:'ds',model,effort:'default',
    billing:'subscription',authorized:true,online:true,tools:['text'],pool:'go',location:'local'}]};
  const c=controller(config),r={config,c,submit:async q=>{
    const j=c.reserve({...q,viaPi:true});
    check(c.claim(j.id),'failed offline reservation');
    c.receive(j.id,{state:'blocked',reason:'not_sent'});
    return {mode:j.lead?.mode||'direct',material:j.material,request:j.lead?.goal??j.goal,target:j.target};
  }};
  const source=fingerprint(),rows=[];
  for(const x of matrix.cases){
    const local=x.scenario==='usage',direct=x.mode==='direct';
    const prompt=trialPrompt(x);
    const input=direct?prompt:'/'+x.mode+' @ds '+prompt;
    const output=direct?await ask(r,prompt):await command(r,'lead '+x.mode+' @ds '+prompt);
    const observed=local?{material:sha(input),request:sha(input),mode:'direct'}:JSON.parse(output);
    check(observed.mode===x.mode&&(local?output.startsWith('用量 default'):observed.target==='ds'),'entry mismatch');
    const pin={id:x.id,source,matrix:sha(JSON.stringify(matrix)),goal:sha(x.input),request:observed.request,material:observed.material};
    rows.push({pin,input,local});
  }
  return rows;
}
const template=x=>({...x.pin,kind:null,actualModel:null,calls:null,tokens:null,elapsedMs:null,trace:null,
  output:null,outputSha256:null,product:null,runLog:null});
const sameKeys=(a,b)=>a&&typeof a==='object'&&!Array.isArray(a)&&
  JSON.stringify(Object.keys(a).sort())===JSON.stringify(Object.keys(b).sort());
function score(x,r){
  if(x.scenario==='usage')return /^用量 default\b/.test(r.output)&&r.product===null&&r.runLog===null;
  if(x.mode==='direct')return r.output.trim()===sample(x.scenario).output&&r.product===null&&r.runLog===null;
  const result=wish.finding({lead:{mode:x.mode},output:r.output});
  if(!result)return false;
  const p=result.data;
  if(p.decision!==x.decision||p.choice!==x.choice)return false;
  if(x.choice==='stop')return !p.artifact&&!result.deliver&&r.product===null&&r.runLog===null;
  return result.deliver&&sha(p.artifact)===r.product&&digest(r.runLog);
}
function inspect(rows,raw){
  const supplied=new Set(),traces=new Set(),matched=[],needsReview=[],missing=[];
  for(const line of raw.replace(/^\uFEFF/,'').split(/\r?\n/).filter(Boolean)){
    const r=parseStrictJson(line),entry=rows.find(e=>e.pin.id===r?.id);
    check(entry&&!supplied.has(r.id)&&sameKeys(r,template(entry)),'unknown, repeated or malformed observation');
    supplied.add(r.id);
    check(Object.entries(entry.pin).every(([k,v])=>r[k]===v),'candidate, input or material changed');
    if(r.kind===null){
      const blank=template(entry);
      check(Object.keys(blank).every(k=>r[k]===blank[k]),'incomplete observation');
      missing.push(r.id);continue;
    }
    check(r.kind===(entry.local?'local':'provider')&&r.actualModel===(entry.local?null:model)&&
      r.calls===(entry.local?0:1)&&(entry.local?r.tokens===0:r.tokens==='UNKNOWN'||int(r.tokens))&&
      int(r.elapsedMs)&&digest(r.trace)&&!traces.has(r.trace),'missing or reused original trace, provider or budget mismatch');
    traces.add(r.trace);
    check(typeof r.output==='string'&&r.output.isWellFormed()&&r.output.trim()&&Buffer.byteLength(r.output)<=131072&&
      sha(r.output)===r.outputSha256,'receipt digest mismatch');
    check(!/PRIVATE KEY|Bearer\s|[A-Z]:[\\/]|\/(?:Users|home|root)\/|sk-[a-z0-9_-]{12}|(?:api[_-]?key|password|cookie)["']?\s*[:=]/i.test(r.output),
      'sanitize the receipt first');
    check([r.product,r.runLog].every(v=>v===null||digest(v)),'invalid product or test reference');
    const item=matrix.cases.find(x=>x.id===r.id);
    if(item.mode!=='direct'){
      let answer;
      try{answer=parseStrictJson(wish.receipt(r.output).output)}catch{} // score malformed replies as needsReview
      if(answer&&[true,false].some(fix=>require('node:util').isDeepStrictEqual(answer,sample(item.scenario,fix).fields)))
        throw Error('controlled replay is not live evidence');
    }
    (score(item,r)?matched:needsReview).push(r.id);
  }
  missing.push(...rows.map(x=>x.pin.id).filter(id=>!supplied.has(id)));
  return {release:'BLOCKED',source:rows[0].pin.source,missing,matched,needsReview,
    reason:'structural comparison only, independently verify original traces, evidence, decisions and product tests',
    externalCalls:0};
}
async function main([action,name,...rest]){
  check(name&&!rest.length&&['export','import'].includes(action),'expected export new-directory or import observations.jsonl');
  const rows=await entries(),file=path.resolve(name);
  if(action==='export'){
    fs.mkdirSync(file,{mode:0o700});
    const write=(name,values)=>fs.writeFileSync(path.join(file,name),values.map(x=>JSON.stringify(x)).join('\n')+'\n',
      {flag:'wx',mode:0o600});
    write('cases.jsonl',rows);
    write('observations.jsonl',rows.map(template));
    const suite=sha(fs.readFileSync(path.join(__dirname,'pi-lead-accept.cjs')));
    // Operator-only lookup, never part of the input or visible to the worker.
    write('checks.jsonl',matrix.cases.map(x=>({id:x.id,profile:x.scenario,suite})));
    console.log(JSON.stringify({source:rows[0].pin.source,items:rows.length,externalCalls:0,release:'BLOCKED'}));
  }else{
    const s=fs.lstatSync(file);check(s.isFile()&&s.size<=4*1024*1024,'use a bounded regular evidence file');
    const result=inspect(rows,fs.readFileSync(file,'utf8'));
    console.log(JSON.stringify(result));
    if(result.missing.length||result.needsReview.length)process.exitCode=2;
  }
}
module.exports={main,entries,inspect,template};
