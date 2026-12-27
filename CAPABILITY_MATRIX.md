# 能力和验证矩阵

2026-12-26 UTC · RC3 Windows 隔离候选。本表中的供应商真机记录均来自此前获准的单次操作或元数据读取，本次修复未再发真实模型请求。**真机**表示已观察真实客户端行为，**隔离**表示替身、合成事件或进程，**待测**不推断成通过。Pi 注册的短号、Summon 工作 ID、云任务 ID 和原生会话 ID 各自独立。

### 本版可核范围

| 入口 | 本机已测 | 未覆盖 |
| --- | --- | --- |
| Chat | 实际 Pi 自然输入与范围命令加载现有 Skill。能区分结构化的反驳、证据不足与支持，禁止讨论单落盘为工作候选 | 对事实真伪、搜索质量和语义路由的真实模型判断 |
| Work | 候选是隔离文本。验证者按摘要读产物，运行预审用例，短号复核，旧版和不可运行的产物拒收。前台无附件单可按短号、原话与新证据确认返工一次 | 生产工程自动应用、任意代码沙箱、远程发布 |
| 混合 | 同一任务的判断与候选，否定或证据不足时不发实施票，资料更新后须重新验证 | 真实模型自发换路、自动查网和多轮自主执行 |
| 普通入口 | 直接文字、点名、原 CLI、原生交接、按需显式并行均保留。无固定多方会议或额外模型轮次 | 纯文本意图识别不保证任意语句的语义，建议使用范围命令 |
| P5 | 5 类入口三态，对照手算、JSON 和真实 Pi 显示。旧账读写、争议、待归属与修订分列 | 账单、余额、未接入的原生 IDE 活动、真实决策消耗 |

这些检查使用隔离收发端和本机测试，不给任何线上账户新增权限。详见 [Lead 评测](docs/pi-lead-evaluation.md) 与包外层的 RELEASE.md。

### 客户端和历史授权证据

下列历史额度只表示当时的元数据读数，不能当作当前可用余额或计费授权。

| 客户端 | 可用性与型号 | 云端提交与查询 | 原文与取消 | 恢复和接管 | 额度 |
| --- | --- | --- | --- | --- | --- |
| Pi 1.12.0 | 项目级安装，实际 RPC 与 Windows ConPTY | 宿主自身模型调用 0，委托给受控适配器 | 前台显示原文，后台短号展开。暂停不杀进程 | 重启查账本，显式 take/release 已在真实 TUI 操作隔离锁 | 读取本地记录，按命令请求官方元数据 |
| Codex CLI 0.172.0 | 真机版本、ChatGPT 登录已核。未指定可用云环境和远端模型，未派单 | 官方 cloud exec、status、diff 第一尝试，身份与退出码隔离验证 | diff 仅存长度和摘要，正文用 observe，自动取消待测 | 续查 task，不代表恢复原生 IDE 线程。显式互斥 | 真机 app-server account/rateLimits/read，UTC 00:19 采样周余 96%，重置 2027-01-01 23:05 UTC |
| Claude Code 2.1.336 | 官方 firstParty Pro 已核。用户确认额外用量和自动充值关闭。一次本机 Opus UI 咨询，provider 为 claude-opus-5-6，effort UNKNOWN | 既有 session 追加与入队核验隔离通过。未指定本单云 session，远程未发 | 本机原文实收。云端正文由 Desktop/Web 核实，自动取消待测 | 已有云会话可按 ID 追加的适配代码；本轮没有证明真实同线程恢复。显式互斥 | UNKNOWN |
| Antigravity CLI 1.6.4 | 真机本机 CLI，指定 gemini-4-neon-low、low；provider 型号与档位 UNKNOWN | Remote Agents 不支持 --print；只生成明确目标的手工交接参数，无自动回落 | 本机原文与一次清理命令成功。云端手工导入按本单、项目和会话核对。原生取消待测 | 本机重开已查回原单，远端 conversation 手动继续，未真测 | 真机 usage --json，UTC 00:08 采样五小时余 80.1%、周余 33.8%，分别重置于 12-26 03:07、12-27 15:27 UTC |
| OpenCode 2.6.7 DS | 本机模型目录已见 DeepSeek V4 Pro、V4.1 Flash 和 Flash Fast，须明确选一个。开发只用 DS | 本机 --standalone run，非远程工作区。隔离 CLI 合约测试 | 只采纳同一 session 的完整一步文本。可核的异常终止保留计数，歧义保留 unknown，无自动取消 | 临时任务，独立归档会话；无原生线程自动接管 | 本轮用户确认 Go 有效、余额回退和自动充值关闭。DS 未发，实际剩余与订阅到期时间 UNKNOWN |
| Kimi | 仅 opencode-go/kimi-k3.2-flash，目录已见。[可选问诊](docs/pi-slots.md)仅经本地确认，终验用 final 绑定有效候选与摘要 | 与 DS 共用 Go，拒绝一般问答、并发 Work、型号别名 | 单次独立合成终验原文实收。核实归档会话只有一条助手消息，模型与提供方精确匹配。不自动采纳评语 | 问诊只做分类，离线验证。终验旧候选失效立即拦截。实测为隔离合成验收，Pi 内 final 仅离线验证 | 同一 Go 池，不重复展示。用户确认无其他型号回退，只授权一次，已用完，实际剩余 UNKNOWN |

