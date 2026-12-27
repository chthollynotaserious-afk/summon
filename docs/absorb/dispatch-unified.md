# 用同一基线复验全部点名输入

[首轮](dispatch-comparison.md) · [后置限制](dispatch-follow-up.md) · [条件与缺失点名](dispatch-conditions.md) · [后续分句](dispatch-clauses.md) · [回归断言](../../tests/pi-addressing.test.cjs)

把同一份[离线执行器](../../tests/fixtures/pi-addressing.cjs)分别放进 8e1fbae 和桌面试用包源码的独立 Git 快照。只替换旧快照中的测试脚本。两边各跑 532 条不同输入，结合群聊、终端、Desk 开关、绑定与同意或拒绝展开为 1,682 组。每组使用独立的临时 SQLite。A 为 Lead / Codex，B 为 lead.b / Claude，D 为问诊，W 为 Work。特殊配置见首轮记录。模拟提供方在 reserve、claim、permit 均通过后才计一次派发。问诊和转交分别计数。未调用真实模型。

|入口|Desk|预期拦截且回调同意|旧版出现确认的组|旧版尝试提交的组|旧版误派组|旧版实际派发次数|试用版确认 / 尝试 / 工单 / 派发|
|---|---|---:|---:|---:|---:|---:|---|
|群聊|关|294|213|213|213|379|0 / 0 / 0 / 0|
|群聊|开|295|248|248|248|449|0 / 0 / 0 / 0|
|终端|关|393|1|189|186|274|0 / 0 / 0 / 0|
|终端|开|350|89|231|230|362|0 / 0 / 0 / 0|
|合计||1,332|551|881|877|1,464|0 / 0 / 0 / 0|

另外 350 组含明确授权双人 170 组、单人 156 组、正常问诊后交给 Lead 10 组、STOP 12 组、明确拒绝确认 2 组。最终结果全部符合预期。用例数代表这份人工样本的覆盖范围，实际使用中的误判率未知。

原例「@Lead 和 @Claude 不要并行，按顺序处理」的群聊预期收件人为空。8e1fbae 显示下方确认，同意后实际收到 A 和 B 两份，各一次。试用版只提示「未派发，请澄清收件人和执行顺序，或分步派发。」没有生成确认或工单。

~~~text
默认群 · 终端与旧单 · 各自独立处理 · 仅本次只读文本
lead · A · codex · sample · low · cloud · execute · v1
lead.b · B · claude · sample · low · cloud · execute · v1
原话　@Lead 和 @Claude 不要并行，按顺序处理
~~~

## 独立复跑

在含 8e1fbae 的仓库根目录，用 Node.js 24 和 Bash 运行。只在新临时目录展开快照。下面用当前分支 HEAD 复跑，原始对照用的是[桌面简报](../desktop/README.md)标出的试用版源码。

~~~sh
set -eo pipefail
audit=$(mktemp -d)
mkdir "$audit/base" "$audit/final"
git archive 8e1fbae | tar -x -C "$audit/base"
git archive HEAD | tar -x -C "$audit/final"
cp "$audit/final/tests/fixtures/pi-addressing.cjs" "$audit/base/tests/fixtures/"
(cd "$audit/base" && node tests/fixtures/pi-addressing.cjs) >"$audit/original.jsonl"
(cd "$audit/final" && node tests/fixtures/pi-addressing.cjs) >"$audit/final.jsonl"
node --test tests/pi-addressing.test.cjs tests/pi-ui.test.cjs
wc -l "$audit"/*.jsonl
~~~

两份 JSONL 按行对应。line 是原文，profile 是变体，desk 表示问诊开关，approve 是确认回调返回值，expected 是预期路线顺序或 stop，questions 是实际确认全文，attempts 是提交尝试，sent 按顺序列出实际收件人，数组长度是派发次数。jobs 是工单数，message 保留未派发时的反馈。sent 为空且 paused 为真表示已暂停。随交付提供的 comparison.jsonl 把相同行的结果放进 original 和 final，并显式给出 expectedRecipients 与 dispatchCount。该次文件的 SHA256 为 `e6ca5910eb8b1c8a2d3943ecb43e755c46783b57921b163a3732058f286a3f4e`。
