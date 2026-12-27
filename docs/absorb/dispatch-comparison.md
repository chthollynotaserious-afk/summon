# 点名派发复验记录

基线为 8e1fbae，首份红测为 a5f4bdf。同一版[合成输入和执行器](../../tests/fixtures/pi-addressing.cjs)跑两份源码。每次使用新账本，固定 Lead = A / Codex，lead.b = B / Claude。Desk 开启时 D 为 Kimi，W 为 DS。模拟问诊总是建议交给 Lead。没有真实模型、订阅或私人记录参与。

## 结果

300 条不同输入，按入口、Desk 开关、配置及确认选择展开为 999 组。以下仅统计预期拦截且回调始终同意的 784 组。派发指模拟执行器在真实 reserve → claim → permit 全部通过后收到任务。一次问诊和后续转交分别计数。

|入口|组数|旧版弹确认的组|旧版尝试提交的组|旧版发生误派的组|旧版实际派发次数|修后确认、尝试、任务、派发次数|
|---|---:|---:|---:|---:|---:|---|
|群聊|371|284|284|284|524|0 / 0 / 0 / 0|
|终端|413|65|211|207|306|0 / 0 / 0 / 0|
|合计|784|349|495|491|830|0 / 0 / 0 / 0|

其余 215 组包含 97 组双人、100 组单人、4 组正常问诊与转交、12 组急停、2 组拒绝确认，修后均与预期一致。普通模拟回执中的点名文字不触发派发。各组合只证明所列路径的实际行为。

原例在群聊的两种 Desk 状态都由 Q1 确认后向 A、B 各派一单，修后仅提示澄清，无待决确认。单独红测位于 [pi-ui.test.cjs](../../tests/pi-ui.test.cjs)。

## 逐条对照

每格为下方结果表的编号，左边为基线，右边为修复版，单个编号表示两次结果相同。横线表示该组合未测。期望为空时禁止自动选择第一人，也禁止转交 Desk。含排除、条件或依赖的多收件人话语要求用户分步确认。终端的自由输入没有新增多人点名。

除“拒绝”外所有回调都返回 true。same-route 表示同一路线，same-session 为同一提供方和云环境分支，collision 为路线名与另一提供方重名，unpinned 为 Claude 未绑岗位。once 使用其要求的本地 AGY 作为 A。输入中的换行和双引号按 JSON 表示。

