#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const help='node scripts/pi-start.cjs [--demo]  ·  node scripts/pi-doctor.cjs [--demo] [--json]';
function launch(args){
  if(args.length===1&&args[0]==='--help'){console.log(help);return 0}
  if(args.length>1||args.length===1&&args[0]!=='--demo'){console.error(help);return 2}
  const demo=args[0]==='--demo';
  const config=demo?path.join(root,'config/pi.demo.example.json'):process.env.SUMMON_PI_CONFIG;
  if(!config||!path.isAbsolute(config)){console.error('set absolute SUMMON_PI_CONFIG or use --demo');return 2}
  const host=path.join(root,'pi-host/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js');
  if(!fs.existsSync(host)){console.error('run npm ci --prefix pi-host --ignore-scripts');return 2}
  const stat=fs.statSync(config);
  if(!stat.isFile()||stat.size>65536)throw Error('config');
  const raw=require('../src/strict-json.cjs').parseStrictJson(fs.readFileSync(config,'utf8').replace(/^\uFEFF/,''));
  if(demo&&raw?.demo!==true)throw Error('demo');
  const isolated=demo||raw?.demo===true;
  const home=isolated?path.join(os.homedir(),'.summon','pi-demo'):
    path.resolve(process.env.SUMMON_ROOM_HOME||path.join(os.homedir(),'.summon','rooms'));
  const {systemEnv,cliEnv}=require('../src/summon.cjs');
  const env={...(isolated?systemEnv():cliEnv()),SUMMON_ROOM_HOME:home,PI_CODING_AGENT_DIR:path.join(home,'pi-host'),
    PI_OFFLINE:'1',SUMMON_PI_CONFIG:config};
  if(!isolated){
    for(const k of ['SUMMON_PI_ENABLE','SUMMON_PI_SUBSCRIPTION','SUMMON_PI_LINUX','SUMMON_PI_CLAUDE','SUMMON_PI_WINDOWS','SUMMON_PROJECT_ROOT',
      'SUMMON_PI_CONTEXT','SUMMON_PI_CLIENTS','SUMMON_PI_LEVELS','SUMMON_PI_TRIAGE','SUMMON_PI_LOCAL_AGY','SUMMON_PI_AGY_MODELS','SUMMON_PI_PIN_FILE','SUMMON_PI_GO','SUMMON_PI_OPENCODE','SUMMON_PI_CLAUDE_QUOTA_DIR','SUMMON_PI_SUITE','SUMMON_PI_SUITE_SHA256','SUMMON_PI_SUITE_PROFILE','CODEX_HOME','CODEX_CLI','SUMMON_LOCAL_CONFIG'])
      if(process.env[k])env[k]=process.env[k];
  }
  require('../src/pi/config.cjs').configure(raw,env);
  fs.mkdirSync(home,{recursive:true,mode:0o700});
  const run=spawnSync(process.execPath,[host,'--offline','--no-session','--no-approve','--no-tools','--no-extensions',
    '--no-context-files','--no-mcp','--no-skills','--no-prompt-templates','-e',path.join(root,'src/pi/extension.mjs')],
    {env,stdio:'inherit'});
  return run.status??1;
}
try{process.exitCode=launch(process.argv.slice(2))}
catch{console.error('check Pi installation, local configuration and ledger permissions');process.exitCode=2}
