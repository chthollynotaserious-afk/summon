'use strict';
// Preloaded only in this test's offline workers. Delay the reply boundary,
// never the launch, permit, SQLite transactions or actual receipt.
const fs=require('node:fs'),path=require('node:path');
const timers=require('node:timers/promises'),sleep=timers.setTimeout;
const release=path.join(process.env.SUMMON_ROOM_HOME,'release-demo');
timers.setTimeout=async function(ms,...args){
  const result=await sleep(ms,...args);
  if(ms!==900)return result;
  const until=performance.now()+35000;
  while(!fs.existsSync(release)){
    if(performance.now()>until)throw Error('offline group timed out');
    await sleep(30);
  }
  return result;
};
