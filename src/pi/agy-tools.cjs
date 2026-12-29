'use strict';
// Only fixed codes cross the worker boundary. Never display stderr, tool arguments or results.
const stages={
  starting:'等待 AGY 响应', ready:'AGY 已响应', auth:'等待原生授权，请查看 AGY',
  tool:'AGY 请求调用工具', drive:'AGY 请求调用 Google Drive 工具',
  reply:'收到工具回件，等待 AGY 汇总', failure:'工具报告失败，等待 AGY 汇总',
  reading:'正在读取 AGY 最终回执'
};
const errors={
  agy_timeout:'等待 AGY 超时', agy_auth:'AGY 提示需要登录或授权',
  agy_permission:'AGY 报告权限不足', agy_plugin:'工具或插件不可用',
  agy_network:'AGY 连接异常', agy_quota:'AGY 报告额度或速率限制',
  agy_receipt:'AGY 回执格式异常', agy_empty:'AGY 没有交回有效正文',
  agy_mismatch:'AGY 回报的模型或档位与请求不符', agy_missing:'找不到 AGY 程序',
  agy_exit:'AGY 异常退出', agy_limit:'AGY 回执超过大小限制',
  agy_failed:'AGY 报告执行失败', inspect_original_lead:'未取得可确认的 AGY 回执'
};
function diagnose(error,stderr='',end){
  if(error?.code==='ENOENT')return 'agy_missing';
  if(error?.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER')return 'agy_limit';
  if(error?.killed||error?.code==='ETIMEDOUT')return 'agy_timeout';
  const s=[end?.status,end?.error?.code,end?.error?.message,end?.error,stderr]
    .filter(x=>typeof x==='string').map(x=>x.slice(0,4096)).join(' ').toLowerCase().replace(/[_-]/g,' ');
  if(/timeout|timed out|deadline exceeded/.test(s))return 'agy_timeout';
  if(/unauthenticated|authentication required|login required|not logged in|sign in required|authorization required|invalid grant|\b401\b/.test(s))return 'agy_auth';
  if(/permission denied|forbidden|access denied|insufficient scope|\b403\b/.test(s))return 'agy_permission';
  if(/(?:plugin|mcp server|tool).{0,60}(?:unavailable|disabled|not found|not available|failed to start)|unknown tool/.test(s))return 'agy_plugin';
  if(/resource exhausted|rate limit|quota exceeded|\b429\b/.test(s))return 'agy_quota';
  if(/econnrefused|enotfound|connection refused|network unreachable|no such host|proxyconnect|connection reset/.test(s))return 'agy_network';
  return error?'agy_exit':end?'agy_failed':'agy_receipt';
}
const drive=name=>typeof name==='string'&&/(?:^|[._:/-])(?:gdrive|google[._-]?drive)(?:[._:/-]|$)/i.test(name);
function stage(e){
  if(e?.event==='init')return 'ready';
  if(e?.event==='result')return 'reading';
  if(['permission_request','auth_required'].includes(e?.event))return 'auth';
  const step=e?.step_update||e?.step||e?.tool_call||e?.tool_result;
  if(!step)return;
  const name=step.tool_name||step.name;
  const status=String(step.status||'').toUpperCase();
  if(['WAITING_FOR_PERMISSION','AWAITING_APPROVAL','AUTH_REQUIRED'].includes(status))return 'auth';
  if(!step.tool_name&&!['tool_call','tool_result'].includes(e.event))return;
  if(step.is_error||step.error||/^(FAILED|ERROR|DENIED)$/.test(status))return 'failure';
  if(e.event==='tool_result'||/^(DONE|COMPLETED|SUCCESS)$/.test(status))return 'reply';
  return drive(name)?'drive':'tool';
}
function observe(child,notify){
  let last,count=0,buf='',skip=false;
  function push(code){
    if(!code||code===last||count>=32)return;
    count++;last=code;
    try{notify(code)}catch{} // Observation must never cause a retry.
  }
  child.once?.('spawn',()=>push('starting'));
  child.stdout?.on('data',chunk=>{
    for(const part of String(chunk).split(/(?<=\n)/)){
      if(!skip&&buf.length+part.length<=65536)buf+=part;
      else skip=true;
      if(!part.endsWith('\n'))continue;
      if(!skip)try{push(stage(JSON.parse(buf)))}catch{}
      skip=false;buf='';
    }
  });
}
function describe(j){
  const history=(j.agyStages||[]).filter(x=>Object.hasOwn(stages,x.code))
    .map(x=>new Date(x.at).toISOString().slice(11,19)+' UTC · '+stages[x.code]);
  if(Object.hasOwn(errors,j.reason))history.push(errors[j.reason]);
  return history.join('\n');
}
// Parse only name and activation fields. The trailing MCP column may contain secrets.
function list(raw,plugin){
  if(typeof raw!=='string')return null;
  if(plugin){
    const data=JSON.parse(raw);
    if(!Array.isArray(data))return null;
    return data.map(x=>[x.name??x.id??x.plugin_id,x.enabled===true?'enabled':x.enabled===false?'disabled':'unknown']);
  }
  const lines=raw.trim().split(/\r?\n/);
  if(lines[0]==='No MCP servers configured.')return [];
  if(!/^NAME\s+TYPE\s+STATUS\s+COMMAND\/URL\s*$/.test(lines.shift()))return null;
  return lines.map(line=>{
    const m=/^(\S+)\s+(?:stdio|http|https|sse)\s+(enabled|disabled)\b/.exec(line);
    return [m?.[1],m?.[2]];
  });
}
function report(mcp,plugins,enabled){
  let seen=false;
  function names(raw,plugin){
    try{
      const entries=list(raw,plugin);
      if(!entries)return '未知';
      return entries.slice(0,40).map(([name,status])=>{
        if(typeof name!=='string'||!/^[\w.-]{1,56}(?:@[\w.-]{1,48})?$/.test(name)||
          /(?:token|secret|password|^sk-|^ghp_|^[\w-]{32,}$)/i.test(name))return '名称已隐藏';
        if(drive(name.split('@')[0]))seen=true;
        return name+'（'+(status==='enabled'?'已启用':status==='disabled'?'已停用':'状态未知')+'）';
      }).join('、')+(entries.length>40?'…':'')||'无';
    }catch{return '未知'}
  }
  return [enabled?'当前 Lead 支持原生插件，实际权限以本单为准。':'当前 Lead 未启用 AGY 原生插件路线。',
    'MCP · '+names(mcp,false),'插件 · '+names(plugins,true),
    'Google Drive · '+(seen?'发现相关名称':'未识别到相关名称')+'，连接和文件权限未知。仅查询本机清单，未试读文件。'].join('\n');
}
module.exports={stages,errors,diagnose,observe,describe,report};

