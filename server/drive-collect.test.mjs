import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const root=process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'summon-receive-'));
const {run}=await import('./cloud.mjs');
const {collectFromDrive}=await import('./drive-collect.mjs');
const bytes=Buffer.from('UEsDBBQAAAAAAFC+lV1DvrfoAQAAAAEAAAAFAAAAYS50eHRhUEsDBBQAAAAAAFC+lV3Mifx2RwAAAEcAAAAKAAAAU0hBMjU2U1VNU2NhOTc4MTEyY2ExYmJkY2FmYWMyMzFiMzlhMjNkYzRkYTc4NmVmZjgxNDdjNGU3MmI5ODA3Nzg1YWZlZTQ4YmIgIGEudHh0UEsBAhQAFAAAAAAAUL6VXUO+t+gBAAAAAQAAAAUAAAAAAAAAAAAAAIABAAAAAGEudHh0UEsBAhQAFAAAAAAAUL6VXcyJ/HZHAAAARwAAAAoAAAAAAAAAAAAAAIABJAAAAFNIQTI1NlNVTVNQSwUGAAAAAAIAAgBrAAAAkwAAAAAA','base64');
const sha=b=>createHash('sha256').update(b).digest('hex');
const id='verified',session='session_12345678901234',session_verified=true;
const pin={id,session,session_verified};
const file={id:'mockDriveFile1',title:id+'.zip',parent_ids:['mockFolder1'],size:String(bytes.length),sha256_checksum:sha(bytes),shared:false,trashed:false};
const q={...pin,authorized:true,file,folder_id:'mockFolder1',pinned_sha256:sha(bytes)};
const folder=path.join(root,'folder');
const collect=(x=q)=>collectFromDrive(folder,x);
fs.mkdirSync(folder);
fs.writeFileSync(path.join(folder,file.title),bytes);
test('only a confirmed final for the same job and private pinned file is eligible',async()=>{
 const row=await run({...pin,action:'track'});
 await assert.rejects(collect(),/verified_final_required/);
 await run({...pin,action:'observe',observation:'final',source:'web'});
 await assert.rejects(collect({...q,session:session+'z'}),/verified_final_required/);
 await assert.rejects(collect({...q,folder_id:'wrongFolder1'}),/drive_mismatch/);
 await assert.rejects(collect({...q,pinned_sha256:'0'.repeat(64)}),/drive_mismatch/);
 for(const extra of [{shared:true},{trashed:true},{size:'0'},{title:'../fail.zip'},{parent_ids:[]}]){
   await assert.rejects(collect({...q,file:{...file,...extra}}));
 }
 const bad=Buffer.from('bad zip'),wrong={...file,title:'invalid.zip',sha256_checksum:sha(bad),size:String(bad.length)};
 fs.writeFileSync(path.join(folder,wrong.title),bad);
 await assert.rejects(collect({...q,pinned_sha256:sha(bad),file:wrong}),/manifest_verification_failed/);
 assert.deepEqual(fs.readdirSync(row.inbox),[]);
 assert.equal((await run({...pin,action:'status'})).files.length,0);
});
test('repeated collection is idempotent and preserves verified bytes, terminal state and source',async()=>{
 for(let i=0;i<2;i++)assert.deepEqual(await collect(),{id,drive_id:file.id,ok:true,sha256:sha(bytes),bytes:bytes.length,manifest:'SHA256SUMS',matched:1,files:1,source:'drive',state:'final'});
 const row=await run({...pin,action:'status'});
 assert.ok(row.closed);
 assert.deepEqual(fs.readFileSync(row.files[0].path),bytes);
 assert.deepEqual(fs.readFileSync(path.join(folder,file.title)),bytes);
 assert.equal(row.files.length,1);
 const other=Buffer.from('different');
 await assert.rejects(collect({...q,pinned_sha256:sha(other),file:{...file,sha256_checksum:sha(other),size:String(other.length)}}),/archive_conflict/);
});
test('only a Windows mount source may have zero links, never the inbox or a multi-link file',async t=>{
 const original=fs.lstatSync;
 let count=0,source=true;
 t.mock.method(fs,'lstatSync',function(f,...args){
  const st=original(f,...args);
  if(path.basename(f)===file.title && (path.dirname(f)===folder)===source)st.nlink=count;
  return st;
 });
 if(process.platform==='win32')assert.equal((await collect()).files,1);
 else await assert.rejects(collect(),/invalid_file/);
 count=2;
 await assert.rejects(collect(),/invalid_file/);
 source=false;count=0;
 await assert.rejects(collect(),/invalid_file/);
});
