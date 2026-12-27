# Summon 桌面预发布版 v1.1.0-rc.4

[English](README.en.md) · Windows 包经 Wine 兼容层试跑，Windows 真机仍待验证。

本地原生界面。请在可信机器上完整解压，保留原目录结构。Windows 便携包内含 Node.js 24.22.3。Windows 轻量包和 Linux 包使用你在 PATH 中安装的 Node.js 24。Windows 推荐 10 或 11 x64 和简体中文字体。Linux 需要 X11、Fontconfig、FreeType 和中文字体，可通过 XWayland 运行。没有安装程序，不注册系统服务，不改全局登录。

## 第一次打开

首次打开会看到六步引导。点「填入离线示例」后再自己发送、核对和确认。跳过或完成后不再自动弹出。随时可在「关于」中重看或打开「接入设置」。

1. Windows 双击 Summon.exe。Linux 从解压目录运行 ./Summon。两者默认进入独立的离线演示，使用用户目录下的 .summon/desktop-demo。演示在本机计算下面的加法练习，其他输入原样回显。无需登录或联网。
2. 输入 `@Lead 请合计活动预算：800 + 350 + 120`，按 Ctrl + Enter。核对收件人、权限与原文，先拒绝一次，再试一次同意。看到 1270 后，另发 `@Review 请复核活动预算：800 + 350 + 120 = 1270`，再确认一次。把合计改成 1271 可以观察不一致的回执。点右边的工单可查原单，点结束可以释放岗位。验收需要另行配置经审核的本机测试。
3. 「窗口」菜单可隐藏、打开迷你窗、退出 GUI 或确认停止核心。Ctrl + M 打开迷你窗，Ctrl + Q 仅退出界面。重新运行同一命令接回原核心，不补发旧单。没有系统托盘时也可这样找回窗口。退出 GUI 后不再显示通知。
4. 「暂停」阻止新派发。「急停」、独立输入 STOP 或 Ctrl + Shift + S 还会请求中断受控的本机进程。结果未知时请核对原单，恢复不会重发。
5. 文字输入支持换行。普通 CLI 插话需要另一个空闲岗位和新确认，不改变已启动的 CLI。拖入文件或目录只在本机预览，选用一份小型 UTF-8 文本后需明确点名一个岗位并确认实际外发的全文。上限 8192 字节。隐藏路径、链接、疑似凭据、网址等可能被拒绝。检测不能替代人工检查。

## 读取原生记忆

