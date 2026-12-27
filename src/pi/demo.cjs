'use strict';
const {hash}=require('../store.cjs');

// Two small, reproducible exercises for the offline tour. No expression
// evaluator, authorisation, routing or history access. All other inputs echo.
const lessons=[
  ['lead','@Lead 请合计活动预算：','zh'],
  ['lead','@Lead Total the event budget: ','en'],
  ['review','@Review 请复核活动预算：','zh'],
  ['review','@Review Check the event budget: ','en']
];
function demoReply(job,prompt){
  if(!job.demo||job.background||job.discussion||job.materials?.length)return prompt;
  // For Lead the controller prepends a policy. Require the entire original
  // request to be this one line, never the last line of quoted material.
  const line=job.position==='lead'?prompt.slice(prompt.lastIndexOf('\n')+1):prompt;
  if(job.position==='lead'&&job.lead?.goal!==hash(line))return prompt;
  const lesson=lessons.find(([role,prefix])=>job.position===role&&line.startsWith(prefix));
  if(!lesson)return prompt;
  const [role,prefix,lang]=lesson;
  const match=/^([0-9]{1,7}(?: *\+ *[0-9]{1,7}){1,11})(?: *= *([0-9]{1,9}))?$/.exec(line.slice(prefix.length));
  if(!match||(role==='review')!==(match[2]!==undefined))return prompt;
  const terms=match[1].split('+').map(Number);
  const total=terms.reduce((sum,x)=>sum+x,0);
  const zh=lang==='zh';
  if(role==='lead')return (zh?'离线算例 · ':'Offline sum · ')+terms.join(' + ')+' = '+total;
  const same=Number(match[2])===total;
  if(zh)return '离线复核 · '+(same?'合计一致':'合计不符')+'，'+terms.length+' 项共 '+total;
  return 'Offline check · '+(same?'Match':'Mismatch')+' · '+terms.length+' items total '+total;
}
module.exports={demoReply};
