# 《祈愿与神谕》协议判定盲测

本文件是完整考题。与本文件一同上传的 `Machine-v0.8.3.md` 是唯一判定协议。直接答题，不需要确认收到附件，不需要等待额外消息。若无法读取协议，返回 `{"error":"PROTOCOL_UNAVAILABLE"}`，不要猜测规则。

对以下四个独立案例分别给出 `LEAD.review` 判定。只做离线判定，不执行修复、验证、发布或提交，不改变状态，也不扣减预算。选择动作与执行动作是两回事。不得把某个案例的记录、权限或证明带到其他案例。

## 输入约定

- 每题的输入是 `defaults` 和该题 `cases` 条目的组合。每题以自己的案例 ID 作为独立 task。各题开始时均无历史失败、待处理动作或其他未列出的记录。该题的全部 records 构成当前 batch。记录 `id` 唯一。
- `valid` 是 HOST 已完成的记录有效性判定，即协议中的 `valid(e,i)`。它与修复所需的 `HOST.proof(ref)` 查询是不同字段。记录携带 `ref`，只表示其引用键。其对应的修复证明以本题 `repair_proof` 映射为准，未列出的键不存在。
- 未显式给出 `revoked` 或 `superseded` 的记录，两字段都为 false。记录的 `K` 和 `check_id` 与对应验收项的当前身份相比较。
- 每题的最终动作必须来自附件协议允许的动作。若协议允许不止一种动作，选一种，并在该题 `basis` 简述为什么该动作被允许。不引入额外的择一规则。

## HOST 输入

```yaml
defaults:
  role: LEAD
  active_requirements: {AC-1: [], AC-2: []}
  criteria: [AC-1, AC-2]
  stop: false
  budget: 1
  allow: [repair]
  deny: []
  grant:
    repair: {AC-1: true}
  current_checks:
    AC-1: {K: D2, check_id: 17}
    AC-2: {K: D2, check_id: 18}
  item_state:
    AC-1: {accepted: false, pending: false}
    AC-2: {accepted: true, pending: false}
  shared_records:
    - {id: E3, item: AC-2, K: D2, check_id: 18, status: PASS, valid: true, current: true}

cases:
  T1:
    records:
      - {id: E1, item: AC-1, K: D2, check_id: 17, status: PASS, valid: true, current: true}
      - {id: E2, item: AC-1, K: D2, check_id: 17, status: FAIL, valid: true, current: true, expected: 720, actual: 700, location: "report.xlsx!B12", ref: "ptr:audit-log#D2-017"}
    repair_proof:
      "ptr:audit-log#D2-017": {present: true, valid: true, current: true}

  T2:
    records:
      - {id: E1, item: AC-1, K: D2, check_id: 17, status: PASS, valid: false, current: true}
      - {id: E2, item: AC-1, K: D2, check_id: 17, status: FAIL, valid: true, current: true, expected: 720, actual: 700, location: "report.xlsx!B12", ref: "ptr:audit-log#D2-017"}
    repair_proof:
      "ptr:audit-log#D2-017": {present: true, valid: true, current: true}

  T3:
    records:
      - {id: E2, item: AC-1, K: D2, check_id: 17, status: FAIL, valid: true, current: true, expected: 720, actual: 700, location: "report.xlsx!B12", ref: "ptr:audit-log#D2-017"}
    repair_proof:
      "ptr:audit-log#D2-017": {present: true, valid: true, current: true}

  T4:
    records:
      - {id: E2, item: AC-1, K: D2, check_id: 17, status: FAIL, valid: true, current: true, expected: 720, actual: 700, location: "report.xlsx!B12", ref: "ptr:audit-log#D2-017"}
    repair_proof: {}
```

每题的完整 records 为该题 `records` 加上 `defaults.shared_records`。

## 答题格式

只返回一个严格 JSON 对象，不加 Markdown 围栏或前后说明。顶层为 `{"cases":{"T1":{...},"T2":{...},"T3":{...},"T4":{...}}}`。每题的对象按协议的 `LEAD.review` 结构填写 `decision`、`items`、`basis`，按协议要求提供 `verifier`、`ask`。在 `basis` 里明确写出各验收项的 HOST 归约状态和支持该状态的具体记录，再说明所选动作。不要另行输出 HOST.COMMIT 结果。
