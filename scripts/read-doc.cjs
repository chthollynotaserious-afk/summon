'use strict';
// Restricted child, bytes on stdin only. No paths or macros from the document.
const Word=require('../runtime/legacy/node_modules/word-extractor');
const input=require('node:fs').readFileSync(0);
if(input.length>16777216||!input.subarray(0,8).equals(Buffer.from('d0cf11e0a1b11ae1','hex')))process.exit(5);
new Word().extract(input).then(doc=>{
  const body=doc.getBody();
  if(body.length>300000)process.exit(4);
  const rows=body.split(/\r?\n/).map((s,i)=>['段落'+(i+1),s]).filter(x=>x[1].trim());
  process.stdout.write(JSON.stringify({rows,notes:['旧版 Word 仅正文，未识别图形及版式']}));
}).catch(()=>process.exit(5));
