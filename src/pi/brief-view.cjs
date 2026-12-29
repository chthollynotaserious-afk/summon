'use strict';
// No remote resources, active content or model-provided markup.
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ref=n=>'<a href="#ticket-'+Number(n)+'">#'+Number(n)+'</a>';
const css=`
:root{color-scheme:light dark;--bg:#f3f2f8;--card:#fff;--ink:#252334;--muted:#605d74;--line:#dedce8;--accent:#624abb;--soft:#efebff}
@media(prefers-color-scheme:dark){:root{--bg:#15141c;--card:#21202a;--ink:#f3f0ff;--muted:#c1bed4;--line:#403d50;--accent:#c8bcff;--soft:#332e4b}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 "Microsoft YaHei UI",sans-serif;overflow-wrap:anywhere}
main{max-width:880px;margin:auto;padding:24px 18px}header{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
small,header,footer,.meta{font-size:12px;color:var(--muted)}b,a{color:var(--accent)}a{text-decoration:none}h1{font-size:22px;margin:16px 0 4px}h2,summary{font-weight:600;font-size:16px;margin:0 0 10px}p{margin:4px 0}
section,details,.metric{background:var(--card);border:1px solid var(--line);border-radius:14px;margin-top:16px;padding:18px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(135px,100%),1fr));gap:10px}.metric{padding:12px 16px}
strong{display:block;font:600 30px/1.35 "Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
svg{width:100%;height:14px;display:block;margin:12px 0;border-radius:6px}i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}
.legend{display:flex;gap:8px 16px;flex-wrap:wrap;font-size:13px}.next{background:var(--soft);border:0}summary{cursor:pointer;margin:0}
.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px;text-align:left}td,th{padding:10px 6px;border-bottom:1px solid var(--line);min-width:86px}th{color:var(--muted)}article{padding:14px 0;white-space:pre-wrap;border-bottom:1px solid var(--line)}article:target{background:var(--soft)}footer{padding:16px 0}
@media(max-width:500px){main{padding:14px 12px}section,details{padding:13px}.grid{gap:8px;grid-template-columns:repeat(2,minmax(0,1fr))}.metric{margin-top:8px}h1{font-size:20px}}
`;
function bar(entries){
  const total=entries.reduce((s,x)=>s+x[1],0);
  if(!total)return '';
  let x=0;
  return '<svg aria-hidden="true" viewBox="0 0 '+total+' 1" preserveAspectRatio="none">'+entries.map(([,v,color])=>{
    const start=x;x+=v;
    return '<rect x="'+start+'" width="'+v+'" height="1" fill="'+color+'"/>';
  }).join('')+'</svg>';
}
function render(p,chart=bar){
  const e=p.parts;
  let svg='';
  try{svg=chart(e)}catch{}
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';base-uri 'none';form-action 'none'">
<title>${esc(p.title)} · Summon</title><style>${css}</style><main>
<header><b>SUMMON　/　DESK</b><span>${esc(p.period)}　·　${esc(p.project)}　${esc(p.source)}</span></header>
<h1>${esc(p.title)}</h1><p>${esc(p.headline)}</p>
<div class="grid">${p.metrics.map(([k,v])=>'<div class="metric"><small>'+esc(k)+'</small><strong>'+esc(v)+'</strong></div>').join('')}</div>
<section><h2>${esc(p.chart)}</h2>${svg}<div class="legend">${e.map(([k,v,c])=>'<span><i style="background:'+c+'"></i>'+esc(k)+'　'+v+'</span>').join('')}</div></section>
${p.alerts.length?'<section><h2>需要处理</h2>'+p.alerts.map(x=>'<p>'+ref(x.number)+'　'+esc(x.text)+'</p>').join('')+'</section>':''}
<section class="next"><b>下一步</b><p>${esc(p.next)}</p>${p.schedule?'<p>'+esc(p.schedule)+'</p>':''}</section>
${p.conclusion?'<details><summary>结论、分歧与未核实项</summary><article>'+ref(p.conclusion.number)+'　'+esc(p.conclusion.text)+'</article></details>':''}
<details><summary>成员与工具 · ${p.rows.length} 条记录</summary><div class="scroll"><table><thead><tr><th>原单</th><th>成员</th><th>交付</th><th>工具与证据</th>${p.rows.some(x=>x.policy)?'<th>启动限制与授权</th>':''}</tr></thead><tbody>${p.rows.map(x=>'<tr><td>'+ref(x.number)+'</td><td>'+esc(x.name)+'</td><td>'+esc(x.label)+'</td><td>'+esc(x.tools)+'</td>'+(p.rows.some(y=>y.policy)?'<td>'+esc([x.policy,x.scope].filter(Boolean).join(' · ')||'未知')+'</td>':'')+'</tr>').join('')}</tbody></table></div></details>
<details><summary>材料覆盖与原单索引</summary>${p.rows.length?'<small>在原群输入 /summon show 单号 查看原始回件。提取成功不代表模型读完或已验收。</small>':'暂无记录'}${p.rows.map(x=>'<article id="ticket-'+Number(x.number)+'">'+ref(x.number)+'　'+esc(x.name)+' · '+esc(x.time)+' · '+esc(x.label)+'<br>'+esc([x.attachment||x.tools,x.extra].filter(Boolean).join('\n'))+'</article>').join('')}</details>
<footer>${esc(p.by)}　·　生成于 ${esc(p.at)}　·　仅本机快照　·　额度未采集时为未知</footer></main></html>`;
}
module.exports={render,bar};

