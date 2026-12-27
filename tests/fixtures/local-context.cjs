'use strict';
const fs=require('node:fs'),path=require('node:path');
function fixture(home,project){
  // Match the reader's canonical path check even under Windows 8.3 TEMP.
  const root=fs.realpathSync.native(home);
  const sid='aaaaaaaa-bbbb-cccc-dddd-000000000001';
  const sources={
    codex:{work:'rollout-2026-01-01-'+sid+'.jsonl',memory:'AGENTS.md'},
    claude:{work:sid+'.jsonl',memory:'CLAUDE.md'},
    agy:{work:'task.md',memory:'GEMINI.md'}
  };
  const write=(name,content)=>fs.writeFileSync(path.join(root,name),content);
  for(const [name,source] of Object.entries(sources))write(source.memory,
    '# Project\n'+name+' 使用英镑显示\n仅供本地比对\n');
  const jsonl=rows=>rows.map(x=>JSON.stringify(x)).join('\n')+'\n';
  write(sources.codex.work,jsonl([
    {type:'session_meta',payload:{id:sid,cwd:root}},
    {type:'event_msg',payload:{type:'task_started'}},
    {type:'event_msg',payload:{type:'task_complete',last_agent_message:'PRIVATE_TEST'}}
  ]));
  write(sources.claude.work,jsonl(['user','assistant'].map(type=>({
    type,cwd:root,sessionId:sid,message:{content:'PRIVATE_TEST',stop_reason:'end_turn'}
  }))));
  write(sources.agy.work,'- [x] PRIVATE_TEST\n- [/] second\n- [ ] third\n');
  const manifest=path.join(root,'local.json');
  write('local.json',JSON.stringify({project,root,sources}));
  return {root,manifest,sources,write};
}
module.exports={fixture};
