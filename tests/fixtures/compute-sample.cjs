'use strict';
// Deterministic provider fixtures. Nothing here may enter a production prompt.
const pins=()=>['triage','lead','work','review'].map(name=>({name,model:'model-'+name,effort:'test',target:name,
  session:'s-'+name,route:name,stamp:'route-'+name,pool:name,grant:true,free:true,tools:['text']}));
const quota=async()=>Object.fromEntries(['codex',...pins().map(p=>p.name)].map(k=>[k,{week:.8,available:true}]));
function plan({design=false,work='work',review='review',parallel=true,method='recompute'}={}){
  const task=(role,seat)=>({role,seat,ask:'按材料完成 '+role,why:'具备 '+role+' 能力',cross:'本次有独立执行能力'});
  const parts=[...design?[task('lead','lead')]:[],task('work',work),...review?[{...task('review',review),parallel,method}]:[]];
  return JSON.stringify({action:'run',need:'处理表格',cost:'按需计次',skip:{lead:'规则清楚',work:'当前不用',review:'无需复核'},
    outputs:['test.csv','daily.svg','summary.txt'],parts});
}
const approve='{"action":"release","reason":"复跑符合"}';
const program=(x=7)=>'function compute(f){return {tables:{"test.csv":[["value"],['+x+']]},points:[["2020-12-15",'+x+']],metrics:{net:'+x+',exceptions:0},summary:"合成 '+x+' 异常0"}}';
const verify=()=>program()+'\nfunction audit(files,output){return {pass:Object.values(files).length>0&&!!output["daily.svg"]&&!!output["test.csv"]?.includes("7") && !!output["summary.txt"],reason:"核对 7"}}';
function answer(j){
  return j.role==='plan'?plan():j.role==='accept'?approve:j.role==='review'?verify():j.role==='lead'?'方案与验收条件':program();
}
module.exports={pins,quota,approve,program,plan,answer,verify};
