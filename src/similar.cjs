'use strict';
// A local hint, never an identity key or authorization. Hash entire forms,
// not individual words. Even a whole-form digest is not a confidentiality boundary.
const {createHash}=require('node:crypto');
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const groups=[
  '检查 核查 审查 核对 检验 排查 review inspect check',
  '比较 对比 比对 compare', '概括 总结 归纳 summarize',
  '修复 修正 fix', '视频 影片 video', '图片 图像 image',
  '角色 人物', '风险 问题 隐患', '登录 登陆 login', '并发 concurrency',
  '音频 audio', '测试 test', '错误 差错 error'
];
const aliases=new Map();
for(const row of groups){
  const words=row.split(' ');
  for(const word of words)aliases.set(word,words[0]);
}
const terms=new RegExp([...aliases.keys()].filter(w=>!/^\w/.test(w)).join('|')+
  '|[a-zA-Z0-9_./+#:@-]+|\\S','gu');

function describe(text){
  // Do not match a truncated instruction that might omit a changed constraint.
  if(typeof text!=='string'||text.length>8192)return null;
  const plain=text.normalize('NFKC').trim();
  const body=plain.replace(/^(?:请问|请(?!求)|帮我|帮忙|麻烦你|please\s+|can you\s+|could you\s+|\s)+/i,'')
    .replace(/[。?？]+$/u,'').replace(/吗$/u,'')
    .replace(/(?:是否存在|是否有|有没有|是否|有无)/gu,'')
    .replace(/(?:这段|这张|这份|这个|该)(?=视频|影片|图片|图像|音频|文件|报告|代码|模块)/gu,'')
    .replace(/(视频|影片|图片|图像|音频|文件|报告|代码|模块)(?:里面|中|里)的?/gu,'$1')
    .replace(/的/gu,'');
  const words=(body.match(terms)||[]).map(w=>aliases.get(w.toLowerCase())||w);
  if(words.length<2||!/[\p{L}]/u.test(body))return null;
  // Keep object order, multiplicity, literal identifiers and polarities. Only
  // allow relocating one inspection verb in a simple affirmative request.
  const action=words.filter(w=>w==='检查'||w==='概括');
  const movable=action.length===1&&!/不|无|没|禁|勿|别|只|未|先|再|后|除|仅|非|拒|[\p{P}\p{S}]|\b(?:not|no|never|only|before|after|without)\b/iu.test(body);
  return {v:1,raw:digest(plain),ordered:digest(words),
    scope:movable?digest([action,words.filter(w=>w!==action[0])]):null};
}

function valid(d){
  return d?.v===1&&[d.raw,d.ordered,...(d.scope===null?[]:[d.scope])].every(s=>
    typeof s==='string'&&/^[0-9a-f]{64}$/.test(s));
}
function compare(a,b){
  // Discrete evidence grades, not probabilities. Shared boilerplate alone
  // never outweighs a single differing object or requested parameter.
  if(!valid(a)||!valid(b))return {score:0,suggest:false,reason:'invalid'};
  if(a.raw===b.raw)return {score:1,suggest:true,reason:'exact'};
  if(a.ordered===b.ordered)return {score:0.95,suggest:true,reason:'normalized'};
  if(a.scope&&a.scope===b.scope)return {score:0.85,suggest:true,reason:'reordered'};
  return {score:0,suggest:false,reason:'different'};
}
module.exports={describe,compare};
