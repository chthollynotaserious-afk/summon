'use strict';
// "--effort <level>  ... (low, medium, high, xhigh, max)" or "(none|low|...)".
function helpLadder(help){
  const at=help.search(/--effort(?![\w-])/);
  if(at<0)return [];
  const found=/\(([a-z]+(?:\s*[,|]\s*[a-z]+){1,11})\)/i.exec(help.slice(at,at+300));
  return found?found[1].split(/\s*[,|]\s*/):[];
}

// Capability tiers never select reasoning effort. Each call uses the exact seat pin.
async function resolve(route){
  if(!route)return {ok:false,code:'unbound',problem:{zh:'尚未绑定',en:'Unbound'},fix:{zh:'请选择成员',en:'Choose a member'}};
  return {ok:true,routeId:route.id,model:route.model,effort:route.effort,
    levels:[],source:route.effort==='default'?{zh:'由 CLI 决定',en:'CLI default'}:{zh:'成员设置',en:'Member setting'}};
}
function label(effort,en=false){
  return effort==='default'?(en?'CLI default':'由 CLI 决定'):effort;
}
module.exports={resolve,helpLadder,label,forget(){}};
