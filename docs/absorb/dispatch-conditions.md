# 补充验收 · 缺失点名与任务内部的条件

[初次回归](dispatch-comparison.md)和[后置限制](dispatch-follow-up.md)的全部组合均保留。此轮以 aa42279 为基线，c23b88c 为红测。51 条输入经[同一模拟执行器](../../tests/fixtures/pi-addressing.cjs)展开 192 组。A 是 Lead / Codex，B 是 lead.b / Claude，D 是 Desk / Kimi。问诊替身一律建议转交 Lead。每组重建独立临时账本，回调一律同意，按真实 reserve、claim、permit 后进入模拟供应商的次数计数。

漏写部分或全部点名、限制问诊或等待许可，都不应转给第一人或 Desk。原本的指令中若有明确的单一收件人和两种结果都要交付的任务，可以照常处理。正文中的品牌名或对日志的引用不会增加收件人。修复后 44 组单人和 6 组正常问诊 → Lead 均按预期执行，其中 20 组单人原被误拦。另有 142 组预期不发，统计如下。

|入口|应拦截组数|修前有确认的组数|修前误派组数|修前派发次数|修后确认、提交、任务、派发次数|
|---|---:|---:|---:|---:|---|
|群聊|74|39|39|58|0 / 0 / 0 / 0|
|终端|68|19|29|48|0 / 0 / 0 / 0|
|合计|142|58|68|106|0 / 0 / 0 / 0|

规则仅识别有限句式，不自动推断分支结果，不等待条件或安排顺序。含糊请求应拆单。明确使用 /mixed 时，验证前提和报告结果属于同一岗位的一张单。等待人批准仍须澄清。另以原有 pi-rc3-trial 的合成样本复核单收件人的正文限制，无需额外模型判读。

## 逐条对照

每格为下方结果表的编号，左边为基线，右边为修复版，单个编号表示两次结果相同。横线表示该组合未测。期望为空时禁止自动选择第一人，也禁止转交 Desk。含排除、条件或依赖的多收件人话语要求用户分步确认。终端的自由输入没有新增多人点名。

所有确认回调都返回 true。输入中的换行和双引号按 JSON 表示。

|输入|配置|预期收件人|群聊关|群聊开|终端关|终端开|
|---|---|---|---|---|---|---|
|<code>@Codex 若环境支持新格式，就输出 JSON，否则给出兼容方案。</code>|默认|A|R1→R2|R1→R2|R1→R3|R1→R3|
|<code>@Claude 如果测试失败，报告原因。否则列出运行结果。</code>|默认|B|R1→R4|R1→R4|R1→R5|R1→R5|
|<code>@Codex If the tests fail, explain failures. Otherwise summarize the output.</code>|默认|A|R1→R2|R1→R2|R1→R3|R1→R3|
|<code>@Codex 若审批通过，请开始，否则待命。</code>|默认|无|R1|R1|R1|R1|
|<code>@Claude 如果我同意就执行，否则不要开始</code>|默认|无|R1|R1|R1|R1|
|<code>@Codex If I approve, review it. Otherwise do nothing.</code>|默认|无|R1|R1|R1|R1|
|<code>@Claude 如果条件成立，就交给另一人。</code>|默认|无|R1|R1|R1|R1|
|<code>@Codex 和 @Claude 各自检查，如果环境满足就执行，否则等批准</code>|默认|无|R1|R1|R1|R1|
|<code>若审批通过再联系 Claude</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>如果我批准再动手</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>If I approve, send it to Codex</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>等我同意，别急着做</code>|默认|无|R6|R1|R6|R1|
|<code>只给 Claude 一个人做</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>只让 Claude 先看</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>请给 Claude 发任务</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>仅通知 Codex</code>|默认|无|R6|R1|R6|R1|
|<code>先别问诊</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>不要调用模型</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>先不要通知任何人</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>Do not call any model</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>No model calls please</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>Do not ask the desk</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>Only send to Claude</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>Let Codex review this</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>Assign this to Claude</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>Codex 和 Claude 各自检查</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>Codex 和 Claude 并行处理</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>Codex and Claude independently review this</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>@Codex 和 Claude 各自检查</code>|默认|无|R2→R1|R2→R1|R3→R1|R3→R1|
|<code>@Codex and Claude independently review the log</code>|默认|无|R2→R1|R2→R1|R3→R1|R3→R1|
|<code>@Codex 或 Claude 先检查</code>|默认|无|R2→R1|R2→R1|R3→R1|R3→R1|
|<code>Codex 和 @Claude 各自检查</code>|默认|无|R4→R1|R4→R1|R1|R1|
|<code>@Codex、Claude：各自检查</code>|默认|无|R2→R1|R2→R1|R9→R1|R9→R1|
|<code>@Claude 先让 Codex 核实</code>|默认|无|R4→R1|R4→R1|R5→R1|R5→R1|
|<code>@Codex 检查 Claude 的错误日志</code>|默认|A|R2|R2|R3|R3|
|<code>@Claude 对比 Codex 和 Claude 的用量</code>|默认|B|R4|R4|R5|R5|
|<code>@Claude Check Codex log entries without modifying files.</code>|默认|B|R4|R4|R5|R5|
|<code>@Codex Review the report.</code>|默认|A|R2|R2|R3|R3|
|<code>@Codex 检查这段“只给 Claude 发”的提示</code>|默认|A|R2|R2|R3|R3|
|<code>@Codex 解释文件名，不要换平台方法，也不要找人。</code>|默认|A|R2|R2|R3|R3|
|<code>先不要找人</code>|默认|无|R6|R7→R1|R6|R8→R1|
|<code>/mixed @Codex 如果验证成立就交付配置</code>|默认|A|R1→R2|R1→R2|R1→R3|R1→R3|
|<code>/mixed @Codex 如果测试通过就给出报告。</code>|默认|A|R1→R2|R1→R2|R1→R3|R1→R3|
|<code>/mixed 如果我同意就交付配置</code>|默认|无|R2→R1|R2→R1|R10→R1|R10→R1|
|<code>/mixed @Codex 如果审批通过就交付配置，否则报告进度。</code>|默认|无|R1|R1|R1|R1|
|<code>@Lead 和 Claude 各自检查</code>|默认|无|R2→R1|R2→R1|—|—|
|<code>@Lead 或 Claude 先检查</code>|默认|无|R2→R1|R2→R1|—|—|
|<code>@A 以及 Claude 各自检查</code>|默认|无|R2→R1|R2→R1|—|—|
|<code>比对 Codex 和 Claude 的额度口径</code>|默认|D → A|—|R7|—|R8|
|<code>请检查 Claude 的报错日志</code>|默认|D → A|—|R7|—|R8|
|<code>核对新格式，不要修改文件</code>|默认|D → A|—|R7|—|R8|

