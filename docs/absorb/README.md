# Pi 群聊接入验收 · SUMMON-UI-ABSORB-02

基线为 claude/summon-ui 的 `30798f90e95e327e0ffca5029d982bbb393fe693`。远端 codex/lean-wish 在 `d0780642`，已包含，双方独有提交数为 1 和 0。初始工作区干净。实现和自动化版本为 `496cececd87302db5a5ed08180dee33b24268e69`，分支 `codex/summon-absorb-02`。未合并 main、部署或外发模型请求。

[运行中接入、换绑和移除本地 CLI](cli-hotplug.md) · [全部 1,682 组统一对照](dispatch-unified.md) · [点名派发回归](dispatch-comparison.md) · [后置限制与撤回](dispatch-follow-up.md) · [缺失点名与条件任务](dispatch-conditions.md) · [多人任务中的后续指令](dispatch-clauses.md)

## 启动

在仓库根目录使用 Node.js 24 和交互式终端。首次安装后，通常只需最后一行。

~~~sh
npm ci --prefix pi-host --ignore-scripts
node scripts/pi-doctor.cjs --demo
node scripts/pi-start.cjs --demo
~~~

输入 `/summon ui`，在同一台机器上打开 Pi 显示的链接。入口仅限回环地址，60 秒一次有效，勿转发。刷新沿用当前标签页会话，重新打开可再取一次链接。退出 Pi 后监听关闭。演示可输入 `@codex offline smoke`。真实路线按 [操作手册](../../USAGE.md) 和 [岗位说明](../pi-slots.md) 配置并自检后去掉 --demo。浏览器直开 [原型](../../ui/summon.html) 只操作临时样例。

## 变化与边界

- Pi 在当前进程按需提供静态页面和带会话授权的接口。Host、Origin、内容类型与操作名单逐项检查。链接片段不发给 HTTP 路径，兑换后立即从地址栏移除。会话期限 8 小时。黑白切换保存在当前站点，随机端口变化后首次跟随系统。
- 只读面板来自同一控制器的任务索引、岗位、项目状态与额度。群和任务关联持久化，旧单和终端新单进默认群。切群及重启后可回看原单。聊天草稿、临时气泡和授权不跨重启保存。原文只按次发送，返工需重输原文。回执用文本节点显示，详情可展开。
- 确认时以实际预留逻辑生成预览并回滚。正式预留在同一 SQLite 写事务校验授权代次、任务版本、群、实际路线、材料与请求摘要，消耗一次性编号。授权 60 秒过期。切群、拒绝、换岗、撤权或 STOP 后须重来。once 沿用单次范围。未接通实时注入，忙时须查原单。额度与 STOP 共用，已发出的远端任务需核实原单，恢复不会补发。
- 命令覆盖看单、查回执、验证、人工通过、重做、结束、换岗、临时 Work、接管、用量和额度。确认预览可展开完整材料。Desk 和档位取启动配置，未配置验证套件时拒绝验收。未上报档位显示读不到。周剩余停工线默认 10%，用 `/summon floor 10` 调整。低于线时，只拦截对应订阅池的预留与发送。Go 的 Kimi 和 DS 共用额度，其他模型独立判断。五小时单独刷新不会解锁，需新的周读数。未知不假设有数，沿用既有路线限制。此项不读取 Codex 云任务自身的订阅余量。
- 改动集中在 src/pi 的 extension、ui、mentions、commands、control、quota，scripts/pi-start.cjs，ui 的 HTML 和两个无框架脚本。未改锁文件。按 Git 文件字节计，src、scripts、server 的 js/cjs/mjs 排除 .test.mjs 为 50 个 395951 字节 → 52 个 413480 字节。ui 的 HTML、JS、CSS、SVG 为 11 个 49153 字节 → 13 个 66711 字节。增量用于授权、群索引、回环接口和界面。运行依赖新增 0，常驻进程新增 0。打开网页每两秒刷新本地状态。测试用 Python、Playwright、Chromium、pexpect，截图和日志只作交付证据。

## 复验

Debian Linux x64，Node.js 24.22.3，npm 11.19.1，Pi 1.12.0，Python 3.12.14，Playwright 1.62.0，Chromium 156。基线根套件 325 通过，2 项因未设置 FFmpeg 跳过，0 失败。修复前 Chromium 复现 STOP 后 paused 为 false，旧确认投到 codex。下列最终复验全过，详见 [日志](results.txt)。

~~~sh
FFMPEG=/usr/bin/ffmpeg FFPROBE=/usr/bin/ffprobe npm test
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
npm test --prefix server
python tests/ui-tty.py
python tests/ui-browser.py --capture
~~~

