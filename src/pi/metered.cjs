'use strict';
// All amounts are millionths of one currency. No floating point addition or FX.
const {tx,hash,check}=require('../store.cjs');
const fs=require('node:fs'),path=require('node:path');
const helper=path.resolve(__dirname,'../../scripts/deepseek-balance.cjs');
const ttl=60000;
const digest=()=>hash(fs.readFileSync(helper));
function money(value){
  check(typeof value==='string'&&/^\d{1,8}(?:\.\d{1,6})?$/.test(value),'金额请填写非负数字，最多六位小数。');
  const [whole,fraction='']=value.split('.');
  return Number(whole)*1e6+Number(fraction.padEnd(6,'0'));
}
function policy(x){
  check(x&&Object.keys(x).every(k=>['account','currency','floor','rate','source'].includes(k))&&
    typeof x.account==='string'&&/^[a-z][a-z0-9_]{0,19}$/.test(x.account)&&
    ['USD','CNY'].includes(x.currency)&&['manual','deepseek'].includes(x.source),'请核对计费账户代号、币种和余额来源。');
  const {account,currency,source}=x;
  const floor=money(x.floor===''||x.floor===undefined?currency==='USD'?'5':'':x.floor);
  const rate=x.rate===''||x.rate===undefined?null:money(x.rate);
  check(rate===null?currency==='USD':rate>0,'人民币需填写每千 token 估价，单价必须大于零。');
  return {account,currency,floor,rate,source,...(source==='deepseek'?{digest:digest()}:{})};
}
const account=m=>'pi:funds:'+hash(JSON.stringify([m.account,m.currency]));
const held=x=>Object.values(x.holds).reduce((n,h)=>n+h.amount,0);
function cost(m,prompt){
  // Upper estimate for input plus an output allowance. This is not a provider invoice.
  const n=m.rate===null?250000:Math.ceil((Buffer.byteLength(prompt)+8192)/1000)*m.rate;
  check(Number.isSafeInteger(n)&&n>0,'预留金额超出范围');return n;
}
function display(m,x){
  const value=x&&!x.failed&&x.source===m.source&&(m.source==='manual'||Date.now()-x.at<ttl)?(x.amount-held(x))/1e6:'未知';
  return '按量付费 · '+m.account+' · '+m.currency+' '+value+' · 底线 '+m.floor/1e6+' · '+
    (m.source==='manual'?'估算，请到服务商核对':'DeepSeek 实际读取，已扣预留')+' · '+(x?.at?new Date(x.at).toLocaleString():'时间未知');
}
const label=m=>m?tx(get=>display(m,get(account(m)))):'';
function update(m,reading,since=Date.now()){
  const now=Date.now();
  check(reading&&reading.currency===m.currency&&Number.isSafeInteger(reading.at)&&
    reading.at<=now&&now-reading.at<ttl,'余额过期或币种不符');
  const amount=money(reading.balance);
  tx((get,put)=>{
    const k=account(m),old=get(k);
    check(!old||old.at<=reading.at,'余额已更新');
    check(!old||old.source===m.source||!held(old),'仍有原账户预留。');
    const holds=Object.fromEntries(Object.entries(old?.holds||{}).filter(([,h])=>!h.end||h.end>=since));
    put(k,{amount,at:reading.at,holds,source:m.source});
  });
}
function read(m){
  check(process.platform==='win32'&&m.digest===digest(),'余额查询程序已变化');
  check(['USD','CNY'].includes(m.currency),'余额币种无效');
  return new Promise((resolve,reject)=>{
    require('node:child_process').execFile(process.execPath,['--no-addons',helper,m.currency],
      {env:{SystemRoot:process.env.SystemRoot},windowsHide:true,timeout:12000,maxBuffer:256,encoding:'utf8'},
      (err,s)=>{try{
        if(err||m.digest!==digest())throw Error();
        const x=JSON.parse(s);
        if(Object.keys(x).sort().join()!=='at,balance,currency')throw Error();
        resolve(x);
      }catch{reject(Error('余额查询不可用'))}});
  });
}
async function refresh(m,query=read){
  const since=Date.now();
  try{update(m,await query(m),since)}
  catch{
    tx((get,put)=>{const k=account(m),old=get(k);if(old&&old.at<=since)put(k,{...old,failed:true})});
    throw Error('余额读取失败，未派发。请到服务商核对。');
  }
}
function reserve(get,put,m,id,prompt){
  const k=account(m),x=get(k),amount=cost(m,prompt);
  check(x&&!x.failed&&x.source===m.source,'余额未知，请在 CLI 详情核对余额。');
  check(m.source==='manual'||Date.now()>=x.at&&Date.now()-x.at<ttl,'余额已过期，请重新读取。');
  check(!x.holds[id]&&x.amount-held(x)-amount>=m.floor,'余额不足，扣除预留将低于底线，未派发。');
  x.holds[id]={amount};put(k,x);
  return {key:k,amount,floor:m.floor,description:display(m,x)};
}
function permits(get,j){
  if(!j.funds)return true;
  const x=get(j.funds.key);
  return !!x&&!x.failed&&x.holds[j.id]?.amount===j.funds.amount&&x.amount-held(x)>=j.funds.floor&&
    (x.source==='manual'||Date.now()>=x.at&&Date.now()-x.at<ttl);
}
function settle(get,put,j){
  if(!j.funds)return;
  const k=j.funds.key,x=get(k),h=x?.holds[j.id];
  if(!h)return;
  if(!j.dispatched)delete x.holds[j.id];
  else if(x.source==='manual'){x.amount-=h.amount;delete x.holds[j.id]}
  else h.end=Date.now();
  put(k,x);
}
module.exports={money,policy,label,display,account,cost,update,refresh,reserve,permits,settle};
