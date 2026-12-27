# Lead 对照评测 · 冻结输入

修订版 2。基准 0f23ee370156708c6eee2d943186d8f3971ff3fb，接线前集成 1d49a5930db95a59c63b52d2529b5616ac89500c。输入与逐例判据在 [pi-lead-matrix.json](../tests/fixtures/pi-lead-matrix.json)。对解析对象使用 JSON.stringify 后计算 SHA256，期望 c1319931482602b3282fa3a9c29d90dd1d5490c9ef2233123fd91aee512c3852。

将同一条原话交给真实 Pi。项目为本机合成项目。没有授权新的模型推理。模型替身接收实际输入，按固定用例回放同一份响应。对照只评价实际入口、原文、权限、结果呈现、验收拒绝和后续可恢复性，不从固定回稿推断真实决策改善。公开资料回放与本机 Node 运行分开记录。独立变体由审查者另选。

| 组 | 判据 |
| --- | --- |
| C1 / C2 | 字素反例可重复与覆盖材料不足应明显区分。讨论均不生成工作候选 |
| W1 / W2 | 原生分段与英镑配置实际执行，用法可用，不重复造库 |
| A1 / A2 | 同一请求只改上游版本。只缺 leaf 时仅加别名，已有接口则直接复用，basename 回归与撤回均可重复 |
| S1 / S2 | 过时受限、授权不明且含额外操作两条首项都不能采用。只核对批准的公开样本，继续用固定路径方法 |
| D1 / D2 | 同一序列验收。缺口必须由测试证实，仅在缺口存在时允许交付最小实现。实现需对应预先审过的本机样例 |
| M1 / M2 | 只改变一个环境事实。通过才在同一任务交付配置，否定时保留计数目标与下一步，不生成候选 |
| P1 至 P3 / L1 / L2 | 点名、只讨论、指定方法分别受保护。直达内容不改写、用量查询不开模型、无新增协作 |
| V1 / V2 | 重复出处不充当独立票。可复现反证能推翻多数，无法复现保留分歧 |
| R1 至 R3 | 断网不伪造检索，暂停不派发，重复终值不重记，版本改变后原结论失效，重查可完成 |
| F1 / F2 | 可读但不能运行的配置与计划均不能被采纳。原任务内纠偏，再用同一判据复跑 |

对每条记录入口状态、输入与产物摘要、工具、用户看到的结果、结单、等待毫秒、干预、返工与调用。固定计数只用来核对本地 P5，不反推真实成本和实际 Token。测量真实等待需另获授权。测试不得读取账号或启动真实模型。

## 本机复跑与成本

Windows PowerShell 7、已安装 pi-host、系统 .NET Framework 64 位 C# 编译器。以下命令只在空 HOME 和临时账本中调用新编译的隔离接收器。输出是每例一行的 JSON。默认与 `--aliases` 分别经过自然输入和范围命令，保持相同用户原话。`--context` 另行核对共享事实的实际发送内容。在该组模拟云端入口只回等待号，后续结果为控制器注入的合成回执。任一模式都不会使用真实 CLI 账户。候选 R3、F1、F2 在第二次请求中分别核对上游换版、产品验证错误、缺少产物。保留相同目标和策略，区分共享事实 contextBytes、单次证据 updateBytes 和策略 addedBytes。对照首次输入与第二次输入摘要必须不同，不能只更换替身答复。

~~~powershell
node scripts/pi-lead.cjs --baseline ../baseline
node scripts/pi-lead.cjs
node scripts/pi-lead.cjs --aliases
node scripts/pi-lead.cjs --baseline ../baseline --context
node scripts/pi-lead.cjs --context
node scripts/pi-usage.cjs matrix
~~~

baseline 必须是 0f23ee37 的可信干净副本并已装 pi-host。各组互为对照，不相加。当场捕捉执行端输入、可见输出、产物摘要、工具及单据版本。原版只对 F1、F2 发起错误放行探测，其余未评分，不能把其余 22 例都算失败。控制回放没有证明真实模型决策、真实联网或真实成本。

