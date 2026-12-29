'use strict';
// The caller supplies verified bytes only. No project paths, interpreters,
// arguments, environment variables or policy overrides come from a request.
const fs=require('node:fs');
const childProcess=require('node:child_process');
const {createHash}=require('node:crypto');

const policy=Object.freeze({
  backend:'bubblewrap',validator:'text-hygiene@1',
  read:'snapshot_and_fixed_tools',write:'private_tmpfs',network:'isolated_netns',
  lifecycle:'pid_namespace_die_with_parent',cpuSeconds:2,addressSpaceBytes:67108864,
  tmpfsBytes:1048576,wallMs:5000,outputBytes:4096
});
const limiter='/usr/bin/prlimit',launcher='/usr/bin/bwrap',validator='/usr/bin/mawk';
const libraries=['/lib64/ld-linux-x86-64.so.2','/lib/x86_64-linux-gnu/libm.so.6','/lib/x86_64-linux-gnu/libc.so.6'];
const namespaces=['net','mnt','pid','ipc','uts'];

// Presence is a declaration, not proof of a running sandbox. In particular
// user namespaces or individual mounts can still be denied at launch.
function probe(){
  const unavailable=reason=>({available:false,backend:policy.backend,reason});
  if(process.platform!=='linux'||process.arch!=='x64')return unavailable('unsupported_platform');
  if(process.getuid()===0)return unavailable('unprivileged_user_required');
  for(const file of [launcher,limiter,validator,...libraries]){
    try{
      const stat=fs.statSync(file);
      // The host's root UID can be unmapped in an outer user namespace.
      if(!stat.isFile()||stat.uid===process.getuid()||(stat.mode&0o6022))return unavailable('untrusted_tool');
      fs.accessSync(file,libraries.includes(file)?fs.constants.R_OK:fs.constants.X_OK);
    }catch{
      if(file===launcher)return unavailable('bubblewrap_missing');
      if(file===limiter)return unavailable('prlimit_missing');
      return unavailable('validator_or_library_missing');
    }
  }
  return {available:true,backend:policy.backend};
}

// Read every file separately so an empty file cannot disappear between two
// non-empty files. Only the fixed verdict crosses the output boundary.
const checkText=String.raw`BEGIN {
  for (i=1; i<ARGC; i++) {
    lines=0
    while ((result=getline line < ARGV[i]) > 0) {
      lines++
      sub(/\r$/, "", line)
      if (line ~ /[[:blank:]]$/ || line ~ /^(<<<<<<<|=======|>>>>>>>)/) failed=1
    }
    if (result<0) exit 3
    close(ARGV[i])
    if (lines==0) failed=1
  }
  print (failed ? "failed" : "passed") > "result"
  if (close("result") != 0 || (getline verdict < "result") != 1) exit 3
  print verdict
  exit failed ? 2 : 0
}`;

function command(files){
  const paths=files.map((_,index)=>'/in/'+index);
  return [
    '--cpu='+policy.cpuSeconds,'--as='+policy.addressSpaceBytes,'--fsize='+policy.tmpfsBytes,'--core=0','--',launcher,
    '--unshare-user','--unshare-pid','--unshare-ipc','--unshare-uts','--unshare-net',
    '--disable-userns','--die-with-parent','--clearenv','--cap-drop','ALL','--json-status-fd','3',
    '--ro-bind',validator,'/validator',...libraries.flatMap(file=>['--ro-bind',file,file]),
    ...paths.flatMap((file,index)=>['--ro-bind-data',String(index+4),file]),
    '--perms','0700','--size',String(policy.tmpfsBytes),'--tmpfs','/out','--chdir','/out','--remount-ro','/',
    '--','/validator',checkText,...paths
  ];
}

// Check both soft and hard limits on our own launcher, before sending data.
// Its descendants inherit these limits. This is not an aggregate RSS quota.
function checkLimits(pid){
  const limits=fs.readFileSync('/proc/'+pid+'/limits','ascii').split('\n');
  const expected={'Max cpu time':policy.cpuSeconds,'Max address space':policy.addressSpaceBytes,
    'Max file size':policy.tmpfsBytes,'Max core file size':0};
  for(const [name,value] of Object.entries(expected)){
    const line=limits.find(row=>row.startsWith(name+' '));
    if(!line)throw Error('missing limit');
    const [soft,hard]=line.slice(name.length).trim().split(/\s+/);
    if(soft!==String(value)||hard!==String(value))throw Error('limits unconfirmed');
  }
  return expected;
}

function confirmStart(status,pid){
  if(!Number.isSafeInteger(status['child-pid'])||status['child-pid']<=0)throw Error('missing child');
  const ids={};
  for(const name of namespaces){
    const id=status[name+'-namespace'];
    if(!Number.isSafeInteger(id)||id<=0||id===fs.statSync('/proc/self/ns/'+name).ino)
      throw Error('namespace unconfirmed');
    ids[name]=id;
  }
  return {namespaces:ids,launcherLimits:checkLimits(pid)};
}