根套件 334 项，MCP 9 项，零失败零跳过。实际 Pi TTY → Chromium → 独立演示 worker → 读回执 → 终端 status → 退出关闭监听通过。另用实际 Pi 控制器、临时 SQLite、替身供应商和校验套件复验两种宽度。建群、拒绝、断线、双标签确认、回执、验证、人工通过、释放、换岗、重启、跨群回信、HTML 文本渲染、结果不明及 STOP 通过。每轮原单 #1 A v1 仅一次，#2 B v1 延迟，#3 B v1 未知。Desk 改派后旧确认对 Lead 零调用。六个原型场景及两项缺陷另行回放。真实账号、订阅读数、CLI 中断和远端回执仍待本机核实，未验证 Windows 或长期稳定性。

| 画面 | 桌面 | 窄屏 |
|---|---|---|
| 确认 | [1280](confirm-1280.png) | [390](confirm-390.png) |
| 重启后 | [1280](accepted-1280.png) | [390](accepted-390.png) |
| 深色 | [1280](dark-1280.png) | [390](dark-390.png) |

## 固定快照核查

各快照查阅 LICENSE 和文件树，未见根 NOTICE。独立实现，未纳入外部代码、证明、测试或依赖。原型图标见 [原声明](../../ui/logos/NOTICE.md)。

| 来源 | 取舍和验收 |
|---|---|
| [AgentCrew](https://github.com/Sun-0102/AgentCrew/tree/d7c071987429b6372a5ed442e53fc4d83c9270a7) MIT | 查 chats/mentions.ts 和 collaboration 下 mentions、dispatch。复用当前岗位，句中点名和全角去重。拒绝未知、歧义与顺序群发。仅明确各自处理时最多两人，各单分别预留，可能部分受理。见 pi-ui.test.cjs。 |
| [agent-relay](https://github.com/RA1NM4KER/agent-relay/tree/7a6466667ddf1aa3196a9351d5f87c90d9527c77) Apache-2.0 | 查 lease、journal、auto_handoff。复用 claim、permit、原单和迟到回执，不自动换账号。pi-ui、pi-release-recovery、pi-slots 覆盖竞争和发送后丢回执。 |
| [xmatrix](https://github.com/LambdaLabsHQ/xmatrix/tree/53133f3b8891a18e4cc3dad2605435cdd08ef570) FSL-1.1-ALv2 | 仅看 quota-handoff-consistency 的账户变化和拒绝行为。保留绑定和共享池预留，新增周线。pi-ui 测最后一份、失败释放、10.1%、10%、9.9% 和局部刷新，pi-rc3-quota、pi-rc3-binding 检查过期、重置与旧绑定。 |
| [aigit](https://github.com/beyondworks/aigit/tree/d55a8b178fa7b2b0d2a7d43057e1986981401765) MIT | 查 room.mjs 的 chatTell、chatSay 和忙时处理。普通回执激活数为零，自点名、循环及重复消息无权再派。仅显式 join 和已有 once 允许有界交接，复用主单预算。见 pi-ui、pi-slots。 |

## 回滚

退出 Pi，保留原账本，先查清在途单。仅需停用网页时下次不输入 /summon ui。代码回退应在干净的独立分支按倒序撤销后续依赖提交及 496cece，或检出基线做离线复核。旧代码不执行新增周线，也不显示群归属，勿以旧代码接续真实派单。

## 误派复验

[逐条对照及确认原文](dispatch-comparison.md)列出了 999 组模拟执行。先在 8e1fbae 运行红测，复现同意后向 A 和 B 各发一单。旧版搜索任意位置的并行关键词，终端只看首个目标，部分引用还会落到问诊。现在先核对全部有效点名及授权，再生成确认。引用、代码和普通回执不产生派发授权。发件时保留原文，输入框支持 Shift+Enter 换行。

[补充的 225 组执行记录](dispatch-follow-up.md)覆盖了在有效指令后排除收件人、延后授权、撤回和转述等情况。原生桌面、HTML 群聊和终端共用这些检查。

- 群聊用「请 @Lead 和 @Claude 各自检查」，确认一次。两人须为不同岗位和会话。同岗位别名去重。先后接力、附条件、排除对象或不清楚的要求请拆成单人请求。
- 终端的直接点名只选开头的一个提供方。显式成员列表命令 work 和 discuss 保持原有语法，也检查冲突。Desk 开启时不把不清楚的点名交给分类器。STOP、急停和 /summon stop 仍在本地先处理。
- 复验环境沿用上文。完整离线 342 项、MCP 9 项均通过，零跳过。Pi RPC 验证锁定和自动路由，无宿主模型回合。Chromium 在 1280 像素关 Desk 和 390 像素开 Desk 各拦下 10 条输入，拒绝派发为零，同意后仅 A、B 各一次。Pi TTY 启动、演示任务、查单和关闭通过。另测引用记忆和 join 的收件人冲突。
- 判断基于有限中英文句式。省略、隐喻、复杂嵌套引述或其他语言可能需要重新表述，确认时仍需查看收件人及原文。双人预留各自独立，第二条路线在确认后变忙时可能仅派成一单，查原单再决定后续。没有连真实提供方或私人账本，未在 Windows 和手机真机验收。会话周剩余读数不可用，项目的 10% 安全边界另有合成测试。
