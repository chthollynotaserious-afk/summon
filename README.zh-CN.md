# Summon

[English](README.md) · [首单演示](#两张工单复核一笔预算) · [接入自己的 CLI](#接入自己的-cli) · [终端演示](#终端演示) · [急停与退出](#急停与退出)

**把自己的 AI 命令行工具放进一个本地群聊。** 让 Lead 先算一笔预算，等回执到了，再挑出要复核的数字交给 Review。每次派单都能查看收件人、原文和回执。岗位可以换绑 Codex、Claude Code、Antigravity 或自己的 CLI，旧单仍可查看。

**[下载 Windows x64 便携版 · 内置 Node，免编译](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64-portable.zip)**　[预发布 v1.1.0-rc.2](https://github.com/chthollynotaserious-afk/summon/releases/tag/v1.1.0-rc.2) · [SHA256SUMS](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/SHA256SUMS)

| 选择一个包 | 下载后需要什么 | 完整解压后在 `Summon` 目录启动 |
| --- | --- | --- |
| [Windows x64 便携版](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64-portable.zip) · 38.89 MiB | 已带 Node.js 24.22.3，推荐初次使用 | 双击 `Summon.exe` |
| [Windows x64 轻量版](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64.zip) · 5.56 MiB | PATH 中有 Node.js 24 | 双击 `Summon.exe` |
| [Linux x64](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-linux-x64.zip) · 6.91 MiB | Node.js 24、glibc ≥ 2.39、libgcc、X11 或 XWayland、Fontconfig、FreeType、中文字体 | `./Summon`，若执行位丢失先运行 `chmod +x Summon` |

Windows 可执行文件没有 Authenticode 签名。下载后先用 `Get-FileHash .\Summon-windows-x64-portable.zip` 或 `sha256sum Summon-linux-x64.zip` 对照摘要，再解压整个 ZIP。保留子目录。Windows 版已用 Wine 运行，真机输入法、托盘、混合 DPI 与权限仍待验证。

![Linux 原生窗口实录，从输入预算、确认给 Lead、收到合计，到另行确认给 Review 并收到复核回执](docs/desktop/budget.gif)

*rc.1 真实桌面录屏，使用合成数字和本地加法替身。两种练习句式可换整数，其他消息回显原文。没有调用模型或读取真实订阅。[静态截图](docs/desktop/budget.png) · [深色界面](docs/desktop/wine-accepted.png) · [发送确认](docs/desktop/approval.png)*

## 两张工单复核一笔预算

直接启动进入**离线演示**，无需登录或订阅。首启可点「填入离线示例」，再按提示亲自确认。跳过后可在「关于 → 新手引导」[重看六步提示](docs/desktop/onboarding.md)。

假设办一场读书会，场地费 800 元、茶歇 350 元、印刷费 120 元。

1. 输入 `@Lead 请合计活动预算：800 + 350 + 120`，按 **Ctrl + Enter**。核对收件人、权限和实际发送全文，点「同意本次」。按 Esc 可拒绝。
2. 收到 `[DEMO codex]` 的 1270 后，另发 `@Review 请复核活动预算：800 + 350 + 120 = 1270`。确认只把这一行给 Review。第二张单会回报合计一致。
3. 点右侧工单看详情，逐单点「结束」释放岗位。重新试时把第二条中的 1270 改成 1271，可以看到「合计不符」。结束只结单，验收需另行验证。

**中途想补一句？** 在 rc.2 或使用普通 CLI 时，任务运行中点「插话」，点名另一个空闲岗位，例如 `@Review 单独核对印刷费 120 元是否已列入清单`。核对后单独确认。插话会开新单，正在运行的 CLI 收不到补写内容。若复核依赖 Lead 的结果，就等回执到达后再发。

## 从旧版升级

**rc.2 首次带有[桌面更新器](docs/desktop/updates.md)。** 使用旧版时，请先处理完工单并停止旧核心，再手动下载一次，解压到新目录。原有配置和数据留在应用目录外。

启动时及每 12 小时会向本仓库的 GitHub Releases 检查更新，已核验签名和摘要的同型包会自动暂存。点「更新」可查看进度、手动检查或关闭自动检查。仅在空闲且确认重启后安装。若希望完全离线演示，启动前设 `SUMMON_DESKTOP_OFFLINE=1`。

## 桌面空闲实测

以下是 v1.1.0-rc.2 在 Debian 13 x64 上完成离线任务后，前台静置 12 秒的采样。每格为结束时 RSS 和占单核的平均 CPU。零表示采样期未计到 CPU 时间。[原始读数、包体和复验步骤](docs/desktop/v1.1.0-rc.2.md)

| 解压包与运行环境 | GUI | Node 核心 | 外部 CLI |
| --- | ---: | ---: | --- |
| 便携版 · Wine 10 | 70.6 MiB · 1.08% | 141.7 MiB · 0.00% | 已退出 |
| 轻量版 · Wine 10 | 70.9 MiB · 1.50% | 141.9 MiB · 0.17% | 已退出 |
| Linux · Xvfb | 26.1 MiB · 1.16% | 55.5 MiB · 0.17% | 已退出 |

采样排除 Wine 服务和测试工具，各进程可能共享内存。实际 CLI 工作时另计，Windows 真机暂无数据。资源读数无法说明模型消耗或 token 节省。

## 接入自己的 CLI

**源码候选版 1.1.0-rc.6** 可以直接操作原生界面。上面的 rc.2 下载使用下方清单方式。候选版先选「设置」，输入项目目录并确认打开独立窗口。点「发现程序」或「添加 CLI」，核对程序、固定参数、profile、费用和只读声明。保存后还须点击空闲岗位完成绑定。检查只读取配置，外部清单变化后要明确点「刷新清单」。[候选包操作说明](desktop/TRIAL.md) · [云端验收与本机复验](docs/desktop/cloud-final-02.md)

用 `@` 或 `/` 选择成员和命令。右键点一条可引用的消息，选「引用回复」，再点名一个岗位，核对片段和收件人后确认。只需复制时选「复制文字」。各池分别显示余量、可得的重置时间和周停派线。未知额度不会画成满格。候选版从「更多 → 窗口与退出」停止后台。

### 清单接入与终端

建议先按[离线桥接练习](docs/absorb/cli-hotplug.md)跑一遍。示例 `lab-green` 只统计输入字节数。换成自己的程序后，它可以用你的本机权限运行，也可能把内容发给服务商。

1. **在仓库外准备配置。** 在私人目录创建 `pi.json`，例如 `{"project":"local-trial","routes":[]}`。把 [CLI 模板](config/pi.clients.example.json) 复制为 `clients.json`，两处 `project` 要一致，删掉不用的条目。设置当前终端的 `SUMMON_PI_CONFIG` 和 `SUMMON_PI_CLIENTS`，分别指向这两个文件的绝对路径。建议用 `SUMMON_ROOM_HOME` 指定独立的账本目录。Unix 下私人目录和 profile 目录权限用 `700`，清单用 `600`。
2. **每个账号独立登录。** 用 CLI 自己支持的登录方式，给每个 profile 分配稳定的 `id`、`profile` 和独立的 `home`。核实它确实使用该目录。不要复制凭证、切换全局登录或把密钥写入清单。指定真实可执行文件的绝对路径、固定参数、允许的岗位和模型档位。非交互式标准输入输出用 `text`，特殊协议用项目外已审查的[桥接脚本](scripts/example-cli-bridge.cjs)适配 `json-v1`。不支持用 shell 拼接任务。
3. **核实再启用。** 模板默认关闭。确认只读权限、订阅和无额外扣费后，才设 `enabled: true`、`readOnly: true`、`subscription: "no-overage"`，并在启动环境设 `SUMMON_PI_SUBSCRIPTION=no-overage`。这些是你的声明。

在解压的 `Summon` 目录或仓库根目录操作。便携版可将下方命令开头的 `node` 替换为 `.\runtime\node.exe`。检查清单、程序、脚本和每个参数，再在本机逐行执行下列 PowerShell 命令。第二行的占位符需替换为第一行输出、经你核对的 64 位十六进制摘要。聊天消息和模型回复都不能注册程序或更改启动参数。

~~~powershell
node scripts/pi-clients.cjs review "$env:SUMMON_PI_CLIENTS"
node scripts/pi-clients.cjs trust "$env:SUMMON_PI_CLIENTS" "REPLACE_WITH_REVIEWED_SHA256"
~~~

**使用自己的项目**时，从同一终端启动 `.\Summon.exe --live` 或 `./Summon --live`。运行中的旧核心会复用启动时的环境。换项目配置前先停旧核心。桌面无需 Pi。

源码用户可用 `node scripts/pi-doctor.cjs --json` 检查 Pi 依赖和本机配置。出现 `BLOCKED` 时先排查，`LOCAL_CHECKS_PASSED` 也不能证明登录、计费或远端权限。核实后运行 `node scripts/desktop.cjs` 或 `node scripts/pi-start.cjs`，去掉 `--demo` 才使用项目配置。

### 点名与换绑

点桌面成员或群聊设置中的「换绑」，选择 CLI、profile、模型和档位。也可在 Pi 逐行试用下列命令。示例假定已配置上面的离线桥，等回执到达后再查单和结单。

~~~text
/summon clients refresh
/summon clients check lab-green
/summon slot set lead lab-green.standard
@Lead 核对交付清单
/summon show 1
/summon close 1
~~~

- **发送前看收件人。** 桌面和浏览器会显示一次性确认，60 秒后失效。Pi 终端给外部 CLI 岗位派单也会请求确认。直接点名已授权的内置目标（如 `@codex`）可能立即派发。
- **两人独立执行才同时点名。** 在群聊中，两个岗位均已绑定且空闲时可输入 `@Lead 和 @Review 各自检查清单`。有先后顺序、条件或排除对象时请逐单发送，等上一单有结果再决定下一单。
- **空闲时换绑。** 在途、结果未知或待验收时先查原单，处理完再改绑。修改清单或程序后重新核对、批准并刷新，旧确认失效。移除时先执行 `/summon slot drop lead`。更改环境变量时需重启 Pi 或停止并重开桌面核心。

## 问诊会把什么发给谁

**Desk 问诊默认关闭，演示不接真实问诊。** 关闭时，未点名的普通任务不会自动交给模型。静态预览里的开关只影响模拟。要在真实项目启用，需同时满足以下条件。

- 按[内置路线模板](config/pi.example.json)在项目配置中添加本机 OpenCode Go 的 `opencode-go/kimi-k3.2-flash` 路线。Windows 用 `SUMMON_PI_OPENCODE` 指定原生可执行文件的绝对路径。设定有效的 `expiresAt`（UTC 毫秒）、`pool: "go"`、`pinnedOnly: true`，核实只读及订阅权限。确认余额支付及自动充值均关闭后才设 `SUMMON_PI_GO=balance-off`。用 `SUMMON_PI_ENABLE` 列出获准的内置路线 ID，以逗号隔开。
- 启动前设 `SUMMON_PI_TRIAGE` 为 **项目 ID 的精确值**，在 `SUMMON_PI_LEVELS` 中按模型列出已核实的从低到高档位。重启宿主，在 Pi 用 `/summon slot set triage kimi-final` 绑定实际路线 ID。问诊锁定第二档，Work 用第一档，不能填 `default`。按需绑定 Lead 和 Work。关闭时清除 `SUMMON_PI_TRIAGE` 并重启宿主。
- 普通问诊的第一次确认会把原话发给 Kimi，**消耗一次真实调用**。需要转给 Lead 或 Work 时再次确认，含糊、超时或格式错误会停止转交。问诊不授予写入权限。另行预授权的 `/summon once` 有不同的调用上限，详见[岗位与问诊](docs/pi-slots.md)。

候选版的 [`/summon once` 按需调度](docs/absorb/dispatch-on-demand.md) 仍需事先配置 Kimi、本地 AGY Lead 和 DS Work。若无关岗位正忙，确认框只列出可授权路径。问诊或计划确需忙岗时会停下并保留原单。没有 Kimi 时请明确点名可用岗位。

## 读取原生记忆

**桌面源码构建 1.1.0-rc.3** 新增[只读记忆面板与六项支持矩阵](docs/desktop/native-memory.md)。上方的 rc.2 下载包尚未包含。用 `--project` 加项目绝对路径打开，点「记忆」，核对来源和范围，再授权、检索、预览或撤销。可选其他 profile，无需编写清单或迁移数据。全局内容和归属待确认的目录单独授权。只读项目不能派单。

Codex 与 Claude Code 已用 Linux 客户端和合成数据核对。Antigravity IDE 的 Knowledge Items 仅验证了格式样本，AGY CLI 1.6.4 长期记忆读取仍未确认。在已配置的 `--live` 项目引用时，先选一行，再点名一个岗位并单独确认。接收方可保留原文。

## 接续原生会话

**桌面源码构建 1.1.0-rc.4** 支持[按项目和 profile 选择原会话](docs/desktop/native-sessions.md)。rc.2 下载包没有这个入口。在已核验的真实项目中，用「会话」授权发现，核对 ID 并绑定岗位，再发 `@Lead 优先核对印刷费`。看清确认框里的「实时插话」或「空闲续聊」。普通 CLI 的「插话」仍是另发独立工单。

Linux 离线实测了 Codex 的同轮回执、Claude Code 的空闲续聊。AGY 仅尝试发现，未认证会提示原因。IDE 和 Windows 真机支持范围请先看矩阵。会话控制与记忆授权分开，解绑不会中断原任务。

## 权限与额度

- **只给必要材料。** 拖入文件或目录先在本机预览，选定一份文本和一个收件人后再确认。[本地 IDE 任务和记忆](docs/pi-local-context.md)默认关闭，按项目只读，引用片段需单独授权。回执可能包含原文，请保护本机账本。
- **派单前检查额度。** `/summon status` 查看状态，`/usage` 查看用量。Token 数不能推算订阅余额。外部 CLI 额度显示未知。项目默认在已记录的 Codex 或 AGY 周剩余低于 **10%** 时拦截新派发。缺少读数时无法保证余量，仍须核实订阅、预算和[额度限制](docs/pi-routing.md)。

## 急停与退出

| 你想做什么 | 操作与结果 |
| --- | --- |
| 暂停或恢复 | `/summon pause` 阻止新派单。`/summon resume` 恢复接单，旧单不会重发。 |
| 立即停派 | 点「急停」、单独输入 `STOP` 或在桌面按 **Ctrl + Shift + S**。同时请求中断受控的本机进程。远端是否停止要另查，遇到 `UNKNOWN` 先查原单，避免重复派发。 |
| 离开再回来 | 关窗隐藏，**Ctrl + M** 打开迷你窗。**Ctrl + Q** 仅退出 GUI，已批准的在途任务继续。用同一启动命令重开，按原单号取回回执。 |
| 完全退出 | 桌面空闲后选「窗口 → 停止核心并退出 GUI」并确认。Pi 终端在空输入框连按两次 **Ctrl + C** 退出。 |

## 终端与源码构建

准备 Git 和 **Node.js 24**，在终端获取源码。下面的命令都从仓库根目录执行。选一个入口就能试，不需要模型、密钥或订阅。

~~~sh
git clone https://github.com/chthollynotaserious-afk/summon.git
cd summon
~~~

首次下载源码和依赖需要网络或完整缓存。准备好后，两个 `--demo` 都可断网运行，只用本机替身。终端和桌面各自保存演示记录，分别在用户目录下的 `.summon/pi-demo` 和 `.summon/desktop-demo`。只想看界面时，可直接用浏览器打开本地 [ui/summon.html](ui/summon.html)，它只模拟交互。

### 终端演示

在交互式终端安装仓库锁定的 Pi 1.12.0。无需全局安装 Pi 或编译桌面程序。已有完整 npm 缓存时，第一行可追加 `--offline`。

~~~sh
npm ci --prefix pi-host --ignore-scripts --no-audit --no-fund
node scripts/pi-doctor.cjs --demo
node scripts/pi-start.cjs --demo
~~~

1. 检查结果应为 `DEMO_READY`。Pi 若提示 `No models available`，演示仍可用，无需登录。
2. 在 Pi 输入 `@codex 核对交付清单`。看到 `[DEMO codex] 核对交付清单` 后，输入 `/summon status` 查看单号，`/summon show 1` 查看第一单。后续请把 `1` 换成实际单号。
3. 想在浏览器中确认派单，输入 `/summon ui`，在同一台机器上打开一次性链接，60 秒内有效，请勿分享。保持 Pi 运行，再输入一条 `@codex` 任务，检查全文后选择拒绝或同意。退出 Pi 会关闭这个入口。

### 桌面演示

原生窗口使用 Rust 和 Slint，独立于 Pi 终端。源码构建需要 Rust（实测 1.101.0）和本机链接器。Windows 可用 Visual Studio C++ 生成工具和 Windows SDK，Linux 需要 X11、Fontconfig、FreeType 和中文字体。详见[构建及打包](desktop/README.md)。

~~~sh
cargo build --release --locked --manifest-path desktop/Cargo.toml
node scripts/desktop.cjs --demo
~~~

首次启动已绑定 Lead 和 Review。输入 `@Lead 核对交付清单`，按 **Ctrl + Enter**。核对岗位、权限和实际发送全文，可先按 Esc 拒绝，再试一次「同意本次」。看到 `[DEMO codex]` 后，点右侧工单看详情，点「结束」释放岗位。**结束只结单，验收还需另行验证。**

可按[试用包指南](desktop/TRIAL.md)试用本地桥。另见[英文说明](desktop/README.en.md)和[桌面测试记录](docs/desktop/README.md)。

<details>
<summary>可选入口 · 在 Codex 安装本地 MCP 插件</summary>

已安装支持插件的 Codex CLI 时，可单独使用后台协作功能。生成的插件引用本机绝对路径，请保留源码目录。安装完成后新开 Codex 会话。

~~~sh
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
~~~

在仓库根目录执行 `npm test` 和 `npm test --prefix server` 可运行离线回归和 MCP 测试。

</details>

[Pi 命令手册](USAGE.md) · [后台 CLI](docs/usage.zh-CN.md) · [插件协作指南](plugins/summon/skills/delegate/SKILL.md) · [通讯协议](PROTOCOL.md) · [MIT 许可](LICENSE)
