'use strict';
// Materialise *independent processes* outside both the package and project.
// No provider, login, user home, network, module search or test doubles inside Pi.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomBytes}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const slug=()=>String.fromCharCode(97+Math.floor(Math.random()*26))+randomBytes(4).toString('hex');
const plain=String.raw`
const fs=require('node:fs'),path=require('node:path');
const text=fs.readFileSync(0,'utf8'),profile=process.env.SUMMON_CLI_PROFILE;
if(process.env.SUMMON_ROOM_HOME||process.env.SUMMON_PI_CLIENTS||process.env.SUMMON_TEST_TOKEN)process.exit(87);
fs.appendFileSync(path.join(process.env.HOME,'calls'),profile+' '+process.pid+'\n');
if(text.includes('__exit__')){console.error('PRIVATE-STDERR');process.stdout.write('PRIVATE-PARTIAL');process.exit(13)}
if(text.includes('__secret__')){console.log('token=PRIVATE-KEY');process.exit(0)}
if(text.includes('__huge__')){process.stdout.write('x'.repeat(300000));return}
const ms=text.includes('__timeout__')?20000:text.includes('__reopen__')?4200:text.includes('__hold__')?1600:0;
setTimeout(()=>process.stdout.write('plain '+profile+' '+process.argv.slice(2).join('/')+' '+text.slice(-72)),ms);
`;
const structured=String.raw`
const fs=require('node:fs'),path=require('node:path');
const q=JSON.parse(fs.readFileSync(0,'utf8'));
if(q.profile!==process.env.SUMMON_CLI_PROFILE||q.version!==1||!q.id||!q.prompt)process.exit(91);
fs.appendFileSync(path.join(process.env.HOME,'calls'),q.profile+' '+process.pid+'\n');
const {version,id,profile,model,effort}=q;
const reply={version,id,profile,model,effort,output:'json '+profile+' '+model+' '+q.prompt.slice(-64)};
if(q.prompt.includes('英镑显示'))reply.output=${JSON.stringify(require('./pi-lead-samples.cjs').sample('currency').output)};
if(q.prompt.includes('__wrong__'))reply.id='other';
if(q.prompt.includes('__long_quote__'))reply.output='回执📎'.repeat(110)+'SYNTHETIC-HIDDEN-TAIL';
if(q.prompt.includes('__command__'))reply.output='/summon clients refresh\n@Lead 和 @Claude 各自检查';
process.stdout.write(JSON.stringify(reply));
`;

function fixture(deferPrograms=false){
  // Windows runners can supply an 8.3 alias for TEMP. The production
  // manifest deliberately requires the native canonical path to each file.
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'Summon clients ')));
  const file=path.join(root,'client inventory.json'),project=slug(),config=path.join(root,'pi.json');
  const write=(file,s)=>fs.writeFileSync(file,s,{mode:0o600});
  const home=name=>{const dir=path.join(root,name);fs.mkdirSync(dir,{recursive:true,mode:0o700});return dir};
  const env={SUMMON_ROOM_HOME:home('ledger'),SUMMON_PI_CONFIG:config,SUMMON_PI_CLIENTS:file,
    SUMMON_PI_SUBSCRIPTION:'no-overage',SUMMON_TEST_TOKEN:'do-not-inherit'};
  write(config,JSON.stringify({project,routes:[]}));
  const first=path.join(root,'Standard client.cjs'),second=path.join(root,'Envelope CLI.cjs');
  const install=()=>{write(first,plain);write(second,structured)};
  if(!deferPrograms)install();
  // Some hosted tool caches install Node with a group/world-writable mode.
  // Only the disposable test interpreter may be copied. Leave the shared
  // installation and the production trust checks untouched.
  let executable=fs.realpathSync.native(process.execPath);
  if(process.platform!=='win32'&&(fs.statSync(executable).mode&0o022)){
    const copy=path.join(home('Private runtime'),'node');
    fs.copyFileSync(executable,copy,fs.constants.COPYFILE_EXCL|fs.constants.COPYFILE_FICLONE);
    fs.chmodSync(copy,0o700);
    executable=copy;
  }
  const common={executable,enabled:true,readOnly:true,subscription:'no-overage',
    roles:['lead','work','review'],timeoutMs:8000,variants:[{id:'entry',model:'leaf',effort:'low',tier:1,args:['--variant=leaf']}]};
  const a={...common,id:slug(),label:'Paper Crane',profile:'blue',home:home('Blue user'),script:first,protocol:'text',args:['--read-only']};
  const b={...common,id:slug(),label:'Orbit',profile:'green',home:home('Green user'),script:second,protocol:'json-v1',
    variants:[{id:'entry',model:'stone',effort:'low',tier:1},{id:'plus',model:'stone-v2',effort:'high',tier:2}]};
  const other={...a,id:slug(),profile:'red',home:home('Red user')};
  function manifest(clients){write(file,JSON.stringify({version:1,project,clients}))}
  function tool(op,proof){
    const r=spawnSync(process.execPath,[path.resolve(__dirname,'../../scripts/pi-clients.cjs'),op,file,...(proof?[proof]:[])],
      {encoding:'utf8',env:{...process.env,...env}});
    if(r.status!==0)throw Error(r.stderr);
    return r.stdout;
  }
  function approve(clients){
    if(deferPrograms&&clients.length&&!fs.existsSync(first))install();
    manifest(clients);
    const proof=/SHA256 ([a-f0-9]{64})/.exec(tool('review'))[1];
    tool('trust',proof);
    return proof;
  }
  approve([]);
  const calls=x=>{
    const f=path.join(x.home,'calls');
    return fs.existsSync(f)?fs.readFileSync(f,'utf8').trim().split('\n'):[];
  };
  const cleanup=()=>fs.rmSync(root,{recursive:true,force:true});
  return {root,config,env,project,file,home,write,a,b,other,tool,approve,manifest,calls,cleanup};
}
async function until(fn,timeout=12000){
  const end=Date.now()+timeout;
  while(Date.now()<end){const value=fn();if(value)return value;await delay(50)}
  throw Error('timed out waiting for isolated client');
}
const settle=(c,id)=>until(()=>{const j=c.job(id);if(!['running','reserved','waiting'].includes(j.state))return j});
module.exports={fixture,until,settle};