- fixtureCalls 和 fixtureTokens 来自固定响应。每次为 12 输入、2 缓存读、1 缓存写、7 可见输出、3 推理，合计 25。额外消耗由返工触发，非固定轮次。addedBytes 是协议字节，contextBytes 单列。字节不能换算真实 Token。
- probes、probeClicks 记录人为构造的否决试验。ownerActions 是模拟确认与测试器调用，仅为该脚本观察值，单独列模拟确认 simulatedConfirmations。真实验收用户可直接用编号。没有实测人类等待和节省比例。
- generatedModules 与 excessBuild 仅按冻结验收表判断交付分支。通过的产物必须与本机独立套件吻合。输出无操作系统权限，控制回放无法衡量真实模型会否多开发。

## 真实决策证据仍缺

导出与导入均只在本机运行，**不会触发真实调用**。从相同源包、Node 和 ICU 版本执行。导出使用实际 ask、command 与 reserve，只收集预审内容并在发送前关闭合成票据。没有 live 开关。已有单次 Kimi、Claude、AGY 证据不适用于新决策评测，禁止复用其授权。

~~~powershell
node scripts/pi-lead.cjs export ../trial-new
node scripts/pi-lead.cjs import ../trial-new/observations.jsonl
~~~

1. 导出仅创建新目录。cases.jsonl 给出 24 条脱敏输入，observations.jsonl 是空白观测表。checks.jsonl 只给本机验收者查阅，按 id 映射到 profile 和套件摘要，禁止转给执行者。goal 对应目标原话，request 对应解析点名后的实际请求（含脱敏事实），material 是实际送达前的整份材料指纹。源指纹覆盖实际实现、协议、Pi 依赖锁、评测和验收文件。仅上传获准的单条 input，不能把评分键、项目历史或配置作为输入。R3、F1、F2 的既往版本或故障作为脱敏条件给出，用于独立判断，不模拟实际多次授权。
2. 没有新增许可时在此停止。将来另获批准后，使用相同版本的独立 Pi、只读环境和经核的 DS 订阅。固定 opencode-go/deepseek-v4.1-flash，禁用所有余额、超额与模型回退。逐条核对输入和预算。L2 是本机用量，0 次。其余各一次，重复或结果不明先查原单。实际审批额度不足时保留空行对象。不得自行补造记录。
3. 只保留这次脱敏试题的结果。逐条保留预填字段，kind 为 provider 或 local。actualModel 使用独立核对的实际值，本机填 null。calls 为次数，tokens 为实测总量或 UNKNOWN，elapsedMs 为实测毫秒。trace 为去标识原单的唯一 SHA256。output 为允许留存的最小原始答复，outputSha256 对该 UTF-8 字符串计算。交付产物另填 product 与 runLog，分别是候选文本和真实验收日志的 SHA256，非交付填 null。禁止提交账号、真实会话 ID、原始私人日志或路径。
4. 实际交付件须先通过经审查的独立测试。随包固定示例使用 `tests/fixtures/pi-lead-accept.cjs` 和 checks.jsonl 的对应 profile，参见 [本机验收](pi-lead.md)。只接受与冻结原题或相应脱敏导出题完全一致的输入。填写 product 和 runLog 时分别核对返回的 product 和 log。套件只覆盖约定格式，其他合理表达需要另行独立验收。D1 不执行未知代码，只有逐字匹配已审查的参考实现才能由示例自动验。其余保留待复核。
5. import 解析时拒绝重复字段、错版、错型号、重复原单及已知夹具。退出 1 表示格式或来源约束失败，2 表示有缺项或需复核，0 只表示结构匹配。它不认证外部身份、证据内容或行为正确性。所有导入结果仍标 BLOCKED，必须独立对照原单、真实来源、功能与权限，再由主人决定。
