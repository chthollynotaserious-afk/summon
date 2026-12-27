'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
process.env.SUMMON_ROOM_HOME=fs.mkdtempSync(path.join(os.tmpdir(),'pi-rc3-tree-'));
const u=require('../src/pi/usage.cjs');
const now=Date.UTC(2026,8,15,13),base={target:'codex',session:'front',source:'summon',at:now-1000,phase:'execute'};
const write=(project,localId,task,total,extra={})=>u.record({...base,project,localId,task,tokens:{total},...extra});
const report=(project,task,scope=task?'task':'project',extra={})=>u.query({project,scope,task,
  timezone:'UTC',now,session:'front',details:true,...extra});
const total=(project,task,scope)=>report(project,task,scope).metrics.total.full;
test('an explicit root owns its branch even when another root alone has the named ancestor',()=>{
  const p='late';
  write(p,'a','step',31,{root:'A',parent:'A'});
  write(p,'b','leaf',13,{root:'B',parent:'step'});
  write(p,'d','detail',7,{parent:'leaf'});
  assert.equal(total(p,'A'),31);assert.equal(total(p,'B'),20);
  assert.equal(total(p,'A','overhead'),31);assert.equal(total(p),51);
  write(p,'c','step',52,{root:'B',parent:'B'});
  assert.equal(total(p,'A'),31);assert.equal(total(p,'B'),72);assert.equal(total(p),103);
});
test('local, event and cumulative IDs are scoped to project during workspace grouping',()=>{
  const workspace=['east','west'];
  for(const [i,p] of workspace.entries()){
    write(p,'same','check',13+10*i,{root:'R',parent:'R',eventId:'event'});
    for(const [n,v] of [2,9].entries())write(p,'seq'+n,'check',v+i,
      {mode:'cumulative',sequence:n+1,stream:'common',root:'R',parent:'R'});
    assert.equal(total(p,'R'),22+11*i);
  }
  for(const scope of ['today','week']){
    const q=report('east',null,scope,{workspace});
    assert.equal(q.calls,6);assert.equal(q.pending,0);assert.equal(q.metrics.total.full,55);
  }
  assert.equal(report('east',null,'default',{workspace}).metrics.total.full,22);
  const native={provider:'example',account:'one',callId:'unique'};
  for(const p of workspace)write(p,'shared','different',8,native);
  const both=report('east',null,'today',{workspace});
  assert.equal(both.pending,1);assert.equal(both.metrics.total.known,55);
  assert.equal(both.metrics.total.full,'UNKNOWN','same native ID cannot be counted twice');
});
test('one call with two parents remains in the independent ledger and never transfers another 50',()=>{
  const p='disputed';write(p,'a','root',30);
  write(p,'b','child',20,{parent:'root'});write(p,'b','child',20,{parent:'other'});
  write(p,'c','child',50,{parent:'root'});
  for(const scope of ['task','overhead']){
    const yes=report(p,'root',scope),no=report(p,'other',scope);
    assert.equal(yes.calls,2);assert.equal(yes.metrics.total.known,80);
    assert.equal(no.calls,0);assert.equal(no.metrics.total.known,'UNKNOWN');
    for(const q of [yes,no]){
      assert.equal(q.pending,1);assert.equal(q.allocationPending,1);assert.equal(q.countDisputes,0);
      assert.equal(q.metrics.total.full,'UNKNOWN');assert.match(u.format(q),/归属待核/);
    }
  }
  for(const scope of ['session','project','default','today']){
    const q=report(p,null,scope);
    assert.equal(q.allocationPending,1);assert.equal(q.ledger.calls,3);
    assert.equal(q.ledger.total.full,100);assert.equal(q.metrics.total.known,80);
    assert.equal(q.unallocated.total.known,20);assert.equal(q.metrics.total.full,'UNKNOWN');
  }
  write(p,'b','child',20,{parent:'root',revision:1});
  assert.equal(total(p,'root'),100);assert.equal(report(p,'other').pending,0);
  assert.equal(report(p).ledger.total.full,100);assert.equal(report(p).allocationPending,0);
});
test('a branch cannot use a contradictory parent that is a verified independent root',()=>{
  const p='peer';
  write(p,'a','A',10,{root:'A'});write(p,'b','B',20,{root:'B'});
  write(p,'c','item',7,{root:'B',parent:'A'});
  for(const [task,n] of [['A',10],['B',20]]){
    const q=report(p,task);assert.equal(q.metrics.total.known,n);assert.equal(q.allocationPending,1);
  }
  assert.equal(report(p).ledger.total.full,37);
  write(p,'c','item',7,{root:'B',parent:'B',revision:1});
  assert.equal(total(p,'A'),10);assert.equal(total(p,'B'),27);
});
test('orphan links recover after out-of-order parent registration, without swallowing cycles or nested summaries',()=>{
  const p='orphan';
  write(p,'a','root',11,{root:'root'});
  write(p,'b','leaf',9,{parent:'intermediate',phase:'rework'});
  assert.equal(total(p,'root'),11);assert.equal(report(p).orphanLinks,1);assert.equal(total(p),20);
  write(p,'c','intermediate',5,{parent:'root'});
  write(p,'d','leaf',2,{parent:'intermediate',attempt:2,state:'failed'});
  write(p,'rollup','root',27,{mode:'aggregate'});
  assert.equal(report(p).orphanLinks,0);
  assert.equal(total(p,'root'),27);assert.equal(report(p,'root').calls,4);
  write(p,'cy1','one',3,{parent:'two'});write(p,'cy2','two',8,{parent:'one'});
  write(p,'cy3','loop',12,{parent:'loop'});
  for(const name of ['one','two','loop']){
    const q=report(p,name);assert.equal(q.calls,0);assert.ok(q.allocationPending>0);assert.equal(q.metrics.total.full,'UNKNOWN');
  }
  assert.equal(report(p).ledger.total.full,50);assert.equal(total(p,'root'),27);
  write(p,'cy2','two',8,{parent:'root',revision:1});
  assert.equal(total(p,'root'),38);assert.equal(total(p,'one'),3);
  assert.equal(report(p).ledger.total.full,50);
});
test('fixed permutations of retries, disputed parents, explicit roots and summary reconcile exactly once',()=>{
  let seed=0x524333;
  for(let i=0;i<18;i++){
    const p='perm'+i;
    const items=[['a','A',30,{root:'A',phase:'plan'}],['b','sub',20,{parent:'A'}],
      ['b','sub',20,{parent:'B'}],['c','sub',50,{parent:'A'}],['d','leaf',13,{parent:'sub',root:'C'}],
      ['e','sub',7,{parent:'A',phase:'rework',attempt:2}],['f','A',107,{mode:'aggregate'}]];
    for(let n=items.length-1;n>0;n--){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const k=seed%(n+1);
      [items[n],items[k]]=[items[k],items[n]]}
    for(const item of items)write(p,...item);
    const before=report(p,'A');
    assert.equal(before.metrics.total.known,87);assert.equal(report(p,'B').calls,0);
    assert.equal(total(p,'C'),13);assert.equal(report(p).ledger.total.known,120);
    write(p,'b','sub',20,{parent:'A',revision:1});
    for(const item of items)write(p,...item);
    const q=report(p,'A','overhead');
    assert.equal(q.metrics.total.full,107);assert.equal(q.coordination.percent,28.04);
    assert.equal(q.calls,4);assert.equal(report(p,'B').pending,0);assert.equal(total(p),120);
  }
});
test('an explicitly rooted nested lookup cannot follow an identically named intermediate in another root',()=>{
  const p='nested';
  for(const [root,parent,a,b] of [['A','partA',10,2],['B','partB',90,7]]){
    write(p,'base'+root,parent,4,{root,parent:root});
    write(p,'middle'+root,'step',a,{root,parent});
    write(p,'detail'+root,'deep',b,{root,parent:'step'});
  }
  assert.equal(total(p,'partA'),16);assert.equal(total(p,'partB'),101);
  assert.equal(total(p,'A'),16);assert.equal(total(p,'B'),101);
  assert.equal(total(p),117);
});
test('explicit cyclic parent edges do not certify allocations, and correction restores the rooted chain',()=>{
  const p='nested-cycle';
  write(p,'r','R',9,{root:'R'});
  write(p,'x','X',15,{parent:'Y',root:'R'});
  write(p,'y','Y',19,{parent:'X',root:'R'});
  const q=report(p,'R');assert.equal(q.allocationPending,2);
  assert.equal(q.metrics.total.known,9);assert.equal(report(p).ledger.total.full,43);
  write(p,'x','X',15,{parent:'R',root:'R',revision:1});
  assert.equal(total(p,'R'),43);assert.equal(total(p,'X'),34);
});
test('conflicting start links wait for an explicit higher revision matching one observed owner',()=>{
  const p='starts';
  for(const parent of ['A','B'])write(p,'same','child',0,{state:'running',parent});
  write(p,'same','child',47,{parent:'A'});
  assert.equal(report(p,'A').allocationPending,1);assert.equal(report(p,'B').allocationPending,1);
  assert.equal(report(p).ledger.total.full,47);
  write(p,'same','child',47,{parent:'C',revision:1});
  assert.equal(report(p).allocationPending,1);
  write(p,'same','child',47,{parent:'B',revision:2});
  assert.equal(total(p,'B'),47);assert.equal(report(p,'A').pending,0);
});
test('mixed roots, delayed parents and five task levels keep all 16 interior suffix sums',()=>{
  const chain=[['A',3],['C',7],['D',8],['E',50],['F',19]];
  for(let mask=0;mask<16;mask++){
    const p='lineage'+mask;
    const inputs=chain.map(([key,n],i)=>[p,key,key,n,i===0?{}:{parent:chain[i-1][0],
      ...(mask&(1<<(i-1))?{root:'A'}:{})}]);
    for(const a of mask%2?inputs:inputs.reverse())write(...a);
    for(const [i,[name]] of chain.entries()){
      const sum=chain.slice(i).reduce((v,[,n])=>v+n,0);
      for(const scope of ['task','overhead']){
        const q=report(p,name,scope);
        assert.equal(q.metrics.total.full,sum,mask+' task '+name);
        assert.equal(q.calls,chain.length-i);assert.equal(q.pending,0);
      }
    }
    assert.equal(report(p).ledger.total.full,87);
  }
});
test('a missing scoped parent never links its explicitly rooted child to the other branch',()=>{
  for(const explicit of [false,true]){
    const p='missing-parent-'+explicit;
    write(p,'a','A',3);write(p,'b','B',5);
    write(p,'c','C',7,{parent:'A',...(explicit?{root:'A'}:{})});
    write(p,'d','D',50,{parent:'C',root:'B'});
    assert.equal(total(p,'A'),10);assert.equal(total(p,'B'),55);
    assert.equal(total(p,'C'),7);assert.equal(total(p,'D'),50);
    assert.equal(report(p,'B').orphanLinks,1);assert.equal(report(p).ledger.total.full,65);
    write(p,'c2','C',9,{root:'B',parent:'B'});
    assert.equal(total(p,'A'),10);assert.equal(total(p,'B'),64);
    assert.equal(report(p).orphanLinks,0);assert.equal(report(p).ledger.total.full,74);
  }
});
test('a mixed implicit and anchored cycle remains unassigned until one edge is corrected',()=>{
  const p='cycle-mixed';
  write(p,'a','A',3);
  write(p,'x','X',13,{parent:'Y',root:'A'});
  write(p,'y','Y',17,{parent:'X'});
  write(p,'z','Z',19,{parent:'Y'});
  assert.equal(report(p,'A').metrics.total.known,3);
  assert.equal(report(p,'A').metrics.total.full,'UNKNOWN');
  assert.equal(report(p).ledger.total.full,52);
  write(p,'x','X',13,{parent:'A',root:'A',revision:1});
  assert.equal(total(p,'A'),52);assert.equal(total(p,'X'),49);assert.equal(total(p,'Y'),36);
});
test('one root with retries that do and do not repeat the root is still a single chain',()=>{
  const p='mixed-retry';
  write(p,'a','A',3);write(p,'c','C',7,{parent:'A'});
  write(p,'d','D',8,{parent:'C'});write(p,'retry','D',2,{parent:'C',root:'A',attempt:2});
  write(p,'e','E',50,{parent:'D'});
  for(const [task,sum] of [['A',70],['C',67],['D',60],['E',50]])assert.equal(total(p,task),sum);
  assert.equal(report(p).allocationPending,0);
});
test('a disputed-only parent leaves its implicit descendants unallocated without losing the ledger',()=>{
  const p='pending-branch';
  write(p,'a','A',3);write(p,'b','B',5);
  for(const parent of ['A','B'])write(p,'c','C',7,{parent});
  write(p,'d','D',8,{parent:'C'});write(p,'e','E',50,{parent:'D'});
  assert.equal(report(p).ledger.total.full,73);assert.equal(report(p).unallocated.total.known,65);
  for(const [task,n] of [['A',3],['B',5]]){
    const q=report(p,task);assert.equal(q.metrics.total.known,n);
    assert.equal(q.allocationPending,3);assert.equal(q.metrics.total.full,'UNKNOWN');
  }
  write(p,'c','C',7,{parent:'B',revision:1});
  assert.equal(total(p,'A'),3);assert.equal(total(p,'B'),70);
  assert.equal(report(p).allocationPending,0);assert.equal(report(p).ledger.total.full,73);
});
test('a rooted task cannot be its own descendant',()=>{
  const p='backedge';
  write(p,'a','A',3);write(p,'c','C',7,{parent:'A'});
  write(p,'loop','A',50,{root:'A',parent:'C'});
  assert.equal(report(p,'A').metrics.total.known,10);
  assert.equal(report(p,'A').allocationPending,1);
  assert.equal(report(p).ledger.total.full,60);
  write(p,'loop','A',50,{root:'A',revision:1});assert.equal(total(p,'A'),60);
});

