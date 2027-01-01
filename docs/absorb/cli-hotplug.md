# 运行中接入本地 CLI

在可信个人电脑上操作。准备 Node.js 24 和一个支持非交互执行、由你独立验证过只读模式的程序。已有 Pi 主机只需在启动环境中一次选定外部清单位置。之后新增、删除 CLI 或更换型号，保持 Pi 和群聊窗口运行即可。没有启动环境授权的安装和隔离演示模式不会加载清单。

[配置模板](../../config/pi.clients.example.json) · [离线桥接样例](../../scripts/example-cli-bridge.cjs) · [实测设置页](cli-profile.png)

## 先做一次离线试用

1. 在仓库外创建仅自己可访问的目录。以下命令在 PowerShell、仓库根目录下执行。新建的工作区不含私人会话或模型。首次启动前安装锁定的 Pi 依赖。
2. 只使用随附的离线桥。它只计算输入长度，不调用模型、不登录、不推送。模板中的其他命令和型号都是示意值。切换到自己的 CLI 前必须自行核实程序来源、登录账号、计费和只读设置。

~~~powershell
npm ci --prefix pi-host --ignore-scripts
$base = Join-Path $HOME 'Summon local trial'
New-Item -ItemType Directory -Path $base -ErrorAction Stop
New-Item -ItemType Directory -Path (Join-Path $base 'Green')
$env:SUMMON_ROOM_HOME = Join-Path $base 'ledger'
$env:SUMMON_PI_CONFIG = Join-Path $base 'pi.json'
$env:SUMMON_PI_CLIENTS = Join-Path $base 'clients.json'
$env:SUMMON_PI_SUBSCRIPTION = 'no-overage'
$utf8 = [System.Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText($env:SUMMON_PI_CONFIG, '{"project":"local-trial","routes":[]}', $utf8)
$doc = Get-Content -Raw 'config/pi.clients.example.json' | ConvertFrom-Json
$doc.project = 'local-trial'
$cli = $doc.clients[1]
$doc.clients = @($cli)
$cli.executable = (Get-Command node.exe).Source
$cli.script = Join-Path $base 'bridge.cjs'
Copy-Item 'scripts/example-cli-bridge.cjs' $cli.script
$cli.home = Join-Path $base 'Green'
$cli.enabled = $true
$cli.readOnly = $true
$cli.subscription = 'no-overage'
[IO.File]::WriteAllText($env:SUMMON_PI_CLIENTS, ($doc | ConvertTo-Json -Depth 10), $utf8)
node scripts/pi-clients.cjs review $env:SUMMON_PI_CLIENTS
~~~

3. 核对清单、每个参数、程序和桥接源码。在下一行把摘要占位符换成上一步最后一行的 64 位十六进制值。这个批准只针对当前清单及所选程序版本。不得把别的机器或聊天里的摘要当作授权。

~~~powershell
node scripts/pi-clients.cjs trust $env:SUMMON_PI_CLIENTS 'REPLACE_WITH_REVIEWED_SHA256'
node scripts/pi-doctor.cjs --json
node scripts/pi-start.cjs
~~~

4. 在 Pi 中输入以下命令。换绑时检查账号标识，派发时核对收件人、档位和发送全文。结束前先看回执。群聊入口为 /summon ui，用浏览器打开本机一次性链接。点“设置”或成员的“换绑”可完成同样操作。

~~~text
/summon clients
/summon clients check lab-green
/summon slot set lead lab-green.standard
@Lead 核对这个示例
/summon show 1
/summon close 1
~~~

5. 让 Pi 继续运行，在第二个终端编辑本机清单并重复 review、核对和 trust。第二个终端只需知道清单绝对路径。回到 Pi 输入 /summon clients refresh 或点击“刷新 CLI”。选择新的完整路线，确认后原岗位名不变。卸载先结束或验收旧单，执行 /summon slot drop lead，再移除清单项、重新批准、刷新。空清单使用 clients 空数组。旧单号和回执保留。
6. 若清单有误，先还原先前保存的清单和程序。若已签发新批准，重新核对、批准还原的版本并刷新。刷新失败保留上次路线信息，同时阻止使用未核实的客户端。已经派发的任务由原进程处理。超时或中断后先核实原单，禁止当作未发送而重试。

Linux 上可用相同的 JSON 和 Node 命令。设置对应环境变量，使用实际的绝对路径。清单、批准文件和 profile 根目录必须属于当前用户。目录权限 0700，清单和批准文件 0600。用 node -p "process.execPath" 找到真实解释器。Windows 使用本机盘符和 .exe，目录 ACL 须由用户限制到本人。路径可含空格，JSON 中的反斜线写两次。Windows 步骤仍需本机复核。

## 选择协议和账号

- id 是稳定的小写 ASCII 名称，route 为 id.variant。全局保留内置名称和岗位名。直接点名用 @岗位 或 @id，须先唯一绑定空闲岗位。自定义程序只接受明示岗位和每单确认，不参加自动兜底、无人值守或自动问诊。临时 Work 授权仍使用既有规则。常规 Work 继续检查授权层级 tier=1。tier 与思考等级 effort 相互独立，Lead、Review 也只允许获准的岗位和参数。
- profile 是供确认的别名。非 default 必须使用独立 home。应用仅给该子进程设置 HOME、USERPROFILE、配置根目录及 SUMMON_CLI_PROFILE。用户应先在同一独立环境里用原 CLI 登录。选择 default 且省略 home 才继承本机默认登录根目录。Summon 不复制凭证，不读取账号令牌，不调用登录或全局切换命令。系统凭据库或忽略这些目录的 CLI 需自行提供可验证隔离的桥接。不能确认时不要启用。
- text 把本次确认过的 UTF-8 全文通过 stdin 写入并关闭输入，退出码 0 时读取非空 stdout。通用程序只使用已核实的固定 args，不能据参数推断实际型号。Codex、Claude 和 OpenCode 使用审核过的固定参数及对应的回执解析器。成员行可切换已批准的变体。新预设需核对授权，清单只允许在原程序和账号不变时追加，固定会话另行处理。
- json-v1 写入一行 JSON，字段为 version=1、id、profile、model、effort、prompt。输出为单个严格 JSON 对象，前五项须原样匹配，prompt 换成字符串 output。使用 CLI 默认值时，输入省略 effort，回执可省略或返回实际等级。实际返回的型号和档位属于适配器回报。需要工具调用、交互式 TTY、流式认证、额外网络协议或其他输入格式的 CLI 要在项目外提供独立桥接。禁止在桥接中执行原文、把原文拼进 shell、读取其他会话或静默换账号。
- executable 为绝对路径，Node 和 Python 解释器另需指定固定 script。固定参数按数组传入，通用参数后追加所选变体参数。禁止 shell、解释器求值、凭证、动态占位和高风险参数。受限参数集合之外的协议需在经审查的桥内实现。子进程使用新临时工作目录和精简环境。只收一个结果，stdout 上限 256 KiB，stderr 丢弃，失败不采纳部分文本。超时 200 至 600000 毫秒，默认 90 秒。只中断自己启动的直接子进程，桥须自行约束下游进程。
- 启用需同时满足外部信任摘要、项目 ID、enabled、readOnly、subscription=no-overage 和启动环境的 no-overage。订阅与只读是用户声明，登录未远程验证，额度未知。自有 CLI 仍受项目预算、暂停、STOP、本目标的周剩余停工线、岗位、版本、确认失效和回执归属约束。自定义 CLI 不能宣称已经检查了真实订阅或剩余额度。

## 信任边界

用户只在本机独立执行批准工具。聊天、浏览器、项目路由、回执和模型输出只能引用已存在的稳定标识。程序、参数和路径不进入岗位索引、命令回显和 doctor 输出。派单时重新读取受信文件并核对程序与脚本摘要，worker 在最终许可前再次检查。换绑、清单版本更新和 STOP 使旧确认失效。改动同一标识下的 profile 或参数后必须重新选择路线。迟到回执只能写回原单，不能替换已结清答案。

同一用户权限下的受信程序拥有本机权限。摘要不能替代操作系统隔离、目录 ACL、签名分发或真实计费核查。它覆盖清单、程序和直接脚本，桥的依赖和外部登录系统需由用户管理。无法识别同一目录中被外部替换的登录令牌。切账号请使用不同 ID 与独立 home。不要在标识、原文或配置中填写秘密。输出按业务回执写入本机账本，敏感内容过滤只覆盖常见格式。

## 设计参考

复核了[固定快照与许可](README.md#固定快照核查)。AgentCrew 的 providers.rs 和 dispatch.rs 将能力与任务分开，MIT。agent-relay 的 launch.rs、lease.rs、journal.rs 将 profile、所有权和移交分开，Apache-2.0。xmatrix 的 registration.rs 和 quota-handoff-consistency.ts 用于理解账号变化时应拒绝复用的边界，FSL-1.1-ALv2。aigit 的 aside-bridge.mjs 与 room.mjs 用于对比外部进程和忙时行为，MIT。本实现独立编写，沿用 Summon 原控制器，只在派发时启动单次子进程，没有引入这些项目的源码或运行依赖。

## 实测记录

Linux x64，Node 24.22.3，真实 Pi 1.12.0 进程、伪终端、无头 Chromium。基线 ff8b988。清单与所有账号目录位于独立临时目录。门禁环境变量只用于离线替身，未使用真实订阅、模型或私人账本。

|检查|观察结果|
|---|---|
|临时导出的干净快照|启动时空清单。启动后才在快照外写入两个独立程序、随机 ID 和三个独立 profile。程序使用不同协议。整个过程沿用同一 Pi 终端和同一已登录浏览器会话。|
|群聊与终端交替|终端刷新，群聊换绑、拦截、拒绝、确认纯文本，查看第一单并结束。终端热切到第二个 CLI 高档位，点名、批准、收回 JSON，群聊查第二单，终端结束，群聊移除岗位并刷新空清单。调用数依次为 1、1、0。|
|代码与依赖|按下方命令对快照的 src、scripts、ui、config 做前后摘要，两次均为 c3cd828b16da49352d88fb4048550342c0289c9503728a42da5c47d1af8d171c。依赖沿用同一 Pi 锁文件。无新增 npm 运行依赖。|
|异常与隔离|两个 profile 分开运行。忙时与待验收拒换。旧确认及脚本漂移零派发。迟到回执不改新单。非零退出、秘密样式输出、超长输出、错 ID 拒收。超时和 STOP 置为结果不明。周剩余 9% 拦截新单。|
|兼容边界|真实 Linux 原生程序从带空格路径启动，逐字返回多行及 shell 字符。Windows 路径规则测试通过。后续[桌面复验](../desktop/README.md)在 Wine 10 和 12 RC3 下从带空格的路径启动了独立的 Windows PE，按字节核对多行输入。原机 ACL、登录和真实 CLI 待本机验证。示例桥在 Linux 独立跑通，收到 1713 字节，返回后结单。|
|回归|仓库离线 348 通过，MCP 9 通过，零跳过。Pi RPC 与 TTY 通过。Chromium 既有宽窄屏、问诊开关、误派、记忆授权与六组演示通过。|

~~~sh
FFMPEG=/usr/bin/ffmpeg FFPROBE=/usr/bin/ffprobe npm test
npm test --prefix server
node scripts/pi-smoke.cjs
python3 tests/ui-tty.py
python3 tests/ui-browser.py
# 在该实施单的提交上复验。要求已安装 pi-host 锁定依赖、Python Playwright、pexpect 和系统 Chromium。
root="$PWD"
snapshot=$(mktemp -d)
git archive HEAD | tar -x -C "$snapshot"
cd "$snapshot"
ln -s "$root/pi-host/node_modules" pi-host/node_modules
fingerprint(){ find src scripts ui config -type f -print0 | sort -z | xargs -0 sha256sum | sha256sum; }
fingerprint
python3 tests/ui-hotplug.py
fingerprint
~~~
