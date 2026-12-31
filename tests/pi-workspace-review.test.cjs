'use strict';
// Each case reproduces one confirmed finding of the independent review.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),test=require('node:test'),assert=require('node:assert/strict'),cp=require('node:child_process');
const temp=n=>fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),n)));
const home=process.env.SUMMON_ROOM_HOME=temp('review06-');process.env.SUMMON_WORKSPACE_HOME=temp('review06r-');
const P=require('../src/pi/workspace.cjs'),E=require('../src/pi/workspace-edit.cjs'),T=require('../src/pi/workspace-task.cjs'),X=require('../src/pi/workspace-group.cjs');
const made=[home,process.env.SUMMON_WORKSPACE_HOME];
test.after(()=>{for(const d of made)fs.rmSync(d,{recursive:true,force:true})});
const project=files=>{const d=temp('review06p-');made.push(d);for(const [f,s] of Object.entries(files)){fs.mkdirSync(path.dirname(path.join(d,f)),{recursive:true});fs.writeFileSync(path.join(d,f),s)}return d};
const win={skip:process.platform!=='win32'};
const gitExe=[process.env.SUMMON_GIT,P.findTool('git.exe')].find(f=>f&&fs.existsSync(f));

test('opening a repository never starts programs named in its settings',{skip:!gitExe},()=>{
 process.env.SUMMON_GIT=gitExe;
 const d=project({'a.txt':'one\n','.gitattributes':'*.txt filter=x\n'}),git=(...a)=>cp.execFileSync(gitExe,['-c','user.name=t','-c','user.email=t@example.invalid',...a],{cwd:d,stdio:'pipe'});
 git('init','-q');git('add','-A');git('commit','-qm','x');
 fs.writeFileSync(path.join(d,'a.txt'),'two\n');
 assert.deepEqual(T.git(d),[' M a.txt']);
 const mark=path.join(d,'ran').replaceAll('\\','/');
 git('config','filter.x.clean','sh -c "echo ran > \''+mark+'\'; cat"');
 assert.equal(T.git(d),'Git UNKNOWN');assert.equal(fs.existsSync(mark),false);
});

test('an unreadable or replaced file is reported as changed, not as an error',win,()=>{
 const d=project({'a.js':'one'}),base=E.capture(P.ident(d),home,['a.js']),tx=E.apply(base,[{path:'a.js',old:'one',new:'two'}],()=>true);
 fs.rmSync(path.join(d,'a.js'));fs.mkdirSync(path.join(d,'a.js'));
 assert.equal(E.diff(tx).items[0].status,'drifted');
});

test('a write whose final record cannot be saved is taken back',win,()=>{
 const d=project({'a.js':'one'}),base=E.capture(P.ident(d),home,['a.js']),rename=fs.renameSync;
 let hit=0;
 fs.renameSync=(a,b)=>{if(b.endsWith('m.json')&&JSON.parse(fs.readFileSync(a)).state==='applied'&&!hit++)throw Error('disk full');return rename(a,b)};
 try{assert.throws(()=>E.apply(base,[{path:'a.js',old:'one',new:'two'}],()=>true),/disk full/)}finally{fs.renameSync=rename}
 assert.equal(hit,1);assert.equal(fs.readFileSync(path.join(d,'a.js'),'utf8'),'one');
});

test('reported failures count even when the exit code is zero',()=>{
 assert.match(X.outcome({code:0,summary:['ℹ pass 3','ℹ fail 2']}),/^失败/);
 assert.match(X.outcome({code:0,summary:['test result: ok. 2 passed; 0 failed','test result: ok. 3 passed; 0 failed']}),/通过 5，失败 0/);
});

test('files holding other credential forms are refused before sending',()=>{
 for(const s of ['postgres://admin:hunter2@db/app','Authorization: Basic YWRtaW46aHVudGVyMg==','open("/home/someone/x")']){
  const d=project({'a.js':s});assert.throws(()=>X.grant(d,{files:'a.js',sub:'.',tasks:'-'}),/隐私或凭据/,s);
 }
 const ok=project({'a.js':'// see https://example.com/users/list and ./home/page.js\nimport x from "../home/page.js"'});
 assert.ok(X.grant(ok,{files:'a.js',sub:'.',tasks:'-'}));
});

test('a failure is returned only to the author whose whole path it names',()=>{
 const g=(sub,...f)=>({meta:{patch:{sub}},items:f.map((x,i)=>({id:'p'+i,text:JSON.stringify([{path:x,old:'a',new:'b'}])}))});
 const two=g('packages/app','lib/b.js','packages/app/src/lib/b.js');
 assert.equal(X.culprit(two,'error in src/lib/b.js:3'),'p1');
 assert.equal(X.culprit(two,'at ./lib/b.js:3'),'p0');
 assert.equal(X.culprit(g('.','a.js','b.js'),'a.json failed'),null);
 assert.equal(X.culprit(g('.','a.js','b.js'),'a.js and b.js'),null);
});
test('quoted wording reaches the author exactly and never names a member',()=>{
 const A=require('../src/pi/assignments.cjs'),list=[{name:'work',target:'ds',route:'d',free:true},{name:'review',target:'claude',route:'c',free:true}].map(x=>({...x,aliases:A.aliases(x)}));
 const say='DS 修改文字：“保存位置（点“选择…”）：”改为“视频保存到：”，按钮"选择…"改为"更改…"。Claude 独立盲审「让 DS 修改」这句。';
 const {parts}=A.parse(say,list);
 assert.deepEqual(parts.map(x=>x.seat),['work','review']);
 assert.ok(!parts.some(x=>x.ask.includes('\uFFFC')));
 assert.match(parts[0].ask,/改为“视频保存到：”，按钮"选择…"改为"更改…"/);assert.match(parts[1].ask,/「让 DS 修改」/);
 const desk=A.parse('@Desk DS 修改“甲”为“乙”，Claude 独立盲审。',list);
 assert.equal(desk.parts[0].ask,'修改“甲”为“乙”');
});
