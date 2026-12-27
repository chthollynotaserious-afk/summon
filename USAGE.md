# 从 Pi 使用 Summon

本包为 RC3 本地候选。目前缺少当前版本的真实 Lead 决策证据，默认关闭外发。本机演示和共享账本功能可独立验证。首次使用先运行隔离演示。旧候选 e29221c 曾出现点名误投、材料漂移和额度约束缺失，请停用其真实派发入口。演示用独立账本和三名模拟执行者，关闭网络派单。正式样例的所有线路初始关闭，未指向任何人的项目或账号。

## 本机群聊

启动交互式 Pi 后输入 `/summon ui`。参见[接入和验收记录](docs/absorb/README.md)。如需查询三家 IDE 的任务与项目记忆，见[本地只读来源](docs/pi-local-context.md)。

## 安装和启动

使用 Windows PowerShell 7 或其他可运行 Node 的终端，在解压目录或本分支根目录执行。Pi 1.12.0 要求 Node 至少 22.19.0，本次实测 Node 26.13.0 和 npm 11.20.0。Pi 依赖单独锁在 pi-host，不用全局安装。首次下载依赖需要 npm 源。npm ci 会重建该目录的依赖，请在本候选的干净副本使用。

~~~powershell
npm ci --prefix pi-host --ignore-scripts --no-audit --no-fund
node scripts/pi-doctor.cjs --demo
node scripts/pi-start.cjs --demo
~~~

演示里逐行输入，前三行可以连续执行。首次使用前台是自动模式。前台的原文直接显示，后台仅显示短号与状态，输入 /summon 列出未读，用实际短号展开。

~~~text
/summon lock agy
/summon work codex,claude 检查合成方案 B
说明当前方案
/summon
/summon show 1
/summon status
/usage session
/summon auto
~~~

在输入框使用 Pi 原有多行、粘贴和中断操作。启动器指定本项目扩展，并使用隔离的宿主用户目录、离线、无原生工具、无原生会话记录模式。没有 Pi 自带模型的警告可预期，无需给 Pi 额外登录。普通文本由扩展接管，Pi 不会另启推理。交给客户端之前仍须确认内容允许提供给该家。终端显示会过滤控制字符，核对原文请看本机任务摘要。此版本只支持明确输入的文本，不自动上传粘贴图像或读取项目目录。

## 工作配置

在本机受限目录单独保存配置。以下片段不覆盖现有文件。只用随终端退出失效的进程变量，切勿把真实配置提交到仓库。演示固定使用 ~/.summon/pi-demo。正式模式默认与本机 Summon 共用 ~/.summon/rooms 下的 room.sqlite。要独立试验可指定另一个本地目录，同机各入口需使用相同目录。只操作同一台机器的活跃数据库。

~~~powershell
$cfgDir = Join-Path $HOME '.summon/pi-settings'
New-Item -ItemType Directory -Force -Path $cfgDir | Out-Null
$env:SUMMON_PI_CONFIG = Join-Path $cfgDir 'trial.json'
if (!(Test-Path -LiteralPath $env:SUMMON_PI_CONFIG)) {
  Copy-Item -LiteralPath 'config/pi.example.json' -Destination $env:SUMMON_PI_CONFIG
}
$env:SUMMON_ROOM_HOME = Join-Path $HOME '.summon/pi-trial'
node scripts/pi-doctor.cjs --json
~~~

## 正式启用前的只读检查

~~~powershell
node scripts/pi-doctor.cjs --json
node scripts/pi-doctor.cjs --require codex-cloud,claude-cloud --json
~~~

按实际需要替换 require 中的路线 ID。演示使用 --demo，配置文件检查使用不带 --demo 的命令。未设置正式线路的示例应返回 BLOCKED，退出码 2。就绪检查不启动任何供应商进程，不查账号或外部额度，不创建数据库。可识别缺少锁定宿主、缺少客户端、项目暂停、未决决定、前台在途、手工占用、其他项目已绑定的会话和同池限制。使用自定义 Summon 客户端路径而无法只读证明其存在时会提示 verify_custom_client，须人工核实。

