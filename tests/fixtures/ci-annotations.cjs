'use strict';
// Supplemental GitHub annotations only. The built-in reporter and test
// runner still produce the full output and determine the exit status.
// Never print exception text, arguments, file contents or absolute paths.
const {basename}=require('node:path');
const safe=s=>String(s).replace(/[^a-z0-9_. -]/gi,' ').slice(0,92);
const status=x=>['failed','blocked','returned','stale','unknown','running','reserved','waiting','idle','busy','cancelled'].includes(x)||
  typeof x==='boolean'||Number.isSafeInteger(x)?String(x):typeof x;
module.exports=async function* annotations(events){
  for await(const {type,data} of events){
    if(process.env.GITHUB_ACTIONS!=='true'||type!=='test:fail')continue;
    const name=basename(data.file||'');
    if(!/^[\w.-]+\.test\.cjs$/.test(name))continue;
    const failure=data.details.error;
    const error=failure?.cause||failure;
    const frames=[...String(error?.stack).matchAll(/[\\/](?:tests|src|scripts)[\\/][\w./\\-]+\.cjs:\d+:\d+/g)]
      .slice(0,5).map(m=>m[0].slice(1).replaceAll('\\','/'));
    const code=safe(error?.code||error?.name||failure?.failureType||'error');
    const result=error?.operator?safe(error.operator)+' actual '+status(error.actual)+' expected '+status(error.expected):'';
    yield '::error file=tests/'+name+',line='+(Number(data.line)||1)+',title=Offline test::'+
      safe(data.name)+' - '+code+' '+result+' '+frames.join(' ')+'\n';
  }
};