本构建新增[只读记忆面板与六项支持矩阵](https://github.com/chthollynotaserious-afk/summon/blob/codex/summon-native-memory-02/docs/desktop/native-memory.md)。用 `--project` 加项目绝对路径打开，点「记忆」，核对来源和范围，再授权、检索、预览或撤销。可选其他 profile，无需编写清单或迁移数据。全局内容和归属待确认的目录单独授权。只读项目不能派单。

Codex 与 Claude Code 已用 Linux 客户端和合成数据核对。Antigravity IDE 的 Knowledge Items 仅验证了格式样本，AGY CLI 1.6.4 长期记忆读取仍未确认。在已配置的 `--live` 项目引用时，先选一行，再点名一个岗位并单独确认。接收方可保留原文。

## 接续原生会话

本构建支持[按项目和 profile 选择原会话](https://github.com/chthollynotaserious-afk/summon/blob/codex/summon-native-session-03/docs/desktop/native-sessions.md)。在已核验的真实项目中，用「会话」授权发现，核对 ID 并绑定岗位，再发 `@Lead 优先核对印刷费`。看清确认框里的「实时插话」或「空闲续聊」。普通 CLI 的「插话」仍是另发独立工单。

Linux 离线实测了 Codex 的同轮回执、Claude Code 的空闲续聊。AGY 仅尝试发现，未认证会提示原因。IDE 和 Windows 真机支持范围请先看矩阵。会话控制与记忆授权分开，解绑不会中断原任务。

## 接入自己的项目

只有明确使用 --live 才从当前启动环境读取正式项目。已有 Pi 配置时，在同一个终端设置 SUMMON_PI_CONFIG 的绝对路径和所需的授权环境变量，再运行 .\Summon.exe --live 或 ./Summon --live。相同账本和项目将复用原桌面核心；切换配置文件或改变启动环境前，请先从「窗口」停止旧核心。

外部 CLI 仅从用户指明的项目外私有清单读取。先检查程序、固定参数、脚本、独立配置目录和费用设置。只读和无额外计费属于用户声明。不要把口令或令牌写入清单、任务或命令行。配置样例默认禁用。变更后重新 review 和 trust，再点「成员」旁的「刷新」。运行中、结果未知或待验收的岗位不可换绑。供参考的普通文本和 JSON 两种接入格式见 config/pi.clients.example.json。

以下 Windows PowerShell 示例只接入一个离线字节计数器。在解压的 Summon 目录运行，使用一处新的、仅自己可访问的仓库外目录。先阅读 scripts/example-cli-bridge.cjs，再执行。便携包会从自身复制一份无凭据的 Node 可执行文件和许可证，以便模拟独立的外部程序。

~~~powershell
$base = Join-Path $HOME 'Summon offline trial'
New-Item -ItemType Directory -Path $base -ErrorAction Stop
New-Item -ItemType Directory -Path (Join-Path $base 'Green') -ErrorAction Stop
if (Test-Path '.\runtime\node.exe') {
    Copy-Item '.\runtime\node.exe','.\runtime\LICENSE.txt' $base
    $node = Join-Path $base 'node.exe'
} else { $node = (Get-Command node.exe).Source }
$env:SUMMON_ROOM_HOME = Join-Path $base 'ledger'
$env:SUMMON_PI_CONFIG = Join-Path $base 'project.json'
$env:SUMMON_PI_CLIENTS = Join-Path $base 'clients.json'
$env:SUMMON_PI_SUBSCRIPTION = 'no-overage'
$utf8 = [System.Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText($env:SUMMON_PI_CONFIG, '{"project":"offline-check","routes":[]}', $utf8)
$doc = Get-Content -Raw '.\config\pi.clients.example.json' | ConvertFrom-Json
$doc.project = 'offline-check'
$cli = $doc.clients[1]
$doc.clients = @($cli)
$cli.executable = $node
$cli.script = Join-Path $base 'bridge.cjs'
Copy-Item '.\scripts\example-cli-bridge.cjs' $cli.script
$cli.home = Join-Path $base 'Green'
$cli.enabled = $true
$cli.readOnly = $true
$cli.subscription = 'no-overage'
[IO.File]::WriteAllText($env:SUMMON_PI_CLIENTS, ($doc | ConvertTo-Json -Depth 10), $utf8)
& $node .\scripts\pi-clients.cjs review $env:SUMMON_PI_CLIENTS
~~~

核对清单、程序和实际脚本后，手工将下行占位符换成本机刚刚显示的 SHA256 值。

~~~powershell
& $node .\scripts\pi-clients.cjs trust $env:SUMMON_PI_CLIENTS 'REPLACE_WITH_REVIEWED_SHA256'
.\Summon.exe --live
~~~

点击 Lead，绑定 Lab / green。输入「@Lead 数一下这行文字」确认一次，查看只包含字节数的回执，再结束工单。使用自己的 CLI 前请重新确认登录、只读能力、额度和费用限制。不要直接沿用示例声明。

## 核验和卸载

MANIFEST.sha256 列出包内各文件的摘要。整体下载摘要应与提供者在独立渠道给出的值一致。许可证见 LICENSE、licenses 和便携包中的 runtime/LICENSE.txt。试用包未签名。请勿将密钥或私人账本随包分发。

要卸载，先确认没有在途任务或需要保存的回执，从「窗口」停止核心，再移除解压目录。账本与用户配置不在应用目录，保留它们即可重装后继续查看历史。手工试用建立的目录请单独处理，勿误删正式账本。

## 桌面更新

「更新」在启动和每 12 小时异步检查本仓库的 GitHub Releases，核对签名、主线检查和包摘要后自动暂存同包型的小版本。可关闭自动检查或手动检查。完全离线启动可预设 SUMMON_DESKTOP_OFFLINE=1。请先结束工单、关闭其他项目、保存草稿。确认重启后才会交换应用目录。保留应用目录外的本地数据。详见[更新与回滚](https://github.com/chthollynotaserious-afk/summon/blob/v1.1.0-rc.2/docs/desktop/updates.md)。