DEMO_READY 仅覆盖模拟环境。LOCAL_CHECKS_PASSED 说明当前读到的本机条件满足，仍须单独核实账号、订阅、模型、远端项目、原生端占用和只读权限。返回的 liveAcceptance 固定为 NOT_RUN。正式启用按[交付和升级核对表](docs/pi-release.md)逐条进行。核实完成后，在同一终端运行 node scripts/pi-start.cjs。不要把默认全关配置的 BLOCKED 当成已上线。

编辑配置时给 project 选择稳定且唯一的英文短标识。目录同名不算同一项目。workspace 仅放当前获准的项目 ID，缺省只有本项目。timezone 例如 Europe/London，缺省走系统时区。budget 为首次建根任务时锁定的派发上限，默认 8。更换房间、重开宿主和修改版本都不刷新总预算。改配置后重新启动 Pi。

每条真实路线都要先核实账号、订阅、只读环境、材料和具体目的地，再填写 authorized=true、billing="subscription"、online=true、readOnlyVerified=true 并保留 tools=["text"]。模型和档位明确写在各条路线。未能确认则保留停用。仅在本次授权有效的终端设置下列相应项，不把标志当作凭证或授权来源。

| 进程变量 | 含义 |
| --- | --- |
| SUMMON_PI_ENABLE | 已确认路线的 id，以逗号分隔，不带空格。未列出的不发 |
| SUMMON_PI_SUBSCRIPTION | 确认只走订阅且无超支后才使用 no-overage |
| SUMMON_PI_CLAUDE | 确认本次 Claude 的 Usage credits 和自动充值都关闭后才使用 credits-and-recharge-off |
| SUMMON_PI_LINUX | 仅在实际获准的 Linux 工作机上设为 project 的精确值 |
| SUMMON_PI_GO | 核实 Go 有效、Use balance 和自动充值均关闭后才使用 balance-off |
| SUMMON_PI_OPENCODE | OpenCode 原生可执行文件的绝对路径。Windows 子进程使用受限 PATH，不能给 .cmd 或 .ps1 |
| CODEX_CLI | 按原有 Summon 入口指定原生 Codex 可执行文件。如有必要，使用现有的 CODEX_HOME。不要复制认证材料 |

云端 remote 的 verified、环境、分支、现有会话和远端实际设置须逐项核实。此前的登录成功与一次 UI 设计授权均不自动授权未来派单。操作细节见[云端说明](docs/pi-cloud.md)。供应商会话和远端工作区可能保留内容，客户端的临时、归档或清理回执不能证明服务端删除。

Go 路线必须设置真实有效的 expiresAt 或更早的本次许可截止时间，单位 UTC 毫秒。只有核实未启用任何其他模型回退后才设置 pinnedOnly=true。两家共用 pool="go"。已有到期记录时，还须在核实了续期的路线写入 subscriptionObservedAt，值为核实时间的 UTC 毫秒。删除旧快照、切项目或单改未来期限都不能恢复已到期的池。不要伪造观测时间。详见[额度口径](docs/pi-routing.md)。DS 只用明确指定的 DeepSeek 型号。Kimi 仅可使用 opencode-go/kimi-k3.2-flash，在原任务允许该路线且候选仍有效时用 final，不能做日常执行或路由。OpenCode 2.6.7 走独立进程、临时配置、单步文本，关闭预热、工具、上级项目说明和辅助摘要。CLI 会创建一条归档会话。适配器仅针对刚返回的本单会话 ID 读取一次脱敏元数据，核对单个助手响应、型号、时间和计数。实际型号只信回执或另行核实的原生数据。未启用 Go 时直接点名已开放的官方入口。

## 一窗操作

简单请求直接输入。要明确限制范围，使用 `/chat`、`/work` 或 `/mixed`。这三条命令各自只用当前获准的一个入口。可加一次性点名，例如 `/chat @ds 只判断这个前提是否成立`。这些是语法示例，不代表已授权派单。演示模式只回显收到的材料，不做判断。

