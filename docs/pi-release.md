# 安装、复验和冷回滚

范围为 Windows x64 上的本地候选。未接通或未获批的路线保持关闭。不要双开两个版本写同一账本，不在其他工程或全局客户端目录执行。外层 RELEASE.md 记录冻结版本、哈希、证据和未决项。

## 首次试用

在空目录核对外层 .sha256 后解压，内层 candidate.zip 为实际反审对象。核对 MANIFEST.sha256 和候选摘要。以下命令假定当前工作目录是外层解压后的根，且已有独立的项目 npm 缓存，示例路径为解压根同级的 `pi-cache`。缺缓存时须按本机授权从受信源安装锁定依赖。全程禁用真实派单。新终端退出后不保留环境改动。

~~~powershell
Expand-Archive -LiteralPath ./candidate.zip -DestinationPath ./candidate
Set-Location ./candidate
$env:SUMMON_PI_ENABLE = ''
$env:SUMMON_PI_SUBSCRIPTION = ''
$env:SUMMON_PI_CLAUDE = ''
$env:SUMMON_PI_GO = ''
$homeTest = Join-Path (Resolve-Path ..).Path ('pi-temp-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $homeTest -ErrorAction Stop | Out-Null
$env:TEMP = $env:TMP = $env:TMPDIR = $homeTest
$env:NPM_CONFIG_CACHE = (Resolve-Path ../../pi-cache -ErrorAction Stop).Path
$env:NPM_CONFIG_GLOBALCONFIG = Join-Path $homeTest 'unused.npmrc'
$env:NPM_CONFIG_USERCONFIG = Join-Path $homeTest 'empty.npmrc'
$env:NPM_CONFIG_UPDATE_NOTIFIER = 'false'
$env:HOME = $env:USERPROFILE = $homeTest
$env:SUMMON_ROOM_HOME = Join-Path $homeTest 'ledger'
$env:SUMMON_PI_CONFIG = (Resolve-Path ./config/pi.example.json).Path
npm ci --prefix pi-host --offline --ignore-scripts --no-audit --no-fund
npm ci --prefix server --offline --ignore-scripts --no-audit --no-fund
node scripts/pi-doctor.cjs --demo --json
node scripts/pi-doctor.cjs --json
node scripts/pi-start.cjs --demo
~~~

第二次 doctor 的全关示例应返回 BLOCKED，退出 2。它是只读就绪检查，不是授权。演示用临时 HOME 下的独立账本。先按 [USAGE](../USAGE.md) 试前台、并行后台、暂停、恢复和 `/usage`。退出时空输入框连按两次 Ctrl+C。需要 FFmpeg 与 FFprobe 才能覆盖原视频用例，ConPTY 另依赖可选终端工具。

~~~powershell
node --test tests/*.test.cjs
node --test server/*.test.mjs
node scripts/pi-process.cjs
node scripts/pi-smoke.cjs
node scripts/pi-usage.cjs matrix
node scripts/pi-lead.cjs
node scripts/pi-lead.cjs --aliases
node scripts/pi-lead.cjs --context
node src/background.cjs list
~~~

## 旧版与升级

1. 先记任务 ID、状态和未决项，`/summon pause`。暂停不终止在途工作。核实所有写入者已退出、SQLite 已关闭，独立保存整个原有账本目录的冷快照和原程序。保留原配置于本机。严禁上传历史、凭据、私有配置或复制运行中的数据库。
2. 另建候选目录安装，不在工作树清理旧依赖。演练只用合成材料。验证没有在途重复执行，旧记忆、持有者、过期观测和额度限制均未被无意清除。检查原 ID、版本、回执和手算总账。旧缺失字段由新程序在原表读入，不依赖全局注册。
3. 失败时关闭新写入者，另存升级后完整冷快照。把升级前冷快照恢复到新的本机目录，用原版本且保持派发停用。旧版不了解新争议和绑定版本。不得用它直接读写升级后的活库或按旧预算恢复派发。升级后发生的工作应保留在新版副本，逐条对照原单确认未决项，防止退回过去后重复执行。
4. 重装同一候选到新的空目录，再指向相应冷副本，核实旧单、暂停与所有权。合成演练在绑定变更中间注入写入失败，验证两次写入共同回滚。可回到原 CLI 读取房间。所有上线操作须主人另行决定。

## 仅合成的回滚复跑

从外层根目录另解压两份。以下操作只更改新建的 baseline 目录，用补丁逆向还原原始范围。不得在真实仓库中运行。每份分别装 pi-host。旧版的控制器摘要会被核对。使用者可另行获取完整可信基线 0f23ee370156708c6eee2d943186d8f3971ff3fb 进行交叉验证。

~~~powershell
Expand-Archive -LiteralPath ./candidate.zip -DestinationPath ./baseline
Expand-Archive -LiteralPath ./candidate.zip -DestinationPath ./reinstalled
$patch = (Resolve-Path ./patches/rc2-to-candidate.patch).Path
Push-Location ./baseline
git apply --reverse --check $patch
if ($LASTEXITCODE -ne 0) { throw 'baseline mismatch' }
git apply --reverse $patch
if ($LASTEXITCODE -ne 0) { throw 'restore failed' }
Pop-Location
npm ci --prefix baseline/pi-host --offline --ignore-scripts --no-audit --no-fund
npm ci --prefix reinstalled/pi-host --offline --ignore-scripts --no-audit --no-fund
node candidate/tests/fixtures/pi-upgrade.cjs ./baseline ./reinstalled
~~~

真机资料、具体试题与评测入口见 [能力矩阵](../CAPABILITY_MATRIX.md) 和 [Lead 评测](pi-lead-evaluation.md)。

### 状态刷新与写入竞争

`/summon status` 与终端面板在同一次只读事务内核对额度和会话归属。额度未变时直接显示已提交的快照，其他连接可以同时保留写入权。首次建表、新的有效限制、跨过有效期等情况仍需要落账。先结束读事务，再按现有写事务重新核对。预留和真正发送前各自检查最新限制，界面显示可用不能授权派单。

保留 SQLite 原有事务模式和 5 秒等待设置。按 [SQLite 事务说明](https://www.sqlite.org/lang_transaction.html) 与 [文件锁说明](https://www.sqlite.org/lockingv3.html)，另一连接持有 RESERVED 时可以读取，进入 PENDING 或 EXCLUSIVE 时新读取仍可能受阻。[忙等待](https://www.sqlite.org/c3ref/busy_timeout.html)超时后应先查原单，不能推断上次发送失败或自动重发。仅在导入一条本机用量记录时，若写事务尚未进入回调就收到 SQLite 的 `SQLITE_BUSY`，允许再争取一次写锁。已经进入回调、正在提交或碰到其他错误都会直接上报。派发与验收不走这条重试路径。不会缓存上次可用额度。无需单独的数据库服务、后台轮询器或模型调用。
