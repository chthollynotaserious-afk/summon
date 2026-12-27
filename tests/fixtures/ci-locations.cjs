'use strict';
// Temporary diagnostics for the existing offline suite. Report only test
// names, short failure categories and repository locations, never test data.
const {basename}=require('node:path');
const fs=require('node:fs');
const safe=value=>String(value).replace(/[^a-zA-Z0-9_. -]/g,' ').slice(0,100);
module.exports=async function* locations(events){
  if(process.env.GITHUB_ACTIONS!=='true'){for await(const unused of events){}return}
  const stat=fs.statSync(process.execPath);
  yield '::notice::Node '+process.version+' executable mode '+(stat.mode&0o777).toString(8)+' links '+stat.nlink+' CPUs '+require('node:os').availableParallelism()+'\n';
  const seen=new Set(),active=new Set();
  const timer=setTimeout(()=>console.log('::notice::Pending tests at 90s '+[...active].map(safe).join(' ')),90000);
  timer.unref();
  for await(const {type,data} of events){
    const file=basename(data.file||'');
    if(type==='test:dequeue'&&data.name?.endsWith('.test.cjs'))active.add(file);
    if(type==='test:complete'&&data.name?.endsWith('.test.cjs'))active.delete(file);
    if(type!=='test:fail'||!file.endsWith('.test.cjs'))continue;
    const error=data.details.error?.cause||data.details.error;
    const frames=[...String(error?.stack).matchAll(/[\\/](?:tests|src|scripts)[\\/][\w./\\-]+\.cjs:\d+:\d+/g)].slice(0,5).map(m=>m[0].slice(1).replaceAll('\\','/'));
    const kind=String(error?.message||'').split('\n')[0];
    const reason=/^[a-zA-Z -.]{1,90}$/.test(kind)?safe(kind):safe(error?.code||error?.name||'error');
    const key=[file,reason,frames[0]].join(' ');
    if(seen.has(key))continue;
    seen.add(key);
    yield '::error file=tests/'+safe(file)+',line='+(Number(data.line)||1)+',title=Offline test::'+safe(data.name)+' - '+reason+' '+frames.join(' ')+'\n';
  }
  clearTimeout(timer);
};
