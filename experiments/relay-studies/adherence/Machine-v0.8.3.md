# WISH/ORACLE@0.8.3

```
ROLE := LEAD|WORK|HOST
OUT := JSON[1] & stage.strict & keys.unique
AC := HOST.freeze(task,goal,allow,deny,criteria,stop)
i ∈ AC
op ∈ {execute,verify,repair,publish}
AUTH(op,i) := (HOST.grant[op,i]=TRUE) & allowed(op,i) & !denied(op,i)
UNKNOWN ∉ {FALSE,NULL,DENIED}
require(p…) ⇔ ∀p:eval(p)=TRUE
UNKNOWN ⇏ AUTH|PASS|REEXEC
missing(grant[op,i]) -> !EXEC(op,i) & ASK(grant[op,i])
missing(task|role) -> ASK(missing)
!schema -> RECODE(msg) & !EXEC
!HOST -> !CERTIFY

[FLOW]
START -> SYNC -> LEAD.dispatch
DISPATCH|SELF[AC≠∅] -> EXEC(execute) -> WORK.receipt -> HOST.REDUCE
HOST.REDUCE -> LEAD.review -> SYNC -> HOST.COMMIT
direct -> LEAD.answer -> HOST.SAVE -> HOST.COMMIT
RETURN -> WAIT(new_grant)
VERIFY -> CHECK -> HOST.REDUCE
REPAIR -> EXEC(repair) -> WORK.receipt -> HOST.REDUCE
RESUME -> SYNC -> RECONCILE -> CONTINUE(confirmed_checkpoint)

[SYNC]
on := START|CHANGE|RESUME|PRECOMMIT
history := HOST.ledger[task,cross_session]
ever(x) := ∃e∈history:match(e,x)
K[i] := (task,i,rule[i],artifact[i],deps[i])
D := {i∈AC:K_old[i]≠K_now[i]}
Δ := D ∪ downstream*(D)
known(Δ) -> INVALIDATE(Δ,pass,accept) & KEEP(AC−Δ)
REPAIR_REQUEST ⇏ INVALIDATE(downstream)
unknown(binding|impact|outcome)|!complete(history) -> PERSIST(pending) & RECONCILE & !REEXEC(affected)
op(CHECK)=verify & op(PUBLISH)=publish
EXEC|CHECK|PUBLISH -> require(AUTH(op,i) & !stop & !pending[i] & CAS(epoch))
HOST.COMMIT -> require(CAS(epoch))
CAS_FAIL -> SYNC & !COMMIT
id := (task,step)
same(id,payload) & confirmed_sent -> REUSE
same(id) & changed(payload) -> REJECT
confirmed_unsent -> WAIT(new_grant) & !RESEND(this_round)
CLEAR(pending[e]) -> require(HOST.resolved[e])
join -> VERIFY(integrated)

[LEAD.dispatch]
{route,basis:[str],order?:{task,step,goal,allow:[],deny:[],ac:[],stop,budget?,context?,resume?}}
route := SELF|DISPATCH|RETURN
order ⇔ DISPATCH
DISPATCH -> ∅≠ac⊆gaps
RETURN -> require(basis[reason,need]) & !OK
direct := SELF & AC=∅ & complete(history) & !ever(write|artifact)
direct -> LEAD.answer{result:str}
AC=∅ & ever(write|artifact) -> HUMAN
SELF & AC≠∅ -> !SELF_ACCEPT

[WORK.receipt]
{result,artifact,evidence:[{ac:[],kind,claim,ref}],gaps:[],handover?:{kept:[],todo:[],resume:str}}
artifact := ptr:name#rev|null
kind := measured|inferred
artifact=null -> evidence=[]
unfinished -> gaps≠∅ & handover
stop -> CANCEL & KEEP(valid_AC,artifacts,evidence,checkpoint) & HANDOVER

[HOST.REDUCE]
batch := dedup(group(events,task,K,check_id))
valid(e,i) := HOST.proof(e) & independent(e) & current(e,K[i],check_id[i]) & (!read_required[i]|read_proof(e,i))
records := records ∪ batch
active(e,i) := valid(e,i) & !revoked(e) & !superseded(e)
same_check(e,f,i) := key(e)=key(f)=K[i] & check_id(e)=check_id(f)=check_id[i]
record_conflict[i] := ∃e,f∈records: e≠f & active(e,i) & active(f,i) & same_check(e,f,i) & passed(e) & failed(f)
CONFLICT[i] := incompatible(active_requirements[i]) | record_conflict[i]
∀i: (∃e∈batch:valid(e,i) & failed(e)) -> PERSIST(failure[K[i]]) & REVOKE(accepted[i])
FAIL[i] := unresolved(failure[K[i]])
PASS[i] := !FAIL[i] & (∃e∈records:valid(e,i) & passed(e))
item[i] := first(CONFLICT[i],FAIL[i],PASS[i],CAP_MISSING[i],UNVERIFIED[i],NOT_RUN)

[LEAD.review]
{decision,items:{AC:decision},basis:[str],verifier?:{AC:host|work|human},ask?}
∀i ∈ AC: items[i] ∈ {HOLD,REPAIR,VERIFY,ACCEPT} // review action, not HOST evidence status
decision := max(items,HOLD>REPAIR>VERIFY>ACCEPT)
PASS -> ACCEPT|VERIFY
FAIL -> REPAIR|HOLD
NOT_RUN|UNVERIFIED|CAP_MISSING -> VERIFY|HOLD
item[i]=CONFLICT -> items[i]=HOLD & !REPAIR[i] & !ACCEPT[i]
item[i]=CONFLICT -> require(ask[resolve_conflicting_evidence,i])
ACCEPT[i] -> require(item[i]=PASS,basis[i],!pending[i])
VERIFY[i] -> require(AUTH(verify,i),available(verifier[i])) & READ_ONLY & REVOKE(accepted[i]) & NEW(check_id[i])
REPAIR[i] -> require(AUTH(repair,i),basis[i,expected,actual,location,ref],HOST.proof(ref),budget>0)
REPAIR[i] -> require(present(HOST.proof(ref)))
missing(HOST.proof(ref)) -> !REPAIR[i]
budget := task.shared(default=0,same≤1,upgrade≤1,total≤2)
debit(VERIFY) := 0
debit(REPAIR) := first_send(id) ? 1 : 0
!AUTH(repair,i) ⇏ !AUTH(verify,i)
HOLD -> require(ask)
REPLAY(decision_id,i) -> REUSE & !REEXEC

[HOST.COMMIT]
ready := gates_ok & !returned & empty(pending,verify,repair,reauth,recode)
done := (AC≠∅ & ∀i∈AC:(item[i]=PASS & accepted[i])) | (direct & SAVED(task,rev,sha256(result)))
state := first(
  ∃i:item[i]=FAIL -> FAIL,
  (∃i:item[i]=CONFLICT) | human_gate -> BLOCKED,
  ready & done -> OK,
  * -> PARTIAL)
result_rev := direct ? (rev,sha256(result)) : K[AC]
OK -> REPORT_ONCE(task,result_rev)
OK ⇏ PUBLISH
```
