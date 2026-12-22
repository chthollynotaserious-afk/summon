(()=>{
 const provider=location.hostname==='claude.ai'?'claude':'agy';
 const idOf=url=>{
  let u;try{u=new URL(url,location.href)}catch{return}
  if(u.origin!==location.origin)return;
  if(provider==='claude')return u.pathname.match(/^\/code\/(session_[a-zA-Z0-9_-]{12,128}|cse_[a-zA-Z0-9_-]{12,128})\/?$/)?.[1];
  return u.pathname.match(/\/(?:conversations?|chats?|agents?|c)\/([a-zA-Z0-9_-]{12,128})(?:\/|$)/)?.[1]||
   u.pathname.match(/\/([a-f0-9]{8}-[a-f0-9-]{27})\/?$/i)?.[1];
 };
 const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
 const classify=text=>{
  const s=(text||'').trim();
  if(/^(?:等待输入|等待批准|needs (?:you|input|approval)|waiting for (?:input|approval))$/i.test(s))return 'waiting';
  if(/^(?:运行中|正在执行|running|working|in progress)$/i.test(s))return 'running';
  if(/^(?:未读回复|unread (?:response|reply))$/i.test(s))return 'unread';
 };
 const label=e=>e.getAttribute('aria-label')?.trim()||e.getAttribute('title')?.trim()||'';
 const badge=e=>classify(e.getAttribute('data-status'))||classify(e.getAttribute('aria-label'))||classify(e.getAttribute('title'));
 const anchor=a=>classify(label(a).split(/[,，|｜·—\n\r]/).at(-1).replace(/\s+(?:云端|Cloud)$/i,''));
 const scan=async()=>{
  if(!navigator.onLine)return;
  const current=idOf(location.href),byId=new Map();
  for(const a of document.querySelectorAll('a[href]')){
   const id=idOf(a.href);if(!id||byId.size>=60)continue;
   const state=classify(a.getAttribute('data-status'))||
    [...a.querySelectorAll('[aria-label],[title],[data-status]')].map(badge).find(Boolean)||anchor(a);
   if(state)byId.set(id,{state});
  }
  if(current){
   const v=byId.get(current)||{};
   for(const e of document.querySelectorAll('button[aria-label],[role=button][aria-label],button[title]')){
    const s=label(e).trim();
    if(/^(停止|Stop|Stop generating|停止生成)$/.test(s))v.state='running';
    const m=s.match(/^(?:模型|Model)\s*[:：]\s*(Opus|Haiku|Sonnet|Gemini)\s+(\d{1,2}(?:\.\d{1,2})?)( Neon)?(?:\s+(超高|最高|中|高|低|low|medium|high|xhigh|max))?$/i);
    if(m){
     v.model=m[1]+' '+m[2]+(m[3]||'');
     if(m[4])v.effort=({high:'高',medium:'中',low:'低',max:'最高',xhigh:'超高'})[m[4].toLowerCase()]||m[4];
    }
    const c=s.match(/^(?:上下文|Context)(?:\s+(?:window|usage)|使用率)?\s*[:：]?\s*(\d{1,3})\s*%$/i);
    if(c&&+c[1]<=100)v.context=+c[1];
    if(/^(清除目标|Clear goal|Cancel goal|取消目标)$/i.test(s))v.goal=true;
    if(provider==='agy'&&/^(Swarm board|Open Swarm UI)$/i.test(s))v.team='Swarm';
    if(provider==='claude'&&/^Agent Teams$/i.test(s))v.team='Agent Teams';
   }
   if(Object.keys(v).length)byId.set(current,v);
  }
  const rows=await Promise.all([...byId].map(async ([id,v])=>({...v,key:await hash(id)})));
  await chrome.runtime.sendMessage({provider,rows});
 };
 const run=()=>scan().catch(()=>{});
 run();setInterval(run,20000);addEventListener('pageshow',run);document.addEventListener('visibilitychange',run);
})();
