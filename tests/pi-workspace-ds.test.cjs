const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),p=require('node:path'),cp=require('node:child_process');
const P=require('../src/pi/workspace.cjs'),E=require('../src/pi/workspace-edit.cjs');
const rd=(d,f)=>fs.readFileSync(p.join(d,f),'utf8'),wr=(d,f,s)=>fs.writeFileSync(p.join(d,f),s);
const git=(d,...a)=>cp.execFileSync('git',a,{cwd:d,encoding:'utf8',stdio:'pipe'});
function proj(d,tag){
 fs.mkdirSync(p.join(d,'src'),{recursive:true});
 wr(d,'package.json','{"name":"same","version":"0.6.0"}\n');
 wr(d,'Cargo.toml','[package]\nname = "same"\nversion = "0.5.0"\n');
 wr(d,'src/app.js',`const tag = "${tag}";\nmodule.exports = tag;\n`);
 git(d,'init','-q');git(d,'config','user.email','t@e.test');git(d,'config','user.name','T');git(d,'add','.');git(d,'commit','-qm','init');
 wr(d,'package.json','{"name":"same","version":"0.6.1-staged"}\n');git(d,'add','package.json');
 wr(d,'Cargo.toml','[package]\nname = "same"\nversion = "0.5.1-dirty"\n');
}
test('project06 isolation conflict undo', {skip: process.platform !== 'win32' && 'requires Windows ProjectBroker'},async t=>{
 const root=fs.realpathSync.native(fs.mkdtempSync(p.join(os.tmpdir(),'项目06-')));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:50}));
 const ta='TAG_A_0601',tb='TAG_B_0601',pa='Cargo.toml',ja='src/app.js';
 const a=p.join(root,'中文甲','同名'),b=p.join(root,'中文乙','同名'),ha=p.join(root,'外部主页','甲'),hb=p.join(root,'外部主页','乙');
 fs.mkdirSync(ha,{recursive:true});fs.mkdirSync(hb,{recursive:true});
 proj(a,ta);proj(b,tb);
 const paths=['package.json','Cargo.toml','src/app.js'];
 const baseA=E.capture(await P.ident(a),ha,paths),baseB=E.capture(await P.ident(b),hb,paths);
 const oldA=rd(a,ja),oldCargo=rd(a,pa),oldPkg=rd(a,'package.json'),oldB=rd(b,ja),oldBCargo=rd(b,pa);
 const idx=fs.readFileSync(p.join(a,'.git','index'));
 const edA=[{path:pa,old:'version = "0.5.1-dirty"',new:'version = "0.5.2-tx"'},{path:ja,old:ta,new:'TAG_A_TX_0602'}];
 assert.throws(()=>E.apply(baseA,edA,()=>false));
 assert.equal(rd(a,ja),oldA);assert.equal(rd(a,pa),oldCargo);
 const tx=E.apply(baseA,edA,()=>true);
 assert.ok(p.isAbsolute(tx)&&fs.statSync(tx).isDirectory());
 assert.equal(rd(a,ja),`const tag = "TAG_A_TX_0602";\nmodule.exports = tag;\n`);
 assert.equal(rd(a,pa),'[package]\nname = "same"\nversion = "0.5.2-tx"\n');
 assert.equal(rd(a,'package.json'),oldPkg);
 assert.equal(rd(b,ja),oldB);assert.equal(rd(b,pa),oldBCargo);
 assert.throws(()=>E.apply(baseA,edA,()=>true));
 const drift=oldB+'\n// 漂移\n';wr(b,ja,drift);
 assert.throws(()=>E.apply(baseB,[{path:ja,old:tb,new:'TAG_B_TX'}],()=>true));
 assert.equal(rd(b,ja),drift);
 assert.throws(()=>E.undo(tx,paths,()=>false));
 assert.equal(rd(a,ja),`const tag = "TAG_A_TX_0602";\nmodule.exports = tag;\n`);
 E.undo(tx,paths,()=>true);
 assert.equal(rd(a,ja),oldA);assert.equal(rd(a,pa),oldCargo);assert.equal(rd(a,'package.json'),oldPkg);
 assert.deepEqual(fs.readFileSync(p.join(a,'.git','index')),idx);
 assert.match(git(a,'diff','--cached','--name-only'),/package\.json/);
 assert.equal(git(a,'show',':package.json'),'{"name":"same","version":"0.6.1-staged"}\n');
 try{E.undo(tx,paths,()=>true)}catch{}
 assert.equal(rd(a,ja),oldA);assert.equal(rd(b,ja),drift);
});
