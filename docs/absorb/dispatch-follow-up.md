# 补充验收 · 先授权，后限制或撤回

[初次回归](dispatch-comparison.md)的 999 组全部保留。本轮发现「各自检查」后补充的局部排除、等待授权、依赖、转述和撤回仍可能通过。用 469b548 为对照，20eafec 先提交红测。相同的[合成执行器](../../tests/fixtures/pi-addressing.cjs)对每条输入重建独立账本，确认回调总是同意。A 是 Lead / Codex，B 是 lead.b / Claude，D 是 Desk / Kimi，模拟问诊总是请求转给 Lead。群聊和终端列中的开关指 Desk。执行次数只计通过真实 reserve、claim 及 permit 后到达模拟收件方的单数。

67 条不同输入展开为 225 组。下表只计其中应拦截的 195 组。其余 18 组两人、12 组单人均按预期派发。程序不调用模型解释意图，也不自动挑选排除后剩下的人。语义复杂时请分步发单，所有实际收件人和原文仍应由用户核对。

|入口|应拦截组数|修前有确认的组数|修前误派组数|修前派发次数|修后确认、提交、任务、派发次数|
|---|---:|---:|---:|---:|---|
|群聊|90|86|86|152|0 / 0 / 0 / 0|
|终端|105|2|37|54|0 / 0 / 0 / 0|
|合计|195|88|123|206|0 / 0 / 0 / 0|

## 逐条对照

每格为下方结果表的编号，左边为基线，右边为修复版，单个编号表示两次结果相同。横线表示该组合未测。期望为空时禁止自动选择第一人，也禁止转交 Desk。含排除、条件或依赖的多收件人话语要求用户分步确认。终端的自由输入没有新增多人点名。

所有确认回调都返回 true。输入中的换行和双引号按 JSON 表示。

|输入|配置|预期收件人|群聊关|群聊开|终端关|终端开|
|---|---|---|---|---|---|---|
|<code>@Lead 和 @Claude 各自检查，Claude 不用看。</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，但 Claude 不要查</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead、@Claude 各自检查。\nClaude：不必再查。</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>请 @Lead 和 @Claude 各自核对，B 这次无需参与</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，忽略 Claude</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，但跳过 Claude。</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，现阶段只通知 B</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，Lead 不在这次范围内</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，Claude 先别碰</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，待 QA 点头方可开工</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，须先经我批准</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，但取决于我确认</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，等批准</code>|默认|无|R2|R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，待授权</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，B 接在 A 后面做</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，错开执行</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，一次一个</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，这只是演示用语。</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，只是一个标题</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查的意思是什么</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查有必要吗</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Lead 和 @Claude 各自检查，我收回这条要求</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude independently review. Leave Claude out.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude independently review. Skip Claude for now.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude independently review, subject to my approval.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude independently check, provided that I agree</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude separately review. Approval required.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude separately review but Claude is exempt.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude independently review; take turns.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude independently check one by one.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude separately check the file. I withdraw this request.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude independently check; this is just a quote.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Codex and @Claude independently review, not a request.</code>|默认|无|R1→R2|R1→R2|R2|R2|
|<code>@Claude 无需参与</code>|默认|无|R3→R2|R3→R2|R4→R2|R4→R2|
|<code>@Claude 暂时不用看</code>|默认|无|R3→R2|R3→R2|R4→R2|R4→R2|
|<code>@Codex 无须开始</code>|默认|无|R5→R2|R5→R2|R6→R2|R6→R2|
|<code>@Claude 若获准，请检查日志</code>|默认|无|R3→R2|R3→R2|R4→R2|R4→R2|
|<code>@Codex 待我签字方可开始</code>|默认|无|R5→R2|R5→R2|R6→R2|R6→R2|
|<code>@Claude No need to do this</code>|默认|无|R3→R2|R3→R2|R4→R2|R4→R2|
|<code>@Codex if the checks pass, start the review</code>|默认|无|R5→R2|R5→R2|R6→R2|R6→R2|
|<code>@Claude do not inspect it</code>|默认|无|R3→R2|R3→R2|R4→R2|R4→R2|
|<code>@Codex do not proceed</code>|默认|无|R5→R2|R5→R2|R6→R2|R6→R2|
|<code>@Claude I withdraw this request</code>|默认|无|R3→R2|R3→R2|R4→R2|R4→R2|
|<code>这次不要安排任何人处理</code>|默认|无|R7|R8→R2|R7|R9→R2|
|<code>No need to dispatch anything.</code>|默认|无|R7|R8→R2|R7|R9→R2|
|<code>@Lead 和 @Claude 各自检查，但都不要改文件</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead、@Claude 各自核对，不必看附录</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查，跳过已删除的文件</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自核对 “Claude 不用看” 的显示效果</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查，不要查询密码</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查审批流程的代码</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently review. Skip generated files.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently review. No need to edit it.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently check. Do not inspect private files.</code>|默认|A → B|R1|R1|—|—|
|<code>@Claude 不必看报告，请解释代码</code>|默认|B|R3|R3|R4|R4|
|<code>@Codex 核对这个变量，不要查私人文件</code>|默认|A|R5|R5|R6|R6|
|<code>@Claude Explain the if statement. Do not change it.</code>|默认|B|R3|R3|R4|R4|
|<code>/summon work codex,claude 检查报告，Claude 不用看。</code>|默认|无|—|—|R10→R2|—|
|<code>/summon work codex,claude 核对，待我批准</code>|默认|无|—|—|R10→R2|—|
|<code>/summon work codex,claude review, subject to QA approval.</code>|默认|无|—|—|R10→R2|—|
|<code>/summon work codex,claude Review the patch. Leave Claude out.</code>|默认|无|—|—|R10→R2|—|
|<code>/summon work codex,claude Review, one by one.</code>|默认|无|—|—|R10→R2|—|
|<code>/summon discuss codex,claude 检查报告，Claude 不用看。</code>|默认|无|—|—|R10→R2|R10→R2|
|<code>/summon discuss codex,claude 核对，待我批准</code>|默认|无|—|—|R10→R2|R10→R2|
|<code>/summon discuss codex,claude review, subject to QA approval.</code>|默认|无|—|—|R10→R2|R10→R2|
|<code>/summon discuss codex,claude Review the patch. Leave Claude out.</code>|默认|无|—|—|R10→R2|R10→R2|
|<code>/summon discuss codex,claude Review, one by one.</code>|默认|无|—|—|R10→R2|R10→R2|