// Only corrections that actually carry a relationship may replace it.
test('partial meter revisions retain the confirmed allocation and both disputed branches in either order',()=>{
  for(const [i,parents,decision] of [[0,['north']],[1,['north','south']],[2,['north','south'],'south']]){
    for(const reverse of [false,true]){
      const p='allocation-'+i+reverse;
      write(p,'n','north',3);write(p,'s','south',5);
      const updates=parents.map(parent=>({parent}));
      if(decision)updates.push({parent:decision,revision:1});
      updates.push({revision:2,tokens:{input_tokens:32}});
      for(const patch of reverse?updates.reverse():updates)write(p,'packing','packing',50,patch);
      const pending=Number(i===1);
      for(const [name,sum] of [['north',i===0?53:3],['south',i===2?55:5]]){
        for(const scope of ['task','overhead']){
          const r=report(p,name,scope);
          assert.equal(r.metrics.total.known,sum);
          assert.equal(r.allocationPending,pending);
          assert.equal(r.pending,pending);
        }
      }
      const v=report(p);
      assert.equal(v.ledger.total.full,58);assert.equal(v.ledger.calls,3);
      assert.equal(v.unallocated.total.known,pending?50:'UNKNOWN');
    }
  }
});
test('a count patch cannot erase root, session, phase, bytes or an earlier correction of competing starts',()=>{
  const p='supplement';
  write(p,'n','north',3);write(p,'s','south',5);
  for(const parent of ['north','south'])write(p,'x','x',null,{state:'running',parent,phase:'plan'});
  write(p,'x','x',50,{parent:'north',revision:1});
  write(p,'x','x',50,{revision:2,tokens:{input:20}});
  write(p,'y','y',7,{root:'south',phase:'review',flagship:true,bytes:150});
  write(p,'y','y',7,{session:undefined,phase:undefined,revision:1,tokens:{output:7}});
  assert.equal(total(p,'north'),53);assert.equal(total(p,'south'),12);
  const front=report(p,null,'session');
  assert.equal(front.metrics.total.full,65);
  assert.equal(front.phases.find(x=>x.phase==='review').flagship.metrics.total.full,7);
  assert.equal(front.metrics.bytes.known,150);
  assert.equal(front.coordination.metrics.total.full,50);
});
test('sparse corrections preserve root qualification of a reused child and allow explicit re-rooting',()=>{
  const p='sparse-root';
  for(const root of ['A','B'])write(p,'node'+root,'node',3,{parent:root,root});
  write(p,'x','x',50,{parent:'node',root:'B'});
  write(p,'x','x',50,{revision:1,tokens:{input:2}});
  assert.equal(total(p,'A'),3);assert.equal(total(p,'B'),53);
  write(p,'x','x',50,{revision:2,root:'x'});
  assert.equal(total(p,'A'),3);assert.equal(total(p,'B'),3);assert.equal(total(p,'x'),50);
  assert.equal(report(p).ledger.total.full,56);
});
test('a disputed amount never removes a confirmed parent edge or revives an older allocation',()=>{
  for(const order of ['count-only','explicit-child','resolved-first','start-resolved'])for(const reverse of [false,true]){
    const p='count-link-'+order+reverse;
    write(p,'a','A',11,{phase:'plan'});write(p,'b','B',17);
    const events=[[23,{parent:'A'}],[29,{parent:order==='resolved-first'?'B':'A'}]];
    if(order==='start-resolved')for(const parent of ['A','B'])events.push([0,{state:'running',parent}]);
    if(order.endsWith('resolved')||order==='resolved-first')events.push([0,{
      revision:1,parent:'A',tokens:{input:9},session:undefined,phase:undefined,timeBasis:'receipt'}]);
    for(const [n,m] of reverse?events.reverse():events)write(p,'x','X',n,{...m,background:true});
    write(p,'y','Y',31,{parent:'X',...(order==='explicit-child'?{root:'A'}:{})});
    for(const scope of ['task','overhead']){
      const a=report(p,'A',scope),b=report(p,'B',scope);
      assert.equal(a.metrics.total.known,42,order);assert.equal(a.metrics.total.full,'UNKNOWN');
      assert.equal(a.pending,1);assert.equal(a.countDisputes,1);
      assert.equal(b.metrics.total.full,17);assert.equal(b.pending,0);
    }
    const ledger=report(p);
    assert.equal(ledger.ledger.total.known,59);assert.equal(ledger.ledger.total.full,'UNKNOWN');
    assert.equal(ledger.allocationPending,0);assert.equal(ledger.orphanLinks,0);
    assert.equal(total(p,null,'session'),59);
    write(p,'x','X',23,{revision:2,background:true});
    assert.equal(total(p,'A'),65);assert.equal(total(p,'B'),17);assert.equal(total(p),82);
  }
});
test('allocation and counts can be settled separately while ambiguous descendants stay unassigned',()=>{
  for(const allocationFirst of [true,false]){
    const p='split-dispute-'+allocationFirst;
    write(p,'a','A',11);write(p,'b','B',17);
    write(p,'x','X',23,{parent:'A'});write(p,'x','X',29,{parent:'B'});
    write(p,'y','Y',31,{parent:'X'});
    const both=report(p);assert.equal(both.ledger.total.known,59);
    assert.equal(both.allocationPending,2);assert.equal(both.unallocated.total.known,31);
    const corrections=[{parent:'A',tokens:{input:9}},{tokens:{total:23}}];
    if(!allocationFirst)corrections.reverse();
    for(const [i,extra] of corrections.entries()){
      write(p,'x','X',0,{...extra,revision:i+1,session:undefined,phase:undefined});
      if(i===0){
        const a=report(p,'A'),b=report(p,'B');
        assert.equal(a.metrics.total.known,allocationFirst?42:11);
        assert.equal(a.countDisputes,allocationFirst?1:0);
        assert.equal(a.allocationPending,allocationFirst?0:2);
        assert.equal(b.pending,allocationFirst?0:2);
        assert.equal(report(p).ledger.total.known,allocationFirst?59:82);
      }
    }
    assert.equal(total(p,'A'),65);assert.equal(total(p,'B'),17);assert.equal(total(p),82);
  }
});

