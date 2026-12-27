# Summon 桌面候选包 v1.1.0-rc.7

[English](README.en.md) · Windows 包经 Wine 兼容层试跑，Windows 真机仍待验证。

本地原生界面。请在可信机器上完整解压，保留原目录结构。Windows 便携包内含 Node.js 24.22.3。Windows 轻量包和 Linux 包使用你在 PATH 中安装的 Node.js 24。Windows 推荐 10 或 11 x64 和简体中文字体。Linux 需要 X11、Fontconfig、FreeType 和中文字体，可通过 XWayland 运行。没有安装程序，不注册系统服务，不改全局登录。

## 界面语言

首次打开跟随系统语言。在「设置 → 界面语言」中选择「简体中文」「English」或「跟随系统」，立即生效并保存在本机。Pi 网页单独记住选择。切换语言不会翻译草稿、模型回复、命令和启动参数。

## 第一次打开

首次打开会看到六步引导。点「填入离线示例」后再自己发送、核对和确认。跳过或完成后不再自动弹出。在「更多 → 新手引导」中重看。接入自己的工具请点「设置」。

1. Windows 双击 Summon.exe。Linux 从解压目录运行 ./Summon。两者默认进入独立的离线演示，使用用户目录下的 .summon/desktop-demo。演示在本机计算下面的加法练习，其他输入原样回显。无需登录或联网。
2. 输入 `@Lead 请合计活动预算：800 + 350 + 120`，按 Ctrl + Enter。核对收件人、权限与原文，先拒绝一次，再试一次同意。看到 1270 后，另发 `@Review 请复核活动预算：800 + 350 + 120 = 1270`，再确认一次。把合计改成 1271 可以观察不一致的回执。点右边的工单可查原单，点结束可以释放岗位。验收需要另行配置经审核的本机测试。
3. 「更多 → 窗口与退出」可隐藏、打开迷你窗、退出 GUI 或确认停止核心。Ctrl + M 打开迷你窗，Ctrl + Q 仅退出界面。重新运行同一命令接回原核心，不补发旧单。没有系统托盘时也可这样找回窗口。退出 GUI 后不再显示通知。
4. 「暂停」阻止新派发。「急停」、独立输入 STOP 或 Ctrl + Shift + S 还会请求中断受控的本机进程。结果未知时请核对原单，恢复不会重发。
5. 文字输入支持换行。普通 CLI 插话需要另一个空闲岗位和新确认，不改变已启动的 CLI。拖入文件或目录只在本机预览，选用一份小型 UTF-8 文本后需明确点名一个岗位并确认实际外发的全文。上限 8192 字节。隐藏路径、链接、疑似凭据、网址等可能被拒绝。检测不能替代人工检查。

## 群聊与额度

- 输入 `@` 选择本群可用成员，或输入 `/` 查看命令。方向键选择，确认填入后仍可修改草稿。多人只有在明确要求各自独立处理时才会分别派发。要先后交接，请分步发送。
- 右键选择「复制文字」，或对可引用的消息选「引用回复」，明确点名一个岗位。核对显示的片段、收件人和全文，再决定是否发送。切群会清除草稿和本窗口的记忆、会话授权。不要用剪贴板传递密钥。
- 建议保留「请求批准」。提高授权级别可能直接发出任务或你已选用的文件。消息引用、记忆和会话控制仍有各自的确认。暂停、急停和恢复不会替你重新派发。
- 在「额度」查看各池的剩余量和真实可得的重置时间。点「周停派线」可核对并调整项目的百分比阈值。周剩余低于该线时，相应池拒绝新任务。若刷新只返回短时读数，之前触发的周停派仍保留，周余量和重置时间显示未知。旧读数和未知值不能证明订阅或可用余额。

## 读取原生记忆

