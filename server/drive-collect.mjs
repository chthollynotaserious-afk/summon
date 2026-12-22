// Private Drive → local verification cache. CLI only, never exposes arbitrary
// filesystem access through MCP. The caller supplies fresh Drive connector
// metadata, an independent pinned digest and a verified original session.
// No provider/network calls, no extraction and no changes to cloud job state.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {z} from 'zod';
import {schema,run} from './cloud.mjs';
import work from '../src/work.cjs';
import store from '../src/store.cjs';
const {check,hash,root,tx}=store;
const token=z.string().regex(/^[a-zA-Z0-9_-]{10,150}$/);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
const request=z.strictObject({
 id:z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/),
 session:z.string().regex(/^(session_|cse_)[A-Za-z0-9_-]{12,128}$/),
 session_verified:z.literal(true),authorized:z.literal(true),
 folder_id:token,pinned_sha256:digest,
 file:z.strictObject({id:token,title:z.string(),parent_ids:z.array(token).length(1),
    shared:z.literal(false),trashed:z.literal(false),sha256_checksum:digest,
    size:z.string().regex(/^[1-9][0-9]{0,7}$/)})
});
function directory(p){
 const stat=fs.lstatSync(p);
 check(stat.isDirectory()&&!stat.isSymbolicLink(),'invalid_directory');
}
function regular(file,length,source=false){
 const st=fs.lstatSync(file);
 // Drive for desktop reports zero links on its Windows virtual volume.
 const virtualSource=source&&process.platform==='win32'&&st.nlink===0;
 check(st.isFile()&&!st.isSymbolicLink()&&(st.nlink===1||virtualSource)&&st.size===length,'invalid_file');
}
export async function collectFromDrive(folder,input){
 const q=request.parse(input),f=q.file,len=Number(f.size);
 check(f.parent_ids[0]===q.folder_id && f.sha256_checksum===q.pinned_sha256,'drive_mismatch');
 check(path.isAbsolute(folder)&&!folder.startsWith('\\\\'),'absolute_mounted_directory_required');
 check(len<=64*1024*1024&&/\.zip$/i.test(f.title),'zip_required');
 const task=schema.parse({action:'collect',id:q.id,session:q.session,session_verified:true,artifact:f.title,sha256:q.pinned_sha256});
 const key='cloud:'+hash(q.id);
 const r=tx(get=>{const row=get(key);check(work.current(get,row?.ref),'stale_scope');return row},true);
 check(r?.session===q.session&&r.closed===true&&r.observed?.state==='final','verified_final_required');
 check(!r.expected || r.expected.artifact===f.title&&r.expected.sha256===q.pinned_sha256,'pinned_conflict');
 check(!r.files.some(x=>x.name===f.title&&x.sha256!==q.pinned_sha256),'archive_conflict');
 const base=path.join(root,'cloud',hash(q.id)),inbox=path.join(base,'inbox');
 for(const p of [folder,root,path.join(root,'cloud'),base,inbox])directory(p);
 const file=path.join(folder,f.title);
 regular(file,len,true);
 let audit;
 try{
   const verifier=fileURLToPath(new URL('../src/verify_delivery.py',import.meta.url));
   audit=JSON.parse(execFileSync(process.platform==='win32'?'python':'python3',
     ['-I','-B','-X','utf8',verifier,file,q.pinned_sha256],
     {windowsHide:true,timeout:45000,maxBuffer:16384,stdio:['ignore','pipe','pipe'],encoding:'utf8'}));
 }catch{throw Error('manifest_verification_failed')}
 check(audit.ok&&audit.sha256===q.pinned_sha256&&audit.bytes===len&&audit.matched>0,'audit_failed');
 regular(file,len,true);
 const b=fs.readFileSync(file);
 check(b.length===len&&hash(b)===q.pinned_sha256,'source_changed');
 const dest=path.join(inbox,f.title);
 try{fs.writeFileSync(dest,b,{flag:'wx',mode:0o600})}
 catch(e){if(e.code!=='EEXIST')throw e}
 regular(dest,len);
 check(hash(fs.readFileSync(dest))===q.pinned_sha256,'inbox_conflict');
 const result=await run(task);
 const accepted=result.files.find(x=>x.name===f.title && x.sha256===q.pinned_sha256);
 check(accepted?.bytes===len,'archive_not_confirmed');
 return {id:q.id,drive_id:f.id,...audit,files:result.files.length,source:'drive',state:result.effective_state};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
   const data=JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,''));
   console.log(JSON.stringify(await collectFromDrive(process.argv[2],data)));
 }catch(e){
   const error=e instanceof z.ZodError?'invalid_receipt':/^[a-z_]{2,48}$/.test(e.message)?e.message:'check_receipt_and_original';
   console.log(JSON.stringify({ok:false,error}));process.exitCode=1;
 }
}
