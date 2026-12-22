chrome.runtime.onMessage.addListener((data,sender)=>{
 if(sender.frameId!==0||!sender.tab||sender.id!==chrome.runtime.id)return;
 const u=new URL(sender.url);
 if(!((u.origin==='https://claude.ai'&&u.pathname.startsWith('/code')&&data.provider==='claude')||
      (u.origin==='https://antigravity.google.com'&&data.provider==='agy')))return;
 fetch('http://127.0.0.1:47631/cloud-view',{method:'POST',redirect:'error',credentials:'omit',
  referrerPolicy:'no-referrer',signal:AbortSignal.timeout(3000),headers:{'Content-Type':'application/json','X-Summon-View':'1'},
  body:JSON.stringify(data)}).catch(()=>{});
});