| 目标 | Pi 输入 | 能验到的结果 |
| --- | --- | --- |
| 只讨论 | /chat 现有材料能否证实这个前提 | 判断、来源、反证、下一项验证。不能保存为工作候选 |
| 请求交付 | /work 给出可运行的最小配置 | 有依据的文本候选与撤回方式，测试前显示未验收 |
| 先验证再做 | /mixed 若满足条件就给出可用配置 | 仍在同一任务。前提被否定或证据不足时停止对应实施 |
| 已预配本机测试 | /summon verify 1，再 /summon review 1 | 先确认隔离保存和运行可信测试，再决定采纳。测试失败、跳过和旧版均不能结单 |

范围识别是有限规则。明确需要讨论、交付或条件判断时，命令比自然语言更可靠。没有合适的路线会报告阻塞。完整原话和当前版本进入本次请求，账本只留原话摘要指纹与获准回执。没有默认联网查证、自动写工程目录或固定协作。详见 [Lead 验收约定](docs/pi-lead.md)。

| 输入 | 行为 |
| --- | --- |
| @codex 正文、请 claude 正文、@agy 正文、@ds 正文 | 一次点名，不改长期锁定。不可用则说明原因，不冒名替换 |
| /summon lock claude、/summon auto | 持续锁定或恢复自动模式。也可输入“锁定 claude”或“自动路由” |
| /summon work codex,claude 正文 | 同一根任务下并发两个独立只读步骤，各自登记。某家受阻不撤销另一家 |
| /summon discuss agy,claude 具体分歧 | 只向列出的相关成员询问。各自回答独立留档，不自动定案或循环 |
| /summon、/summon help、/summon status | 看收件列表、简要帮助、完整任务号与来源。可输入“状态” |
| /summon show 编号、/summon check 编号 | 本地展开并标记后台已读，或查询原任务。可用短号、#短号或本地完整 ID |
| /summon quota codex、/summon quota agy | 显式读官方额度元数据，未接入的家不显示估算。不会发起模型推理 |
| /summon pause、/summon resume | 暂停新派单与未领交接，允许已投递任务回执入库。恢复返回待核列表，不自动重发 |
| /summon take codex、/summon release codex 1 | 核实原生端后接管或按实际 epoch 释放。必须在同项目的交互终端人工确认 |
| /summon session new、/summon compact | 前者新开前台统计会话，后者只清本地窗口指针。不会压缩或删除厂商会话 |
| /summon final 编号 验收要求 | 当面核实将交付的候选原文再送 K3.2 Flash 独立复核。评语本身不能结单 |

点名与正文之间用空格、冒号或逗号，支持“请”和名字间的半角、全角空格。单独点名不改变锁定对象。无法解析的点名、空正文、日常输入点名 Kimi 会被本机拒绝。明确指定的 DS 未启用时也不会转给另一家。

终验只把确认框中的验收要求、候选摘要和原文交给 K3.2 Flash。DS 和 Kimi 都不自动附加项目决定。长确认在 Pi 中按页显示，核对完当前页后选择继续，最后一页才确认。Esc 取消，中途缩小窗口也取消。遇到无法安全预览的控制字符或过长材料，先核对候选。原工单的 Kimi 单次许可已使用，正式使用需要对应的新授权。

在途时先等原单结束或按下节对账。手工锁在同一本地账本跨项目生效，未接入的原生 IDE 占用始终 UNKNOWN。先接管再开原生端，完成后登记最新决定、释放锁。旧持有者不能获取新的发送许可。Pi 关闭不终止已派发的工作。重启时至多检查四个可查的原单，其余用 check。等待期间文件事件和本地五秒刷新不调用模型。

## 原单、候选与记忆

以下均为合成语法示例。JSON 写在同一行，替换示例 ID、项目、端点与实测摘要。大对象可在可信原生终端调用 node src/pi/cli.cjs observe --file=本地文件.json。submit、memory、stage、review、counts、agy-receipt 也支持此方式，文件只读，交互确认需真实终端。切勿将授权标志写到请求体中代替确认。