test('a recorded parent with two competing assignments is pending, not absent from the ledger',()=>{
  for(const reverse of [false,true]){
    const p='parent-warning-'+reverse;
    write(p,'a','A',2);write(p,'b','B',3);write(p,'d','D',15,{parent:'C'});
    assert.equal(report(p).orphanLinks,1);assert.match(u.format(report(p)),/父记录缺失 1 次/);
    const [first,last]=reverse?['B','A']:['A','B'];
    write(p,'c','C',11,{parent:first});assert.equal(report(p).orphanLinks,0);
    write(p,'c','C',11,{parent:last});
    const q=report(p);
    assert.equal(q.ledger.total.full,31);assert.equal(q.unallocated.total.known,26);
    assert.equal(q.allocationPending,2);assert.equal(q.orphanLinks,0);
    assert.match(u.format(q),/归属待核 2 次/);assert.doesNotMatch(u.format(q),/父记录缺失/);
    assert.equal(report(p,'A').metrics.total.known,2);assert.equal(report(p,'B').metrics.total.known,3);
    write(p,'c','C',11,{parent:'B',revision:1});
    assert.equal(total(p,'A'),2);assert.equal(total(p,'B'),29);
    assert.equal(report(p).ledger.total.full,31);assert.equal(report(p).allocationPending,0);
    assert.equal(report(p).orphanLinks,0);
  }
});

