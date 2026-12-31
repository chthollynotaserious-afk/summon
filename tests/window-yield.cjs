'use strict';
// Manual check against a built program: node tests/window-yield.cjs <Summon.exe>
// A picked file must come back as a drop, and a window asked to make room must
// answer at once with its place. Both once froze the window.
const {spawn}=require('node:child_process'),assert=require('node:assert/strict'),exe=process.argv[2];
assert.ok(exe,'path to Summon.exe');
const child=spawn(exe,['--attached','300','260','1200','800','0'],{cwd:require('node:path').dirname(exe),stdio:['pipe','pipe','ignore']});
let text='',asked=0,stash,drop;
child.stdout.on('data',d=>{
 text+=d;
 for(let i;(i=text.indexOf('\n'))>=0;text=text.slice(i+1)){
  const m=JSON.parse(text.slice(0,i));
  if(m.action==='ready'){setTimeout(()=>child.stdin.write(JSON.stringify({kind:'picked',target:'file',path:exe})+'\n'),900);
   setTimeout(()=>{asked=Date.now();child.stdin.write('{"kind":"yield"}\n')},1700)}
  if(m.action==='stash')stash=m;if(m.action==='drop')drop=m;
 }
});
const limit=setTimeout(()=>child.kill(),10000);
child.on('close',()=>{
 clearTimeout(limit);const ms=Date.now()-asked;
 assert.equal(drop?.path,exe,'the picked file was lost');assert.ok(stash,'no answer to yield');assert.deepEqual(stash.place.slice(0,2),[300,260]);assert.equal(stash.place.length,5);
 assert.ok(ms<2000,'slow: '+ms+' ms');console.log('yield ok',ms+' ms',JSON.stringify(stash.place));
});
