# Summon

[English](README.md) · [下载与试用](#下载与试用) · [岗位与模型](#岗位与模型) · [接入自己的 CLI](#接入自己的-cli) · [终端与源码](#终端与源码)

**把常用的 AI 命令行工具放进一个本地群聊，按需叫人干活。** 输入 `@Work` 把任务交给一个人。需要第二意见时，选中一条回执交给 `@Review`。岗位名保持不变，背后的 CLI、账号配置和模型可以在岗位空闲时更换。

[下载 Windows x64 便携版 · rc.2](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64-portable.zip) · [全部公开包](https://github.com/chthollynotaserious-afk/summon/releases/tag/v1.1.0-rc.2) · [rc.6 候选版验收记录](docs/desktop/cloud-final-02.md)

![Summon 桌面群聊，左侧是工单和回执，右侧显示成员与各额度池的周停派线](docs/desktop/cloud-final-02/after.png)

*图为 rc.6 在 Linux 上的离线演示，额度为模拟数据。公开下载仍是 rc.2。下文标有 rc.6 的功能需从候选源码构建。*

## 为什么选 Summon

假设你在排查一个重复计数的 bug。Work 已经收到了复现步骤，Lead 正忙着处理另一单。你只想让人核对一段日志，还需要等整队空下来吗？

- **按需派单。** 直接点名空闲岗位。配置好 rc.6 的单次问诊后，无关的忙岗可以跳过。确实需要那个岗位时，Summon 会给出 `HOLD` 和原单号。
- **按单交接。** 在 rc.6 里，右键引用 Work 的回复，点名 Review，再核对要发出的片段。对方不必接收整段群聊。换人后旧回执仍归原单。
- **沿用现有工具。** 继续使用自己的 CLI 和登录配置。Rust + Slint 桌面与 Node.js 核心在本机运行，桌面无需启动 Pi。公开 Windows 轻量包为 **5.56 MiB**，运行时另计。

只用一个 CLI、很少交接时，直接在原客户端里做通常更省事。经常跨工具转贴材料、切换账号配置或检查多个订阅池时，Summon 才能省下这些重复操作。[包体与空闲资源实测](docs/desktop/v1.1.0-rc.2.md)不代表真实任务的 Token 或费用节省。

## 下载与试用

| 公开版 rc.2 | 运行条件 | 完整解压后进入 `Summon` 目录 |
| --- | --- | --- |
| [Windows x64 便携版](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64-portable.zip) · 38.89 MiB | 内置 Node.js 24.22.3，首次使用推荐 | 双击 `Summon.exe` |
| [Windows x64 轻量版](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64.zip) · 5.56 MiB | PATH 中已有 Node.js 24 | 双击 `Summon.exe` |
| [Linux x64](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-linux-x64.zip) · 6.91 MiB | Node.js 24、glibc ≥ 2.39、libgcc、X11 或 XWayland、Fontconfig、FreeType、中文字体 | `./Summon`，缺执行位时先运行 `chmod +x Summon` |

下载后用 PowerShell 的 `Get-FileHash .\Summon-windows-x64-portable.zip` 或 Linux 的 `sha256sum Summon-linux-x64.zip` 对照 [SHA256SUMS](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/SHA256SUMS)。按实际包名替换。Windows 程序未签名，Wine 测试不能代替 Windows 真机验收。

### 第一单，故意把预算多写一元

直接启动进入演示，无需账号或模型。若要同时关闭联网更新检查，启动前设 `SUMMON_DESKTOP_OFFLINE=1`。

1. 输入 `@Lead 请合计活动预算：800 + 350 + 120`，按 **Ctrl + Enter**。先按 Esc 拒绝，确认没有新单。重发并同意本次后，应收到 **1270**。
2. 另发 `@Review 请复核活动预算：800 + 350 + 120 = 1271`。确认收件人和全文。Review 应指出**合计不符**。
3. 打开两张工单查看回执，点「结束」释放岗位。**结束只结单，验收还需验证。**

演示程序只识别两种预算句式，其他文字通常原样回显。[桌面演示录像](docs/desktop/budget.gif) · [新手引导](docs/desktop/onboarding.md)

## 岗位与模型

**从一个空闲岗位开始就够了。** 下面是按任务挑选的候选组合，供已有对应 CLI 和订阅的用户配置。实际可选型号、档位和权限以本机验证为准。

| 岗位 | 什么时候叫它 | 建议起点 | 可换范围 |
| --- | --- | --- | --- |
| Desk · 问诊（`triage`） | 未点名时先判断能否直接回答、需要谁接手 | OpenCode Go · Kimi K3.2 Flash，第二档 | 内置问诊只接受此模型。没有 Kimi 就关闭问诊，直接点名 |
| Lead · 规划 | 拆任务、厘清约束、核对执行结果 | 本地 Antigravity (AGY) · Gemini 4 Neon，先试 medium | 普通点名也可用已授权的 Codex 路线（如账户可用的 GPT-6.3 Astra）或 Claude Code 的 Sonnet / Opus。复杂评审再考虑更高档 |
| Work · 执行 | 按明确输入做提取、核算、对照或生成候选文本 | OpenCode Go · DeepSeek V4.1 Flash，第一档 | Go 适配器还接受 V4.1 Flash Fast、V4 Pro。普通 Work 也可绑定获准的第一档外部 CLI |

需要独立复核时，再把 **Review** 绑定到另一条合适的路线，例如让 Claude Code 复核 Codex 的输出。两个指向同一执行端的别名不能证明独立性。[岗位规则](docs/pi-slots.md) · [模型 ID 与 Go 校验](src/pi/go.cjs)

### 直接点名与按需调度

| 你的意图 | 操作 | 谁会收到 |
| --- | --- | --- |
| 已经知道找谁 | `@Work 列出这段日志中重复的请求 ID` | 绑定到 Work 的路线，日志需另行附上 |
| 想找两个人独立判断 | `@Lead 和 @Review 各自检查清单` | 两个已绑定、可用的岗位分别收到任务 |
| 先算再复核 | 等第一张回执，再单独点名 Review | 由你选择交接材料。rc.6 支持右键引用 |
| 让系统选一条只读路径 | `/summon once 只读核算 6 × 7` | 先问 Kimi，再按已批准范围决定是否调用 Lead 或 Work |

**Desk 默认关闭。** 普通问诊会把原话交给 Kimi，计一次真实调用。首次使用建议保留逐次确认，检查转交对象和材料。点名已授权的内置目标时，Pi 终端可能直接派发。

**rc.6 的 `once` 仍需完整配置 Kimi、本地 AGY Lead 和 DeepSeek Work。** 只需 Kimi 回答时可只调用一次。完整规划、执行、复核可能依次调用 Kimi → Lead → Work → Lead。缺配置时不会自动用别的供应商补位。普通点名的候选范围更宽。[按需调度实测与失败案例](docs/absorb/dispatch-on-demand.md)

<details>
<summary>启用内置问诊和单次只读调度</summary>

1. 从[内置路线模板](config/pi.example.json)开始。填写真实项目 ID 和已核实的路线。Kimi 用 `opencode-go/kimi-k3.2-flash`，Work 可用 `opencode-go/deepseek-v4.1-flash`。两者设 `pool: "go"`、`pinnedOnly: true` 和有效的 `expiresAt`（UTC 毫秒）。按实际情况配置只读文本权限、订阅、在线状态和授权。模板默认未启用。
2. 在启动环境中设置 `SUMMON_PI_CONFIG` 绝对路径、`SUMMON_PI_ENABLE`（逗号分隔的已授权路线 ID）和 `SUMMON_PI_TRIAGE`（精确项目 ID）。核实无额外扣费后才设 `SUMMON_PI_SUBSCRIPTION=no-overage`，确认余额支付与自动充值都关闭后才设 `SUMMON_PI_GO=balance-off`。Windows 用 `SUMMON_PI_OPENCODE` 指向原生程序。
3. 在 `SUMMON_PI_LEVELS` 中按模型 ID 填入从低到高的已验证档位 JSON。路线的 `effort` 必须与相应档位一致，不能填 `default`。使用 `once` 时另配 `location: "local"` 的 AGY 路线，例如 `gemini-4-neon-medium` 配 `medium`，将 `SUMMON_PI_LOCAL_AGY` 设为项目 ID。
4. 重启宿主，用 `/summon slot set triage kimi-final` 绑定问诊，将示例别名换成实际 ID。用同一命令分别绑定 `lead` 与 `work`，再用 `/summon slot` 检查。关闭问诊时清除 `SUMMON_PI_TRIAGE` 并重启。

[完整配置与临时 Work 授权](docs/pi-slots.md) · [路线与额度](docs/pi-routing.md)

</details>

## 接入自己的 CLI

**rc.6 桌面** 进入「设置」，选择项目目录并确认打开新窗口。用「发现程序」或「添加 CLI」核对可执行文件、固定参数、profile、模型、允许岗位、只读范围和费用。保存后再点空闲岗位完成绑定。也可运行 `Summon.exe --workspace "C:\Projects\Example"`。[候选版试用指南](desktop/TRIAL.md)

**rc.2 或 Pi 终端** 使用外部清单。第一次建议先走[离线桥接练习](docs/absorb/cli-hotplug.md)，不用真实订阅。

<details>
<summary>手动配置、审查与启动</summary>

1. 在仓库外的私有目录创建 `pi.json`，例如 `{"project":"local-trial","routes":[]}`。复制 [CLI 模板](config/pi.clients.example.json) 为 `clients.json`，两份文件的项目 ID 必须一致。将 `SUMMON_PI_CONFIG` 和 `SUMMON_PI_CLIENTS` 分别指向两个文件的绝对路径。可用 `SUMMON_ROOM_HOME` 隔离账本。
2. 每个账号使用稳定的 ID、profile 和独立的登录目录，在原 CLI 中登录。确认程序实际使用该目录。清单里不要放密钥。选择非交互式 `text` 或经审查的 [JSON 桥接](scripts/example-cli-bridge.cjs)（`json-v1`）。程序可用你的本机权限运行，也可能向服务商发送材料。
3. 核实只读和计费条件后才启用对应条目，填写 `enabled: true`、`readOnly: true`、`subscription: "no-overage"`，在启动环境设 `SUMMON_PI_SUBSCRIPTION=no-overage`。这些声明不能替代实际权限和账单核查。
4. 在解压后的 Summon 目录或仓库根目录运行以下 PowerShell 命令。便携版可用 `.\runtime\node.exe` 替代 `node`。逐项检查第一条命令的输出后，用核对过的摘要替换占位符。

~~~powershell
node scripts/pi-clients.cjs review "$env:SUMMON_PI_CLIENTS"
node scripts/pi-clients.cjs trust "$env:SUMMON_PI_CLIENTS" "REPLACE_WITH_REVIEWED_SHA256"
~~~

从同一终端运行 `.\Summon.exe --live` 或 `./Summon --live`。用源码启动 Pi 时先运行 `node scripts/pi-doctor.cjs --json`，排除阻塞后运行 `node scripts/pi-start.cjs`。更改启动环境前先停旧核心。

</details>

**换绑只影响新单。** 等当前岗位结清，在桌面选择新路线，或用 `/summon slot set lead lab-green.standard`（离线桥示例）。程序或清单变更后重新审查、授权并刷新清单。外部切号后需核对实际身份。结果未知时先查 `/summon status` 和 `/summon show 1`，将 1 换成原单号，避免重复执行。

## 权限、额度与退出

- **材料。** 拖入文件先在本机预览。rc.6 的消息引用和原生记忆片段按次确认，收件方可能保留原文。[记忆来源](docs/desktop/native-memory.md)与[原生会话控制](docs/desktop/native-sessions.md)分开授权。普通「插话」给另一个空闲岗位开新单。实时插话需要原会话提供同轮回执。
- **额度。** rc.6 右侧竖线标记周停派线，默认 10%，可点击调整。低于阈值的池停止新派发，刚好等于时该规则不拦截。Kimi 和 DeepSeek 共用 Go 池。未知余量不按满格计算，也不能从 Token 数反推。[输入联想、引用与额度说明](docs/desktop/composer.md)
- **暂停与急停。** `/summon pause` 暂停派单，`/summon resume` 恢复且不补发。单独发送 `STOP` 或按 **Ctrl + Shift + S** 会停派并请求中断受控本机进程，远端状态需另查。
- **退出。** 关窗隐藏，**Ctrl + M** 打开迷你窗，**Ctrl + Q** 只退出界面。完全退出需等后台空闲，在 rc.6 选「更多 → 窗口与退出 → 停止后台并退出」，rc.2 在「窗口」菜单停止核心。Pi 在空输入框连按两次 **Ctrl + C**。
- **更新。** [桌面更新器](docs/desktop/updates.md)默认启动时及每 12 小时检查 GitHub Releases。核验后暂存同型包，空闲且确认重启后安装。手动升级请保留旧目录。

## 终端与源码

以下命令在新目录获取与本文一致的候选源码。需要 Git 和 Node.js 24，首次安装依赖需要网络或完整缓存。

~~~sh
git clone https://github.com/chthollynotaserious-afk/summon.git
cd summon
git switch --detach 4222b2e5d810fb36b1190ebf0294f83a20477e83
~~~

**Pi 终端演示**，无需 Rust 或全局安装 Pi。

~~~sh
npm ci --prefix pi-host --ignore-scripts --no-audit --no-fund
node scripts/pi-doctor.cjs --demo
node scripts/pi-start.cjs --demo
~~~

自检应显示 `DEMO_READY`。在 Pi 输入 `@codex 核对交付清单`，检查演示回显。输入 `/summon ui` 可取得有效期 60 秒的本机一次性链接，请勿分享。退出 Pi 后链接服务停止。

**原生桌面演示** 需要 Rust 和本机链接器，详见[构建与打包](desktop/README.md)。

~~~sh
cargo build --release --locked --manifest-path desktop/Cargo.toml
node scripts/desktop.cjs --demo
~~~

[Pi 命令](USAGE.md) · [后台 CLI](docs/usage.zh-CN.md) · [Codex MCP 插件](plugins/summon/skills/delegate/SKILL.md) · [通讯协议](PROTOCOL.md) · [MIT 许可](LICENSE)