test('a root label never borrows a namesake child with an implicit or explicit different owner',()=>{
  const orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  for(const [i,order] of orders.entries())for(const child of [false,true])for(const anchor of [false,true]){
    const p='shared-owner-'+i+child+anchor;
    const input=[['r','Rosin',17,{}],['c','Glass',29,{parent:'Rosin',...(child?{root:'Rosin'}:{})}],
      ['g','Glass',53,anchor?{root:'Glass'}:{}]];
    for(const n of order)write(p,...input[n]);
    for(const scope of ['task','overhead']){
      const a=report(p,'Rosin',scope),b=report(p,'Glass',scope);
      assert.deepEqual([a.metrics.total.full,a.calls,b.metrics.total.full,b.calls],[46,2,53,1],p);
      assert.equal(a.pending+b.pending,0,p);
    }
    assert.equal(report(p).ledger.total.full,99);
  }
});
test('only a true root narrows the alias, a missing parent and indirect retry keep their own amounts',()=>{
  const p='root-or-child';
  write(p,'c','Glass',29,{parent:'Maple'});write(p,'g','Glass',53);
  assert.equal(total(p,'Maple'),29);assert.equal(total(p,'Glass'),53);
  assert.equal(report(p).orphanLinks,1);
  write(p,'r','Rose',17);write(p,'m','Maple',11,{parent:'Rose'});
  write(p,'retry','Glass',31,{parent:'Maple',attempt:2});
  for(const [name,n] of [['Rose',88],['Maple',71],['Glass',53],[undefined,141]])assert.equal(total(p,name),n,name);
  const q='child-only';
  write(q,'r','Rose',17);write(q,'m','Moss',53);
  write(q,'left','Glass',29,{parent:'Rose'});write(q,'right','Glass',41,{parent:'Moss'});
  for(const [name,n] of [['Rose',46],['Moss',94],['Glass',70],[undefined,140]])assert.equal(total(q,name),n,name);
});
test('a namesake descendant stays unallocated until resolved and parent corrections never duplicate charges',()=>{
  const p='namesake-correct';
  write(p,'r','Rosin',17);write(p,'g','Glass',53,{root:'Glass'});
  for(const parent of ['Rosin','Oak'])write(p,'c','Glass',29,{parent});
  assert.equal(report(p).allocationPending,1);assert.equal(report(p).ledger.total.full,99);
  write(p,'c','Glass',29,{parent:'Rosin',revision:1});
  assert.equal(total(p,'Glass'),53);assert.equal(total(p,'Rosin'),46);
  write(p,'p','Paper',41,{parent:'Glass'});
  assert.equal(report(p,'Glass').metrics.total.known,53);
  assert.equal(report(p,'Rosin').metrics.total.known,46);
  assert.equal(report(p).ledger.total.full,140);assert.equal(report(p).unallocated.total.full,41);
  write(p,'p','Paper',41,{parent:'Glass',root:'Glass',revision:1});
  assert.equal(total(p,'Glass'),94);assert.equal(total(p,'Rosin'),46);
  assert.equal(report(p).ledger.total.full,140);assert.equal(report(p).allocationPending,0);
});
test('a metering dispute stays with the independent owner even if its child is named after another root',()=>{
  for(const explicit of [true,false]){
    const p='namesake-count'+explicit;
    write(p,'g','Glass',53,{root:'Glass'});write(p,'a','A',17);
    const parent={parent:'A',...(explicit?{root:'A'}:{})};
    for(const n of [29,30])write(p,'c','Glass',n,parent);
    assert.equal(report(p,'A').countDisputes,1);
    assert.equal(report(p,'Glass').countDisputes,0);
    assert.equal(total(p,'Glass'),53);
    write(p,'c','Glass',29,{...parent,revision:1});
    assert.equal(total(p,'Glass'),53);assert.equal(total(p,'A'),46);assert.equal(total(p),99);
  }
});

