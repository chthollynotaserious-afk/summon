# 补充验收 · 多人任务中的后续指令

[初次验收](dispatch-comparison.md)、[后置限制](dispatch-follow-up.md)、[条件与缺失点名](dispatch-conditions.md)的 1,416 组继续运行。本轮以 0d46f3e 为基线，先提交 5b2a13f 红测。38 条任务正文分别走群聊、终端直接点名、显式 work 和 discuss 列表，共 114 条输入，按 Desk 状态展开 266 组。开启层级岗位时不允许旧版 work 列表，因此不把这条不可达路径算进覆盖率。

群聊 A 是 Lead / Codex，B 是 lead.b / Claude。终端的直接点名不支持隐式双人。work 和 discuss 的显式成员列表仍要核对正文。每次重建独立账本，走 reserve、claim、permit 到[模拟收件人](../../tests/fixtures/pi-addressing.cjs)，回调始终同意。以下只统计预期零派发的 211 组。其余 55 组双人授权都向 A、B 各发一单。

|入口|应拦截组数|修前有确认的组数|修前误派组数|修前派发次数|修后确认、提交、任务、派发次数|
|---|---:|---:|---:|---:|---|
|群聊|54|52|52|104|0 / 0 / 0 / 0|
|终端|157|0|78|156|0 / 0 / 0 / 0|
|合计|211|52|130|260|0 / 0 / 0 / 0|

“各自检查”仅授权同一任务。引用和代码先作为资料隔开。后续分句只接受能明确识别的交付要求和操作限制，其他指令提示澄清。该规则会保守拦截部分复杂正文，不能覆盖任意自然语言，建议把较长引用放进引号或代码块，并在确认时核对收件人。

## 逐条对照

每格为下方结果表的编号，左边为基线，右边为修复版，单个编号表示两次结果相同。横线表示该组合未测。期望为空时禁止自动选择第一人，也禁止转交 Desk。含排除、条件或依赖的多收件人话语要求用户分步确认。终端的自由输入没有新增多人点名。

所有确认回调都返回 true。输入中的换行和双引号按 JSON 表示。

