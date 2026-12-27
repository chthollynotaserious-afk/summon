'use strict';
// Only the job's exact, reviewed text. Never take a destination or filename
// from a model, and never overwrite or apply content in a project checkout.
const fs=require('node:fs'),path=require('node:path');
const {root,check,hash}=require('../store.cjs');
function artifact(j,create=false){
  const proposal=require('../wish.cjs').finding(j);
  check(!j.lead||proposal?.deliver,'no eligible lead product');
  const body=j.lead?proposal.data.artifact:j.output;
  check(typeof j.output==='string'&&hash(j.output)===j.digest,'candidate drift');
  const digest=hash(body);
  const base=path.resolve(root,'pi-candidates');
  if(create&&!fs.existsSync(base))fs.mkdirSync(base,{mode:0o700});
  check(fs.lstatSync(base).isDirectory()&&/^[a-f0-9-]{36}$/.test(j.id),'invalid candidate directory');
  const file=path.join(base,j.id+'.txt');
  if(create){
    try{fs.writeFileSync(file,body,{flag:'wx',mode:0o600})}
    catch(e){if(e.code!=='EEXIST')throw e}
  }
  const s=fs.lstatSync(file);
  check(s.isFile()&&s.nlink===1&&s.size===Buffer.byteLength(body)&&hash(fs.readFileSync(file))===digest,
    'candidate drift');
  return {id:j.id,version:j.version,file,sha256:digest,bytes:s.size};
}
function reviewedSuite({file,sha256,profile=''}) {
  check(typeof file==='string'&&path.isAbsolute(file)&&/\.cjs$/i.test(file)&&
    /^[a-f0-9]{64}$/.test(sha256)&&typeof profile==='string'&&/^[a-zA-Z0-9_.-]{0,60}$/.test(profile),
    'expected approved absolute suite path, sha256 and optional test profile');
  const script=fs.realpathSync(file),relative=path.relative(fs.realpathSync(root),script);
  const stat=fs.lstatSync(file);
  check((relative.startsWith('..'+path.sep)||path.isAbsolute(relative))&&stat.isFile()&&
    stat.nlink===1&&stat.size<1024*1024&&hash(fs.readFileSync(script))===sha256,
    'use a reviewed suite outside the ledger with a matching digest');
  return script;
}
function currentSuite(v,pin){
  // A preset may not silently disappear. A standalone operator proof is
  // usable without a preset, but must also match one when configured.
  check(typeof v.profile==='string'&&(pin?v.suite===pin.sha256&&v.profile===(pin.profile??''):
    v.preset===false),'verification preset changed, run approved product tests again');
  if(pin)reviewedSuite(pin);
}
function checkInputs(inputs,script){
  check(inputs?.node===process.version&&Array.isArray(inputs.files),'run approved product tests again');
  if(!inputs.files.length)return;
  check(script,'select the original suite preset to compare suite inputs');
  const dir=path.dirname(script);
  let bytes=0;
  try{
    for(const [name,digest] of inputs.files){
      const file=path.resolve(dir,name);
      check(name&&path.relative(dir,file)===name&&!path.isAbsolute(name)&&!name.startsWith('..'+path.sep));
      check(fs.realpathSync(file)===file);
      const stat=fs.statSync(file);
      bytes+=stat.size;
      check(stat.isFile()&&bytes<=8*1024*1024&&hash(fs.readFileSync(file))===digest);
    }
  }catch{throw Error('verify suite inputs and rerun tests')}
}
function verify(j,proof,pin){
  const item=artifact(j),v=j.verification;
  check(v?.state==='passed'&&v.product===item.sha256&&v.version===j.version&&v.digest===j.digest&&
    proof===hash(JSON.stringify(v)),'independent product check required');
  currentSuite(v,pin);
  let script=pin&&fs.realpathSync(pin.file);
  if(!script&&v.inputs?.bundled){
    const base=path.resolve(__dirname,'../..');
    const file=path.resolve(base,v.inputs.bundled);
    check(path.relative(base,file)===v.inputs.bundled&&!v.inputs.bundled.startsWith('..'+path.sep),'verify suite inputs');
    script=reviewedSuite({file,sha256:v.suite,profile:v.profile});
  }
  checkInputs(v.inputs,script);
}
module.exports={artifact,verify,reviewedSuite,currentSuite,checkInputs};
