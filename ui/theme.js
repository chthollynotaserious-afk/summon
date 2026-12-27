'use strict';
(()=>{
  const root=document.documentElement,system=matchMedia('(prefers-color-scheme: dark)');
  const key='summon.theme';
  let preference;
  try{preference=localStorage.getItem(key)}catch{}
  function apply(value){
    const dark=value==='dark'||(value!=='light'&&system.matches);
    root.dataset.theme=dark?'dark':'light';
    const toggle=document.getElementById('theme');
    if(!toggle)return;
    const label=dark?'切换到白天模式':'切换到黑夜模式';
    toggle.title=label;toggle.setAttribute('aria-label',label);
    toggle.onclick=()=>{
      preference=dark?'light':'dark';
      try{localStorage.setItem(key,preference)}catch{}
      apply(preference);
    };
  }
  apply(preference);
  system.addEventListener('change',()=>apply(preference));
  window.addEventListener('storage',event=>{
    if(event.key===key){preference=event.newValue;apply(preference)}
  });
})();
