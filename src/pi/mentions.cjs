'use strict';
const {check}=require('../store.cjs');

// Only user input enters this parser. Never scan a receipt for instructions.
function mentions(line,pins){
  const visible=line.replace(/```[\s\S]*?(?:```|(?![\s\S]))|`[^`\n]*(?:`|$)|“[^”]*”|「[^」]*」|"[^"]*"|'[^']*'|^\s*>.*$/gm,' ');
  if(/(?:转述|引用|原话|他说|她说|提到|解释|举例|例如|示例|据说|quoted?|said)\s*[:：]?[^\n]*[@＠]/i.test(visible))return [];
  const names=new Set();
  for(const m of visible.matchAll(/(?<![a-z0-9._%+\-])[@＠]([a-z0-9_-]+(?:\.[a-z0-9_-]+)*)?/gi)){
    const name=m[1]?.toLowerCase();
    check(name,'unknown mention');
    const byRole=pins.filter(p=>p.name===name);
    const matches=byRole.length?byRole:pins.filter(p=>p.target===name||p.route.toLowerCase()===name);
    check(matches.length===1&&matches[0].name!=='triage','unknown or ambiguous mention');
    names.add(matches[0].name);
  }
  check(names.size<=2,'at most two recipients');
  if(names.size>1)check(/各自|分别|并行|independently/i.test(visible)&&!/(先|再由|然后|之后|随后|完成后|then|after)/i.test(visible),
    '请分步派发，或明确要求各自检查');
  return [...names];
}
module.exports={mentions};
