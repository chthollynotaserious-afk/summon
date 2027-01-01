'use strict';
const {check}=require('../store.cjs');
const {resolve}=require('./mentions.cjs');

// The model never selects a program or supplies arguments. Unknown adapters
// can describe their declared transport but cannot inherit another profile.
function request(input,pins){
  const line=input.trim().replace(/[。？！?!]+$/,'');
  if(line.length>180)return;
  const all=/^(?:请|帮我)?(?:先)?(?:检查|查看|看看|查一下|列出|显示)?(?:一下)?(?:所有|全部|各)(?:已)?(?:接入|接入了)?(?:的)?(?:agent|成员|模型|助手)(?:的|各自|可以|能|可|调用|使用|已启用){0,6}(?:配置|原生工具|工具|插件|沙箱环境|沙箱|权限|工具配置|工具清单|工具状态)$/i;
  if(all.test(line.replace(/\s/g,''))||/^(?:沙箱环境|沙箱状态|原生工具状态|成员工具状态|工具权限)$/.test(line))return {all:true};
  const m=/^((?:[@＠][\w.-]+[\s，、,和与]*){1,2})(.+)$/.exec(line);
  if(!m)return;
  const rest=m[2].replace(/\s/g,'');
  if(!/^(?:请|帮我)?(?:你们?(?:两个人|两个|俩|两)?|各自|分别|都){0,4}(?:检查|查看|看看|列出|说说|显示|查一下)?(?:一下)?(?:你们?(?:两个人|两个|俩|两)?|各自|自己|当前|本次|会话|的|可用|可以|可|能|有哪些|调用|使用|哪些|已安装|已启用){0,9}(?:工具|原生工具|工具状态|工具清单|沙箱环境|沙箱|插件|工具配置|权限)$/.test(rest))return;
  const names=Array.from(m[1].matchAll(/[@＠]([\w.-]+)/g),x=>{
    const ref=x[1].toLowerCase();
    return ref==='desk'?'triage':resolve({name:ref},pins);
  });
  check(names.every(n=>n&&pins.some(p=>p.name===n)),'请使用唯一的成员名或岗位名');
  return {names:[...new Set(names)]};
}
function describe(route,seat){
  const N=require('./workspace-native.cjs');
  const modes=['read','execute'].filter(mode=>!N.capability(route,mode));
  const scope=modes.length?' · 可申请 / Request '+modes.join('/')+'（未授权、未实测 / unverified）':'';
  return defaults(route,seat)+scope;
}
function defaults(route,seat){
  if(!route)return '未绑定或路线不可用';
  if(route.location!=='local')return '外部客户端 · 沙箱与工具未知，未启动';
  if(route.localLead)return seat==='lead'&&route.pluginLead?'普通任务受限，原生插件需单独确认':'AGY 计划模式 · 严格权限，禁止工作区外访问';
  if(route.pinnedReview||route.windowsText){
    const base=route.target==='codex'?'Codex 只读沙箱，关闭命令、插件和搜索':'Claude 受限模式，关闭内置工具和 MCP';
    return base+(seat==='lead'&&route.pluginLead?' · @Lead 原生插件：任务，需单独确认':'')+(route.pinnedReview?' · 可申请单次原生搜索':'');
  }
  if(route.pool==='go')return 'OpenCode · 默认拒绝工具'+(route.target==='ds'?'，召集时可单独开放搜索':'');
  return '工具与沙箱未知，未执行探测';
}
async function inspect(runtime,req,confirm,valid){
  const {config,c}=runtime;
  const pins=c.positions();
  const rows=(req.all?pins:req.names.map(n=>pins.find(p=>p.name===n))).map(p=>{
    const r=config.routes.find(x=>x.id===p.route);
    return {p,r,probe:!config.demo&&r?.online&&r.location==='local'&&r.authorized&&
      (r.localLead||r.pinnedReview||r.windowsText)&&!r.remote};
  });
  const header=rows.map(({p,r})=>[p.name,p.target,p.model,p.effort,p.state,describe(r,p.name)].filter(Boolean).join(' · '));
  const out=['本机派单配置 · 未测试实际权限',...header];
  if(req.all){
    for(const r of config.routes)if(r.online&&!pins.some(p=>p.route===r.id))
      out.push([r.target,r.model,r.effort,'未绑定，不启动客户端',describe(r)].filter(Boolean).join(' · '));
    if(out.length===1)out.push('当前项目没有接入成员。');
  }
  const clients=rows.filter(x=>x.probe);
  if(clients.length){
    const details=clients.map(({p,r})=>p.name+' · '+r.target+' · '+(r.localLead?'MCP 与插件':r.target==='claude'?'已安装插件（跳过会连接服务器的 MCP 检查）':'MCP 配置（跳过远端插件市场）'));
    if(await confirm('仅本次读取原生客户端清单？不发送给模型，不执行清单中的工具。拒绝仍可查看派单配置。\n'+details.join('\n'),out.join('\n'))){
      valid();
      const api=require('../summon.cjs');
      for(const {p,r} of clients){
        valid();
        check(c.positions().some(v=>v.name===p.name&&v.route===p.route),'成员已变更，请重新查询');
        if(runtime.clients?.bound(p.name)){
          try{runtime.clients.verify(p.name)}catch{out.push(p.name+' · 客户端绑定已变化，未读取。');continue}
        }
        const listing=r.localLead?await api.agyInventory(p.name==='lead'&&r.pluginLead):
          await api.clientInventory(config.project,r);
        valid();out.push(p.name+' · '+listing);
      }
    }else out.push('未授权读取客户端清单。');
  }
  if(rows.some(x=>x.r?.pinnedReview))out.push('单次搜索用法　@成员 原生搜索：关键词。每次单独确认。');
  out.push('/native read 岗位 | 相对路径 | 调查目标\n/native execute 岗位 | 相对路径 | 修改目标\n/group read 相对路径 | 分工和独立复核');
  out.push('已配置不代表本单已授权。未核实连接、文件访问或操作系统隔离。');
  return out.join('\n\n');
}
const reasons={
  worker_missing:'本机执行进程已退出，远端结果未知',
  client_timeout:'客户端超时',client_permission:'权限不足',client_auth:'客户端提示需要登录或授权',
  client_network:'网络连接异常',client_quota:'额度或速率受限',client_plugin:'工具不可用',
  client_missing:'找不到客户端',client_exit:'客户端异常退出',client_limit:'回执超出大小限制',
  client_mismatch:'模型或档位与请求不符',client_invalid:'回执无效或包含未授权的工具事件',
  client_login:'未能确认 ChatGPT 登录状态',client_empty:'没有收到正文',
  inspect_original_windows_turn:'没有可核实的客户端回执'
};
function failure(a){
  if(a.state==='returned')return 'client_mismatch';
  if(Object.hasOwn(reasons,a.error))return a.error;
  if(a.error==='chatgpt_login_unconfirmed')return 'client_login';
  if(a.error==='empty_body')return 'client_empty';
  return ['no_valid_provider_reply','invalid_receipt'].includes(a.error)?'client_invalid':'inspect_original_windows_turn';
}
module.exports={reasons,failure,request,inspect,describe};

