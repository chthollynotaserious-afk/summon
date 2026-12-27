'use strict';
// Pi's native confirm can clip the tail of a long message. Wrap before
// rendering, keeping original line breaks separate from visual wrapping.
const graphemes=new Intl.Segmenter('zh',{granularity:'grapheme'});
function paginate(message,columns,rows,width){
  const cells=columns-6,limit=rows-14;
  if(!Number.isInteger(cells)||!Number.isInteger(limit)||cells<2||limit<1)
    throw Error('enlarge terminal to review');
  const pages=[];
  let lines=[],current='',raw='',used=0;
  function flush(){
    pages.push({raw,display:lines.join('\n')});
    lines=[];raw='';
  }
  function endLine(){
    lines.push(current);current='';used=0;
    if(lines.length>=limit)flush();
  }
  for(const {segment} of graphemes.segment(message)){
    if(segment==='\n'){raw+=segment;endLine();continue}
    const n=width(segment);
    if(n>cells)throw Error('enlarge terminal to review');
    if(used+n>cells)endLine();
    raw+=segment;current+=segment;used+=n;
  }
  if(current)endLine();
  if(lines.length)flush();
  return pages;
}
async function approve(message,screen,width,confirm){
  const {columns,rows}=screen;
  const pages=paginate(message,columns,rows,width);
  for(const [i,p] of pages.entries()){
    const title=pages.length===1?'Summon · 人工确认':
      '人工确认 '+(i+1)+'/'+pages.length+(i===pages.length-1?' · 确认':' · 继续');
    if(await confirm(title,p.display)!==true||screen.columns<columns||screen.rows<rows)return false;
  }
  return pages.length>0;
}
module.exports={paginate,approve};
