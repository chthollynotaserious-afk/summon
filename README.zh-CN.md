# Summon

[English](README.md) · [终端演示](#终端演示) · [桌面演示](#桌面演示) · [接入自己的 CLI](#接入自己的-cli) · [急停与退出](#急停与退出)

**Summon 把你自己的 AI 命令行工具放进同一个本地群聊。** 让 Lead 核对交付清单，再把选定的内容交给 Review 复核。每个任务都有单号，可以看收件人、发送原文和回执。你可以用 Codex、Claude Code、Antigravity（AGY）或自行接入的 CLI。换工具或账号时，给空闲岗位换绑即可，旧单仍能查。

![Summon 原生桌面浅色界面，左侧是给 Lead 的任务与演示回执，右侧是岗位、工单和额度，右上角有急停](docs/desktop/demo.png)

*原生桌面运行截图。图中是离线回声，额度未知。另见[深色界面](docs/desktop/wine-accepted.png)和[发送前的确认](docs/desktop/approval.png)。*

## 第一次运行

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

已有按仓库说明构建的[试用包](desktop/TRIAL.md)时，完整解压后运行 `Summon.exe` 或 `./Summon`，默认进入演示。Linux 窗口已在 Xvfb 下运行，Windows x64 程序已在 Wine 下运行。Windows 真机的输入法、托盘、混合 DPI 和权限仍待验证，见[实测记录](docs/desktop/README.md)。

## 接入自己的 CLI

建议先按[离线桥接练习](docs/absorb/cli-hotplug.md)跑一遍。示例 `lab-green` 只统计输入字节数。换成自己的程序后，它可以用你的本机权限运行，也可能把内容发给服务商。

1. **在仓库外准备配置。** 在私人目录创建 `pi.json`，例如 `{"project":"local-trial","routes":[]}`。把 [CLI 模板](config/pi.clients.example.json) 复制为 `clients.json`，两处 `project` 要一致，删掉不用的条目。设置当前终端的 `SUMMON_PI_CONFIG` 和 `SUMMON_PI_CLIENTS`，分别指向这两个文件的绝对路径。建议用 `SUMMON_ROOM_HOME` 指定独立的账本目录。Unix 下私人目录和 profile 目录权限用 `700`，清单用 `600`。
2. **每个账号独立登录。** 用 CLI 自己支持的登录方式，给每个 profile 分配稳定的 `id`、`profile` 和独立的 `home`。核实它确实使用该目录。不要复制凭证、切换全局登录或把密钥写入清单。指定真实可执行文件的绝对路径、固定参数、允许的岗位和模型档位。非交互式标准输入输出用 `text`，特殊协议用项目外已审查的[桥接脚本](scripts/example-cli-bridge.cjs)适配 `json-v1`。不支持用 shell 拼接任务。
3. **核实再启用。** 模板默认关闭。确认只读权限、订阅和无额外扣费后，才设 `enabled: true`、`readOnly: true`、`subscription: "no-overage"`，并在启动环境设 `SUMMON_PI_SUBSCRIPTION=no-overage`。这些是你的声明。

检查清单、程序、脚本和每个参数，再在本机逐行执行下列 PowerShell 命令。第二行的占位符需替换为第一行输出、经你核对的 64 位十六进制摘要。聊天消息和模型回复都不能注册程序或更改启动参数。

~~~powershell
node scripts/pi-clients.cjs review "$env:SUMMON_PI_CLIENTS"
node scripts/pi-clients.cjs trust "$env:SUMMON_PI_CLIENTS" "REPLACE_WITH_REVIEWED_SHA256"
node scripts/pi-doctor.cjs --json
~~~

`pi-doctor` 只检查本机条件，包含 Pi 依赖。`BLOCKED` 时先排查原因。`LOCAL_CHECKS_PASSED` 也不能证明账号、计费或远端权限。仅用桌面无需安装 Pi。核实配置后，从同一终端运行 `node scripts/desktop.cjs` 或 `node scripts/pi-start.cjs`，**去掉 `--demo` 才使用项目配置**。试用包需显式加 `--live`。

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
