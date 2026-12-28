'use strict';
// Standalone reader: never import into the controller. Only a validated
// balance record can leave this process. No shell or PowerShell policy.
const {execFileSync}=require('node:child_process');
const {join}=require('node:path');
const https=require('node:https');

function credential(){
  const data=execFileSync(join(process.env.SystemRoot,'System32','reg.exe'),
    ['query','HKCU\\Environment','/v','DEEPSEEK_API_KEY'],
    {windowsHide:true,stdio:['ignore','pipe','ignore'],encoding:'utf8',timeout:2000,maxBuffer:8192});
  const value=/^\s*DEEPSEEK_API_KEY\s+REG_(?:EXPAND_)?SZ\s+([!-~]{1,1024})\s*$/mi.exec(data)?.[1];
  if(!value)throw Error();
  return value;
}
function query(currency){
  if(!['USD','CNY'].includes(currency))throw Error();
  const req=https.get('https://api.deepseek.com/user/balance',
    {headers:{Authorization:'Bearer '+credential()},timeout:8000},res=>{
      res.on('error',fail);
      if(res.statusCode!==200)return fail();
      let body='';
      res.setEncoding('utf8');
      res.on('data',s=>{body+=s;if(body.length>16384)fail()});
      res.once('end',()=>{
        try{
          const x=JSON.parse(body),rows=x.balance_infos.filter(row=>row.currency===currency);
          if(typeof x.is_available!=='boolean'||rows.length!==1)throw Error();
          const amount=rows[0].total_balance;
          if(typeof amount!=='string'||!/^\d{1,8}(?:\.\d{1,6})?$/.test(amount))throw Error();
          process.stdout.write(JSON.stringify({currency,balance:x.is_available?amount:'0',at:Date.now()}));
        }catch{fail()}
      });
    });
  req.once('timeout',fail).once('error',fail);
}
function fail(){process.exit(1)}
try{query(process.argv[2])}catch{fail()}
