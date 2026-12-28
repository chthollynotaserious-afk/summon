'use strict';
// Inspect names and npm shims only. Never run a candidate to identify it.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const {external,programKind,preset}=require('./clients.cjs');
const {within}=require('./desktop-project.cjs');
const names=['claude','ollama','codex','gemini','qwen','kimi','opencode','aider','llm','deepseek','agy'];
const allowed=/^[a-z0-9][\w.-]{0,60}$/i;
function localModels(home){
  const base=path.join(home,'.ollama','models','manifests','registry.ollama.ai','library');
  const list=[];
  try{
    external(base,'directory');
    for(const d of fs.readdirSync(base,{withFileTypes:true}).slice(0,32)){
      if(!d.isDirectory()||!allowed.test(d.name))continue;
      for(const t of fs.readdirSync(path.join(base,d.name),{withFileTypes:true}).slice(0,8))
        if(t.isFile()&&allowed.test(t.name))list.push({model:d.name+':'+t.name,effort:'default',args:'run '+d.name+':'+t.name});
    }
  }catch{}
  return list;
}
function candidates(config,env=process.env,home=os.homedir()){
  const search=new Set([...(env.PATH||'').split(path.delimiter).slice(0,96),
    path.join(home,'.local','bin'),path.join(home,'AppData','Roaming','npm'),path.join(home,'AppData','Local','Programs','Ollama')]);
  const result=[],seen=new Set();
  for(const dir of search){
    if(!path.isAbsolute(dir)||/^(?:\\\\|\/\/)/.test(dir)||within(config.projectRoot,dir))continue;
    for(const name of names)for(const suffix of process.platform==='win32'?['.exe','.cmd']:['','.cmd']){
      const file=path.join(dir,name+suffix);
      if(!fs.existsSync(file))continue;
      try{
        let executable=file,script;
        if(suffix==='.cmd'){
          if(external(file,'script').size>8192)continue;
          const raw=fs.readFileSync(file,'utf8');
          const matches=[...raw.matchAll(/%(?:dp0%|~dp0)[\\/]?(node_modules[\\/][@\w./\\-]+\.[cm]?js)"/gi)];
          const scripts=new Set(matches.map(m=>path.resolve(dir,m[1].replace(/\\/g,'/'))));
          if(scripts.size!==1)continue;
          script=[...scripts][0];
          if(!within(path.join(dir,'node_modules'),script))continue;
          external(script,'script');
          executable=process.execPath;
          if(name==='codex'&&script.replace(/\\/g,'/').endsWith('/@openai/codex/bin/codex.js')){
            const root=path.dirname(path.dirname(script));
            const vendor='@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc';
            const binary=[path.join(root,'node_modules',vendor),path.join(dir,'node_modules',vendor),path.join(root,'vendor/x86_64-pc-windows-msvc')]
              .flatMap(d=>['bin','codex'].map(sub=>path.join(d,sub,'codex.exe'))).find(p=>fs.existsSync(p));
            if(binary){executable=binary;script=undefined}
          }
        }
        external(executable,'executable');
        if(seen.has(script||executable))continue;
        seen.add(script||executable);
        const kind=programKind(executable,script);
        const models=kind==='codex'&&script?[]:kind==='qwen'?['qwen3.7-plus','qwen3.6-plus']:kind==='codex'?['gpt-6.3-astra','gpt-5.4']:[];
        const variants=models.length?models.map(model=>({model,effort:'default',args:preset(kind,model).join(' ')})):
          name==='claude'&&(!script||script.replace(/\\/g,'/').endsWith('/@anthropic-ai/claude-code/cli.js'))?
          ['sonnet','opus','haiku'].flatMap(model=>['medium','low','high'].map(effort=>({model,effort,
            args:'--print --no-session-persistence --strict-mcp-config --tools= --model '+model+' --effort '+effort}))):
          name==='ollama'&&!script?localModels(home):[];
        result.push({name,executable,script,variants});
        if(result.length===32)return result;
      }catch{}
    }
  }
  return result;
}
function choices(config,installed,desk){
  const rows=[];
  for(const {route:r,exec} of installed){
    if(!r.cli.roles.includes(desk?'desk':'review')||!['text','json-v1'].includes(r.cli.protocol))continue;
    rows.push({name:r.cli.label,route:r.id,program:r.cli.identity,location:exec.executable+' · '+r.cli.profile,
      variants:[{model:r.model,effort:r.effort}],meter:r.meter});
  }
  for(const x of candidates(config)){
    if(installed.some(({exec})=>exec.executable===x.executable&&(!x.script||exec.args.includes(x.script))))continue;
    rows.push({...x,location:x.script||x.executable});
  }
  return rows.map(x=>({...x,key:randomUUID(),index:0,checked:false}));
}
module.exports={choices,candidates};
