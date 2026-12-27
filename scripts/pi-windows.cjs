#!/usr/bin/env node
'use strict';
// Standalone, user-initiated approval only. No route, plugin or GUI action
// calls this tool. Review does not execute a client or read a login store.
const fs=require('node:fs');
const win=require('../src/pi/windows-text.cjs');
const [op,proof,...extra]=process.argv.slice(2);
try{
  if(op==='fingerprint'&&!proof){
    console.log(win.fingerprint(fs.readFileSync(0,'utf8').trim()));
  }else if(op==='review'&&!proof){
    console.log('Local read-only review · text only · subscription and overage settings require a separate check.');
    console.log('No old Windows approval is inherited. Verify the paths, profile, account hash, arguments and project.');
    console.log(JSON.stringify(win.inspect().review,null,2));
  }else if(op==='trust'&&proof&&!extra.length){
    win.trust(proof);
    console.log('Windows review approved. Start a fresh live core and confirm the original review slots.');
  }else if(op==='revoke'&&!proof){
    win.revoke();
    console.log('Windows approval removed. Already sent turns stay with their original tickets.');
  }else throw Error('usage');
}catch(e){
  const safe=/^(?:invalid Windows |Windows required|absolute Windows |review the current Windows |invalid client |keep clients |client links |shell clients |use a fixed external script)/;
  console.error(safe.test(e.message)?e.message:e.code==='EEXIST'?'Existing approval. Revoke it before changing the mapping.':
    'Check SUMMON_PI_CONFIG, SUMMON_PI_WINDOWS, private paths and syntax. Use fingerprint (stdin), review, trust SHA256 or revoke.');
  process.exitCode=2;
}
