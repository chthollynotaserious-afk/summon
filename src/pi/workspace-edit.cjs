'use strict';
const fs=require('fs'),P=require('path'),C=require('crypto');
const {same}=require('./workspace.cjs');
const H=b=>b?C.createHash('sha256').update(b).digest('hex'):null;
const EXT=/\.(c?js|mjs|cts|mts|tsx?|jsx|json|md|css|s[ac]ss|html?|vue|py|go|rs|java|kt|c|h|cc|cpp|hpp|cs|rb|php|txt|ya?ml|toml|xml|sql)$/i;
const BAD=/(^|\/)(\.git|\.hg|\.svn|\.ssh|\.aws|\.env[^/]*|node_modules|\.npmrc|\.pypirc|id_[rde]\w*|[^/]*\.(pem|key|pfx|p12|kdbx)|[^/]*(secret|credential|password)[^/]*)(\/|$)/i;
const RES=/^(con|prn|aux|nul|clock\$|com\d|lpt\d)(\..*)?$/i;
const BOM=Buffer.from([0xef,0xbb,0xbf]);
const E=(m,x)=>{const e=new Error(m);if(x)e.result=x;throw e};
const need=c=>{if(typeof c!=='function'||c()!==true)E('unauthorized')};
const inside=(a,b)=>{const r=P.relative(a,b);return !r||!r.startsWith('..')&&!P.isAbsolute(r)};
function chk(root,p){
 if(typeof p!=='string'||!p||P.isAbsolute(p)||/[:*?"<>|\0-\x1f]/.test(p))E('bad path: '+p);
 const n=p.replace(/\\/g,'/'),s=n.split('/');
 if(s.some(x=>!x||x=='.'||x=='..'||RES.test(x)||/[. ]$/.test(x)||/~\d/.test(x)))E('bad path: '+p);
 if(BAD.test(n)||!EXT.test(n))E('denied path: '+p);
 let cur=root;
 for(let i=0;i<s.length;i++){
  cur=P.join(cur,s[i]);let st;
  try{st=fs.lstatSync(cur)}catch(e){if(e.code=='ENOENT')break;throw e}
  if(st.isSymbolicLink())E('link/junction: '+n);
  if(i<s.length-1){if(!st.isDirectory())E('not dir: '+n);if(!inside(root,fs.realpathSync.native(cur)))E('escape: '+n)}
  else{if(!st.isFile())E('not file: '+n);if(st.size>2**21)E('too large');if(st.nlink>1)E('hardlink: '+n)}
 }
 return{abs:P.join(root,...s),rel:n};
}
const rd=a=>{try{return fs.readFileSync(a)}catch(e){if(e.code=='ENOENT')return null;throw e}};
function snap(a){const b=rd(a);if(!b)return null;const st=fs.lstatSync(a,{bigint:true});return{h:H(b),ino:''+st.ino,dev:''+st.dev}}
const eq=(x,y)=>!x&&!y||!!x&&!!y&&x.h==y.h&&x.ino==y.ino&&x.dev==y.dev;
function wd(p,b){const f=fs.openSync(p,'w');try{fs.writeFileSync(f,b);fs.fsyncSync(f)}finally{fs.closeSync(f)}}
function put(a,b,h){
 const r=require('child_process').spawnSync(P.join(__dirname,'ProjectBroker.exe'),[P.dirname(a),b===null?'delete':'write',P.basename(a),h??'new'],{windowsHide:true,input:b??Buffer.alloc(0),timeout:15000});
 if(r.status!==0||H(rd(a))!==H(b))E('write conflict: '+P.basename(a));
}
const rep=(t,o,n)=>{const i=t.indexOf(o);return i<0||t.indexOf(o,i+1)>=0?null:t.slice(0,i)+n+t.slice(i+o.length)};
function edit(buf,e){
 if(e.old==null){if(buf)E('exists: '+e.path);if(typeof e.new!='string')E('bad new: '+e.path);return Buffer.from(e.new)}
 if(!buf)E('missing: '+e.path);
 if(typeof e.old!='string'||!e.old)E('bad old: '+e.path);
 const bom=buf.subarray(0,3).equals(BOM),raw=buf.subarray(bom?3:0),t=raw.toString('utf8');
 if(!Buffer.from(t).equals(raw))E('not utf8: '+e.path);
 const eol=t.includes('\r\n')?'\r\n':'\n',cv=s=>s.replace(/\r?\n/g,eol),o=cv(e.old);
 if(e.new==null){if(t!==o)E('delete needs whole-file match: '+e.path);return null}
 if(typeof e.new!='string')E('bad new: '+e.path);
 const r=rep(t,o,cv(e.new));if(r==null)E('old not found or not unique: '+e.path);
 return Buffer.concat([bom?BOM:Buffer.alloc(0),Buffer.from(r)]);
}
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

// 依赖模块内已有：same(rec) / M(dir) / recover(dir, can) / diff(dir)

const WIN = process.platform === 'win32';
const eqPath = (a, b) => (WIN ? a.toLowerCase() === b.toLowerCase() : a === b);

/**
 * 基于 SQLite 独占事务的跨进程锁。
 * 进程崩溃时 OS 自动释放文件锁，因此不存在死 PID 残留。
 * 不可重入：同一进程对同一 home 再次 lock 也会得到 ELOCKED。
 * @param {string} home 外部 home 绝对路径
 * @param {{wait?:number}} [opt] wait: 等待毫秒，默认 0（立即失败）
 * @returns {() => boolean} release，幂等；首次释放返回 true
 */
function lock(home, opt = {}) {
  if (typeof home !== 'string' || !path.isAbsolute(home)) {
    throw new TypeError('lock: home 必须是绝对路径');
  }
  const wait = Math.max(0, Number(opt.wait) | 0);
  fs.mkdirSync(home, { recursive: true });
  const db = new DatabaseSync(path.join(home, '.lock.sqlite'));
  try {
    db.exec(`PRAGMA busy_timeout=${wait}`);
    db.exec('BEGIN EXCLUSIVE');
  } catch (e) {
    try { db.close(); } catch {}
    const c = (e && typeof e.errcode === 'number') ? (e.errcode & 0xff) : -1;
    if (c === 5 || c === 6 || /SQLITE_BUSY|SQLITE_LOCKED|database is locked/i.test(String(e && e.message))) {
      const err = new Error(`lock: ${home} 已被占用`);
      err.code = 'ELOCKED';
      err.cause = e;
      throw err;
    }
    throw e;
  }
  let held = true;
  return function release() {
    if (!held) return false;
    held = false;
    try { db.exec('ROLLBACK'); } catch {}
    finally { try { db.close(); } catch {} }
    return true;
  };
}

/**
 * 重启后对单个 run 的写入恢复。只做一次回滚（经 recover），绝不重放写入或命令。
 * 不修改 g / run；由调用方按返回 kind 落状态。
 *
 * kind:
 *   'invalid'         校验不通过，未触碰任何文件（reason 说明原因）
 *   'blocked'         锁被占用或 can() 拒绝，未触碰，可稍后再调
 *   'unwritten'       未写入（无 tx / 无清单 / 全部 original）
 *   'recovered'       部分写入已完整回滚
 *   'partial'         部分恢复：回滚未完成或存在 applied/drifted 残留，需人工
 *   'written'         已落盘未签收（全部 applied）
 *   'command-unknown' run 处于 executing，命令是否执行完毕不明
 *
 * @returns {Readonly<{kind:string, reason?:string, tx:string|null, mstate?:string,
 *   rec?:object, counts?:object, items?:object[], recover?:object}>}
 */
function resumeWrite(g, run, can) {
  const res = (kind, extra = {}) =>
    Object.freeze({ kind, tx: run && typeof run.tx === 'string' ? run.tx : null, ...extra });

  // ---- 1. 纯校验（无副作用）----
  const base = g && g.meta && g.meta.patch && g.meta.patch.base;
  if (!base || base.rec == null || base.files == null || typeof base.home !== 'string') {
    return res('invalid', { reason: 'base 缺失或不完整' });
  }
  if (!path.isAbsolute(base.home)) return res('invalid', { reason: 'base.home 非绝对路径' });
  if (!run || (run.state !== 'writing' && run.state !== 'executing')) {
    return res('invalid', { reason: `run.state=${run && run.state} 不在可恢复范围` });
  }
  if (typeof can !== 'function') return res('invalid', { reason: 'can 不是函数' });

  let okRec;
  try { okRec = same(base.rec) === true; } catch (e) { return res('invalid', { reason: `same(base.rec) 抛错: ${e.message}` }); }
  if (!okRec) return res('invalid', { reason: 'base.rec 与当前项目不符' });

  if (typeof run.tx !== 'string' || !path.isAbsolute(run.tx)) {
    return res('invalid', { reason: 'run.tx 非绝对路径' });
  }
  const home = path.resolve(base.home);
  const txRoot = path.join(home, 'tx');
  const tx = path.resolve(run.tx);
  const name = path.basename(tx);
  if (!eqPath(path.dirname(tx), txRoot) || !name || name === '.' || name === '..') {
    return res('invalid', { reason: 'run.tx 不是 home/tx 的直接子目录' });
  }

  // ---- 2. 加锁，与 E.apply 互斥 ----
  let release;
  try { release = lock(home); }
  catch (e) {
    if (e && e.code === 'ELOCKED') return res('blocked', { reason: 'home 锁被占用' });
    return res('invalid', { reason: `加锁失败: ${e.message}` });
  }

  try {
    // ---- 3. tx 目录存在性 + 防 junction/symlink 逃逸 ----
    let st = null;
    try { st = fs.lstatSync(tx); } catch (e) { if (e.code !== 'ENOENT') throw e; }

    if (!st) {
      if (run.state === 'executing') return res('invalid', { reason: 'executing 但 tx 不存在，状态矛盾' });
      return res('unwritten', { reason: 'tx 目录不存在，E.apply 未开始落盘' });
    }
    if (st.isSymbolicLink() || !st.isDirectory()) {
      return res('invalid', { reason: 'run.tx 不是普通目录' });
    }
    if (!eqPath(path.dirname(fs.realpathSync(tx)), fs.realpathSync(txRoot))) {
      return res('invalid', { reason: 'run.tx 实际路径逃逸出 home/tx' });
    }

    // ---- 4. 清单归属校验：不串任务、不串项目 ----
    let m;
    try { m = M(tx); }
    catch (e) {
      if (e && e.code === 'ENOENT' && run.state === 'writing') {
        return res('unwritten', { reason: 'tx 内无清单，E.apply 未开始落盘' });
      }
      return res('invalid', { reason: `读取清单失败: ${e && e.message}` });
    }
    if (!m) {
      return run.state === 'writing'
        ? res('unwritten', { reason: 'tx 内无清单' })
        : res('invalid', { reason: 'executing 但无清单' });
    }
    if (typeof m.home !== 'string' || !eqPath(path.resolve(m.home), home)) {
      return res('invalid', { reason: '清单 home 与 base.home 不一致' });
    }
    let okM;
    try { okM = same(m.rec) === true; } catch (e) { return res('invalid', { reason: `same(m.rec) 抛错: ${e.message}` }); }
    if(m.rec.id!==base.rec.id||m.root!==base.rec.real||m.owner!==g.id)throw Error('事务归属冲突');if (!okM) return res('invalid', { reason: '清单 rec 与当前项目不符' });

    const summarize = (d) => {
      const items = (d && Array.isArray(d.items)) ? d.items : [];
      const counts = { applied: 0, original: 0, drifted: 0, other: 0 };
      for (const it of items) {
        if (it && Object.prototype.hasOwnProperty.call(counts, it.status) && it.status !== 'other') counts[it.status]++;
        else counts.other++;
      }
      return { items, counts, n: items.length, dstate: d && d.state };
    };
    const common = { mstate: m.state, rec: m.rec };

    // ---- 5a. executing：只报告，不回滚不重放 ----
    if (run.state === 'executing') {
      const s = summarize(diff(tx));
      return res('command-unknown', { ...common, counts: s.counts, items: s.items, dstate: s.dstate,
        reason: '命令执行中断，结果不明，需人工确认' });
    }

    // ---- 5b. writing ----
    let rcv;
    if (m.state === 'writing') {
      if (!can()) {
        const s = summarize(diff(tx));
        return res('blocked', { ...common, counts: s.counts, items: s.items, reason: 'can() 拒绝回滚' });
      }
      rcv = recover(tx, can, true); // 唯一一次，不重试
      const s = summarize(diff(tx));
      const clean = rcv && !rcv.conf?.length && s.n > 0 &&
        s.counts.original === s.n;
      const emptyOk = rcv && !rcv.conf?.length && s.n === 0;
      if (clean || emptyOk) {
        return res('recovered', { ...common, counts: s.counts, items: s.items, recover: rcv });
      }
      return res('partial', { ...common, counts: s.counts, items: s.items, recover: rcv,
        reason: '回滚未完成或存在残留，需人工处理' });
    }

    // 清单已离开 writing（E.apply 已完成落盘阶段），按实际文件状态归类
    const s = summarize(diff(tx));
    if (s.n > 0 && s.counts.applied === s.n) {
      return res('written', { ...common, counts: s.counts, items: s.items, reason: '已落盘，等待签收' });
    }
    if (s.n === 0 || s.counts.original === s.n) {
      return res('unwritten', { ...common, counts: s.counts, items: s.items });
    }
    return res('partial', { ...common, counts: s.counts, items: s.items,
      reason: '文件状态混合（含 drifted 或部分 applied），需人工' });
  } finally {
    release();
  }
}

const M=d=>JSON.parse(fs.readFileSync(P.join(d,'m.json'),'utf8'));
const save=(d,m)=>{const p=P.join(d,'m.json'),t=p+'~';wd(t,Buffer.from(JSON.stringify(m)));fs.renameSync(t,p)};
function load(d){d=P.resolve(d);const m=M(d);if(P.resolve(m.home,'tx',P.basename(d))!==d)E('foreign tx dir');return[d,m]}
function pending(home){
 const t=P.join(home,'tx');if(!fs.existsSync(t))return;
 for(const x of fs.readdirSync(t)){let m;try{m=M(P.join(t,x))}catch{continue}if(m.state=='writing')E('pending tx, recover first: '+P.join(t,x))}
}
// strict: the writer itself failed, so an unconfirmed item that already looks
// finished was changed by someone else and is left alone.
function back(d, m, sel, safe, can, strict) {
  if (!same(m.rec)) throw new Error('rec mismatch');
  need(can);
  const low = s => String(s).replace(/\\/g, '/').toLowerCase();
  const undone = new Set((m.undone || []).map(low));
  const pick = sel == null ? null : new Set(Array.from(sel).map(low));
  const done = [], conf = [], doneK = new Set(), confK = new Set();
  const ok = (it) => { if (!doneK.has(it.k) && !confK.has(it.k)) { doneK.add(it.k); done.push(it.rel); } };
  const bad = (it) => {
    if (doneK.has(it.k)) { doneK.delete(it.k); const j = done.indexOf(it.rel); if (j >= 0) done.splice(j, 1); }
    if (!confK.has(it.k)) { confK.add(it.k); conf.push(it.rel); }
  };
  const eq = (a, b) => a === b || (a != null && b != null && a.length === b.length && a.equals(b));
  const startsWith = (buf, p) => buf.length >= p.length && buf.subarray(0, p.length).equals(p);
  const endsWith = (buf, p) => buf.length >= p.length && buf.subarray(buf.length - p.length).equals(p);

  const items = (m.items || []).slice().sort((a, b) => b.i - a.i); // 后写的先撤
  for (const it of items) {
    if (!it || !it.intent || it.k == null) continue;
    it.k = low(it.k);
    if (undone.has(it.k) || undone.has(low(it.rel))) continue;     // 已撤销不重复处理
    if (pick && !pick.has(it.k) && !pick.has(low(it.rel))) continue;
    if (confK.has(it.k)) continue;                                  // 同文件较新项已冲突，较旧项不再动
    try {
      need(can);if(!same(m.rec))E("identity");const { abs } = chk(m.root, it.rel);
      const cur = rd(abs);
      const hc = H(cur);

      // 已处于改前状态：未落盘（intent 登记但未写）或已被还原，无需写
      if (hc === it.hb) { ok(it); continue; }

      if (strict && !it.done && hc === it.ha) { bad(it); continue; }
      // 原件
      let o = null;
      if (it.hb != null) {
        o = fs.readFileSync(P.join(d, 'o' + it.i));
        if (H(o) !== it.hb) { bad(it); continue; }
      }

      // 仍为本事务写入后的状态：精确还原
      if (hc === it.ha) {
        put(abs, o, hc);
        ok(it);
        continue;
      }

      // 用户后续又改过
      if (!safe || it.ha == null || cur == null || o == null) { bad(it); continue; }
      const n=fs.readFileSync(P.join(d,'n'+it.i)); if(!n.length||H(n)!==it.ha){bad(it);continue}
      if (n === undefined || eq(cur, n)) { bad(it); continue; }
      const pre = startsWith(cur, n), suf = endsWith(cur, n);
      let out;
      if (pre && !suf) out = Buffer.concat([o, cur.subarray(n.length)]);                   // 仅末尾追加
      else if (suf && !pre) out = Buffer.concat([cur.subarray(0, cur.length - n.length), o]); // 仅前缀追加
      else { bad(it); continue; }                                                          // 无法确定可分离
      put(abs, out, hc);
      ok(it);
    } catch (e) {
      bad(it);
    }
  }
  return { done, conf };
}

function capture(rec,home,paths){
 if(!same(rec))E('root identity changed');
 const root=rec.real,h=P.resolve(home);
 if(!P.isAbsolute(root)||inside(h,root)||inside(root,h))E('home overlaps root');
 const files={};
 for(const p of paths){const{abs,rel}=chk(root,p);files[rel.toLowerCase()]={rel,s:snap(abs)}}
 return JSON.parse(JSON.stringify({v:1,rec,home:h,files},(k,v)=>typeof v=='bigint'?''+v:v));
}
function apply(base,edits,can,dir,owner){
 need(can);if(!same(base.rec))E('root identity changed');
 const root=base.rec.real,home=base.home;
 if(inside(home,root)||inside(root,home))E('home overlaps root');
 if(!Array.isArray(edits)||!edits.length)E('no edits');
 const un=lock(home);let d,m;
 try{
  pending(home);
  for(const k in base.files){const f=base.files[k];if(!eq(snap(chk(root,f.rel).abs),f.s))E('baseline changed: '+f.rel)}
  const w=new Map();
  for(const e of edits){
   const{abs,rel}=chk(root,e&&e.path),k=rel.toLowerCase();
   if(!Object.hasOwn(base.files,k)||rel!==base.files[k].rel||!Object.hasOwn(e,"old")||!Object.hasOwn(e,"new"))E('not captured: '+rel);
   let x=w.get(k);if(!x){const b=rd(abs);if(H(b)!==(base.files[k].s?.h??null))E('capture drift');x={k,rel,abs,b,a:b,ops:[]};w.set(k,x)}
   x.a=edit(x.a,{...e,path:rel});x.ops.push({old:e.old,new:e.new});
  }
  d=dir||P.join(home,'tx',Date.now().toString(36)+'-'+C.randomBytes(4).toString('hex'));
  if(P.dirname(d)!==P.join(home,'tx'))E('foreign dir');fs.mkdirSync(P.dirname(d),{recursive:true});fs.mkdirSync(d);
  const items=[...w.values()].map((x,i)=>{
   if(x.b)wd(P.join(d,'o'+i),x.b);if(x.a)wd(P.join(d,'n'+i),x.a);
   return{i,k:x.k,rel:x.rel,hb:H(x.b),ha:H(x.a),ops:x.ops};
  });
  m={v:1,owner,root,home,rec:base.rec,state:'writing',items,t:Date.now()};save(d,m);
  for(const it of items){
   const x=w.get(it.k);
   if(!same(base.rec)||H(rd(chk(root,x.rel).abs))!==it.hb)E('changed during apply: '+it.rel);
   need(can);if(!eq(snap(x.abs),base.files[it.k].s))E('drift');
   it.intent=true;save(d,m);put(x.abs,x.a,it.hb);it.done=true;
  }
  save(d,{...m,state:'applied'});m.state='applied';return d;
 }catch(e){
  if(m&&m.state=='writing'){try{const r=back(d,m,null,false,()=>same(m.rec),true);m.state=r.conf.length?'conflict':'rolledback';m.conf=r.conf;save(d,m);e.result=r}catch(e2){e.rollbackError=e2}}
  throw e;
 }finally{un()}
}
function undo(dir,paths,can){
 need(can);const[d,m]=load(dir);
 if(!same(m.rec))E('root identity changed');
 if(m.state!=='applied'&&m.state!=='partial')E('cannot undo state '+m.state);
 const un=lock(m.home);
 try{
  const sel=paths&&paths.length?new Set(paths.map(p=>chk(m.root,p).rel.toLowerCase())):null;
  const r=back(d,m,sel,true,can);
  m.undone=[...new Set([...(m.undone||[]),...r.done])];m.conf=r.conf;
  m.state=m.undone.length>=m.items.length?'undone':'partial';save(d,m);
  const res={...r,state:m.state};if(r.conf.length)E('conflict: '+r.conf.join(', '),res);return res;
 }finally{un()}
}
function recover(dir,can,locked=false){
 need(can);const[d,m]=load(dir);const un=locked?()=>{}:lock(m.home);
 try{
  if(m.state!=='writing')return{state:m.state,done:[],conf:[]};
  if(!same(m.rec))E('root identity changed');
  const r=back(d,m,null,false,can);m.state=r.conf.length?'conflict':'rolledback';m.conf=r.conf;save(d,m);
  return{...r,state:m.state};
 }finally{un()}
}
function diff(dir){
 const[d,m]=load(dir),txt=(x,it,h)=>h?fs.readFileSync(P.join(d,x+it.i),'utf8'):null;
 return{state:m.state,items:m.items.map(it=>{
  // Replaced by a link, a folder or something too large: changed, not an error.
  let h;try{h=H(rd(chk(m.root,it.rel).abs))}catch{h=undefined}
  return{path:it.rel,op:!it.hb?'create':!it.ha?'delete':'modify',
   status:h===it.ha?'applied':h===it.hb?'original':'drifted',
   before:txt('o',it,it.hb),after:txt('n',it,it.ha)};
 })};
}
// Check a candidate against known contents without touching the disk.
function rehearse(texts,edits){
 const now=new Map([...texts].map(([k,v])=>[k.toLowerCase(),v==null?null:Buffer.from(v)]));
 for(const e of edits){
  if(!e||typeof e.path!=='string'||!Object.hasOwn(e,'old')||!Object.hasOwn(e,'new'))E('incomplete edit');
  const k=e.path.replace(/\\/g,'/').toLowerCase();
  if(!now.has(k))E('not captured: '+e.path);
  now.set(k,edit(now.get(k),e));
 }
 return now;
}
module.exports={rehearse,resumeWrite,lock,chk,capture,apply,undo,recover,diff};
