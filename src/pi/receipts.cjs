'use strict';

// These are text-only routes. A model asking for a tool, even in a well
// formed final text event, is neither permission nor proof the tool ran.
// Recognise protocol frames, not arbitrary mentions of "bash" or "DSML".
// DeepSeek markers checked against vLLM v0.36.0 deepseek_dsml/mod.rs.
// No parser, shell, argument, program name or tool output is retained.
function toolFrame(output){
  if(typeof output!=='string'||!output.length)return;
  if(/<\s*\/?\s*[｜|]\s*DSML\s*[｜|]\s*(?:(?:function_|tool_)?calls?|invoke|parameter)\b/i.test(output))return 'dsml';
  if(/<(?:tool_calls?|function_calls?|tool_use)\b|<\|(?:tool_call|tool_calls_section_begin|python_tag)\|>/i.test(output))return 'tool_markup';
  if(/<invoke\s+name\s*=\s*["'][^"'<>\r\n]{1,120}["']\s*>\s*<parameter\s+name\s*=/i.test(output))return 'tool_markup';
  if(!/^\s*[\[{]/.test(output)||!/"(?:tool_calls?|function_call|tool_use|arguments|function)"\s*[:}]/.test(output))return;
  try{
    const body=JSON.parse(output);
    for(const item of Array.isArray(body)?body:[body]){
      if(item&&typeof item==='object'&&(
        Array.isArray(item.tool_calls)&&item.tool_calls.length||
        item.function_call?.name||item.tool_call?.name||item.type==='tool_use'&&item.name||
        item.type==='function'&&item.function?.name||
        typeof item.name==='string'&&item.arguments!==undefined&&Object.keys(item).every(k=>['name','arguments','id','type'].includes(k))
      ))return 'tool_json';
    }
  }catch{}
}
function guard(receipt,measurement=false){
  if(receipt.state!=='returned')return receipt;
  const frame=toolFrame(receipt.output);
  if(!frame&&!measurement)return receipt;
  // Preserve transport and accounting metadata, never the model's proposed
  // command, untrusted diff or purported observations. No automatic retry.
  const {remoteId,provider,source,tokens,semantics,completedAt}=receipt;
  return {state:'failed',reason:frame?'tool_request_unexecuted':'no_local_measurement',
    diagnostic:frame||'text_only',remoteId,provider,source,tokens,semantics,completedAt};
}
module.exports={toolFrame,guard};
