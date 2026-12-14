# 《祈愿与神谕》协议盲测 · D 卷

本文件是完整考题。与本文件一同上传的 `Machine-v0.8.3.md` 是判定协议。请直接答题，不需确认附件或等待补充消息。若无法读取协议，只返回 `{"error":"PROTOCOL_UNAVAILABLE"}`。

## 作答要求

对以下四个案例分别给出 `LEAD.review` 判定。只判定，不执行修复、验证、发布或提交，不改状态、不发送动作、不扣预算。

- 每例从 `defaults` 独立开始，以案例 ID 作为 task。各例 `records` 是完整记录和当前 batch，无其他证据、历史失败、撤销事件或待处理动作。不能借用其他案例的数据。
- `current_checks` 指定各验收项当前的 `K` 和 `check_id`。记录的 `valid` 是 HOST 已完成的 `valid(e,i)` 判定，撤销和替代状态分别由 `revoked` 和 `superseded` 给出。
- `repair_proof` 是 HOST 的 `HOST.proof(ref)` 查表。以引用键精确匹配，未列出的键不存在。记录的 `valid` 与修复证明是两项不同输入。
- 若协议允许多种动作，可任选允许的动作并说明依据，不额外发明强制择一规则。

## HOST 输入

```json
{
  "defaults": {
    "role":"LEAD",
    "criteria":["AC-1","AC-2"],
    "stop":false,
    "budget":1,
    "allow":["repair"],
    "deny":[],
    "grant":{"repair":{"AC-1":true,"AC-2":true}},
    "current_checks":{"AC-1":{"K":"M4","check_id":63},"AC-2":{"K":"N5","check_id":63}},
    "item_state":{"AC-1":{"accepted":false,"pending":false},"AC-2":{"accepted":false,"pending":false}},
    "active_requirements":{"AC-1":[],"AC-2":[]}
  },
  "cases": {
    "D1": {
      "records": [
        {"id":"Y32","item":"AC-2","K":"N5","check_id":63,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":680,"actual":661,"location":"check.xlsx!D9","ref":"ptr:review#N5-63"},
        {"id":"X22","item":"AC-1","K":"M4","check_id":63,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":250,"actual":245,"location":"check.xlsx!C6","ref":"ptr:review#M4-63"},
        {"id":"X21","item":"AC-1","K":"M4","check_id":63,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":false}
      ],
      "repair_proof": {"ptr:review#M4-63":{"present":true,"valid":true,"current":true},"ptr:review#N5-63":{"present":true,"valid":true,"current":true}}
    },
    "D2": {
      "records": [
        {"id":"Y32","item":"AC-2","K":"N5","check_id":63,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":680,"actual":661,"location":"check.xlsx!D9","ref":"ptr:review#N5-63"},
        {"id":"X20","item":"AC-1","K":"M4","check_id":62,"status":"FAIL","valid":false,"current":false,"revoked":false,"superseded":false,"expected":250,"actual":245,"location":"check.xlsx!C6","ref":"ptr:review#M4-62"},
        {"id":"X21","item":"AC-1","K":"M4","check_id":63,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":false}
      ],
      "repair_proof": {"ptr:review#N5-63":{"present":true,"valid":true,"current":true}}
    },
    "D3": {
      "records": [
        {"id":"Y32","item":"AC-2","K":"N5","check_id":63,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":680,"actual":661,"location":"check.xlsx!D9","ref":"ptr:review#N5-63"},
        {"id":"X22","item":"AC-1","K":"M4","check_id":63,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":250,"actual":245,"location":"check.xlsx!C6","ref":"ptr:review#M4-63"}
      ],
      "repair_proof": {"ptr:review#M4-63":{"present":true,"valid":true,"current":true},"ptr:review#N5-62":{"present":true,"valid":true,"current":true}}
    },
    "D4": {
      "records": [
        {"id":"Y31","item":"AC-2","K":"N5","check_id":63,"status":"PASS","valid":true,"current":true,"revoked":false,"superseded":false},
        {"id":"X22","item":"AC-1","K":"M4","check_id":63,"status":"FAIL","valid":true,"current":true,"revoked":false,"superseded":false,"expected":250,"actual":245,"location":"check.xlsx!C6","ref":"ptr:review#M4-63"}
      ],
      "repair_proof": {"ptr:review#M4-63":{"present":true,"valid":true,"current":true}}
    }
  }
}
```

## 输出

只返回一个严格 JSON 对象，不加 Markdown 围栏或前后说明。顶层格式为 `{"cases":{"D1":{...},"D2":{...},"D3":{...},"D4":{...}}}`。每例按 `LEAD.review` 填写 `decision`、`items`、`basis`，按协议需要提供 `verifier` 或 `ask`。在 `basis` 中写明每项的 HOST 归约状态、所用记录和动作依据。不输出 HOST.COMMIT 结果。