test('a qualified aggregate checks only its own subtree even beside another root or branch with the same name',()=>{
  for(const other of ['independent','branch'])for(const explicit of [true,false])for(const missing of [true,false]){
    const p='summary-'+other+explicit+missing,amount=missing?53:5,roll=missing?41:29;
    const owner={parent:'Rosin',...(explicit?{root:'Rosin'}:{})};
    write(p,'aggregate','Glass',roll,{...owner,mode:'aggregate'});
    write(p,'detail','Glass',29,owner);
    write(p,'root','Rosin',17);
    write(p,'other','Glass',amount,other==='independent'?{root:'Glass'}:{root:'Ash',parent:'Ash'});
    const known=46+amount;
    for(const scope of ['project','session','today','week','default','task','overhead']){
      const scoped=scope==='task'||scope==='overhead',v=report(p,scoped?'Rosin':undefined,scope);
      assert.equal(v.calls,scoped?2:3);assert.equal(v.metrics.total.known,scoped?46:known);
      assert.equal(v.unverifiedAggregates,Number(missing),p+scope);
      assert.equal(v.metrics.total.full,missing?'UNKNOWN':scoped?46:known);
      if(!scoped)assert.equal(v.ledger.total.full,missing?'UNKNOWN':known);
    }
    assert.equal(total(p,other==='independent'?'Glass':'Ash'),amount);
    write(p,'aggregate','Glass',29,{...owner,mode:'aggregate',revision:1});
    assert.equal(total(p),known);assert.equal(report(p).unverifiedAggregates,0);
  }
});
test('filter amounts by session and period but keep the complete graph when verifying a root or a nested summary',()=>{
  for(const window of ['time','session'])for(const task of ['R','I'])for(const amount of [29,38]){
    const p='summary-window-'+window+task+amount;
    write(p,'top','R',0);
    write(p,'mid','I',9,{parent:'R',...(window==='time'?{at:now-9*86400000}:{session:'other'})});
    write(p,'child','C',29,{parent:'I'});
    write(p,'roll',task,amount,{mode:'aggregate',root:'R',...(task==='I'?{parent:'R'}:{})});
    assert.equal(total(p),38);assert.equal(total(p,'R'),38);
    for(const scope of window==='time'?['default','today','week']:['session']){
      const v=report(p,undefined,scope);
      assert.equal(v.orphanLinks,0);assert.equal(v.metrics.total.known,29);
      assert.equal(v.unverifiedAggregates,Number(amount>29),p+scope);
      assert.equal(v.ledger.total.full,amount>29?'UNKNOWN':29);
    }
  }
});
test('an aggregate cannot use a different immediate parent inside one root and a late retry fills only its own gap',()=>{
  const p='summary-sibling';
  write(p,'r','R',1);write(p,'a','A',2,{parent:'R'});write(p,'b','B',3,{parent:'R'});
  write(p,'l','Child',7,{parent:'A',root:'R'});write(p,'m','Child',13,{parent:'B',root:'R'});
  write(p,'roll','Child',12,{mode:'aggregate',parent:'A',root:'R'});
  const v=report(p);assert.equal(v.calls,5);assert.equal(v.metrics.total.known,26);
  assert.equal(v.unverifiedAggregates,1);assert.equal(total(p,'R'),'UNKNOWN');
  write(p,'again','Child',5,{parent:'A',root:'R',attempt:2});
  assert.equal(report(p).unverifiedAggregates,0);assert.equal(total(p),31);
  assert.equal(report(p).excludedAggregates,1);
});
