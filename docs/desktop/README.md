# Summon Desktop

[快照 4.0](../../SNAPSHOT-4.0.md) · [快照 3.0](../../SNAPSHOT-3.0.md) · [Desk 交付和 Drive](desk-delivery.zh-CN.md) · [目录只读](folder-reader.md) · [原生会话](native-sessions.md)

## Summon 原生桌面试用验收

[rc.6 云端候选验收](cloud-final-02.md) · [rc.2 预发布包及校验值](v1.1.0-rc.2.md) · [rc.1 记录](v1.1.0-rc.1.md)。下文记录早期开发版，旧摘要只对应当时的构建。

[第一次试用](../../desktop/TRIAL.md) · [构建和复跑](../../desktop/README.md) · [Slint 与 Qt 实测](probes/README.md) · [包摘要](SHA256SUMS) · [复验日志](results.txt)

Windows 优先的独立开发版，试用包源代码为 [1ff1b09](https://github.com/chthollynotaserious-afk/summon/commit/1ff1b0922abf96e638f9e584e7e62d07cc5ff0c2)。Windows x64 交叉编译产物在 Wine 下实跑，Linux x64 程序在 Xvfb 下实跑。所有输入、账号目录、任务、账本和额度均为临时合成数据。没有连接真实模型或私人账本。此阶段尚未合入 main、部署、签名或公开发版。

![Linux 原生窗口，第一单由 Lead 处理，插话另给 Review](chat.png)

## 最短路径

- Windows 解压便携包后双击 Summon.exe。轻量包需自己安装 Node 24。Linux 解压后运行 ./Summon。默认进入离线演示，第一次可输入「@Lead 核对交付清单」。
- 核对岗位、实际 CLI、模型、档位、任务原文和发送全文后再确认。Ctrl + Enter 发送，Esc 返回或拒绝，Ctrl + M 打开迷你窗，Ctrl + Shift + S 急停。
- 关闭窗口会隐藏，可从托盘或再运行相同启动命令恢复。Ctrl + Q 退出 GUI，已获准的任务继续。只有在「窗口」里确认停止核心才会关闭该项目的桌面核心。在途、待确认和正在验证时会拒绝。待验收工单可在重开后继续处理。
- 用自己的项目需明确运行 Summon.exe --live，并设置可信的项目配置。[试用步骤](../../desktop/TRIAL.md)包含只计算字节数的本机桥接示例。源码入口为 node scripts/desktop.cjs --demo，去掉 --demo 才使用已配置项目。HTML 仍可从 Pi 的 /summon ui 单独打开。

## 真实运行画面

以下为测试进程原始截图。测试每次生成随机项目和路线 ID，各组之间不同。带 Wine 标记的截图来自 Windows 可执行文件在兼容层中的运行。

|场景|截图|
|---|---|
|初次启动与手动关闭|[Wine 离线首屏](welcome.png) · [窗口与核心](window.png) · [批准后的本地回声](demo.png)|
|动态岗位、独立 profile、模型和档位|[选择 CLI](profiles.png) · [原文和完整材料](approval.png)|
|关闭 GUI 前后|[执行中](running.png) · [Wine 重开回执](wine-restored.png) · [暂停后整个核心重启](restart.png)|
|插话与多人分开授权|[Wine 插话确认](wine-interjection.png) · [双人确认](pair.png) · [Wine 两张原单](wine-pair.png)|
|验证、手工验收、急停|[Wine 深色已验收](wine-accepted.png) · [迷你窗](mini.png) · [Wine 急停后待核实](wine-stop.png)|
|低额度阻断|[正常任务预览](before-weekly.png) · [确认时剩余 9.9%](low-weekly.png)|
|本机预览与通知|[选中文件](preview.png) · [Wine 目录](wine-directory.png) · [Wine 正文](wine-preview.png) · [额度变化](quota-notice.png) · [回执变化](receipt-notice.png)|
|中文输入与归属声明|[150% 缩放拼音候选](ime.png) · [关于](about.png)|

## 核心与界面各做什么

[启动器](../../desktop/src/launcher.rs)只负责从已解压应用启动 Node。随后 [独立宿主](../../scripts/desktop.cjs)持有 Pi runtime，创建 Slint 视图，使用子进程私有标准管道单向传递每一侧的消息。GUI 没有 SQL、模型登录或执行器权限接口。再次启动时，Windows 命名管道或 Linux 抽象套接字只能请求显示窗口，不能传入任务、确认、路径或读取状态。Windows 允许同名管道有多个服务端。复现过同时启动多个核心，现用账本旁的空锁文件加操作系统排他锁，进程消失后自动释放，不向该文件写任务。

- [原生会话](../../src/pi/desktop.cjs)复用 [Pi UI 执行和确认流程](../../src/pi/ui.cjs)、控制器和同一 SQLite 账本。控制器保留任务 ID、群、岗位、配额和回执。只新增当前群和主题偏好。窗口最近输入的简短回显、草稿、待确认编号和待引文件均不随进程保存。
- 活跃窗口收到文件变更事件后合并读取快照，确认和额度过期用单次定时器。没有循环查询。文件观察失效时提示手动刷新。GUI 退出后没有托盘、提醒进程或后台界面刷新。核心只有经用户启动才存在。
- 每个视图有独立递增序号和一次性确认。提交仍在 Pi 预留事务内校验组别、版本、控制状态、材料和实际路线。确认最长 60 秒，拒绝、断连、切群、撤权、换岗和 STOP 都不能沿用。断线后不会自动重交。在途任务按原单继续，结果不明须核实，恢复不会重新派发。
- 「插话」需要同群里有在途任务，明确点名一个空闲岗位并重新确认。它创建独立任务，不改写已启动的 CLI 输入，也不附加首单历史。明确双人授权会创建两份独立预留，可能因后一道门禁只成功其中一份。请核对各自状态。
- [文件和目录](../../src/pi/desktop-drop.cjs)先本机预览。目录只看第一层，最多检查 128 个条目、列出 32 个候选。选一份不超过 8192 字节的 UTF-8 文本，明确一个收件人，显示完整发送材料，确认前后检查文件身份及内容。文件内的 STOP、点名和命令当作资料。拒绝或切群后重新选择。路径和疑似密钥等保守过滤仍需用户核对。
- 托盘、迷你窗和仅显示固定类别的短时原生通知在同一 GUI 内。审批通知用于后台窗口。没有系统通知历史，GUI 退出后重开从账本查结果。普通终端、MCP、Pi 和浏览器不加载 Slint，桌面包也不含 HTML、浏览器传输模块、Electron、WebView、Qt 或图形构建工具。

## 阶段与回溯

|提交|检查点|
|---|---|
|496cece · 1355ed2 · 8e1fbae|[Pi 群聊接入](../absorb/README.md)与[三家本地只读来源](../pi-local-context.md)|
|a5f4bdf → ff8b988|[原误派红测与 999 组对照](../absorb/dispatch-comparison.md)，原例由两单降至零确认、零派发|
|a1d2d5b|[独立 CLI 热插拔](../absorb/cli-hotplug.md)，两种外部协议，27 个文件，增加 1157 行，删除 67 行|
|b7c21b2 · 42361fe · 9783e8d|可退出 GUI 的宿主与原生窗口、托盘和提醒、文件预览|
|75f7df7 · 469b548 · 0d46f3e|试用包与单实例、窄屏及断线、重启和插话验收|
|20eafec → aa42279|[225 组后置限制和撤回](../absorb/dispatch-follow-up.md)|
|c23b88c → bb4ab97|[192 组漏写点名和条件任务](../absorb/dispatch-conditions.md)|
|5b2a13f → f738cb6|[266 组后续分句和终端列表](../absorb/dispatch-clauses.md)|
|722e90c → 51cd614|首次试用、包内示例与精简 Windows 字体缺失的复现和修复|
|d8dda7a · 5f67d5e|Windows OLE 拖放及托盘测试，修复 Wine 空队列持续唤醒|
|fbf2d8f · 1ff1b09|独立 Windows CLI、限时提醒和空闲恢复复验，处理 Ctrl+C 与音量键的映射冲突|
|a4d95c4|对齐隔离测试的托盘坐标并复测，不影响试用包|

四批共 1,682 组，均保留输入、预期与实收、确认文字、提交和派发次数。各表对比的是相应修复前的历史提交，不能将四表误派次数视为同一版上的累计事件。另用[同一基线重放所有输入](../absorb/dispatch-unified.md)。1,332 组应拦截且回调同意的输入在 8e1fbae 中派发了 1,464 次，试用版为零。170 组双人授权均按预期派发。派发保护只使用本地规则。引用、代码和回执不会追加收件人。多人场景遇到无法识别的附加要求可能保守拒绝，复杂任务请拆单。

## 包体与依赖

|x64 试用包|ZIP 字节|MiB|解压文件合计字节|文件数|需自备|
|---|---:|---:|---:|---:|---|
|Summon-windows-x64-portable.zip|40,683,201|38.80|109,395,338|60|Windows 桌面及中文字体|
|Summon-windows-x64.zip|5,729,794|5.46|15,289,966|58|另装 Node 24|
|Summon-linux-x64.zip|7,145,433|6.81|19,604,169|57|Node 24、兼容的 glibc、Fontconfig、FreeType、X11 或 XWayland 及中文字体|

轻量包和 Linux 包在 15 MB 参考值以内。Windows 两包用同一个 10,024,448 字节的 Summon.exe。便携包额外附带 93,944,648 字节的 node.exe 和官方许可，超出该参考值。Linux 主程序 13,725,512 字节。包里没有编译器、npm 依赖目录、用户配置、信任记录或账本。包外 SHA256 见[摘要](SHA256SUMS)，解压后的 MANIFEST.sha256 覆盖除清单自身外的文件。Windows 包未签名。

- [原生依赖](../../desktop/Cargo.toml)为 Slint 1.19.1、serde、serde_json 和 Windows 端的 windows-sys 0.61.2。使用 Winit 和软件绘制。包内 licenses/crates.txt 记录锁定的平台依赖、版本、来源及许可，普通依赖树含过程宏，Windows GNU 226 项，Linux 312 项。licenses/third-party.txt、rust-library.txt、Cargo.lock 及 GNU 包的 mingw-w64.txt 一同交付。Windows 导入系统图形、输入法和 Shell 等库。
- [打包脚本](../../desktop/package.py)按文件清单装包。便携包使用[官方校验表](https://nodejs.org/dist/v24.22.3/SHASUMS256.txt)对应的 node-v24.22.3-win-x64.zip，固定 SHA256 为 `e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f`。分发前仍需复核目标平台和所选许可。
- [许可补件](../../desktop/notices)来自 [clipboard-win](https://github.com/DoumanAsh/clipboard-win/blob/f5c82a7986ab40b61fc11969cdc10a243e73c175/LICENSE)、[taffy](https://github.com/DioxusLabs/taffy/blob/0064bd54cbe38bf1d8bcd6ec6ab0704d45fb048a/LICENSE)、[lyon](https://github.com/nical/lyon/blob/db98d26a1a90076a7a894262dcb51117eef643c8/LICENSE-MIT) 与[另一锁定版本](https://github.com/nical/lyon/blob/56219c95c658d4f39de7b190d98e57d5773ba241/LICENSE-MIT)，以及 Debian MinGW-w64 版权说明。Slint 关于页及 Qt 取舍见[探针记录](probes/README.md)。

## 占用如何测

解压包先完成整个派单、退出、重开、换绑、拒绝、拖放、验收与急停流程。每个状态先静置约 2 秒，用 psutil 取约 12 秒内进程的用户态加内核态 CPU 时间增量，除以实时时间。一个逻辑核为 100%。表格每格为 **末值 RSS（MiB）/ 区间 CPU**。RSS 包含共享页。0.00% 表示采样精度内未见变化。

|实测环境|前台空闲 GUI|已隐藏 GUI|前台所连核心|GUI 已退出，仅核心|单独初始化 Pi runtime|
|---|---:|---:|---:|---:|---:|
|Linux 1|26.17 / 4.08%|26.17 / 0.00%|52.84 / 0.08%|52.84 / 0.00%|34.56 / 0.25%|
|Linux 2|25.92 / 1.83%|25.96 / 0.00%|53.44 / 0.00%|53.44 / 0.00%|34.82 / 0.17%|
|Linux 3|26.02 / 0.42%|26.02 / 0.08%|53.71 / 0.00%|53.71 / 0.08%|34.59 / 0.67%|
|Wine 10|70.54 / 1.50%|70.55 / 0.00%|136.14 / 0.08%|134.25 / 0.00%|—|
|Wine 12 RC3|64.88 / 1.33%|64.88 / 0.00%|131.20 / 0.00%|131.21 / 0.00%|—|

Linux 第 1 轮并行编译和跑其他窗口测试，第 2 轮仍有编译负载，第 3 轮没有并行构建或其他 Summon 测试。对照进程只加载现有 Pi runtime，读取一次状态并保持标准输入。普通一次性 CLI 完成后会退出。三轮仅核心与对照末值相差 18.27、18.61、19.12 MiB，包含加载模块、前序任务和垃圾回收时机差异。Linux GUI 空闲 RSS 低于 50 MB 参考值。前台有输入焦点和光标绘制，CPU 随环境波动。

Wine 样本是便携包完整流程后、Linux 观察到的 Windows 进程，包含兼容层映射，不含额外的 wineserver 或 Xvfb。两轮 GUI 的 RSS 高于 50 MB。Wine 10 旧包空闲 CPU 前台 45.13%、隐藏 46.17%。[单独的输入和空闲探针](probes/README.md)及[日志](results.txt)保留了对照、修正和最终数据。Windows 真机上还需测工作集、CPU 和托盘开销。

### 代码开销

按 git ls-tree -rl 统计。第一列范围是 src、scripts、server 下 js、cjs 和 mjs，排除 .test.mjs，含复验用脚本。第二列是 ui 下 HTML、CSS、JS 和 SVG。表中为文件数与未压缩字节。

|开发快照|核心与脚本|Web 静态资源|
|---|---:|---:|
|30798f9 原始 UI|50 / 395,951|11 / 49,153|
|8e1fbae 三家本机来源|53 / 423,551|13 / 70,964|
|a1d2d5b 热插拔|58 / 457,615|13 / 73,411|
|1ff1b09 桌面与后续误派修正|63 / 491,977|13 / 73,411|

最后一步核心与脚本增加 34,362 字节。另有桌面 Rust、Slint、SVG 共 11 个文件 69,188 字节，锁文件 135,044 字节，四份许可补件 45,111 字节，打包脚本 7,521 字节。a1d2d5b 到 1ff1b09 合计 50 个文件，增加 11,522 行，删除 136 行，含锁文件、测试和各轮对照表。调试探针、验收脚本与截图均不进入试用包。没有新增核心 npm 依赖。不开桌面时新增常驻进程为零。启动后同一项目和账本有一个 Node 桌面核心，外加最多一个 GUI。CLI 执行进程仅按任务启动。

## 复验范围

涉及派发的验证均使用临时项目和合成数据。图形测试在独立 HOME 和虚拟显示中执行。主机为 Debian 13、Linux 6.18.64 x86_64、glibc 2.41，AMD EPYC 9V74，容器 CPU 配额等效 4 核，内存上限 32 GiB。使用 Node.js 24.22.3、npm 11.19.1、Pi 1.12.0、Python 3.12.14、psutil 7.2.2、Chromium 156、Playwright 1.62.0、Rust 与 Cargo 1.101.0、MinGW-w64 GCC 14-posix、Slint 1.19.1。窗口由 Xvfb 提供。输入、截图和通知区域试验另用 xdotool、xclip、ImageMagick、xfwm4、stalonetray 及 Fcitx 5.1.12。兼容层为 Debian Wine 10.0 和 Wine 12.0 RC3，均为 64 位前缀。Fcitx 只启用本地拼音。

|核对项|实际证据|
|---|---|
|主回归及 MCP|[日志](results.txt)中 355 和 9 项通过，均零失败、零跳过。设置 FFmpeg 和 FFprobe。Pi RPC 报告宿主模型回合数为 0。|
|真实 Pi 终端和浏览器|Chromium 1280 宽关 Desk、390 宽开 Desk，各拦下 14 条误派输入。两边都检查别名、拒绝、多行、急停。另跑三家来源撤权、片段引用、群与断线、原型六场景及 TTY 打开和退出。|
|热插拔|从空配置启动后再创建两种协议的三个 profile。群聊拒绝、批准、回执、结束，原 Pi 终端换绑、二次批准、JSON 回执、结束及网页卸载。真实子进程调用次数依次为 1、1、0。|
|Windows 子进程|两个 Wine 版本各用 Windows Node 对 [CLI](../../tests/pi-clients.test.cjs) 和[桌面控制器](../../tests/pi-desktop.test.cjs)测试 13 项，零跳过。用[测试程序](../../tests/fixtures/cli-echo-win.c)从带空格的路径启动无解释器 PE，逐字回传换行、中文和 shell 特殊字符。|
|原生窗口及账本|[真实交互](../../tests/ui-desktop.py)覆盖 Linux 和两个 Wine 版本。三次同时启动及再激活复用一个宿主和视图。CLI 运行中 Ctrl+Q，主进程继续，重开在同一 ID 读到一份回执。结束后改绑另一协议，先拒绝，再强杀等待确认的 GUI。重开点击旧位置无任务，重新批准后由新 CLI 回复。|
|验收与中断|真正启动经本次测试配置和固定摘要的 Node 验证集，验证通过后另行确认验收。运行中尝试关闭核心被拒，迷你窗发 STOP 中断进程，原单留待核实。恢复后无重发。两程序三个 profile 的调用次数为 2、1、0。|
|群与插话|Linux 和 Windows 轻量包另跑 --rooms。首单进行中插话给另一岗位，只带第二段，分别取得回执。暂停后停止核心再启，新 PID 保留群、主题、原任务 ID 和暂停状态。跨群查单被拒，恢复并结束两单后，同意明确的双人任务产生两份新单。|
|文件及通知|Linux 实测 XDND，Windows 实测 OLE 文件和目录投放。拒绝时未派发，选择并核对的文本才进入唯一接收方材料。回执提醒会在不操作时自行消失。合成周余额从可用降到 9.9% 时，即使点同意也没有启动 CLI。|
|界面和键盘|Linux 窗口在 1280×720 的 125%、1366×768 和 1920×1080 的 150% 均未超出屏幕。真实逐键拼音输入和选词、复制确认原文、Esc、7 组风险输入、Ctrl+Shift+S 及零派发断言均通过。|
|托盘|Linux 实测注册 StatusNotifierItem、关闭窗口与重新唤起。Windows 便携和轻量包在 Wine 10、便携包在 Wine 12 RC3 各从菜单隐藏一次、Alt+F4 隐藏三次。鼠标点 Explorer 发布的图标，共 12 次回到相同窗口及 PID。|
|试用包|三包均核对外部 ZIP、内部清单、文件和当前源码的一致性。在每个解压包独立运行 [review、trust、拒绝、字节计数及结单](../../tests/package-desktop.cjs)。|

### 构建与复跑

构建完整命令、工具链、Windows 交叉编译及图形测试步骤见[客户端开发文档](../../desktop/README.md)。下载只需核对选用包的摘要。试用包的树为 `cd196d9c06a324e2ce70ede2efb3048a39c3538d`。可在一个新的目录用 git archive 1ff1b09 解出源码，用独立的空 CARGO_TARGET_DIR 和同版本的本地依赖缓存重复离线编译。两个原生可执行文件、三份 ZIP 分别通过 cmp 逐字节对照。空目标目录中，Windows GNU 编译耗时约 4 分 35 秒，在同一目录继续编译 Linux 用时约 5 分 20 秒。两次构建使用相同编译器、系统库、Python、zlib 和 Node 输入，不能保证其他机器和工具链生成相同字节。

完整非图形回归和原有网页回归在仓库根目录执行。先安装 pi-host、server 的锁定依赖以及 Python 测试依赖。可用 FFmpeg 和 FFprobe 路径按机器调整。

~~~sh
npm ci --prefix pi-host --ignore-scripts
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
FFMPEG=/usr/bin/ffmpeg FFPROBE=/usr/bin/ffprobe npm test
npm test --prefix server
node scripts/pi-smoke.cjs
python3 tests/ui-browser.py
python3 tests/ui-tty.py
python3 tests/ui-hotplug.py
~~~

### 已知限制及排查记录

- 这里没有物理 Windows 10/11。原生通知区域、中文输入法、混合 DPI 多屏、休眠与切换用户、NTFS ACL、真实安全软件和 SmartScreen、MSVC、长时间稳定性仍待本机确认。交叉编译和 Wine 不等同于 Windows 原机验收。
- Wine 10 测试托盘最初放在屏幕右下角。个别运行中 X11 的图标位于 (1480, 890)，Win32 的 GetWindowRect 仍为 (0, 0, 20, 20)。鼠标位于 (1490, 900) 时，Windows 命中桌面。将独立测试托盘放在同一原点后复验通过。此项只修正测试条件，兼容层其他托盘宿主仍有风险。找不到窗口时可再运行同一命令。
- Debian 精简 Wine 建立一次性前缀时偶见缺少 32 位 rundll32 的提示，Xvfb 关闭时出现 X 连接中断，stalonetray 回收图标时曾报 BadWindow。较早的并发试验中还出现过 Wine 的页面错误，未确认原因。最终通过的功能检查与早期异常分开记录。只验证了有中文字体的环境，未随包分发字体。
- 本机登录、订阅、真实提供方只读与进程中断效果、外部 IDE 的文件版本和实际额度均待本机验证。自定义 CLI 与外部桥由用户显式审核，不能把声明当成强制隔离。三家来源只读范围见[本地接入](../pi-local-context.md)，Antigravity 未验证的知识库接口保持关闭。本次云开发会话没有可用的周剩余额度读取接口。项目内周线由合成额度验证，无法代替云会话余量。
- 已退出的 GUI 不接收通知，重开可取原单。文件拖放只支持单个小型文本的明确授权。插话是独立工单。待批操作需重新提交并授权，应用不持久化旧按钮。返回结果可能带回用户批准的片段，分享前仍需核实内容和收件人。

## 停用及回退

先核对在途、结果未知、待验证或待验收的原单，需要保留账本时在相关写入都停止后备份整个项目账本目录。只退出桌面可用 Ctrl+Q。停止单独的桌面核心用「窗口」中的停止核心并确认。保留原有 Pi、浏览器和 CLI 时无需安装图形工具链。移除试用包不会主动删除项目与信任文件。需要回看旧实现时在独立目录检出对应提交，用新的演示项目复核。早期快照缺少后续误派修复，请勿用它接管正式任务。

下次复验可从 1ff1b09 和 a4d95c4 的托盘测试修订接续。在 Windows 10/11 x64 新用户下核对 SHA256，解压便携包后运行 .\Summon.exe。先按[离线试用步骤](../../desktop/TRIAL.md)核对首屏、中文输入、Alt+F4、托盘、Ctrl+Q 和重开，再从源码根目录使用包内 Node 跑[包检查](../../tests/package-desktop.cjs)。将下方变量换为实际的解压目录。

~~~powershell
$app = 'C:\Summon trial\Summon'
& (Join-Path $app 'runtime\node.exe') .\tests\package-desktop.cjs $app
~~~
