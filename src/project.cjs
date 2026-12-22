'use strict';
// Optional CLI envelope. No directory discovery, external writes, or policy overrides.
const {check,hash}=require('./store.cjs');
const {compile}=require('./project-rules.cjs');
const wish=require('./wish.cjs');
const neutral='请只根据所提供的素材独立描述观察结果，注明无法确认之处。';
const active=q=>['required_rules','project','project_pin'].some(k=>Object.hasOwn(q,k));
function required(ids=[]){
  check(Array.isArray(ids)&&ids.length<=32&&ids.every(s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(s))
    &&new Set(ids).size===ids.length,'invalid_project_rules');
  return [...ids].sort();
}
function task(q){
  if(q.project?.mode!=='blind')return q;
  check(q.prompt===undefined||q.prompt==='','blind_leak');
  return {...q,prompt:neutral};
}
function build(q,files,revision,pinned=[],preview=false){
  const mandatory=required([...new Set([...pinned,...required(q.required_rules)])]);
  if(!q.project&&mandatory.length){
    if(preview)return {state:'blocked',error:'missing_required_rules',missing:mandatory};
    throw Error('missing_required_rules');
  }
  check(q.authorized===true&&q.mode==='creative'&&['claude','agy'].includes(q.target)
    &&[q.model,q.effort].every(v=>typeof v==='string'&&/^[A-Za-z0-9][\w.-]{0,127}$/.test(v)),'invalid_project_scope');
  check(q.project&&typeof q.project==='object'&&!Array.isArray(q.project),'invalid_project_rules');
  const blind=q.project.mode==='blind';
  check((q.blind===undefined||q.blind===blind)
    &&['feedback','ops','context'].every(k=>q[k]===undefined||Array.isArray(q[k])&&!q[k].length)
    &&['remote','children','parent','resume','step','checkpoint','simulation','generation','share','history','reviewed'].every(k=>q[k]===undefined)
    &&!q.retain&&!q.cache_result,blind?'blind_leak':'invalid_project_scope');
  const declared=required(q.project.required);
  check(Object.hasOwn(q.project,'required'),'invalid_project_rules');
  const must=required([...new Set([...mandatory,...declared])]);
  const spec={...q.project,required:must};
  let compiled;
  try{compiled=compile(spec)}catch(e){
    if(preview&&e.message==='missing_required_rules'){
      return {state:'blocked',error:e.message,missing:must.filter(id=>!spec.selected.some(r=>r.id===id))};
    }
    throw e;
  }
  check(spec.assets.length===files.length&&files.every(f=>
    ['image','frame'].includes(f.kind)&&['image/png','image/jpeg'].includes(f.mime)
    &&spec.assets.some(a=>a.name===f.name&&a.sha256===f.sha256)),'project_asset_mismatch');
  check(typeof q.prompt==='string'&&q.prompt.trim()&&(!blind||q.prompt===neutral),'invalid_project_prompt');
  const prompt=compiled.text+'\n\n'+q.prompt;
  check(prompt.length<=120000,'invalid_project_prompt');
  const final=wish.prompt({mode:'creative',prompt});
  const assets=files.map(f=>({...spec.assets.find(a=>a.name===f.name),kind:f.kind}));
  const pin=hash(JSON.stringify(['project-v1',q.target,q.model,q.effort,revision,compiled.digest,final,assets.map(a=>a.name)]));
  const info={digest:compiled.digest,mode:spec.mode,pin,reading:'unverified',compliance:'unverified'};
  if(preview)return {state:'preview',...info,prompt:final,assets,revision,required:must};
  check(q.project_pin===pin,'project_preview_required');
  return {...q,prompt,blind,projectInfo:info};
}
module.exports={active,required,task,build};