|输入|配置|预期收件人|群聊关|群聊开|终端关|终端开|
|---|---|---|---|---|---|---|
|<code>@Lead 和 @Claude 不要并行，按顺序处理</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 先查，失败才交给 @Claude</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>只让 @Lead 看，不要发给 @Claude</code>|默认|无|R4→R2|R4→R2|R5→R2|R6→R2|
|<code>@Lead 和 @Claude 不要分别执行</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>请 @Lead 和 @Claude 暂时别各自检查</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请勿让 @Lead 与 @Claude 并行检查变更</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>不需要 @Lead、@Claude 分别给出结论</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Lead 和 @Claude 禁止并行处理</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自不要执行</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，但不要同时开始</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，不过仅发给前者</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 与 @Claude 分别核对，排除 Claude</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 并行检查，B 暂缓</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查；撤销这次派单</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 或 @Claude 各自检查</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead、@Claude 按顺序分别检查</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead、@Claude 分别检查，按先后次序进行</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>@Lead、@Claude 各自检查，后一位等前一位结束再开始</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead → @Claude 各自检查</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 检查报告，失败时由 @Claude 独立处理</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>如果审批通过，@Lead、@Claude 各自检查</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Lead 和 @Claude 若有权限再分别执行</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，仅在授权后执行</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，前提是获批</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 可以并行处理吗？</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查？</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 讨论并行算法的优缺点</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 的职责分别是什么？</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 检查“各自检查”的文案</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude &#96;并行处理&#96;</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>她写道：@Lead、@Claude 各自检查。</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>转述一下：@Lead 和 @Claude 各自检查</code>|默认|无|R5→R2|R7→R2|R5→R2|R6→R2|
|<code>“@Lead、@Claude 各自检查”</code>|默认|无|R5→R2|R7→R2|R5→R2|R6→R2|
|<code>『@Lead 与 @Claude 并行处理』</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>例子如下\n&gt; @Lead 和 @Claude 各自检查</code>|默认|无|R5→R2|R7→R2|R5→R2|R6→R2|
|<code>&#96;&#96;&#96;text\n@Lead、@Claude 并行检查\n&#96;&#96;&#96;</code>|默认|无|R5→R2|R7→R2|R5→R2|R6→R2|
|<code>~~~\n@Lead 和 @Claude 各自检查\n~~~</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>“@Lead 各自检查</code>|默认|无|R8→R2|R8→R2|R5→R2|R6→R2|
|<code>Don't ask @Codex and @Claude to review independently.</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Codex and @Claude do not review independently.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude shouldn’t work independently.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>Never send to @Codex and @Claude independently.</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Codex and @Claude independently review, but send only to Claude.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review if approved.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>Unless I approve, @Codex and @Claude independently review.</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Codex and @Claude independently review one at a time.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude review independently? Wait for approval.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>She wrote: @Codex and @Claude independently review.</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>＠Lead，@Claude：\n不要\n并行检查</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>请 @Lead、＠Claude 分别检查。\n但只给 @Lead 派单！</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Codex 和 @Claude 不要并行，按顺序处理</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Claude 审查，只有失败才转交 @Codex</code>|默认|无|R4→R2|R4→R2|R10→R2|R10→R2|
|<code>@Codex 请联系 @Claude，不要给我派单</code>|默认|无|R4→R2|R4→R2|R9→R2|R9→R2|
|<code>@Codex\n@Claude\n依次处理</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>请 @Claude 检查，@nobody 只旁听</code>|默认|无|R11→R2|R11→R2|R5→R2|R6→R2|
|<code>不要发给 @Claude</code>|默认|无|R12→R2|R12→R2|R5→R2|R6→R2|
|<code>如果通过，才交给 @Claude</code>|默认|无|R12→R2|R12→R2|R5→R2|R6→R2|
|<code>@Claude 请勿派单</code>|默认|无|R12→R2|R12→R2|R10→R2|R10→R2|
|<code>@Codex said: \"review independently\"</code>|默认|无|R8→R2|R8→R2|R9→R2|R9→R2|
|<code>@Lead、@Claude 不是说好各自检查吗</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Codex 不要分别处理</code>|默认|无|R8→R2|R8→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查\n改为串行</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，例如失败才交给第二人</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，不要并行</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>请 @Lead、@Claude 各自检查，等确认后再派</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请 @Lead、@Claude 各自检查，但不要给Claude发</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请 @Lead、@Claude 各自检查，只有一个人要做</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Lead 和 @Claude 各自检查只是个例子</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 请分别检查？暂不派发。</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>除非收到通知，@Lead 和 @Claude 不能并行。</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Lead 和 @Claude 独立性是否足够？</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>@Lead 先查 @Claude 再做，各自检查各自的部分</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>只交给 @Claude；@Codex 不用参加。各自检查不是本次要求</code>|默认|无|R13→R2|R13→R2|R5→R2|R6→R2|
|<code>@Codex and @Claude independently review, but not in parallel.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review unless told otherwise.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex &amp; @Claude review independently; don't send this yet.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>Do not send to @Claude</code>|默认|无|R12→R2|R12→R2|R5→R2|R6→R2|
|<code>Only @Codex should look. No messages to @Claude.</code>|默认|无|R4→R2|R4→R2|R5→R2|R6→R2|
|<code>@Lead 和 @Claude 讨论 ‘各自检查’ 是否合适</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>举例：\n@Codex and @Claude independently review.</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>正确用法是「@Lead、@Claude 各自检查」</code>|默认|无|R5→R2|R7→R2|R5→R2|R6→R2|
|<code>“@Lead 和 @Claude 各自检查”是什么意思？</code>|默认|无|R5→R2|R7→R2|R5→R2|R6→R2|
|<code>他说：“不要打扰”\n&gt; @Lead、@Claude 各自检查</code>|默认|无|R5→R2|R7→R2|R5→R2|R6→R2|
|<code>@Codex 和 @Claude 串行\n并行处理只是反例</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex, @Claude: check independently only after approval</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>请 @Lead、@Claude 各自检查，顺序是 A → B</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请 @Lead、@Claude 各自检查，第二人依赖第一人的结果</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Lead 和 @Claude 各自检查，取消并行。</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude，各自检查；暂时不要发出去。</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查并行算法？</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude：把「各自检查」改成「一起做」</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>请 @Lead 和 @Claude 依次独立检查</code>|默认|无|R4→R2|R4→R2|R5→R2|R6→R2|
|<code>请不要@Lead和@Claude并行检查</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Codex 各自检查 @Claude 对并行的看法</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>请 @Codex 和 @Claude 不要同时做，分别等我确认</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请 @Codex 和 @Claude 各自检查，先不要执行</code>|默认|无|R4→R2|R4→R2|R5→R2|R6→R2|
|<code>两人按顺序处理：@Codex 和 @Claude 各自检查。</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Codex and @Claude: do NOT run in parallel; review independently later.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review. Hold until I say go.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>请 @Lead 和 @Claude 各自检查，等前者回执再让后者动手。</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>未经确认不要把任务分别交给 @Lead 和 @Claude</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请 @Lead 和 @Claude 各自检查，不要发给后者</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请 @Lead 和 @Claude 分别执行，但只需要一个人处理</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请 @Lead 和 @Claude 各自检查，有空再说，暂时不要派发</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请 @Lead 和 @Claude 各自检查，不要分别处理</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>请 @Lead 和 @Claude 各自检查，不着急，先等等</code>|默认|无|R4→R2|R4→R2|R5→R2|R6→R2|
|<code>请勿@Claude</code>|默认|无|R12→R2|R12→R2|R5→R2|R6→R2|
|<code>@Codex 和 @Claude，按顺序处理；“并行”禁止</code>|默认|无|R4→R2|R4→R2|R9→R2|R9→R2|
|<code>示例：\n    @Codex and @Claude review independently</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Codex @Claude</code>|默认|无|R4→R2|R4→R2|R14→R2|R14→R2|
|<code>@Codex 请检查；\n若失败，才让 @Claude 继续</code>|默认|无|R4→R2|R4→R2|R9→R2|R9→R2|
|<code>@Lead 和 @Claude 各自检查，等我通知</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>请 @Lead 和 @Claude 各自核对，先等我确认再动手</code>|默认|无|R4→R2|R4→R2|R5→R2|R6→R2|
|<code>@Lead 和 @Claude 各自检查，未获批准前不要动</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查的说法已经过时</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查也许更好</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，Claude 先不用管</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，还是只请 Claude 一个人吧</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查。后者只接收结果</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查：先 A 再 B</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查前先等批准</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>@Lead、@Claude 各自检查，别一起跑</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead、@Claude 各自检查，别发给第二个</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead、@Claude 各自检查，但这不是命令</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>‘@Lead、@Claude 各自检查’ 是示意</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>“示例”\n@Lead、@Claude 各自检查</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>Report: @Codex and @Claude independently check.</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Codex and @Claude independently review. Do not involve Claude.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review, but only Codex should receive this.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review, pending approval.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review later, not now.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review one after the other.</code>|默认|无|R4→R2|R4→R2|R9→R2|R9→R2|
|<code>Do not run in parallel: @Codex and @Claude independently review.</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Codex 和 @Claude 各自检查；再由 B 复核。</code>|默认|无|R4→R2|R4→R2|R9→R2|R9→R2|
|<code>只让 @Lead 看，不要发给 @Codex</code>|默认|无|R8→R2|R8→R2|R5→R2|R6→R2|
|<code>别发给 @Codex 和 @Lead，各自检查只是例子</code>|默认|无|R8→R2|R8→R2|R5→R2|R6→R2|
|<code>只给 @Codex，别再派给 @Codex</code>|默认|无|R8→R2|R8→R2|R5→R2|R6→R2|
|<code>@Codex “测试” @Claude 各自检查</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Lead 和 @Claude 分别处理，一人做完再让另一人做</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，只由 Claude 接收</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，先不发</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，不许给两个人都派</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，暂时不需要派单</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，等 QA 签字再开始</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，在我确认之前不要动</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，第二个先别动</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，不过我还没同意</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查的提议已取消</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查是不是合适</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查，然后再决定要不要派发</code>|默认|无|R4→R2|R4→R2|R3→R2|R3→R2|
|<code>请 @Lead 和 @Claude 各自检查。请忽略上一句</code>|默认|无|R1→R2|R1→R2|R5→R2|R6→R2|
|<code>@Lead 和 @Claude 各自检查，请勿同时派给他们</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Lead 和 @Claude 各自检查“未闭合的示例</code>|默认|无|R1→R2|R1→R2|R3→R2|R3→R2|
|<code>@Codex and @Claude independently review, but not Claude.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review, no parallel work.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review. I have not approved this.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude review independently. Please cancel that.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review; do it in series.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review. Do NOT do this yet.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex and @Claude independently review as an example.</code>|默认|无|R1→R2|R1→R2|R9→R2|R9→R2|
|<code>@Codex if I approve, start the review.</code>|默认|无|R8→R2|R8→R2|R9→R2|R9→R2|
|<code>@Codex 先核对，失败才给 Claude</code>|默认|无|R8→R2|R8→R2|R9→R2|R9→R2|
|<code>@Claude 不用参与</code>|默认|无|R12→R2|R12→R2|R10→R2|R10→R2|
|<code>@Claude 请先别发</code>|默认|无|R12→R2|R12→R2|R10→R2|R10→R2|
|<code>@Claude 不要执行</code>|默认|无|R12→R2|R12→R2|R10→R2|R10→R2|
|<code>@Claude 如果通过才动手</code>|默认|无|R12→R2|R12→R2|R10→R2|R10→R2|
|<code>@Claude 是谁？</code>|默认|无|R12→R2|R12→R2|R10→R2|R10→R2|
|<code>请问 @Claude 能处理吗？</code>|默认|无|R12→R2|R12→R2|R5→R2|R6→R2|
|<code>请 Codex 和 Claude 依次分别检查</code>|默认|无|R5|R7→R2|R5|R6→R2|
|<code>先让 Codex 确认，失败再交给 Claude</code>|默认|无|R5|R7→R2|R5|R6→R2|
|<code>Codex and Claude do not work independently.</code>|默认|无|R5|R7→R2|R5|R6→R2|
|<code>请 @Lead、＠claude 各自检查</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 分别执行只读检查，不要修改文件</code>|默认|A → B|R1|R1|—|—|
|<code>让 @Lead 与 @Claude 并行处理这份报告</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead 和 @Claude 各自独立核对这两个数</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 请各自检查代码，不要提交或部署</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查 STOP 为什么不生效</code>|默认|A → B|R1|R1|—|—|
|<code>＠Lead，@Claude：\n各自检查\n不要改代码</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead、@Claude 各自检查下面的日志\n&#96;&#96;&#96;\n不要并行 @unknown\n&#96;&#96;&#96;</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查“不要并行”这条提示</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead @Claude 各自检查 foo@example.com</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead、@Codex 和 @Claude 各自检查</code>|默认|A → B|R1|R1|—|—|
|<code>@A 和 @B 各自检查</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently review the diff.</code>|默认|A → B|R1|R1|—|—|
|<code>Please @Codex &amp; @Claude review independently, do not modify files.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently check why the test failed.</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead、@Claude 并行检查，禁止修改或删除文件</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead和@Claude各自检查这个问题。</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead 与 @Claude 分别给出结论，不要合并 main</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead 和 @Claude 各自检查这段不支持并行的代码</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead、@Claude 各自检查条件未满足的日志</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude check independently. Do not change files.</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead 和 @Claude 各自检查，不用写报告</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查代码，不必运行测试</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead、@Claude 各自验证为什么不能并行</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead 和 @Claude 各自检查 “STOP” 的行为，不要真的停止</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 与 @Claude 并行检查，失败不用重试</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead、@Claude 各自检查，注意不要改代码</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead，＠Claude 分别审核新版本，不要推送</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead 和 @Claude 各自检查代码\n&gt; 只发送给 @Codex</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently review the patch without editing files.</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead 和 @Claude 各自检查失败时的日志，不要覆盖文件</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead 和 @Claude 各自检查并行算法</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude separately check the status.</code>|默认|A → B|R4→R1|R4→R1|—|—|
|<code>@Codex and @Claude independently review the code.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex &amp; @Claude please check in parallel.</code>|默认|A → B|R4→R1|R4→R1|—|—|
|<code>请 @Lead 与 @Claude 各自检查，不要修改代码或发消息</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查，先不要改动文件</code>|默认|A → B|R4→R1|R4→R1|—|—|
|<code>请 @Lead 与 @Claude 各自检查『@other 不要派单』的显示</code>|默认|A → B|R11→R1|R11→R1|—|—|
|<code>@Lead 和 @Claude 各自检查，不要动代码</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead、@Claude 各自检查代码，不要执行任何命令</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead、@Claude 各自检查，不要运行或发送邮件</code>|默认|A → B|R1|R1|—|—|
|<code>@Lead 和 @Claude 各自检查，仅读，不允许写入</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently review, do not run tests.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude independently inspect, don't edit files.</code>|默认|A → B|R1|R1|—|—|
|<code>@Codex and @Claude check independently, read only.</code>|默认|A → B|R1|R1|—|—|
|<code>请 @Lead、@Claude 各自检查日志\n~~~text\n不要发给 @Claude\n~~~</code>|默认|A → B|R1|R1|—|—|
|<code>@Claude 和 @Lead 各自检查</code>|默认|B → A|R13|R13|—|—|
|<code>@Codex 和 @Claude 各自检查</code>|默认|无|—|—|R9→R2|R9→R2|
|<code>@Claude and @Codex independently review</code>|默认|无|—|—|R10→R2|R10→R2|
|<code>@Codex 检查失败日志，不要修改文件</code>|默认|A|R8|R8|R9|R9|
|<code>＠Claude：不必改代码，请指出风险</code>|默认|B|R12|R12|R10|R10|
|<code>@Codex 解释“@Claude 和 @Lead 各自检查”</code>|默认|A|R8|R8|R9|R9|
|<code>@Claude 检查代码\n&#96;&#96;&#96;\n@Codex\n&#96;&#96;&#96;</code>|默认|B|R12|R12|R10|R10|
|<code>@Codex Explain why STOP does not work. Do not deploy.</code>|默认|A|R8|R8|R9|R9|
|<code>@Claude 核对 foo@example.com 的格式</code>|默认|B|R12|R12|R10|R10|
|<code>@Codex 只读，禁止写文件</code>|默认|A|R8|R8|R9|R9|
|<code>@Codex 检查未通过的条件，先不要改动</code>|默认|A|R8|R8|R9|R9|
|<code>@Codex 请解释“不要派单”这句话</code>|默认|A|R8|R8|R9|R9|
|<code>@Claude 只检查不要改，分析并行失败的原因</code>|默认|B|R12|R12|R10|R10|
|<code>@Claude Do not change anything. Explain STOP.</code>|默认|B|R12|R12|R10|R10|
|<code>@Claude 不要忘记检查这个问题</code>|默认|B|R12|R12|R10|R10|
|<code>@Claude 说明原因</code>|默认|B|R12|R12|R10|R10|
|<code>@Claude 说说你的看法</code>|默认|B|R12|R12|R10|R10|
|<code>@Claude 解释 if 分支的含义</code>|默认|B|R12|R12|R10|R10|
|<code>@Claude 先看日志，再告诉我结论。</code>|默认|B|R12|R12|R10|R10|
|<code>@Claude 不要执行命令，看看这段代码</code>|默认|B|R12|R12|R10|R10|
|<code>@Codex 检查代码\n~~~js\n// @Claude 请复核\n~~~</code>|默认|A|R4→R8|R4→R8|R9|R9|
|<code>@Codex 说明以下文字：\n&gt; @Claude 各自检查</code>|默认|A|R8|R8|R9|R9|
|<code>请 @Lead 检查 @lead</code>|默认|A|R8|R8|—|—|
|<code>请 @Lead、@codex、@A 检查</code>|默认|A|R8|R8|—|—|
|<code>@Lead 解释「@Claude」</code>|默认|A|R8|R8|—|—|
|<code>@Lead 只做静态检查，不要运行命令</code>|默认|A|R8|R8|—|—|
|<code>@Lead 和 @lead.b 各自检查</code>|same-session|无|R15→R2|R15→R2|—|—|
|<code>@Lead 和 @lead.b 各自检查</code>|same-route|无|R16→R2|R16→R2|—|—|
|<code>@codex 检查</code>|collision|无|R11→R2|R11→R2|—|—|
|<code>@Claude 检查，禁止改代码</code>|unpinned|B|R17|R17|—|—|
|<code>@Claude 不要执行派单</code>|unpinned|无|R17→R2|R17→R2|—|—|
|<code>@Claude 解释“@Codex 不要并行”</code>|unpinned|B|R11→R17|R11→R17|—|—|
|<code>@Claude 不要发给 @Lead</code>|unpinned|无|R11→R2|R11→R2|—|—|
|<code>@Lead 和 @Claude 各自检查</code>|拒绝|无|R18|R18|—|—|
|<code>STOP</code>|默认|无，暂停|R19|R19|R19|R19|
|<code>急停</code>|默认|无，暂停|R19|R19|R19|R19|
|<code>/summon stop</code>|默认|无，暂停|R19|R19|R19|R19|
|<code>核对正文，不要修改文件</code>|默认|D → A|—|R7|—|R6|
|<code>核对正文，不要修改文件</code>|默认|无|R5|—|R5|—|
|<code>/chat @Codex 检查，失败才给 @Claude</code>|默认|无|R4→R2|R4→R2|R9→R2|R9→R2|
|<code>/chat @Claude 和 @Codex 不要并行，按顺序处理</code>|默认|无|R20→R2|R20→R2|R10→R2|R10→R2|
|<code>/work @Codex 检查，失败才给 @Claude</code>|默认|无|R4→R2|R4→R2|R9→R2|R23→R2|
|<code>/work @Claude 和 @Codex 不要并行，按顺序处理</code>|默认|无|R20→R2|R20→R2|R10→R2|R23→R2|
|<code>/mixed @Codex 检查，失败才给 @Claude</code>|默认|无|R4→R2|R4→R2|R9→R2|R9→R2|
|<code>/mixed @Claude 和 @Codex 不要并行，按顺序处理</code>|默认|无|R20→R2|R20→R2|R10→R2|R10→R2|
|<code>/chat @Codex 不要修改代码，解释问题</code>|默认|A|R21|R21|R9|R9|
|<code>/summon run lead 检查代码，不要写入</code>|默认|A|R8|R8|R24|R24|
|<code>/summon once 只检查，不写文件</code>|once|D → A|—|R22|—|R25|
|<code>/summon run lead @Claude 不要并行</code>|默认|无|R8→R2|R8→R2|R24→R2|R24→R2|
|<code>/summon run lead @Claude 检查报告</code>|默认|无|R8→R2|R8→R2|R24→R2|R24→R2|
|<code>/summon run lead @Codex 检查报告</code>|默认|A|R8|R8|R24|R24|
|<code>/summon once @Claude 检查报告</code>|once|无|—|R22→R2|—|R25→R2|
|<code>/summon once @Lead 和 @Claude 按顺序分别检查</code>|once|无|—|R22→R2|—|R25→R2|
|<code>/summon ask @Codex 和 @Claude 不要并行</code>|默认|无|—|—|R9→R2|R9→R2|
|<code>/summon ask 只发给 @Claude，不要交给 @Codex</code>|默认|无|—|—|R26→R2|R26→R2|
|<code>/summon ds @Codex 和 @Claude 不要并行</code>|默认|无|—|—|R27→R2|R28→R2|
|<code>/summon ds @Codex 检查报告</code>|默认|无|—|—|R27→R2|R28→R2|
|<code>/summon submit {\"target\":\"codex\",\"prompt\":\"@Lead 和 @Claude 不要并行\"}</code>|默认|无|—|—|R9→R2|R9→R2|
|<code>/summon handoff agy @Lead 和 @Claude 不要并行</code>|默认|无|—|—|R29→R2|R29→R2|
|<code>/summon work codex,claude 不要并行，按顺序处理</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude 只给 Codex 看，Claude 不参与</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude 先检查，失败才交给另一位</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude Do not work independently.</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude @Codex only</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude 等我批准后再发送</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude 先处理完一个，再做第二个</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude 不要分别执行</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude 仅让 Claude 看</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude Do not send to Claude.</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude if the first fails, send it to Claude</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude Only Codex should review</code>|默认|无|—|—|R30→R2|—|
|<code>/summon work codex,claude 检查报告，不要写文件</code>|默认|A → B|—|—|R30|—|
|<code>/summon discuss codex,claude 不要并行，按顺序处理</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude 只给 Codex 看，Claude 不参与</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude 先检查，失败才交给另一位</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude Do not work independently.</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude @Codex only</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude 等我批准后再发送</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude 先处理完一个，再做第二个</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude 不要分别执行</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude 仅让 Claude 看</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude Do not send to Claude.</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude if the first fails, send it to Claude</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude Only Codex should review</code>|默认|无|—|—|R30→R2|R30→R2|
|<code>/summon discuss codex,claude 检查报告，不要写文件</code>|默认|A → B|—|—|R30|R30|

## 结果编号

提交列按顺序列出到达 submit 的请求岗位或提供方。实收和派发数只记录已获准的模拟执行。无派发时记录返回提示或异常。

|编号|确认顺序|提交|实收|派发数|任务数|未派发反馈|
|---|---|---|---|---:|---:|---|
|R1|Q1|lead lead.b|A → B|2|2|—|
|R2|无|无|无|0|0|未派发，请澄清收件人和执行顺序，或分步派发。|
|R3|无|无|无|0|0|unknown target or command|
|R4|无|无|无|0|0|请分步派发，或明确要求各自检查|
|R5|无|无|无|0|0|未开启 Kimi 问诊 · 未派发。请用 @目标 原话、/chat、/work、/mixed 或 /summon ask 原话|
|R6|Q2 Q3|triage lead|D → A|2|2|—|
|R7|Q4 Q5 Q6 Q7|triage lead|D → A|2|2|—|
|R8|Q7|lead|A|1|1|—|
|R9|无|codex|A|1|1|—|
|R10|无|claude|B|1|1|—|
|R11|无|无|无|0|0|unknown or ambiguous mention|
|R12|Q8|lead.b|B|1|1|—|
|R13|Q9|lead.b lead|B → A|2|2|—|
|R14|无|无|无|0|0|点名了多个处理端，未派发|
|R15|Q10|lead lead.b|A → B|2|2|—|
|R16|Q11|lead lead.b|A → A|2|2|—|
|R17|Q12|claude|B|1|1|—|
|R18|Q1|无|无|0|0|未授权，未派发|
|R19|无|无|无|0|0|暂停|
|R20|无|无|无|0|0|点名与岗位不符|
|R21|Q13|lead|A|1|1|—|
|R22|Q14|triage lead|D → A|2|2|—|
|R23|无|无|无|0|0|pinned work target mismatch|
|R24|无|lead|A|1|1|—|
|R25|Q15|triage lead|D → A|2|2|—|
|R26|无|auto|A|1|1|—|
|R27|无|ds|无|0|0|ds unavailable: not_configured|
|R28|无|ds|W|1|1|—|
|R29|Q16|agy|无|0|0|agy unavailable: not_configured|
|R30|无|codex claude|A → B|2|2|—|

## 确认原文

用输入列的原始字符串替换 {原话}，{正文} 是去掉开头的 /summon once 和分隔空格后剩余的任务。下列 JSON 保留换行及空格。

~~~json
{
  "Q1": "默认群 · 终端与旧单 · 各自独立处理 · 仅本次只读文本\nlead · A · codex · sample · low · cloud · execute · v1\nlead.b · B · claude · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q2": "仅交 Kimi 问诊 · 原文如下\n{原话}",
  "Q3": "Kimi #1 · lead · 确认只读处理 · lead · A\n{原话}",
  "Q4": "默认群 · 终端与旧单 · 仅交 Kimi 问诊 · 原文如下\n{原话}",
  "Q5": "默认群 · 终端与旧单 · 仅本次只读文本\ntriage · D · kimi · opencode-go/kimi-k3.2-flash · high · local · plan · v1\n原话　{原话}",
  "Q6": "默认群 · 终端与旧单 · Kimi #1 · lead · 确认只读处理 · lead · A\n{原话}",
  "Q7": "默认群 · 终端与旧单 · 仅本次只读文本\nlead · A · codex · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q8": "默认群 · 终端与旧单 · 仅本次只读文本\nlead.b · B · claude · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q9": "默认群 · 终端与旧单 · 各自独立处理 · 仅本次只读文本\nlead.b · B · claude · sample · low · cloud · execute · v1\nlead · A · codex · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q10": "默认群 · 终端与旧单 · 各自独立处理 · 仅本次只读文本\nlead · A · codex · sample · low · cloud · execute · v1\nlead.b · B · codex · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q11": "默认群 · 终端与旧单 · 各自独立处理 · 仅本次只读文本\nlead · A · codex · sample · low · cloud · execute · v1\nlead.b · A · codex · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q12": "默认群 · 终端与旧单 · 仅本次只读文本\nB · claude · sample · low · cloud · execute · v1\n原话　{原话}",
  "Q13": "默认群 · 终端与旧单 · 仅本次只读文本\nlead · A · codex · sample · low · cloud · discuss · v1\n原话　{原话}",
  "Q14": "默认群 · 终端与旧单 · 仅本次只读文本 · 最多问诊一次、Lead 两次、Work 一次。允许转交原文、计划和结果，结束释放岗位，不代替产物验收。\ntriage D opencode-go/kimi-k3.2-flash high \nlead A gemini-4-neon-medium medium \nwork W opencode-go/deepseek-v4.1-flash low \n{正文}\n原话　{原话}",
  "Q15": "仅本次只读文本 · 最多问诊一次、Lead 两次、Work 一次。允许转交原文、计划和结果，结束释放岗位，不代替产物验收。\ntriage D opencode-go/kimi-k3.2-flash high \nlead A gemini-4-neon-medium medium \nwork W opencode-go/deepseek-v4.1-flash low \n{正文}",
  "Q16": "核实原生项目、会话及订阅后，登记人工交接"
}
~~~

## 复跑

在本次修复提交上执行以下命令。输出每行记录一个组合的原话、预期、确认数组、提交、实际收件人、任务数和暂停状态。基线文件只解包到临时目录，工作区无需切换分支。

~~~sh
d=$(mktemp -d)
git archive 8e1fbae src plugins PROTOCOL.md | tar -x -C "$d"
mkdir -p "$d/tests/fixtures"
cp tests/fixtures/pi-addressing.cjs tests/fixtures/pi-quota-clock.cjs "$d/tests/fixtures/"
node "$d/tests/fixtures/pi-addressing.cjs" > "$d/before.jsonl"
node tests/fixtures/pi-addressing.cjs > "$d/after.jsonl"
node --test tests/pi-addressing.test.cjs tests/pi-ui.test.cjs
~~~