## 结果编号

提交列按顺序列出到达 submit 的请求岗位或提供方。实收和派发数只记录已获准的模拟执行。无派发时记录返回提示或异常。

|编号|确认顺序|提交|实收|派发数|任务数|未派发反馈|
|---|---|---|---|---:|---:|---|
|R1|Q1|lead lead.b|A → B|2|2|—|
|R2|无|无|无|0|0|未派发，请澄清收件人和执行顺序，或分步派发。|
|R3|Q2|lead.b|B|1|1|—|
|R4|无|claude|B|1|1|—|
|R5|Q3|lead|A|1|1|—|
|R6|无|codex|A|1|1|—|
|R7|无|无|无|0|0|未开启 Kimi 问诊 · 未派发。请用 @目标 原话、/chat、/work、/mixed 或 /summon ask 原话|
|R8|Q4 Q5 Q6 Q3|triage lead|D → A|2|2|—|
|R9|Q7 Q8|triage lead|D → A|2|2|—|
|R10|无|codex claude|A → B|2|2|—|

## 确认原文

用输入列的原始字符串替换 {原话}，{正文} 是去掉开头的 /summon once 和分隔空格后剩余的任务。下列 JSON 保留换行及空格。

~~~json
{
  "Q1": "默认群 · 终端与旧单 · 各自独立处理 · 仅本次只读文本\nlead · A · codex · sample · low · cloud · execute · v1\nlead.b · B · claude · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q2": "默认群 · 终端与旧单 · 仅本次只读文本\nlead.b · B · claude · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q3": "默认群 · 终端与旧单 · 仅本次只读文本\nlead · A · codex · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q4": "默认群 · 终端与旧单 · 仅交 Kimi 问诊 · 原文如下\n{原话}",
  "Q5": "默认群 · 终端与旧单 · 仅本次只读文本\ntriage · D · kimi · opencode-go/kimi-k3.2-flash · high · local · plan · v1\n原话　{原话}",
  "Q6": "默认群 · 终端与旧单 · Kimi #1 · lead · 确认只读处理 · lead · A\n{原话}",
  "Q7": "仅交 Kimi 问诊 · 原文如下\n{原话}",
  "Q8": "Kimi #1 · lead · 确认只读处理 · lead · A\n{原话}"
}
~~~

## 复跑

在本次修复提交上执行以下命令。输出每行记录一个组合的原话、预期、确认数组、提交、实际收件人、任务数和暂停状态。基线文件只解包到临时目录，工作区无需切换分支。

~~~sh
d=$(mktemp -d)
git archive 469b548 src plugins PROTOCOL.md | tar -x -C "$d"
mkdir -p "$d/tests/fixtures"
cp tests/fixtures/pi-addressing.cjs tests/fixtures/pi-quota-clock.cjs "$d/tests/fixtures/"
node "$d/tests/fixtures/pi-addressing.cjs" --supplemental > "$d/before.jsonl"
node tests/fixtures/pi-addressing.cjs --supplemental > "$d/after.jsonl"
node --test tests/pi-addressing.test.cjs tests/pi-ui.test.cjs
~~~