本构建包括[只读记忆面板与六项支持矩阵](https://github.com/chthollynotaserious-afk/summon/blob/codex/summon-cloud-final-02/docs/desktop/native-memory.md)。用 `--project` 加项目绝对路径打开，点「记忆」，核对来源和范围，再授权、检索、预览或撤销。可选其他 profile，无需编写清单或迁移数据。全局内容和归属待确认的目录单独授权。只读项目不能派单。

Codex 与 Claude Code 已用 Linux 客户端和合成数据核对。Antigravity IDE 的 Knowledge Items 仅验证了格式样本，AGY CLI 1.6.4 长期记忆读取仍未确认。在已配置的 `--live` 项目引用时，先选一行，再点名一个岗位并单独确认。接收方可保留原文。

## 接续原生会话

本构建支持[按项目和 profile 选择原会话](https://github.com/chthollynotaserious-afk/summon/blob/codex/summon-cloud-final-02/docs/desktop/native-sessions.md)。在已核验的真实项目中，用「会话」授权发现，核对 ID 并绑定岗位，再发 `@Lead 优先核对印刷费`。看清确认框里的「实时插话」或「空闲续聊」。普通 CLI 的「插话」仍是另发独立工单。

Linux 离线实测了 Codex 的同轮回执、Claude Code 的空闲续聊。AGY 仅尝试发现，未认证会提示原因。IDE 和 Windows 真机支持范围请先看矩阵。会话控制与记忆授权分开，解绑不会中断原任务。

## 接入自己的项目

1. 点「设置」，输入本机项目目录的绝对路径，确认另开窗口。也可以直接运行 `./Summon --workspace "/绝对路径/项目"`，Windows 用 `.\Summon.exe --workspace "C:\Projects\Example"`。配置和账本放在用户目录，初始清单为空。
2. 在新窗口点「设置 → 发现程序」选择项目外目录，或「添加 CLI」手动填写。选择标准输入输出 `text` 或经核对的 `json-v1` 桥。固定脚本、账号目录、模型、档位和允许的岗位要逐项核对。发现、检查不会执行程序。新程序可能以你的权限运行或把任务发给服务商。只在确认只读、计费限制和登录身份后勾选并保存。
3. 点空闲成员，选择 CLI、profile 和档位，核对旧绑定与新绑定后确认。发一条无敏感信息的 `@Lead` 测试。运行中、结果未知或待验收时不得换绑。先结清原单，再换绑或解绑。到「设置」检查详情并移除授权，外部登录和历史工单仍然保留。

### 已经使用 Pi 配置

使用 `--live` 从当前启动环境读取已配置项目。已有 Pi 配置时，在同一个终端设置 SUMMON_PI_CONFIG 的绝对路径和所需的授权环境变量，再运行 .\Summon.exe --live 或 ./Summon --live。相同账本和项目将复用原桌面核心；切换配置文件或改变启动环境前，请先从「更多 → 窗口与退出」停止旧核心。

外部 CLI 仅从用户指明的项目外私有清单读取。先检查程序、固定参数、脚本、独立配置目录和费用设置。只读和无额外计费属于用户声明。不要把口令或令牌写入清单、任务或命令行。配置样例默认禁用。变更后重新 review 和 trust，再点「设置 → 刷新清单」。运行中、结果未知或待验收的岗位不可换绑。供参考的普通文本和 JSON 两种接入格式见 config/pi.clients.example.json。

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

要卸载，先确认没有在途任务或需要保存的回执，从「更多 → 窗口与退出」停止核心，再移除解压目录。账本与用户配置不在应用目录，保留它们即可重装后继续查看历史。手工试用建立的目录请单独处理，勿误删正式账本。

## 桌面更新

「更多 → 桌面更新」在启动和每 12 小时异步检查本仓库的 GitHub Releases，核对签名、主线检查和包摘要后自动暂存同包型的小版本。可关闭自动检查或手动检查。完全离线启动可预设 SUMMON_DESKTOP_OFFLINE=1。请先结束工单、关闭其他项目、保存草稿。确认重启后才会交换应用目录。保留应用目录外的本地数据。详见[更新与回滚](https://github.com/chthollynotaserious-afk/summon/blob/v1.1.0-rc.2/docs/desktop/updates.md)。