~~~text
/summon submit {"task":"draft1","step":"plan","target":"codex","phase":"plan","prompt":"只返回文本候选","required":["unit","smoke"]}
/summon check 1
/summon observe {"id":"本地完整ID","remoteId":"原任务ID","state":"returned","output":"获准原文","evidence":"check1"}
/summon stage {"id":"本地完整ID","version":1,"digest":"回执的SHA256"}
/summon verify 1
/summon review 1
~~~

- 先查任务再对账。Codex READY 或 diff 摘要、Claude 排队、AGY 交接都不表示得到了答案。AGY 用 /summon handoff agy 正文 登记，进入原生端核对项目和会话后操作，再按照[手动回执格式](docs/pi-cloud.md)用 /summon agy-receipt 导入。
- observe 必须有证据短引用。已经派发而工作进程失联，先确认原端情况，用 state="unknown" 标记失联。waiting 或 unknown 经核实才可登记 returned、failed 或 cancelled。已有 remoteId 时须精确匹配。没有充分证据就保留在途状态。
- 确认未派发、没有未决副作用且无远端受理 ID 的未决单，经核实用 not_sent。对尚未送出的 AGY 人工交接须附原 conversation ID。受阻后用相同 task、step、原材料和约束加 retry=true。手动暂停中未领取的预留也可在恢复后这样处理。修改决定后不能重试旧版本。
- 手工 AGY 重试可用 /summon submit {"task":"原根任务ID","step":"main","target":"agy","phase":"handoff","prompt":"原始正文","retry":true,"handoff":true}。仅限已确认未投递、同任务、同步骤、同版本和同材料。新登记仍是 waiting，不能代替原生确认。未得到执行许可的预检失败和有证据的未投递只返还一次预留，实际失败、取消和状态不明不会释放派发预算。
- 同一步骤重试时，程序先匹配已核实的正文、可见记录、有序材料别名和 SHA-256，再从具备所需能力的路线选路。另一家只有同名文件但内容不符时，不会收到本单。无法匹配则阻塞。变更方案或材料请先人工核实并使用新版本，新授权范围须另行确认。
- 如需返工，在未结单时用 /summon revise draft1 1 废止第 1 版。用同一 task 提交新版，phase="rework"。已有材料、预算、授权和必测项不扩张。首次 submit 可以通过 allow 限定路线 ID 列表。换步骤必须沿用同一 task 才计入该单。
- stage 只把核实的工作原文或 Lead 的 artifact 字段另存为账本目录 pi-candidates 下的 .txt。verify 可在确认后代做这一步。必须预先审定 [测试套件和摘要](docs/pi-lead.md)，包含 run 与全部 required。review 按本机执行证据登记，旧版只有手填 pass 的 JSON 不再生效。
- 用 /summon memory 看决定、事实和异议。/summon memory {"action":"add","kind":"decision","topic":"plan","source":"pi","text":"采用 B","evidence":["check1"],"visibility":["agy"]} 经确认后仅给 AGY 看这条决定。同一手工接口在原生终端可用。范围默认不包含 DS、Kimi。跨机交换是[手动版本化导入导出](docs/pi-memory.md)，不能同步活跃数据库。

Linux 本地步骤须在已授权的工作机上运行。文本文件需要在相应路线的 materials 中逐个声明 name、绝对路径 file、sha256、upload=true，且明确允许将该文件交给指定的官方客户端。提交例如 /summon submit {"task":"local1","target":"agy","location":"linux","reason":"file","materials":["sample"],"prompt":"只核实这份样例"}。最多四个白名单文本，每个最多 64000 字节。文件冻结前后核对摘要，并受原 Summon 范围检查。没有远程登录、自动复制、设备控制或桌面操作。

## 用量查询

| Pi 命令 | 范围 |
| --- | --- |
| /usage | 当前项目今天，按执行者和实报模型分组 |
| /usage session | 当前逻辑前台会话，不含后台。重开 Pi 沿用，session new 后另计 |
| /usage task [根任务ID] | 传根任务 ID，递归包含相关后台、子任务和重试。省略取当前根任务 |
| /usage today、/usage week | 获准 workspace 今天或本周一零时至今 |
| /usage project | 当前项目自首次采集以来的可见历史 |
| /usage overhead [根任务ID] | 阶段、旗舰覆盖数、协调合计和满足条件时的占比 |

