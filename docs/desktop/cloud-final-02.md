# 桌面候选版 1.1.0-rc.6 · 云端验收与本机接力

[草稿 #26](https://github.com/chthollynotaserious-afk/summon/pull/26) 以 [草稿 #25](https://github.com/chthollynotaserious-afk/summon/pull/25) 的 `d44abf1` 为基线。三个包均来自 [3f2ced131279d197bc3bfde3437576fbaeff1393](https://github.com/chthollynotaserious-afk/summon/commit/3f2ced131279d197bc3bfde3437576fbaeff1393)。之后只更新验收脚本、文档及截图，程序和打包输入保持不变。

**仅供私下试用。** 没有创建标签、签名或公开 Release。下列摘要可交叉核对手里收到的文件，不能代替发布者签名。公开下载仍是 [rc.2](v1.1.0-rc.2.md)。保留旧程序目录，在空目录试用。Windows 桌面尚需真机确认。

[首次试用](../../desktop/TRIAL.md) · [English instructions](../../desktop/README.en.md) · [派发次数和原单状态](../absorb/dispatch-on-demand.md) · [一次性源码对照](../absorb/agent-parliaments.md) · [键盘与消息操作](composer.md)

## 先走一单

先对照下方摘要表核实 ZIP。Windows 可运行 `Get-FileHash .\Summon-windows-x64-portable.zip -Algorithm SHA256`。Linux 可运行 `sha256sum Summon-linux-x64.zip`。若不一致请停止。

1. Windows x64 首选 `Summon-windows-x64-portable.zip`，内置 Node 24.22.3。轻量版和 Linux x64 使用 PATH 中的 Node 24。完整解压，进入 `Summon` 目录。Linux 需要图形环境、X11 或 XWayland、中文字体。首次复验请使用独立测试用户。
2. Windows PowerShell 运行 `$env:SUMMON_DESKTOP_OFFLINE='1'`，再运行 `.\Summon.exe --demo`。Linux 运行 `SUMMON_DESKTOP_OFFLINE=1 ./Summon --demo`。演示使用离线替身，请勿输入真实项目材料。
3. 在群聊输入 `@Lead 请合计活动预算：800 + 350 + 120`，按 Ctrl + Enter。先拒绝一次，核对没有工单。重新确认后检查 #1 里的 1270。右键点击这条回执，选「引用回复」，单点名 `@Review 请复核金额。`。预览应只列 Review，显示引用的单号、片段和本次指令。确认后生成 #2。这里的替身会回显收到的文字，不能证明实际模型做过复核。
4. 按 Ctrl + Q 退出界面。重新打开同一入口应能看到原有工单。先核对原单，再通过「更多 → 窗口与退出 → 停止后台并退出」结束试用。点「暂停派单」保留在途工作。需要急停时按 Ctrl + Shift + S，恢复后不要重复派发结果未明的工单。

| #25 原界面 | rc.6 候选 |
| --- | --- |
| ![原版在同一离线预算案例中以文字显示余量](cloud-final-02/before.png) | ![候选版在同一案例中显示分池余量、周停派线和时间](cloud-final-02/after.png) |

两图均运行实际 Linux 解压包，使用同样的临时演示账本结构、同一输入和合成周读数。Codex 为 63%，有重置时间。Claude 为 24.5%，无重置时间。两者都不代表真实订阅。

| 复制和引用 | 确认收件人和原文 |
| --- | --- |
| ![Lead 第一单的可见回执菜单](cloud-final-02/quote.png) | ![只批准一次交给 Review 的引用](cloud-final-02/consent.png) |
| ![深色小窗里的命令建议和急停](cloud-final-02/compact.png) | ![项目下两种已授权的离线 CLI 和当前岗位](cloud-final-02/clients.png) |

菜单与确认来自离线演示。小窗为 Slint 实际渲染的合成测试帧。CLI 管理画面来自独立演示项目中的两个进程替身。所有截图均在云端虚拟显示器拍摄。

Windows x64 便携版在 Wine 中运行同版核心。可查看[关闭 GUI 后重开取回 #1 的画面](cloud-final-02/wine-reopened.png)和[换绑至绿色 profile 后收到 #2 的画面](cloud-final-02/wine-rebound.png)。标题中的项目编号来自临时测试。两个 profile 均未读取真实登录或订阅。

## 构建和测量

| 包型 | #25 字节 | 候选字节 | 变化 | 候选 SHA-256 |
| --- | ---: | ---: | ---: | --- |
| Windows x64 内置 Node | 41,214,227 | 41,320,174 | +0.26% | `dcc4c4a77ce9034452c48a7d4ed3afeb737301b2fdef200dacc209556e9fe98e` |
| Windows x64 轻量版 | 6,260,810 | 6,366,765 | +1.69% | `200c7f16ecc47b6d078619ecfc906227988db1ef1e262fbd9947a74d0318ceb8` |
| Linux x64 | 7,707,834 | 7,823,384 | +1.50% | `6c337a06c24fb55e2e9890c398928569b0cd29fb69b764c6f4a33aab9f1087d3` |

同一次只读对照中，rc.2 自带运行时包为 40,783,860 字节、Lite 为 5,830,449 字节。Agent-Parliaments v1.5.8 的 Windows 自带运行时安装程序为 105,037,089 字节。后者的压缩和分发方式不同，不能据此推算内存、速度或实际费用。

未压缩的 Windows GUI 从 11,488,256 增到 11,786,752 字节（+2.60%），Linux 从 15,354,440 增到 15,683,272 字节（+2.14%）。两种 Windows 归档共用同一份 GUI。

从两个独立的 `git archive` 源码目录，用同一台 Debian 13 x64 云机、Rust/Cargo 1.101.0、Slint 1.19.1、软件渲染、锁定依赖、`bundle` 配置构建。Windows 目标为 `x86_64-pc-windows-gnu`，使用 MinGW-w64 POSIX 和 `--no-insert-timestamp`。Linux 目标为 `x86_64-unknown-linux-gnu`。详见[构建命令](../../desktop/README.md)。固定 `SOURCE_DATE_EPOCH=946684800`、UTC、`C.UTF-8`，关闭增量编译，用 `--remap-path-prefix` 将 Cargo 缓存、目标目录和源码目录映射为 `/cargo`、`/target` 和 `/src`。不同工具链、链接器或压缩库可能产生不同的字节。

打包器核对 Node 官方 ZIP 的固定摘要。逐包核对 ZIP 校验、路径、内部清单、解压后的源码和二进制架构。逐字节比对确认，两种 Windows 包除运行时、包标识和对应清单外完全一致。保留 MIT、Slint Royalty-free 2.0、第三方依赖和 Rust 标准库声明，Windows 另含 MinGW，便携版另含 Node 许可。相对 #25，Cargo 清单和锁文件只调整桌面版本，未引入依赖或后台服务。

| 环境 | #25 GUI | 候选 GUI | #25 核心 | 候选核心 |
| --- | ---: | ---: | ---: | ---: |
| Windows x64 内置 Node · Wine | 72.42 / 2.83% | 72.16 / 2.83% | 142.04 / 0.08% | 141.95 / 0.00% |
| Windows x64 轻量版 · Wine | 71.96 / 1.58% | 72.24 / 2.83% | 143.39 / 0.00% | 144.04 / 0.08% |
| Linux x64 · Xvfb | 27.27 / 1.08% | 27.71 / 0.42% | 55.84 / 0.00% | 55.35 / 0.08% |

前台表与下方的隐藏和退出表均列出进程 RSS 末值（MiB）和单核 CPU 百分比。主表每种构建各采一次 12 秒窗口，CPU 取进程用户态与内核态时间增量除以墙钟时间。零表示该窗口没有计到 CPU 时间。任务已结束，外部 CLI 已退出。RSS 包含共享映射，不可相加当作独占内存。Wine 10 的读数包含兼容层开销，未计独立的桌面、显示服务器和 Wine 辅助进程。短样本受调度与缓存影响，不能推算真机性能或订阅成本。

| 候选版 | 隐藏 GUI | 隐藏后核心 | GUI 退出后核心 |
| --- | ---: | ---: | ---: |
| Windows x64 内置 Node | 72.21 / 0.00% | 141.95 / 0.08% | 140.07 / 0.17% |
| Windows x64 轻量版 | 72.31 / 0.00% | 144.04 / 0.00% | 142.15 / 0.17% |
| Linux x64 | 27.71 / 0.00% | 55.35 / 0.00% | 55.36 / 0.00% |

Linux 另用同版 Pi 运行时在合成项目上执行一次状态查询，保留 Node 进程等待输入。其 RSS 为 34.76 MiB，前台桌面核心多 20.59 MiB。两者的工作历史和加载模块不同。这一差值不能解释为长期固定开销，普通 CLI 完成后即可退出。

Windows 轻量包前台 GUI 在两个 12 秒窗口内消耗的 CPU 时间从 0.19 秒变为 0.34 秒。两种 Windows 包的候选 GUI 文件逐字节相同，便携版前后均为 0.34 秒，隐藏后均未计到 GUI 的 CPU 时间。不能仅凭这一组差值判断持续性退化。

Wine 只安装了 x64 运行环境，初始化空前缀时有 32 位辅助程序缺失提示。测试环境另装中文字体和 Wine 需要的 zlib，均未打入 Summon。这里没有验证 32 位环境。

## 复验记录

- [候选源码 CI](https://github.com/chthollynotaserious-afk/summon/actions/runs/52142221577) 在 Windows 与 Ubuntu 的 Node 22、24 四个作业均通过。Linux 另从干净源码用 Node 22.24.0 和 24.24.0 分别执行 `npm test`，各 461/461。准备服务端依赖和插件后，`npm test --prefix server` 各 9/9。无跳过。Rust 格式检查、Clippy 零警告和 5 项单测通过。
- [初次 Windows Node 24 失败](https://github.com/chthollynotaserious-afk/summon/actions/runs/52137091516) 的注解显示第二位写入者异常退出，栈在 `store.cjs:22` 和 `usage.cjs:98`。日志下载受限，不能断言原始错误码。本地双连接在同一位置复现 `SQLITE_BUSY`。仅当导入用量时、事务回调尚未开始，允许再取锁一次。回调、提交、派单和外部调用都不重试。[修复后](https://github.com/chthollynotaserious-afk/summon/actions/runs/52139175627)及[桌面整合后](https://github.com/chthollynotaserious-afk/summon/actions/runs/52140999551)均为 4/4。未修改工作流、超时和权限。GitHub 对现有 checkout 和 setup-node v4 的 Node 20 运行时给出弃用提示，本轮保留原有工作流版本。
- 两个旧基线各复现 6 次无关忙岗阻塞。候选的 11 个定向测试文件共 122/122，含 52 个单次派发用例。Wine 下 Windows Node 24.22.3 另跑用量恢复、单次派发、桌面 CLI、原生宿主及 Pi UI，共 93/93。测试集合有重叠。
- Pi RPC 和 TTY、Chromium 1280 和 390 像素通过。Desk 关和开各 14 个误派负例。终端与浏览器在同一宿主下安装两个程序、三个 profile，派发、换绑、卸载，调用 1/1/0。RPC 宿主模型调用为零。
- [原生控件测试](../../tests/ui-composer.py)覆盖 100% 和 150% 缩放。10% 调到 40% 时，合成帧里的周线从约 855 移到 941 逻辑像素。真实离线窗口另确认 10% 改至 24%。拒绝引用不建单，切群后撤销不恢复旧群文字。Fcitx 5 拼音、七组误派负例、最小窗与 150% 缩放、托盘恢复、首次引导、文件和目录按次授权均通过。
- [原生桌面回归](../../tests/ui-desktop.py)在隔离项目中从图形界面添加文本和 JSON 两种替身。首次核对没有启动程序，运行中和回执待处理时禁止换绑。核清旧单后切换、解绑、移除、暂停、恢复、急停，同一核心 PID，实际进程调用 1/1/0。首次并行复验曾在固定等待结束时读到旧清单。现在验证实际清单和授权文件都已提交、撤销的稳定 ID 与确认一致。Linux 持锁复验中，确认时两份文件都不变，释放测试锁后只撤销指定的 profile。合成周余量 9.9% 拦截已预览的派单。另用 29% 线核对 29% 放行、28.999% 停派、仅短窗口更新时保留周停派。
- 三个候选 ZIP 逐个解压运行。Windows 两包在 Wine 10 中启动，Linux 在 Xvfb 中启动。实际 GUI 退出后在途任务继续，重开取回唯一回执。每包的完整流程包含换绑、拒绝、验收和急停，三份本地 profile 分别启动 2、1、0 次。
- Linux 解压包离线升级 rc.5 → rc.6 成功。另一次在新核心启动时注入故障，自动回到 rc.5。演示工单未重发，引导完成标志未变，设置、绑定、记忆、会话和队列的五个合成样本逐字节不变。GitHub 响应使用本地夹具，未向真实更新渠道发布。
- 记忆与会话只用独立目录和合成数据。三源分开授权，预览和引用后撤销，不将原文留在账本。受控会话验证同轮回执、空闲接续与解绑，未实测外部账号。普通 CLI 的插话走独立任务，不能宣称原生同轮生效。

## 本地验收清单

- [ ] 在实际 Windows x64 上分别测内置 Node 与外部 Node。检查含空格和中文的解压路径、中文输入法、125% 和 150% 缩放、跨屏、小窗、托盘、通知脱敏、退出窗口与重开。保留系统安全检查。
- [ ] 用独立测试项目和两个已知身份的 profile 检查 CC Switch 切换。先核对程序、参数、账号、只读范围与费用。变更外部清单后主动刷新，旧确认应失效。别把命令行工具在外部切换账号等同于 Summon 已核验新身份。
- [ ] 按[记忆矩阵](native-memory.md)和[会话矩阵](native-sessions.md)逐一复核 Codex、Claude Code 和 Antigravity 的 IDE 与 CLI。只选测试项目。外部任务运行时，需有相同会话和轮次结束前的接收事件才算实时插话。接口不支持时保留不可用原因，不做中断重发。
- [ ] 在另行获准的本地环境核实真实订阅、重置时间、账单和实际费用。未知值保持未知。云端没有读私人记忆、真实凭据或调用付费模型。

如要回退，先暂停派单，查清运行中、待验收和结果未知的原单，退出核心。保留用户目录，不重放任何任务。用旧目录启动已核验的程序。源码复验可分别检出上述两个提交到独立目录。按需调度的回滚顺序见[专项记录](../absorb/dispatch-on-demand.md)。