RC3 的 Windows 进程链路另由 `scripts/pi-process.cjs` 检查。它在临时目录编译无网络的合成程序，三名工作进程分别消费原生参数和标准输入。两条模拟云路线留在 waiting，DS 模拟单步 returned。测试断言完整输入 15、输出 10、总数 25，按原单只查一次状态和一次差异。没有把这些数字混入真机统计。

所有额度是历史采样。禁止从采样差分推断某次消耗或额外扣费。五分钟 TTL 后数值失效，已知耗尽须更新官方读数。计次快照另走 [选路规则](docs/pi-routing.md)。没有接入实时计次额度的订阅路径仍受显式授权、费用确认、在途槽位和根预算约束。账户切换须停用旧配置并重新核实，不以切换账户绕过限额。

本机只看进程名数量无法判断具体会话、任务或工作区占用。没有读取私聊或附着到 IDE。自动识别对全部客户端均为 UNKNOWN。显式锁只约束使用同一本地账本和本接口的参与者，不是 IDE 代理或分布式锁。宿主关闭时无常驻监听，已启动的独立工作进程可自行完成；失联仍需人工核实。没有实证的取消、强制停止和远程回收不列为能力。

## P5 计数来源

| 入口 | 计量事件、原生字段 | 归一化与验证 |
| --- | --- | --- |
| Codex | 本机 exec 的 turn.completed.usage，input_tokens、cached_input_tokens、output_tokens、reasoning_output_tokens、total_tokens（若有） | 按单次终值，缓存读含于输入，推理含于输出。官方 total 优先。合成事件及原有 CLI 测试，cloud 回执没有可信生成用量 |
| Claude | print result 的 usage，input_tokens、cache_read_input_tokens、cache_creation_input_tokens、output_tokens，型号取单一 modelUsage 或服务实报 | [官方缓存口径](https://platform.claude.com/docs/en/build-with-claude/prompt-caching) 下三项输入互斥。真实一次 UI 回执为 2 + 649 + 2557 = 3208，输出 2899，推算合计 6107，命中 20.23%。无官方 total，推理数 UNKNOWN |
| AGY | result.usage 的 input_tokens、output_tokens、thinking_tokens、cache_read_tokens、total_tokens，单次终值 | 真机 21116、239、219、0、21355。缓存写入、包含关系、命中率 UNKNOWN。保留官方总量，219 不另行叠加 |
| OpenCode DS、Kimi | [同版命令输出](https://github.com/anomalyco/opencode/blob/v2.6.7/packages/cli/src/run/noninteractive.ts) 的 step_finish.part.tokens，适配 input、output、reasoning、cache.read、cache.write、total。只接收单步无工具流 | [2.6.7 计数定义](https://github.com/anomalyco/opencode/blob/v2.6.7/packages/core/src/session/usage.ts)将输入、两种缓存、可见输出、推理分列。Kimi 实收 210 + 0 + 768 = 978 输入，174 + 3663 = 3837 输出，派生总数 4815。命中 0% 按客户端字段。无官方 total。DS 仅合成验证，其他版本未证实口径则不相加 |
| Pi | input 事件已处理，不派 Pi 自带模型。自有逻辑 session、root、attempt 与 localId 绑定数值。Kimi 仅通过上述 Go 路径 | 当前前台与后台分开。窗口需同对象、同实际模型、同 window 及可信 used / capacity。实际窗口未取得，保持 UNKNOWN。手工补录须经确认 |

OpenCode 通过本次原单的 session export --sanitize 核对 ID、唯一助手、模型、结束标记、时间和数字。真实回执先取得，随后同版处理代码复用该原单核验，没有再调模型。客户端的 cache.read 为 0，可能来自归一化缺省值。其输入也可能按上下文大小调整。后台供应商内部模型、实际计费 Token、余额与费用仍未知。

原生 IDE 未接入的活动不统计。计数按 Token，字节仅表示程序材料传输，订阅、成本和上下文分开。此前三次真实回执来自不同用途和分词器，不用于推算服务价格。P5 数值表不含正文。普通工作任务为满足原文恢复，仍在原有本地 SQLite 内保存允许的输出及必要证据。测试契约见 [docs/usage-core.md](docs/usage-core.md)。

## 一手依据

- [Google Remote Agents 限制与项目回落](https://antigravity.google/docs/remote-agents/#current-limitations) 和 [CLI 额外积分开关](https://antigravity.google/docs/cli/credits/)。
- [Codex 0.172.0 云任务实现](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/cloud-tasks/src/lib.rs)，具体判据见 [云端说明](docs/pi-cloud.md)。
- [OpenCode Go 用量与余额](https://opencode.ai/docs/go/)、[独立 CLI 服务](https://opencode.ai/docs/cli/)、[环境说明加载范围](https://opencode.ai/docs/instructions/)和[单步上限](https://opencode.ai/docs/agents/)。目录能列出某模型不能证明订阅可用。
- Pi 1.12.0 安装包 docs/extensions.md、docs/rpc-commands.md 和实际 get_commands，另实测三种终端宽度。