Pi 1.12.0 干净宿主未见内建冲突，保留 /summon usage 同义入口。status 中“#短号 本地ID 根任务ID@版本”对应不同概念。usage task 使用 @版本 前的根任务 ID。计数查询均为本机只读，统计自身模型调用数为 0。

~~~powershell
node scripts/pi-usage.cjs example
node src/pi/cli.cjs usage
node src/pi/cli.cjs usage session --json
node src/pi/cli.cjs usage task draft1 --json
node src/pi/cli.cjs usage overhead draft1
node src/pi/cli.cjs usage today
node src/pi/cli.cjs usage week
node src/pi/cli.cjs usage project --json
~~~

第一条使用 [usage.example.json](usage.example.json) 在临时目录生成独立合成输出，不需要配置，后面的命令需要与 Pi 相同的配置和账本。要在新终端查看演示账本可执行以下命令。

~~~powershell
$env:SUMMON_PI_CONFIG = (Resolve-Path 'config/pi.demo.example.json').Path
$env:SUMMON_ROOM_HOME = Join-Path $HOME '.summon/pi-demo'
node src/pi/cli.cjs status
node src/pi/cli.cjs usage project --json
~~~

事件按完成时间归属当地自然日，在途另列。原端未提供完成时刻时，暂按到件时间归类并单列提示。observe 或 counts 可附经过核实的 completedAt（UTC 毫秒），须落在原任务开始后、收到结果前。更正时传递更高 revision 和实际核实的字段，累计快照需完整。Input、Output、Reasoning、Cache Read、Cache Write、Total 各自显示已知量和 [覆盖/应计]，UNKNOWN、N/A 与 0 独立。缓存只在可比子集上按读取总和除以完整输入总和。官方 Total 优先，已包含的推理和缓存不再相加。阶段只取一个，分诊规划、交接汇总和讨论计协调，执行、独立复核和返工分开。未知或缺计数时不估全量占比。Token、订阅余额、费用与内部字节数分别报告。

底栏显示当前对象、可核窗口占比、会话前台输入输出和完整可比的命中率。窗口只接受匹配当前对象、实际模型、窗口的最近读数。切换焦点、接管释放、压缩会使旧窗口失效。没有容量读数时为 UNKNOWN。侧边状态的 ↻ 为 UTC 重置时间。官方窗口快照过期后要手工刷新，详见[选路规则](docs/pi-routing.md)。

OpenCode 同一原单有多步时，详情会列出用量冲突所在的 step。首步算 1，第一次自动续答算 2。查同一原单后逐步更正，例如 /summon counts {"id":"本地完整ID","step":2,"tokens":{"input":305},"revision":3}。数值仅为示例。多步时缺少步骤或越界会在确认前拒绝。其他步骤仍有冲突时，整单总数保留 UNKNOWN。更正用量不会采纳该答复，也不会重发。

已核实的单次终值可用 /summon counts {"id":"本地完整ID","model":"example","tokens":{"input_tokens":1000,"cached_input_tokens":800,"output_tokens":200},"context":{"used":2000,"capacity":8000}} 补录。context 仅适用于前台，数值必须来自同一次官方观测。必要时带匿名 account、原生 callId 或更高 revision 的更正。补录单次计数只更新已提供字段，修订时需要明确提供有争议的字段。没有数据就留空，不填请求的型号或猜测数值。查询的 --json 附脱敏逐调用来源和原生数值。[计量契约](docs/usage-core.md)和[逐客户端证据](CAPABILITY_MATRIX.md)给出详细定义。

## 测试、停用与回滚

在干净副本运行。主测试无需供应商账号，两个旧视频用例要能找到支持 -fps_mode 的 ffmpeg 和 ffprobe。也可分别用 FFMPEG、FFPROBE 指定绝对路径。终端测试是独立可选项，在 Windows 的隔离临时依赖目录安装即可，无需改仓库清单。