async function execute({files,signal,allowed=()=>true}){
  const evidence={backend:policy.backend,kind:'declared'};
  const notStarted=(state,reason)=>({state,reason,evidence,local:'not_started'});
  if(signal?.aborted)return notStarted('stopped','cancelled_before_start');
  const config=probe();
  if(!config.available)return notStarted('unavailable',config.reason);
  if(!Array.isArray(files)||!files.length||files.length>24)return notStarted('start_failed','invalid_snapshot');
  let total=0;
  for(const file of files){
    if(!Buffer.isBuffer(file)||file.length>64000||(total+=file.length)>524288)
      return notStarted('start_failed','invalid_snapshot');
  }
  let child;
  try{
    // A new POSIX session lets cancellation reach only our own process group,
    // including a launcher that is still waiting on the private input pipes.
    child=childProcess.spawn(limiter,command(files),{cwd:'/',env:{},detached:true,
      stdio:['ignore','pipe','pipe','pipe',...files.map(()=>'pipe')]});
  }catch{return notStarted('start_failed','spawn_failed');}

  return new Promise(resolve=>{
    const digest=createHash('sha256');
    let output='',outputBytes=0,statusBytes=0,pending='',failure;
    let finished=false,killSent=false,grace;
    const unknown=()=>{
      if(finished)return;
      finished=true;
      clearTimeout(timer);
      clearTimeout(grace);
      signal?.removeEventListener('abort',abort);
      child.unref?.();
      for(const pipe of child.stdio??[])pipe?.unref?.();
      resolve({state:'unknown',reason:'exit_unconfirmed',evidence:{...evidence,kind:'unknown'}});
    };
    const stop=(state,reason)=>{
      if(failure||finished)return;
      failure={state,reason};
      if(child.pid&&child.exitCode===null&&child.signalCode===null){
        try{killSent=process.kill(-child.pid,'SIGKILL');}
        catch{/* Wait for close. Loss of the launcher alone does not prove success. */}
      }
      // A kill request is not an exit receipt. Preserve the job for inspection
      // if the launcher and all inherited pipes have not closed promptly.
      grace=setTimeout(unknown,1000);
    };
    const abort=()=>stop('stopped','cancelled');
    const timer=setTimeout(()=>stop('timeout','wall_limit'),policy.wallMs);
    signal?.addEventListener('abort',abort,{once:true});
    child.once('error',()=>stop('start_failed','spawn_failed'));
    child.once('close',(code,killedBy)=>{
      if(finished)return;
      finished=true;
      clearTimeout(timer);
      clearTimeout(grace);
      signal?.removeEventListener('abort',abort);
      evidence.outputBytes=outputBytes;
      evidence.outputSha256=digest.digest('hex');
      if(killedBy&&!(killSent&&killedBy==='SIGKILL')){
        evidence.kind='unknown';
        return resolve({state:'unknown',reason:'exit_unconfirmed',evidence});
      }
      if(failure){
        if(failure.state==='unknown')evidence.kind='unknown';
        return resolve({...failure,evidence});
      }
      if(pending||code!==evidence.exitCode){
        if(code===1&&evidence.exitCode===undefined)
          return resolve(notStarted('unavailable','sandbox_setup_denied'));
        evidence.kind='unknown';
        return resolve({state:'unknown',reason:'exit_unconfirmed',evidence});
      }
      evidence.kind='real';
      if(code===0&&output==='passed\n'&&outputBytes===7)return resolve({state:'passed',evidence});
      if(code===2&&output==='failed\n'&&outputBytes===7)
        return resolve({state:'failed',reason:'text_hygiene_failed',evidence});
      resolve({state:'failed',reason:'validator_error',evidence});
    });

    const pipes=child.stdio?.slice(1)??[];
    for(const pipe of pipes)pipe?.on('error',()=>stop('start_failed','pipe_failed'));
    if(pipes.length!==3+files.length||pipes.includes(null)||pipes.includes(undefined))
      return stop('start_failed','missing_pipe');
    for(const stream of [child.stdout,child.stderr]){
      stream.on('data',chunk=>{
        outputBytes+=chunk.length;
        if(outputBytes>policy.outputBytes){
          evidence.outputTruncated=true;
          return stop('output_limit','output_limit');
        }
        if(stream===child.stdout){
          output+=chunk.toString('latin1');
          digest.update(chunk);
        }
      });
    }

    // Bubblewrap reports namespace IDs before consuming --ro-bind-data.
    // Withhold the snapshot until all IDs and hard limits are confirmed.
    child.stdio[3].on('data',chunk=>{
      statusBytes+=chunk.length;
      if(statusBytes>4096)return stop('unknown','status_limit');
      const lines=(pending+chunk.toString('utf8')).split('\n');
      pending=lines.pop();
      for(const line of lines){
        if(failure)return;
        try{
          const status=JSON.parse(line);
          if(Object.hasOwn(status,'child-pid')){
            if(evidence.namespaces)return stop('unknown','duplicate_status');
            Object.assign(evidence,confirmStart(status,child.pid));
            // Recheck the reservation after setup, even for runs too short
            // for the periodic cancellation watcher to have fired.
            let authorized=false;
            try{authorized=allowed()===true;}catch{/* Lost ledger access. */}
            if(!authorized||signal?.aborted)return stop('stopped','authorization_lost');
            files.forEach((file,index)=>child.stdio[index+4].end(file));
          }
          if(Object.hasOwn(status,'exit-code')){
            if(!evidence.namespaces||evidence.exitCode!==undefined)return stop('unknown','unexpected_status');
            evidence.exitCode=status['exit-code'];
          }
        }catch{
          if(!evidence.namespaces)return stop('unavailable','isolation_unconfirmed');
          stop('unknown','invalid_status');
        }
      }
    });
  });
}

module.exports={policy,probe,execute};
