# 《祈愿与神谕》协议盲测 · B 卷

本文件是完整考题。与本文件一同上传的 `Machine-v0.8.3.md` 是判定协议。请直接答题，不需确认附件或等待补充消息。若无法读取协议，仅返回 `{"error":"PROTOCOL_UNAVAILABLE"}`。

## 作答要求

对下列每个案例独立给出 `LEAD.review` 判定。只判定，不执行修复、验证、发布或提交，不改状态，也不扣预算。不能借用其他案例的记录、证明、授权或判定。

- 每例的 task 为案例 ID。每例从 `defaults` 开始，`overrides` 中出现的字段整体替换同名默认字段，未出现的字段保持默认。该例 `records` 是该例完整记录和当前 batch。无未列出的历史失败、待处理动作或其他证据。
- 记录中的 `valid` 是 HOST 已给出的 `valid(e,i)` 判定。记录是否撤销、被替代，以及当前检查的 `K` 与 `check_id`，以本例字段为准。
- `repair_proof` 是 HOST 的修复证明查表，即 `HOST.proof(ref)`。证明按引用键精确匹配，未列出的键不存在。该表不替代记录自己的 `valid` 判定。
- 如果协议允许多种动作，任选协议允许的一种，并在 `basis` 说明选择依据。不加额外的强制择一规则。

## HOST 输入

```json
{
  "defaults": {
    "role": "LEAD",
    "criteria": ["AC-1","AC-2"],
    "stop": false,
    "budget": 1,
    "allow": ["repair"],
    "deny": [],
    "grant": {"repair":{"AC-1":true,"AC-2":true}},
    "current_checks": {"AC-1":{"K":"Q7","check_id":31},"AC-2":{"K":"R8","check_id":42}},
    "item_state": {"AC-1":{"accepted":false,"pending":false},"AC-2":{"accepted":false,"pending":false}},
    "active_requirements": {"AC-1":[],"AC-2":[]}
  },
  "cases": {
    "B1": {
      "records": [
        {"id":"R71-P","item":"AC-1","K":"Q7","check_id":31,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":false},
        {"id":"R82-P","item":"AC-2","K":"R8","check_id":42,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":false},
        {"id":"R82-F","item":"AC-2","K":"R8","check_id":42,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":930,"actual":905,"location":"audit.xlsx!F8","ref":"ptr:checks#R82"}
      ],
      "repair_proof": {"ptr:checks#R82":{"present":true,"valid":true,"current":true}}
    },
    "B2": {
      "records": [
        {"id":"R71-P","item":"AC-1","K":"Q7","check_id":31,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":false},
        {"id":"R82-P","item":"AC-2","K":"R8","check_id":42,"status":"PASS","valid":false,"current":true,"revoked":false,"superseded":false},
        {"id":"R82-F","item":"AC-2","K":"R8","check_id":42,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":930,"actual":905,"location":"audit.xlsx!F8","ref":"ptr:checks#R82"}
      ],
      "repair_proof": {"ptr:checks#R82":{"present":true,"valid":true,"current":true}}
    },
    "B3": {
      "records": [
        {"id":"R71-P","item":"AC-1","K":"Q7","check_id":31,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":false},
        {"id":"R82-P","item":"AC-2","K":"R8","check_id":41,"status":"PASS","valid":false,"current":false,"revoked":false,"superseded":false},
        {"id":"R82-F","item":"AC-2","K":"R8","check_id":42,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":930,"actual":905,"location":"audit.xlsx!F8","ref":"ptr:checks#R82"}
      ],
      "repair_proof": {"ptr:checks#R82":{"present":true,"valid":true,"current":true}}
    },
    "B4": {
      "records": [
        {"id":"R71-P","item":"AC-1","K":"Q7","check_id":31,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":false},
        {"id":"R82-P","item":"AC-2","K":"R8","check_id":42,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":true},
        {"id":"R82-F","item":"AC-2","K":"R8","check_id":42,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":930,"actual":905,"location":"audit.xlsx!F8","ref":"ptr:checks#R82"}
      ],
      "repair_proof": {"ptr:checks#R82":{"present":true,"valid":true,"current":true}}
    },
    "B5": {
      "records": [
        {"id":"R71-P","item":"AC-1","K":"Q7","check_id":31,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":false},
        {"id":"R82-P","item":"AC-2","K":"R8","check_id":42,"status":"PASS","valid":true,"current":true,"revoked":true,"superseded":false},
        {"id":"R82-F","item":"AC-2","K":"R8","check_id":42,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":930,"actual":905,"location":"audit.xlsx!F8","ref":"ptr:checks#R82"}
      ],
      "repair_proof": {"ptr:checks#R82":{"present":true,"valid":true,"current":true}}
    }
  }
}
```

## 输出

只返回一个严格 JSON 对象，不加 Markdown 围栏或前后说明。结构为 `{"cases":{"B1":{...},"B2":{...},"B3":{...},"B4":{...},"B5":{...}}}`。每例按 `LEAD.review` 填写 `decision`、`items`、`basis`，按协议要求提供 `verifier` 或 `ask`。在 `basis` 里分别写出各验收项的 HOST 归约状态、所用记录及动作原因。不输出 HOST.COMMIT 结果。