~~~powershell
npm test
npm ci --prefix server --ignore-scripts --no-audit --no-fund
npm test --prefix server
node scripts/pi-smoke.cjs
node scripts/pi-compare.cjs
# Windows 上有 .NET Framework C# 编译器时执行以下独立进程测试
node scripts/pi-process.cjs
$tty = Join-Path $env:TEMP ("pi-tty-" + [Guid]::NewGuid().ToString("N"))
npm install --prefix $tty --no-save --ignore-scripts --no-audit --no-fund '@lydell/node-pty@1.2.0-beta.19' '@xterm/headless@6.0.0'
$env:NODE_PATH = Join-Path $tty 'node_modules'
node scripts/pi-tty.cjs
~~~

1. 停用前用 /summon pause，再查 /summon status。先核实所有在途任务和人工接管状态。不要用删除文件、清库或杀进程来表示取消。暂停会保留到显式 resume。
2. 在空输入处连按两次 Ctrl+C 退出本次 Pi。下次按原方式启动 Pi，或使用下列命令启动未加载扩展的项目宿主。原 Summon CLI 仍可独立用。原 CLI 只显示原生房间，Pi 单号仍用本分支的 status、check 或 show。
3. 本版无全局注册，卸载就是停止调用启动器。可用下列脚本仅卸载本候选的独立宿主依赖，保留源码、锁文件、账本、历史和人工配置。删依赖前须核实当前目录是独立副本，确认退出宿主且无其他工作使用该依赖目录。
4. 按 [升级与回滚](docs/pi-release.md) 在独立目录和停用的旧快照上验证。保留升级后的账本，不覆盖原目录。旧版未实现全部保护，禁止在回退环境启用派发。

~~~powershell
node pi-host/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js --offline --no-extensions --no-session
node src/background.cjs list
git apply --reverse --check ../patches/rc2-to-candidate.patch
~~~

下面的卸载命令只适用于独立安装的候选目录。发现目录联接或符号链接就停止。在仓库副本不使用 npm uninstall，避免改写锁文件。

~~~powershell
$base = (Get-Item -LiteralPath '.').FullName
$hostDir = Get-Item -LiteralPath (Join-Path $base 'pi-host')
$deps = Get-Item -LiteralPath (Join-Path $hostDir.FullName 'node_modules')
$manifest = Get-Content -Raw -LiteralPath (Join-Path $hostDir.FullName 'package.json') | ConvertFrom-Json
if ($manifest.name -ne 'summon-pi-host' -or $hostDir.LinkType -or $deps.LinkType -or
    $deps.FullName -ne (Join-Path $base 'pi-host/node_modules')) { throw 'Check isolated host path' }
Remove-Item -LiteralPath $deps.FullName -Recurse -Force
~~~

## 真机诊断入口

历史一次性诊断已结束。RC3 不复发，也不打开旧账号或会话。下列命令只说明原接口，需另获授权才可用于独立复跑。固定问题要求回 PI_OK_42。只调用 AGY 本机官方 CLI，指定 gemini-4-neon-low、low 和 useG1Credits=false，不开远端项目。先核对当前订阅、登录和禁用积分的条件。切勿把真实账本用作诊断目录。保存该目录名用于后续对账。

~~~powershell
$env:PI_ENTRY = (Resolve-Path 'pi-host/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js').Path
$env:SUMMON_ROOM_HOME = Join-Path $HOME '.summon/pi-one-synthetic-check'
node scripts/pi-probe.cjs read
~~~

仅新获准且原单为 absent 时，在单独临时终端设置 `$env:SUMMON_PI_PROBE='neon-low-subscription-only'` 并执行一次 `node scripts/pi-probe.cjs start`。随后退出再从相同目录执行 read，不需要再次设置授权。queued、unknown 或 running 仅查原单。returned 后可执行 `node scripts/pi-usage.cjs probe` 导入这一条合成原单的数值并对账，重放会去重。统计不启动模型。