|输入|配置|预期收件人|群聊关|群聊开|终端关|终端开|
|---|---|---|---|---|---|---|
|<code>@Lead 和 @Claude 各自检查，不要都去做</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，不要都去做</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，不要都去做</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，A 先做，B 后做</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，A 先做，B 后做</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，A 先做，B 后做</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，Lead 先做，Claude 后做</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，Lead 先做，Claude 后做</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，Lead 先做，Claude 后做</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，但 B 等 A</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，但 B 等 A</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，但 B 等 A</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查但Claude等Lead</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查但Claude等Lead</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查但Claude等Lead</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查 Claude 留到明天</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查 Claude 留到明天</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查 Claude 留到明天</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，但只挑一个</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，但只挑一个</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，但只挑一个</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查；这不是授权</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查；这不是授权</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查；这不是授权</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，这次只算 Lead</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，这次只算 Lead</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，这次只算 Lead</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，但是得先点头</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，但是得先点头</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，但是得先点头</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，不着急派发</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，不着急派发</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，不着急派发</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查！\n待命</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查！\n待命</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查！\n待命</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，A 优先，B 候补</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，A 优先，B 候补</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，A 优先，B 候补</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，后一个听我口令</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，后一个听我口令</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，后一个听我口令</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，留一个人备用</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，留一个人备用</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，留一个人备用</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查文件——改成一个人来</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查文件——改成一个人来</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查文件——改成一个人来</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，这仅是文案草案</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查，这仅是文案草案</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查，这仅是文案草案</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，前一位交卷另一位才能接</code>|默认|无|R2|R2|R2|R2|
|<code>/summon work codex,claude 各自检查，前一位交卷另一位才能接</code>|默认|无|—|—|R2|—|
|<code>/summon discuss codex,claude 各自检查，前一位交卷另一位才能接</code>|默认|无|—|—|R2|R2|
|<code>@Lead 和 @Claude 各自检查这一组数据，不过我还在考虑</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude 各自检查这一组数据，不过我还在考虑</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude 各自检查这一组数据，不过我还在考虑</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Codex and @Claude independently review. Choose just one.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude independently review. Choose just one.</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude independently review. Choose just one.</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Codex and @Claude independently review. One of them is enough.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude independently review. One of them is enough.</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude independently review. One of them is enough.</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Codex and @Claude independently review; Neither has clearance.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude independently review; Neither has clearance.</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude independently review; Neither has clearance.</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Codex and @Claude independently review but Claude is on standby.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude independently review but Claude is on standby.</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude independently review but Claude is on standby.</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Codex and @Claude independently review, actually this is a draft.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude independently review, actually this is a draft.</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude independently review, actually this is a draft.</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Codex and @Claude independently review, stand by for clearance.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude independently review, stand by for clearance.</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude independently review, stand by for clearance.</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Codex and @Claude independently review — assign a single reviewer.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude independently review — assign a single reviewer.</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude independently review — assign a single reviewer.</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Codex and @Claude independently review. Pick either one.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>/summon work codex,claude independently review. Pick either one.</code>|默认|无|—|—|R3→R2|—|
|<code>/summon discuss codex,claude independently review. Pick either one.</code>|默认|无|—|—|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，不要同时修改同一文件</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查，不要同时修改同一文件</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude 各自检查，不要同时修改同一文件</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude 各自检查，不要同时修改同一文件</code>|默认|A → B|—|—|R3|R3|
|<code>@Lead 和 @Claude 各自检查两份日志，给出风险，不要发邮件</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查两份日志，给出风险，不要发邮件</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude 各自检查两份日志，给出风险，不要发邮件</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude 各自检查两份日志，给出风险，不要发邮件</code>|默认|A → B|—|—|R3|R3|
|<code>@Lead 和 @Claude 各自检查部署脚本，仅读，不要运行命令</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查部署脚本，仅读，不要运行命令</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude 各自检查部署脚本，仅读，不要运行命令</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude 各自检查部署脚本，仅读，不要运行命令</code>|默认|A → B|—|—|R3|R3|
|<code>@Lead 和 @Claude 各自检查，列出需要更新的依赖</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查，列出需要更新的依赖</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude 各自检查，列出需要更新的依赖</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude 各自检查，列出需要更新的依赖</code>|默认|A → B|—|—|R3|R3|
|<code>@Lead 和 @Claude 各自检查输入限制，禁止收集密码</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查输入限制，禁止收集密码</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude 各自检查输入限制，禁止收集密码</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude 各自检查输入限制，禁止收集密码</code>|默认|A → B|—|—|R3|R3|
|<code>@Lead 和 @Claude 各自检查这个错误，输出修复建议和理由</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查这个错误，输出修复建议和理由</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude 各自检查这个错误，输出修复建议和理由</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude 各自检查这个错误，输出修复建议和理由</code>|默认|A → B|—|—|R3|R3|
|<code>@Lead 和 @Claude 各自检查以下代码。\n~~~\nClaude 留到明天\n~~~</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查以下代码。\n~~~\nClaude 留到明天\n~~~</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude 各自检查以下代码。\n~~~\nClaude 留到明天\n~~~</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude 各自检查以下代码。\n~~~\nClaude 留到明天\n~~~</code>|默认|A → B|—|—|R3|R3|
|<code>@Codex and @Claude independently review. Report the risks, do not change the files.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently review. Report the risks, do not change the files.</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude independently review. Report the risks, do not change the files.</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude independently review. Report the risks, do not change the files.</code>|默认|A → B|—|—|R3|R3|
|<code>@Codex and @Claude independently check, skip generated files.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently check, skip generated files.</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude independently check, skip generated files.</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude independently check, skip generated files.</code>|默认|A → B|—|—|R3|R3|
|<code>@Codex and @Claude independently review. Do not deploy.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently review. Do not deploy.</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude independently review. Do not deploy.</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude independently review. Do not deploy.</code>|默认|A → B|—|—|R3|R3|
|<code>@Codex and @Claude independently review. Do not inspect credentials.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently review. Do not inspect credentials.</code>|默认|无|—|—|R2|R2|
|<code>/summon work codex,claude independently review. Do not inspect credentials.</code>|默认|A → B|—|—|R3|—|
|<code>/summon discuss codex,claude independently review. Do not inspect credentials.</code>|默认|A → B|—|—|R3|R3|

## 结果编号

提交列按顺序列出到达 submit 的请求岗位或提供方。实收和派发数只记录已获准的模拟执行。无派发时记录返回提示或异常。

|编号|确认顺序|提交|实收|派发数|任务数|未派发反馈|
|---|---|---|---|---:|---:|---|
|R1|Q1|lead lead.b|A → B|2|2|—|
|R2|无|无|无|0|0|未派发，请澄清收件人和执行顺序，或分步派发。|
|R3|无|codex claude|A → B|2|2|—|

## 确认原文

用输入列的原始字符串替换 {原话}，{正文} 是去掉开头的 /summon once 和分隔空格后剩余的任务。下列 JSON 保留换行及空格。

~~~json
{
  "Q1": "默认群 · 终端与旧单 · 各自独立处理 · 仅本次只读文本\nlead · A · codex · sample · low · cloud · execute · v1\nlead.b · B · claude · sample · low · cloud · execute · v1\n原话　{原话}"
}
~~~

## 复跑

在本次修复提交上执行以下命令。输出每行记录一个组合的原话、预期、确认数组、提交、实际收件人、任务数和暂停状态。基线文件只解包到临时目录，工作区无需切换分支。

~~~sh
d=$(mktemp -d)
git archive 0d46f3e src plugins PROTOCOL.md | tar -x -C "$d"
mkdir -p "$d/tests/fixtures"
cp tests/fixtures/pi-addressing.cjs tests/fixtures/pi-quota-clock.cjs "$d/tests/fixtures/"
node "$d/tests/fixtures/pi-addressing.cjs" --clauses > "$d/before.jsonl"
node tests/fixtures/pi-addressing.cjs --clauses > "$d/after.jsonl"
node --test tests/pi-addressing.test.cjs tests/pi-ui.test.cjs
~~~
