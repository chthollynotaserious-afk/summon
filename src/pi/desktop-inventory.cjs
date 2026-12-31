'use strict';
// Local trust is editable only from the attached native settings UI. Do not
// register the operations below with the chat, HTTP, Pi or MCP dispatchers.
const fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {parseStrictJson}=require('../strict-json.cjs');
const {hash,check}=require('../store.cjs');
const {external,proposed,approved,absolute,sessionProtocols,preset,programKind}=require('./clients.cjs');
const {regular}=require('./read-text.cjs');
const {locate,within}=require('./desktop-project.cjs');
const changed='配置、程序或授权已改变，请还原原文件或重新核验清单。';
const max=65536;
const encode=value=>JSON.stringify(value,null,2)+'\n';
const uid=()=>randomUUID().replaceAll('-','').slice(0,14);
const win=process.platform==='win32';
function workspace(config){
  const file=process.env.SUMMON_PI_CLIENTS;
  check(!config.demo&&!config.libraryOnly&&config.clientsEnabled&&file,'请先打开可管理的本机项目。');
  if(config.projectRoot)check(!within(config.projectRoot,file),'配置须放在项目外的私人目录。');
  if(config.managed)check(locate(config.projectRoot).file===file&&file===config.managed.file,changed);
  external(path.dirname(file),'directory');
  return file;
}
function pair(file){
  const read=(name,kind)=>{external(name,kind);return regular(name,max).raw};
  return [read(file,'manifest'),read(file+'.trusted','approval')];
}
function current(config){
  const file=workspace(config);
  const raw=pair(file);
  const [input,grant]=raw.map(s=>parseStrictJson(s));
  const inspect=proposed(file,input);
  const catalog=approved(config.project,inspect,grant,process.env);
  check(catalog.revision===config.clientRevision&&!config.clientError,changed);
  return {input,file,raw,inspect,catalog};
}
function outside(config,file){
  check(absolute(file)&&(!config.projectRoot||!within(config.projectRoot,file))&&
    !/(?:^|[\\/])(?:\.ssh|\.aws|\.gnupg|\.env(?:\..*)?|credentials?|auth\.json|id_rsa|[^\\/]*\.(?:pem|key|pfx))([\\/]|$)/i.test(file),
    '请选择项目外的绝对路径，勿使用链接或凭据文件。');
}
function programs(config,dir){
  workspace(config);
  outside(config,dir);
  const stat=fs.lstatSync(dir);
  check(stat.isDirectory()&&!stat.isSymbolicLink()&&fs.realpathSync.native(dir)===dir,'请填写真实目录的绝对路径。');
  const files=fs.opendirSync(dir),list=[];
  // Inspect only names, file types and execute permission in one chosen
  // folder. Never run a discovery command, read PATH or descend into folders.
  try{
    for(let i=0;i<256&&list.length<32;i++){
      const e=files.readSync();
      if(!e)break;
      if(!e.isFile()||e.name.startsWith('.')||win&&!/\.exe$/i.test(e.name)||
        !/^[\p{L}\p{N} ._+()-]{1,96}$/u.test(e.name))continue;
      try{
        const file=path.join(dir,e.name);
        outside(config,file);
        external(file,'executable');
        fs.accessSync(file,fs.constants.X_OK);
        list.push(file);
      }catch{}
    }
  }finally{files.closeSync()}
  return list.sort();
}
function entry(config,f){
  check(f&&typeof f==='object'&&!Array.isArray(f)&&Object.values(f).every(x=>
    typeof x==='string'&&x.length<=1024&&x.isWellFormed()&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(x)),'请检查输入，去掉隐藏字符。');
  const {label,profile,executable,script,home,protocol,model,effort,sessionRoot}=f;
  check(label&&profile&&executable&&model&&effort,'请填写名称、程序、profile、模型和档位。');
  for(const file of [executable,script,home,sessionRoot])if(file)outside(config,file);
  // An interpreter and bridge script are separate absolute paths. Arguments
  // are literal tokens, never a shell command or a quoting language.
  const supplied=f.args?.trim()?f.args.trim().split(/ +/):[];
  const fixed=protocol==='text'&&preset(programKind(executable,script),model,effort);
  check(!fixed||!supplied.length||JSON.stringify(supplied)===JSON.stringify(fixed),'只需填写型号，固定参数请留空。');
  const args=fixed||supplied;
  const tier=Number(f.tier),timeoutMs=Number(f.timeout)*1000;
  check(/^[1-8]$/.test(f.tier)&&/^\d{1,3}$/.test(f.timeout)&&timeoutMs>=1000&&timeoutMs<=600000,
    '授权层级用 1–8，超时用 1–600 整秒。');
  const roles=(f.roles||'').split(' ').filter(Boolean);
  check(roles.length&&new Set(roles).size===roles.length,'请至少选择一个允许使用的岗位。');
  const native=sessionProtocols.includes(protocol);
  check(!native||sessionRoot&&home&&!args.length,'原生会话需要两个专用目录，不支持额外参数。');
  check(native||!sessionRoot,'普通 CLI 不使用会话目录。');
  check(profile==='default'||home,'独立 profile 需要私有主目录。');
  const paid=f.billing==='metered';
  check(!f.billing||paid||f.billing==='subscription','请选择计费方式。');
  const meter=paid?{account:f.account,currency:f.currency,floor:f.floor,rate:f.rate,source:f.source}:undefined;
  if(paid)require('./metered.cjs').policy(meter);
  return {id:'local-'+uid(),label,profile,executable,...(home?{home}:{}),...(script?{script}:{}),
    ...(sessionRoot?{sessionRoot}:{}),protocol,roles,timeoutMs,enabled:true,readOnly:true,subscription:paid?'metered':'no-overage',...(paid?{meter}:{}),
    variants:[{id:'v1',model,effort,tier,args}]};
}
function details(c,item){
  const m=item.route.meter;
  const lines=[...(m?[require('./metered.cjs').label(m),m.rate?'每千 token 估价 '+m.rate/1e6:'每次预留 USD 0.25',
    ...(m.digest?['DeepSeek 用户账户 /user/balance · 独立脚本 SHA-256 '+m.digest]:[])]:[]),c.label+'  /  '+c.profile+'     ·     '+c.protocol,
    '程序  '+c.executable,...(c.script?['固定脚本  '+c.script]:[]),
    '账号目录  '+(c.home||'当前用户默认目录，使用原 CLI 登录'),
    ...(c.sessionRoot?['会话目录  '+c.sessionRoot]:[]),
    '岗位  '+c.roles.join(' / ')+'     ·     超时 '+(c.timeoutMs??90000)/1000+' 秒',
    '稳定 ID  '+c.id];
  for(const v of c.variants)lines.push(v.model+'  /  '+v.effort+'  ·  授权层级 '+v.tier,
    '固定参数  '+JSON.stringify([...(c.args||[]),...(v.args||[])]));
  if(sessionProtocols.includes(c.protocol))lines.push('原生协议只允许内置的发现和会话操作。每次控制另行授权。');
  lines.push('程序和配置指纹  '+item.route.cli.seal,
    '登录和剩余额度未知。请在原 CLI 核对账号、只读设置和费用。');
  return lines.join('\n');
}
function proposal(config,{op,id,form}){
  const {file,raw,input,inspect}=current(config);
  const add=op==='add';
  check(add||op==='remove');
  let client,item,append;
  if(add){
    check(config.managed||process.env.SUMMON_PI_SUBSCRIPTION==='no-overage',
      '启动环境未确认订阅无额外计费。请先打开本机项目或核对启动配置。');
    client=entry(config,form);
    // Additional models of the exact same client/profile can be registered
    // without creating a second account or giving it additional roles.
    const prior=input.clients.find(x=>x.executable===client.executable&&x.script===client.script&&x.home===client.home);
    if(prior){
      check(['label','profile','protocol','sessionRoot'].every(k=>prior[k]===client[k])&&
        (prior.timeoutMs??90000)===client.timeoutMs&&prior.roles.join()===client.roles.join()&&
        prior.enabled===true&&prior.readOnly===true&&prior.subscription===client.subscription&&JSON.stringify(prior.meter)===JSON.stringify(client.meter)&&!prior.args?.length,
        '已有相同程序与账号。使用相同权限、超时和标签添加档位，或选择其他独立目录。');
      const v=client.variants[0];
      check(!prior.variants.some(x=>x.model===v.model&&x.effort===v.effort),'此账号已有相同模型和档位。');
      prior.variants.push({...v,id:'v'+uid()});
      client=prior;append=prior.id;
    }else input.clients.push(client);
  }else{
    const i=input.clients.findIndex(x=>x.id===id);
    check(i!==-1,changed);
    [client]=input.clients.splice(i,1);
    item=inspect.entries.find(x=>x.route.cli.id===id);
  }
  const next=proposed(file,input);
  if(add)item=next.entries.find(x=>x.route.cli.id===client.id);
  const data=encode(input);
  check(Buffer.byteLength(data)<=max,'清单过大。请先移除不用的 CLI。');
  return {file,raw,data,proof:next.proof,append,add,paid:!!client.meter,id:client.id,body:details(client,item)};
}
// Add a new fixed argument set via the same review and two declarations
// used by the settings pane. Never accept executable paths from the picker.
function variant(config,r,choice,name,snapshot){
  const {input,file,raw,catalog}=current(config);
  const old=input.clients.find(c=>c.id===r.cli.id);
  check(old&&!old.args?.length&&!old.meter&&old.enabled&&old.readOnly&&old.subscription==='no-overage'&&
    catalog.routes.some(x=>x.id===r.id&&x.online&&x.cli.seal===r.cli.seal),changed);
  const kind=programKind(old.executable,old.script);
  const args=old.protocol==='text'&&['opencode','codex','claude'].includes(kind)?preset(kind,choice.model,choice.effort):
    old.protocol==='json-v1'&&!old.variants.some(v=>v.args?.length)?[]:undefined;
  const upgrade=old.variants.find(x=>x.model===choice.model&&x.effort===choice.effort);
  check(args&&(!upgrade||r.cli.legacyPreset&&r.id===old.id+'.'+upgrade.id),changed);
  const v={id:'v'+uid(),model:choice.model,effort:choice.effort,tier:r.cli.tier,args};
  if(upgrade){upgrade.args=args;v.id=upgrade.id}
  else old.variants.push(v);
  const parsed=proposed(file,input),data=encode(input);
  check(Buffer.byteLength(data)<=max,'清单过大');
  const item=parsed.entries.find(x=>x.route.id===old.id+'.'+v.id);
  return {file,raw,data,proof:parsed.proof,add:true,paid:false,id:old.id,append:old.id,upgrade:upgrade?.id,intent:{name,snapshot},
    body:'@'+name+' · '+r.model+' / '+r.effort+' → '+choice.model+' / '+choice.effort+'\n'+details(old,item)};
}
function batch(config,rows,desk,reviewTaken){
  const {file,raw,input}=current(config),pins=[],parts=[];
  for(const [i,x] of rows.entries()){
    const seat=desk?'triage':i||reviewTaken?'review.'+uid():'review';
    if(x.route){pins.push([seat,x.route]);continue}
    const variant=x.variants[x.index];
    const client=entry(config,{label:x.name,profile:'default',executable:x.executable,...(x.script?{script:x.script}:{}),
      protocol:'text',tier:'1',timeout:'240',roles:'desk lead work review',...variant});
    input.clients.push(client);
    pins.push([seat,client.id+'.v1']);
  }
  const next=proposed(file,input);
  for(const [seat,id] of pins){
    const item=next.entries.find(x=>x.route.id===id);
    const client=input.clients.find(x=>x.id===item.route.cli.id);
    parts.push(seat+' · '+item.route.model+' '+item.route.effort+'\n'+details(client,item));
  }
  const data=encode(input);
  check(Buffer.byteLength(data)<=max,'清单过大');
  return {pins,file,raw,data,proof:next.proof,body:parts.join('\n\n')};
}
function replace(file,data){
  const tmp=file+'.'+randomUUID()+'.tmp';
  const fd=fs.openSync(tmp,'wx',0o600);
  try{
    try{fs.writeFileSync(fd,data);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
    fs.renameSync(tmp,file);
  }finally{try{fs.unlinkSync(tmp)}catch{}}
}
function commit({config,c},p,generation){
  const old=current(config);
  check(p.file===old.file&&old.raw.every((x,i)=>x===p.raw[i]),changed);
  const {file}=p,next=proposed(file,parseStrictJson(p.data));
  check(next.proof===p.proof,changed);
  const grant={proof:p.proof,stamp:randomUUID(),metered:[...new Set(next.entries.filter(e=>e.route.meter).map(e=>e.route.cli.seal))],...(config.managed&&next.entries.length?
    {desktop:config.project,subscription:'no-overage'}:{})};
  const env=config.managed?{SUMMON_PI_SUBSCRIPTION:grant.subscription}:process.env;
  const catalog=approved(config.project,next,grant,env);
  const data=[p.data,encode(grant)];
  function publish(){
    // Every intermediate pair has mismatched digests and fails closed.
    // Roll back only bytes we wrote, never someone else's newer edit.
    const files=[file,file+'.trusted'];
    let written=0;
    function rollback(){
      for(let i=written-1;i>=0;i--){
        if(regular(files[i],max).raw===data[i])replace(files[i],old.raw[i]);
      }
    }
    try{
      check(pair(file).every((s,i)=>s===old.raw[i]),changed);
      for(let i=0;i<files.length;i++){
        check(regular(files[i],max).raw===old.raw[i],changed);
        replace(files[i],data[i]);written++;
      }
      check(pair(file).every((s,i)=>s===data[i]),changed);
      return rollback;
    }catch(e){rollback();throw e}
  }
  let append;
  if(p.append){
    const expanded=parseStrictJson(p.data),client=expanded.clients.find(x=>x.id===p.append);
    const v=p.upgrade?client?.variants.find(v=>v.id===p.upgrade):client?.variants.pop();
    if(p.upgrade){
      const prior=old.input.clients.find(x=>x.id===p.append)?.variants.find(x=>x.id===p.upgrade);
      const previous=old.catalog.routes.find(r=>r.id===p.append+'.'+p.upgrade);
      check(prior&&previous?.cli.legacyPreset&&p.intent&&v&&JSON.stringify(v.args)===JSON.stringify(preset(previous.cli.kind,v.model,v.effort)),changed);
      client.variants[client.variants.indexOf(v)]=prior;
    }
    check(v&&JSON.stringify(expanded)===JSON.stringify(old.input),changed);
    append={id:p.append,route:p.append+'.'+v.id,intent:p.intent};
  }
  c.installClients(catalog.routes,catalog.revision,{generation,publish,append});
  if(config.managed){
    if(grant.subscription)process.env.SUMMON_PI_SUBSCRIPTION=grant.subscription;
    else delete process.env.SUMMON_PI_SUBSCRIPTION;
  }
}
module.exports={variant,batch,current,details,programs,proposal,commit};