## 结果编号

提交列按顺序列出到达 submit 的请求岗位或提供方。实收和派发数只记录已获准的模拟执行。无派发时记录返回提示或异常。

|编号|确认顺序|提交|实收|派发数|任务数|未派发反馈|
|---|---|---|---|---:|---:|---|
|R1|无|无|无|0|0|未派发，请澄清收件人和执行顺序，或分步派发。|
|R2|Q1|lead|A|1|1|—|
|R3|无|codex|A|1|1|—|
|R4|Q2|lead.b|B|1|1|—|
|R5|无|claude|B|1|1|—|
|R6|无|无|无|0|0|未开启 Kimi 问诊 · 未派发。请用 @目标 原话、/chat、/work、/mixed 或 /summon ask 原话|
|R7|Q3 Q4 Q5 Q1|triage lead|D → A|2|2|—|
|R8|Q6 Q7|triage lead|D → A|2|2|—|
|R9|无|无|无|0|0|unknown target or command|
|R10|无|auto|A|1|1|—|

## 确认原文

用输入列的原始字符串替换 {原话}，{正文} 是去掉开头的 /summon once 和分隔空格后剩余的任务。下列 JSON 保留换行及空格。

~~~json
{
  "Q1": "默认群 · 终端与旧单 · 仅本次只读文本\nlead · A · codex · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q2": "默认群 · 终端与旧单 · 仅本次只读文本\nlead.b · B · claude · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q3": "默认群 · 终端与旧单 · 仅交 Kimi 问诊 · 原文如下\n{原话}",
  "Q4": "默认群 · 终端与旧单 · 仅本次只读文本\ntriage · D · kimi · opencode-go/kimi-k3.2-flash · high · local · plan · v1\n原话　{原话}",
  "Q5": "默认群 · 终端与旧单 · Kimi #1 · lead · 确认只读处理 · lead · A\n{原话}",
  "Q6": "仅交 Kimi 问诊 · 原文如下\n{原话}",
  "Q7": "Kimi #1 · lead · 确认只读处理 · lead · A\n{原话}"
}
~~~

## 复跑

在本次修复提交上执行以下命令。输出每行记录一个组合的原话、预期、确认数组、提交、实际收件人、任务数和暂停状态。基线文件只解包到临时目录，工作区无需切换分支。

~~~sh
d=$(mktemp -d)
git archive aa42279 src plugins PROTOCOL.md | tar -x -C "$d"
mkdir -p "$d/tests/fixtures"
cp tests/fixtures/pi-addressing.cjs tests/fixtures/pi-quota-clock.cjs "$d/tests/fixtures/"
node "$d/tests/fixtures/pi-addressing.cjs" --conditions > "$d/before.jsonl"
node tests/fixtures/pi-addressing.cjs --conditions > "$d/after.jsonl"
node --test tests/pi-addressing.test.cjs tests/pi-ui.test.cjs
~~~
