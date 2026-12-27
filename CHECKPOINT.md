# SUMMON-PI-CONTINUITY-01

当前目标为修订版 2。以下按时间记录历史，恢复时先读末尾及外层 CHECKPOINT.md。旧步骤不授权复发，当前候选以外层冻结摘要为准。

本地分支 codex/pi-continuity-01，基线 d936646e。恢复先 git status -sb，核实原单和最新决定。禁止向远端推送、重复派发、迁移私聊或修改全局设置。

## 调查
npm test 38 通过、2 跳过（FFmpeg），npm test --prefix server 9 通过。预览 37d532c 与主线共同祖先 a9b058b。另有 839bcab semi-auto-loop，原树有修改，保持只读。6199d36 / 023af0d 不可达，远端 422，祖先 UNKNOWN。无同编号开放工单。下一步 node --test tests/pi-probe.test.cjs，先离线再真机。

## P0 与 P5 增补
Pi 1.12.0 隔离 RPC 宿主，两次进程间复查同一合成原单，AGY 本机 CLI 返回 PI_OK_42，原文 SHA-256 6533b33d50f7ea52e34d01089eb0e28b44dc2ce64ab9e921258f98a9a9e4b57e。禁止再发。原生远程项目未授权指定。node scripts/pi-probe.cjs read 只读复查，环境见交付说明。P5 使用同条计数，不另派单。OpenCode 仅 DS，Claude 留给用户。下步 node --test tests/pi-continuity.test.cjs。

## P1–P4 内核
Pi 的 get_commands（未加载其他扩展）和 1.12.0 安装包内均未见 /usage 冲突，保留 /summon usage 备用。隔离 FFmpeg 9.0.2 配对 FFprobe 后 room.test.cjs 7/7。Pi 工作线程、重开、暂停、人工锁、重试和错版验收 tests/pi-{runtime,continuity}.test.cjs 共 9/9，云端合同走离线替身。AGY Remote 不支持 --print，禁止重试此组合。Go 开发仅 DS，验收专用 Kimi 必须精确为 opencode-go/kimi-k3.2-flash。待接用户命令和实宿主验证。下一步 node --test tests/pi-commands.test.cjs。

## 实宿主、P5 与纠偏
Pi 1.12.0 实际 RPC 3 次启动，扩展加载、停用、重启、前后台三单、CLI、状态及 usage 通过，宿主未启动模型轮次。54 列 ConPTY 首测连续通知互相覆盖，改用仅渲染条目并复核三条同时可见。P5 重用唯一 AGY 实测，第一次导入 recorded，第二次 duplicate，Total 21355，实际型号未知。禁止再发诊断。已复现并修复旧决定重试、跨端槽位、失联人工对账、单预算暂停、模型锁、额度耗尽与验收串单。node --test tests/pi*.test.cjs 73/73。待做整体验收、隔离安装和脱敏包。下一步 node scripts/pi-smoke.cjs。

## 最终功能冻结前
118/118 后又新增别名材料、收件短号与额度回归，现 npm test 122/122，server 9/9，原基线独立归档补跑 40/40。Codex account/rateLimits/read 与 AGY usage 已现场只读核验。Claude 单次设计回稿已收，实际模型 claude-opus-5-6，实际档位 UNKNOWN。30、54、110 列 Windows ConPTY 已测试，30 列“待阅”换行修正后复验，54 列人工切换/释放另做自动回归。禁止重派 UI 单、诊断或任何旧单。剩余为干净复装与审计材料。下一步 npm ci --prefix pi-host --ignore-scripts，仅在干净副本运行。

## 补充反向复核
干净复装 122/122、MCP 9/9、RPC 通过。新增 6 个反例先红后绿。已接入官方相对余量排序，补足会话别名状态、同池末次校验、收件过期标志、跨终端补数刷新和真实型号条件。加上池约束最小化及时间戳测试，129/129，RPC 与三种宽度重过。收到一次 Kimi K3.2 Flash 合成验收授权。已验证 OpenCode 独立进程的单步配置只列 Go，禁用上级说明、工具、预热、标题、压缩、摘要，没有派单。仅可由本轮主控消费一次验收许可，恢复时禁止重发，先查原单。下一步 npm test。

## 单次终验与 P5 对账
6e5d410 干净复装 131/131、MCP 9/9、RPC、三种宽度通过。已消费唯一授权。OpenCode Go 官方 2.6.7 返回一次，脱敏原单匹配一条助手记录，opencode-go/kimi-k3.2-flash，A/B/C 合成判定均通过。复核回复摘要 7fbb42eb13c6fecb662a6b0476ca924f9c00cc803e5e0d7eeb9c43264b9ad8a3。仅复用原单做 4815 Token 的归一与重复导入。版本锁、原单元数据、跨午夜完成时间反例先红后绿。严禁再派 Kimi、AGY、Claude，未授权 DS 验收替代。剩余为完整回归、文档、脱敏包与校验。下一步 npm test。

## 本轮交付锁
代码锁定 bc5ff90431ae9cf3e9a9ee42b5aefacc08a3cc81。Windows 全新归档复装，主测试 135/135，MCP 9/9，RPC 与 ConPTY 30、54、110 列全部通过。手工搬运 2 与 0，实际等待、费用和节省比例 UNKNOWN。三家云工作区、IDE 原生同线程恢复和自动识别未证实。无待收外部原单。Kimi 单次许可已经用完，禁止重复诊断、重跑设计或重发验收。旧目录、生产和远端均未变更。交付后停止，等待用户反向审计。

只读复核先看 git status -sb 和本文件最后一节。ZIP 副本先核对包外 SHA256SUMS.txt。下一条可执行的独立样例命令为 node scripts/pi-usage.cjs example。不要凭早期检查点继续派单。

## RC2 反向审计修复

独立窗口退回冻结 e29221c。保留原件，改在 codex/pi-continuity-01-rc2 上实施。修复显式点名、文件和文本重试绑定、DS 最小上下文、Kimi 终验预览、跨配置额度、手工回执、确证未派发退款、计量冲突和宿主 RPC 通知匹配。相同隔离回放对照，冻结版 7/17，修复后 17/17。另七个反例均在旧版复现，在此版未复现。当前 npm test 162/162，MCP 9/9，RPC 和三种宽度通过。只使用本地合成样例，未续用任何一次性外部权限。

下一步补查升级、异常退出、终端确认和最终归档。可执行 node --test tests/pi-release*.test.cjs。仍禁止重复派发旧诊断、设计及终验，禁止向真实目标发布。

## RC2 升级与终端核验

使用 e29221c 原控制器生成合成旧库，复现预算误耗后验证 7 种升级与重启路径。新增低层失联计数、版本作废后的失败终态、受限客户端路径与只读检查。54 列 ConPTY 下长确认框尾部确有裁剪。已改为逐页显示，第二页可见末尾及可见范围，取消后 SQLite 无新决定。30、54、110 列通过。离线新装与脱敏包终验前继续检查。下一步 node scripts/pi-doctor.cjs --demo --json。无新授权，禁止向真实目标派单。

## RC2 第二轮独立复验

独立窗口使用 0f23ee3 的归档副本确认原 17 项通过，另提出到期观测顺序、AGY 重复计数、争议父关系、会话归属预检四个反例。已修复并在新副本原样复用两个独立脚本，17 项及 8 个边界判据通过。额外验了同名子项、工作进程补数、终验二次摘要校验和启动器误拼参数。Windows 合成进程测试使用临时编译的独立程序，未访问官方客户端。主测试 180/180，仍需最终归档复验。

下一步 node scripts/pi-process.cjs 或 node --test tests/pi-release-round2.test.cjs。继续保留旧版原单，不得重复任何真实模型调用或部署。

## RC3 · 接续修订版 2

冻结基准 0f23ee370156708c6eee2d943186d8f3971ff3fb，集成起点 6676cffc7350da6eabe3e606c01baa3501ab3968，有本窗口 6 份说明在编。两个工作树分别停在原交付 e29221c 和集成起点，在原写入目录切到本地 codex/pi-continuity-01-rc3。0f23ee37 是唯一祖先匹配。上轮独立窗口已完成。三原件 SHA256 为 AUDIT.md 96cba01ed2f8196001abfc90b3bb48790e5d1508046df691f9029d387a9ee242，edges.cjs 5f2ec901390a47fe7a84b32f41fe76cce958c49a410ed0384d3fd5601c79738c，edges.json ad89b2b099324dbe9bef8a03e52f394b0ab484f2be493288afc0cb4b69bf29c0。修订版 2 SHA256 为 532eec6882a86079c08915df9df4d8405cfc95c0fe9474c736c709f828d720c4。原 Continuity、P5 先前已完整阅读，当前下载路径不再有这两份文件，沿用既有断点及验收用例。

6676cffc 独立复审新增未来时间自动解锁、同名中间节点跨根多计两项。先复跑隔离反例，再修 R1 至 R4，再联调 Lead。优先行为协议、原 Skill、原接口。简单任务直接做，复杂任务按需，禁止强制模型、固定协作轮次或常驻服务。新增核心模块须先证明缺口与收益成本。实测缺证据保留 BLOCKED。下一步在验证区执行 python -X utf8 round2.py cold-0f23ee3-source rc3-baseline-red。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · R1 时序与额度

集成起点 6676cffc。原件隔离回放 rc3-baseline-red 与 rc3-intermediate-red 均保留模块装载清单，原 17 项两版均通过。基准复现四项，集成版 8 个附加判据通过，迟到父记录与未来观测两项仍失败。R1 扩展用例初测 2/8，官方解锁回拨另有失败。使用原 quota、routing 与控制器修复后验证区 rc3/clock-green3.txt 为 49/49，覆盖独立池、独立登录环境、回拨、旧文件、并发与写入中断。下一步 node --test tests/pi-release-round2.test.cjs tests/pi-release-usage.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · R2 回执与计量

基于 696b59d。在原 AGY 收件和 usage v1 内拆分采纳与计数，补齐中断后原始观察恢复、计数字段争议、用户界面提示。验证区 rc3/red-receipt.txt 初测 0/4，rc3/green-receipt2.txt 为 76/76（多个旧套件重合，不累加）。六进程暂停并发、双端别名、同文不同调用、缺失与零、更正及故障回放均已测。下一步 node --test tests/pi-rc3-tree.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · R3 归属分离

在 2feed9a 上先复现 6/6 后再补 3 个深层反例。保留每一原始观察。原 50 个 Token 误分配清除，争议 20 个在项目总账 100 中保留。迟到父项前为 31 与 13，后为 31 与 65。按根区分同名步骤，隔离本地事件与累计流，迭代识别环和未定归属。rc3/green-tree4.txt 为 50/50。下一步 node --test tests/pi-rc3-binding.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · R4 会话归属

基于 b5fa10d。独立运行初始六个场景，2/6 成立，四个待修。另加旧版残留、重命名查回、旧票据跨交接三项。控制、就绪、查回、派发统一验证绑定。显式交接复用已有事务和确认入口。交接期间双方均停派，接收与撤回使用单调版本。未改真实账户和远端状态。rc3/green-bind2.txt 为 84/84。下一步 node --test tests/*.test.cjs，并对集成版本原样复跑独立样例。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 接线前取样与矩阵冻结

1d49a59 干净安装及主测试 212/212、MCP 9/9、Pi RPC 2 次和三种 ConPTY 通过。原样 17/17 及补充 11/11 通过，证据 cold-1d49a59-logs 与 rc3-prelead。Pi 1.12.0 在 --no-skills、--no-tools 下由扩展提前接管输入，原 delegate Skill 和 wish 工程提示未进入这个文本通路。24 条输入及正反判据冻结在 tests/fixtures/pi-lead-matrix.json 与 docs/pi-lead-evaluation.md，按字段序列化的 SHA256 为 c1319931482602b3282fa3a9c29d90dd1d5490c9ef2233123fd91aee512c3852。下一步 node scripts/pi-lead.cjs --baseline <隔离旧版>。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 改前真实入口

矩阵冻结提交 c2c2a70。Windows 隔离实际 Pi RPC 对 0f23ee37 与 1d49a59 均跑完相同 24 条原话。rc3/baseline-0f23ee3.jsonl 与 rc3/baseline-1d49a59.jsonl 保留逐例可见结果。23 个替身回合、575 个夹具 Token、宿主及外部推理 0。F1 坏配置与 F2 计划均可凭手填 pass 误结单，协议未加载。优先修改原 delegate Skill、wish、Pi 入口、原任务及验收字段。下一步 node --test tests/pi-rc3-lead.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · Lead 首次接线与反证

以 c2c2a70 的 24 项矩阵复跑。rc3/lead-01.jsonl 中 14 项工作经独立本机运行后可采纳，7 项仅讨论或停止实施，2 项点名直达，1 项本地统计。撤回错误结单 2/2，返工 3 次均沿用原任务。26 个替身回合、650 个固定夹具 Token、宿主模型与外部模型 0。新增 47668 个 UTF-8 字节，包含失败返工，计划精简后重测。此证据仅支持接线、控制、候选读写和本机验收，不证明真实 Lead 决策。下一步核对独立运行的摘要、失败与跳过，增加显式命令和别名对照。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 本地验收 · 1698966 后续

发现空 run 可放行、显式失败未否决、Pi 内缺少验收入口。rc3/red-verify.txt 重现 3 条，rc3/verify-1.txt 4/4。复用 Node 原生测试和现有 CLI。只接受操作者预审的程序及摘要，测试报告必须回传实际产物 SHA，失败和并发核验不能复活旧凭证。新增 /summon verify 只在本机预配且明确确认时可用。下一步核查所有原生入口和降级。可重跑 node --test tests/pi-rc3-verification.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 原生入口与讨论边界 · a1e2cdc 后续

rc3/red-scope.txt 留存 4 条修前反例。原参数与点名不改文，讨论限制在任务记录中持续生效，显式范围内的正文不触发状态命令。Pi 采纳一律要求真实本机测试，旧单可复用原任务。rc3/main-scope.txt 主测试 226/226。下一步复测自然输入和 /chat /work /mixed 同一矩阵，核算成本。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 终端直达、协议开销与 P5 · 8c457a3 后续

pi-tty.cjs --work 在真实 Windows ConPTY + 隔离替身中用编号完成验收，记录 rc3/tty-product.txt。修前 red-pi-inline.txt，修后 inline.txt 11/11。自然输入与别名矩阵均为 14 个经实跑通过、7 个讨论或停止、2 个直达、1 个本地，旧版错误采纳 2→0。lead-02.jsonl、lead-alias-02.jsonl、baseline-b-0f23ee3.jsonl 对照中每组追加 38,284 字节，真实模型决策未验证。P5 复核 v1 契约后更正独立手算中有争议的分母为 UNKNOWN，已结条数仍可核。p5-02.jsonl 5 个入口 × 3 态均对齐。下一步复跑 node scripts/pi-usage.cjs matrix，并将同义输入在材料不同的场景实际接到已批准的记忆接口。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 不同证据是否真正进到执行端 · 206c031 后续

material-0f23ee3.jsonl 与 material-1.jsonl 各 24 例。用同一合成上游、同一输入实跑 Pi RPC，memory 仅向已有批准对象提供当前事实，C# 离线接收端读到的字节经断言核对。点名 DS 不读项目记录。A、D、M、R3 成对的版本与开关不同。候选 26 个模拟回执，14 个产物实测通过，7 个停止，2 个直达，1 个本地。下一步 node scripts/pi-lead.cjs --context 和脱敏决策证据导入。替身回复无法证明真实模型判断。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 离线评测与证据导入 · 6ba12f6 后续

复用 ask、command、controller.reserve 与严格 JSON 解析。只生成 24 份独立输入及空白观测，导入核对来源、原话、实际发送内容、动作和结果引用，不能自行发单或签发上线许可。rc3/lead-trial.txt 3/3。下一条命令 node scripts/pi-lead.cjs export <新目录>，空表 import 必须保持 BLOCKED。真实决策证据和原单核验待主人另行授权。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 并行预览试合并与回执修复 · 99b7723 后续

隔离 merge-tree 预览 37d532c，树 2f5cf84c61d65ed9674938406b26c945520daa54，Lead 4/4。新策略会把原生本地请求改判 cloud_required，附带独立监控及大量改动，未整体接入。按红测仅复用其一行 @work 同行解析修正，rc3/red-receipt-header.txt → green-receipt-header.txt 5/5。另用预览版 verify_delivery.py 作交付包外部校验。下一步重跑 node --test tests/*.test.cjs 和旧账升级、回退、重装。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 旧账、原 CLI 与冷快照 · 61b54af 后续

cold-61b54af-logs 干净离线安装，主测试 231/231、MCP 9/9、RPC 3/3，ConPTY 4/4。0f23ee3 构造合成原账。首轮等待错误，旧版优先返回 foreground pending，补查独立后台 paused 及前后状态完全相同。rc3/upgrade-2.jsonl 跨版本实跑，旧项目 12、保留一条未结、暂停和绑定，触发器中断后归属未变，旧副本回滚保持 12，新副本核实补正后 16。下一步 node tests/fixtures/pi-upgrade.cjs <干净0f23ee3> <同版本第二次干净安装>。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 首次完整审查冻结 · d166c26 后续

文档和冷回滚说明已同步，更新主入口及证据边界，历史记录单独标识。旧版 e29221c 与 RC2 基准未改动。下一条命令为 git archive 与独立隔离复测。实际完整 SHA 和产物摘要在外层 CHECKPOINT.md 追加，避免循环改变已冻结字节。用户保留上线决定。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 首次冻结回归 · e5c9f37

freeze01 的主测试 231/231、MCP 9/9、RPC 5/5、ConPTY 4/4，补丁可逆。独立原脚本 16/17 的差异为 required test missing 被扩写。rc3/red-original-check.txt 先红，恢复原低层诊断，Pi 产物验证仍要求绑定实跑结果。green-original-check.txt 1/1，oldcheck-on-work.txt 17/17、V1 至 V7 全未重现，prior-on-work.txt 17/17 和追加 11/11。下一步按独立审查的新变体加入权限和简洁性回归。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · A、B 盲测的范围、点名、简洁性和续接 · 7b83799 后续

独立需求中的只谈、禁止触碰、等候批准、局部上游限制、条件输出、中文专名与短请求在首个候选存在误判。rc3/red-blind-scope.txt 4 组失败。改用现有 wish.intent 区分引号、明确限制、条件和动作，点名仍直达，暂停、状态及禁止重派走原有本地入口。green-blind-scope2.txt 21/21，原矩阵 24 项模式保持一致。下一步复查独立层级归属，后续重新冻结复验。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · R1 · 写入时过期与只读预览回拨

起点 06b1237。盲审独立算例中 AGY 和 Codex 在响应已到重置点、超时或已满 300 秒时仍能解除耗尽。复现 2 组失败。复用 quota.save 事务和计时条件，正常新观测恢复。同进程预览对已登记截止点只缓存匿名边界，下一次事务保存。独立医生进程继续只读。rc3/red-expired-arrival 与 green-expired-arrival，30/30，含子进程重开、只读字节不变。下一步 node --test tests/pi-rc3-tree.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · R3 · 跨层求和、混合重试和待核后代

起点 7a0773b。盲审普通四层链 C 少计 50，五层链 16 组有 8 组错。另复现显式根借用异树中间节点、混合环、合法重试被拦、待核父级少列后代和指回根的环。复用 relations 中已有无递归拓扑遍历，先比较可达根，再核对分支内部关系。rc3/red-mixed-lineage、green-mixed-lineage、red-tree-tail、green-tree-tail。任务、overhead、独立账与既有回归 51/51。下一步 node --test tests/pi-rc3-receipt.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · R2 · 跨修订保留已核实计数

起点 013f5b8。盲审同文 17 与 41，经 revision 1 核实总量 38，revision 2 只补输入 30，争议重现。原说明推荐完整更正，实际 counts 支持逐项补录。明确同单同终态的单次计数按字段最高修订取值，别名一致、零有效、同级争议继续待核，累计和汇总须完整。rc3/red-field-revision2、green-field-revision，62/62，含六个查询范围及独立进程。下一步 node --test tests/pi-rc3-verification.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · Lead A1 · 锁定验收口径

起点 d3ab4fd。冻结一在 v21 通过后切换 v22，未复测仍可采纳。复用 artifact、controller.verification、review 和按需 Node runner，将预设存在性、套件摘要与口径写入证明。确认前后、重开和独立 CLI 都核对，撤下预设要求新证明。不记录本机测试路径。rc3/red-proof-restart、red-preset-change、green-proof-bound，24/24，含 11 项专门验收测试。下一步核对 RC2 无范围记录。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · Lead A4 · 原版无范围标记的旧单

起点 29a9b3d。复用 materialText 与指纹，缺范围时只有原指纹和当前共享材料一致并由操作者核实才可继续测试，原话不落盘，不加派单。rc3/red-legacy-scope、green-legacy-scope，27/27；legacy-scope-work.jsonl 用 0f23ee37 真实代码与合成旧账核过带共享决定的两种 execute，拒绝规则不符的旧单，合法旧单实测并采纳。独立重装将在冻结复跑。同步 pi-cloud 的 R2 说明。下一步修正导出评测核对。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · Lead B1 · 脱敏试题交付验证

起点 9d96899。独立二审复现附事实的 14 个可交付正例均被误拒。未改原题、事实或答案，导出和测试复用 trialPrompt。分别核对目标、实际请求、投递材料和产品指纹。试题元数据单独交给本机验收者。拒绝格式化的固定回执与同产物错题。rc3/red-trial-deliver、red-reformatted-trial、green-trial-confirmed，24/24 受控输入、14/14 产品、7 例仅讨论或停止、2 例直达、1 例纯本地。不是模型判断证据。下一步补 Lead 交接与恢复。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · Lead A5 · 呈现缺口、状态和交接

起点 45bb231。复现原回执保留 gap 和 handover，前台通知及 show 却丢失。复用 wish.finding/render，两处同时显示已核格式的缺口与交接，非 OK 明示状态且无可交付物。rc3/red-lead-detail、green-lead-detail，19/19。下一步用同一任务复核续接和暂停。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · Lead A3/A4 · 暂停单项和本地续接

起点 a880c1f。现有项目暂停会扩大“这张单”的范围，收件箱也不包含已读的前台回执。沿用 pause、status、项目记录和现有事务，按可选编号只暂停对应任务，保留独立项目暂停，继续时读取原 ID 和结果。rc3/red-task-stop、green-task-controls，49/49。原空项目用例改为没有当前任务时提示可用项目暂停，不擅自扩大。下一步核对剩余反事实与冻结结果。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · R1 · 保持过期观测的只读返回兼容性

起点 20dd838。全量 pre-freeze-locals 256/257。旧版 pi-audit.test.cjs 要求取回已过期读数时可继续检查其他路线。保留过期标记与 ignored=expired，但不写入限制、时间、排名或恢复许可，Pi 提示沿用原限制。没有修改原测试。rc3/green-official-compatible 30/30、pre-freeze2-locals 257/257。说明书临时目录改为解压后的工作目录内。下一步重查 Lead 及冻结。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · Lead · 限定方法与按需独立证据

起点 5fea51b。盲审 C3、E3、O3 只证明不合格答复能进入隔离暂存。增测确认预审程序原本无法获得选路和来源指纹，单独的 run 也不能证明完成指定复核。沿用 Skill、已有 required、测试输出和确认页。只对明确要求的交付校验独立证据摘要，不派人、不常驻。来源和独立身份须由预审程序和操作者核实。修正只读产品与可选方法的范围，展示去掉完全重复的句子。rc3/red-goal-check、green-goal-check 37/37，red-empty-independent、green-independent 19/19，分母重叠。下一步核对同任务改版。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · Lead A4 · 同单材料更新和协议升级

起点 66d889b。原 submit 在证据与目标混写时无法区分修订，更新包内 Skill 后连显式修订同一目标也不能继续。沿用 revise、submit、材料指纹和原请求版本。可选 evidence 只给已修订的本单返工，按数据标注，不替代目标或改投。重试仍须同内容。rc3/red-rework-evidence、red-skill-rework、green-rework-evidence，27/27。下一步复核当前分支、试合并、冻结并在独立副本复审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结二兼容性 · 无返回值的元数据更新

76ed61b 的 late 原脚本拦截更新只计次，未返回对象。原样复核发生 TypeError。只在返回快照时读 ignored，旧 hooks 与过期提示均可用，模拟项目仍拒绝。rc3/late-compat-{red,green}.txt 由 0/1 至 13/13，rc3/fixed-late-on-work.txt 原 17/17 及 8+3/11 判据全部满足。下一步 node --test tests/pi-rc3-quota.test.cjs 后冻结重放。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 独立复验三 R1 · 分窗口的恢复依据

9418593 的单个布尔值会被无关时长的新读数覆盖。rc3/window-sparse-red.txt 实测 0/4，rc3/official-shape-red.txt 实测 0/1。按官方可空窗口与多桶定义，原事务按窗口保留时间和停派位，兼容旧摘要与单窗口，对已知服务器停派单独核实。沿用原接口，无新模块。rc3/official-shape-green.txt 47/47。下一步 node --test tests/pi-rc3-quota.test.cjs，再于新冻结由独立观察者重放 windows.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 独立复验三 R3 · 计数补丁遗漏父关系

8126cc3 无起点的普通调用补入数值后，原来 53 的父任务只余 3。双父的待核也会消失。已在原归并器按字段追溯，明确改根和多起点修订仍可用。rc3/attribution-patch-{red,green}.txt 从 0/3 至 54/54，用量样本总账始终 58。下一步 node --test tests/pi-rc3-tree.test.cjs，待新冻结由独立窗口重放 allocation.cjs 与重启场景。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 自查 R4 · 交接到一半的版本找回

921e532 的 status 把项目摘要和任务列表同名使用。转交权限正确，但两端重启后都看不到待确认的版本。改用 projectJobs 存任务列表，只有合法交接双方可见版本和待确认状态。rc3/transfer-status-{red,green}.txt 从 0/1 至 10/10，第三方仍不可见，接收后恢复可用。下一步 node --test tests/pi-rc3-binding.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审三 C1 · 停派、引语和续接单号

ff50d36 部分停派语句会变成请求，翻译引语会误触回看，指定旧目标可能误开较新的无关结果。复用原本机 pause 和按编号查询，多任务下遇到描述性续接只提示核对，继续 #1 可直接打开原结果。rc3/local-input-red.txt 为 0/3，rc3/local-input-green2.txt 为 15/15。下一步 node --test tests/pi-rc3-scope.test.cjs，冻结后在真实 Pi 离线 RPC 复跑。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审三 C3、C4、C7 · 范围优先与小请求直达

919f327 会放过“只允许讨论、暂不落地、等我决定”，还会误拦“不要动其他文件”，给数字和祝词加上长协议。收窄触发条件，保护原话、否定分支和实施后另行决定的上线边界。测试夹具按项目分离端点以保留尚未结束的旧单。rc3/lead-intent-red.txt 为 0/3，rc3/lead-intent-green2.txt 为 30/30，导出 24/24、预审用例 14/14 属于同套件。下一步 node --test tests/pi-rc3-scope.test.cjs 并复验实际宿主。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审三 C2、C5 · 礼貌点名与独立要求

7f8d524 先加礼貌语会投向锁定客户端，“独立的复核、单独交给某人复核”缺少证据要求。只解析寻址前缀，保留承载审核约束的原话。明确复核复用原 independent 检查，不启动额外任务。rc3/named-review-{red,green,suite}.txt 从 0/2 至 2/2 及范围、校验、导出等合计 46/46。下一步 node --test tests/pi-rc3-scope.test.cjs tests/pi-rc3-verification.test.cjs，复测依赖变更。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审三 C8 · 预审脚本不变，实际依赖变更

1f2c427 入口测试 SHA 和口径相同而 runtime.json 不同时仍采纳。重用 Node registerHooks，在已有预审子进程记录测试目录内实际加载源码的相对名和摘要。保留重启与同内容移动，不重复执行测试。rc3/loaded-input-{red,green,both}.txt 从 0/1 至 2/2，rc3/current-verify-suites.txt 为 20/20，rc3/current-lead-natural.txt 为 24 行。未覆盖的外部状态须更新 profile 并重验。下一步 node --test tests/pi-rc3-verification.test.cjs，冻结复验旧案例。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审四 · Y01、Y03、Y15 与跨入口 L9

743da24 对部分停派、临时点名和带范围的禁止重派处理不一致。提取原 wish 指令投影，同一禁止重派判断用于 ask、三个范围入口及 Pi 预留前。定向要求不能回退当前锁，号不明时只提示核对。保留单项和项目的不同暂停。rc3/no-dispatch-red.txt 为 0/2，rc3/intro-red.txt 为 0/1。rc3/intro-green2.txt 合计 34/34。下一步 node --test tests/pi-rc3-scope.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审四 R3 · 父调用金额争议与后代

cdf642d 的关联图排除了所有 pending 调用，导致用量终值冲突时丢掉已确认的父边，同会话证据会带回已纠正父关系。现仅身份和关系约束决定连边，计数争议独立保留。rc3/link-cost-{red,green}.txt 从 0/2 至 56/56。A 已知 42、B 已知 17，总账已知 59，核实 23 后总账 82。下一步 node --test tests/pi-rc3-tree.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审四 D3–D7 与 L1 · 保留审批前置条件、局部许可和简单输出

8a29c7a 在批准以后才实施时提前判作工作，误拦仅限本地的修改，免复核仍要求证明，标题改写加载了长协议。使用已去引语的原话逐分句识别范围、条件和否定词，支持实际讨论阻断暂存。rc3/approval-red.txt 为 0/3，rc3/approval-green.txt 为 37/37。下一步 node --test tests/pi-rc3-scope.test.cjs 并在同版实际 Pi 冷装复测。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审四补测 · 多入口收件范围与停派

b4ec413 的多人入口先分发、后识别正文范围，后置明确停派可能成为新单。复用 wish 的引语处理和单一收件人核对，在并行入口和 Pi 预留前检查。rc3/recipient-red.txt 为 0/2，rc3/recipient-green.txt 全部 Pi 测试 251/251，零跳过。下一步冻结并执行 node --test tests/*.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审五 · 编号操作、原单和改写对象

2db9009 的编号口语、指定收件人和原单限制 W03–06、W17–18、Z14、P0–3 可触发额外派发、误锁项目或让轻任务加载协议。复用既有 job 索引，编号暂停与恢复保持任务边界，继续只打开原单。改写引语与动作分离，歧义及范围命令不改暂停。rc3/indexed-red.txt 0/3，rc3/indexed-green.txt 29/30 修复一处停派范围回归，rc3/indexed-green2.txt 42/42。下一步按同一组原话复跑 Pi RPC。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审五 · 审批的对象、条件分支与自测

8ebf907 的 W08–11、W14、P4、P6、P10–11 把等待实施授权与等待发布许可混为一谈，忽略负分支范围和免复核要求。按原分句区分阶段，显式保留待选方案。窄范围禁改仅在另有肯定交付条款时不取消工作。rc3/permission-scope-red.txt 为 0/3，rc3/permission-scope-green.txt 45/45。下一步 node --test tests/pi-rc3-scope.test.cjs 并复测之前各轮入口。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 自查 · 编号问句、禁投对象、未署名审批与离线安装

32fa399 将“恢复 #1 需要批准吗？”当成命令，还可能把指定不接收的客户端作为默认收件人。只有完整肯定式的编号控制能变更暂停。未知目标或排除对象与当前默认冲突时留在本地。rc3/hold-question-red.txt 为 0/3，rc3/hold-question-green.txt 48/48。独立项目 npm 缓存执行离线安装，冻结四外层草案的 37 步复验通过，不代替下一版核验。下一步重新冻结，运行 tests/*.test.cjs 与独立复审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审六 · 编号回读、暂不交付、指定对象和局部约束

a139733 对带礼貌语、原回执和句中单号的读取仍可能新派，未决目标仍可能暂存。复用原短号索引，将编号与读取动作分别判断，明确暂停和恢复才修改。显式限制收件人不能被原锁覆盖，禁改分页组件仍允许另行修复排序。rc3/focus-role-{red,green}.txt 从 0/3 到 51/51，rc3/control-effects-{red,green}.txt 从 0/1 到 52/52。下一步在真实入口复测拒收、返工和查回。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 反审六 · 分别修改与别修改

e61236b 对“分别修改”的断词错误会让显式 /work 和旧式多人 work 变成讨论。保持命令原文，独立判断否定用法，改写短标题仍直达。rc3/negation-red.txt 0/1，rc3/negation-green.txt 53/53。下一步新冻结整包复验。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第六冻结的实际回归与反审七 · Kimi 拒绝信号和条件交付

1bbce31 主测 305/305、服务端 9/9、两个 17 项、附加 11 项通过，但旧 command-replay 仅完成 3 个命令。RPC 第一次在 pi-smoke:90 超时。Kimi 仍实际拒绝，改写文案后的中点又被 UI 过滤，现沿用纯 ASCII 的 unknown target 前缀。D4 条件句的实施方法插在动作前导致误入原文，虽不能通过正式验收，也应在否定前提时阻止暂存。rc3/gate-routing-red.txt 0/2，green.txt 2/2，suite.txt 55/55 但 RPC 仍超时，rc3/visible-routing-rpc.txt 实际宿主通过。下一步新冻结重跑全部旧命令及 5 次 RPC。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结七回归与受限交付

冻结七 faa1b14 主测 307/307、MCP 9/9、RPC 5/5 和 ConPTY 4/4。独立原题 O2、J03、J10、J21 等发现指定复核人被误当主收件人、假设语句错投保护过宽、局部禁改过度、跨句条件与引号误识别。主控增加同一组件自相矛盾的负对照。原 3 组和后 3 组修前均失败，修后范围套件 49/49。只调整既有 wish 的范围判别，复核不产生派单，冲突禁改保留。证据 rc3/intent-roles-red、overlap-red、quoting-red、intent-final-suite。下一步 node --test tests/pi-rc3-verification.test.cjs，区分接管后的历史验收与当前失效。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · B8-01 · 旧单的历史采纳状态

同项目上让普通和 Lead 两类单均通过 verify，各只采纳一份。接管、释放和重新打开后，验收过的两单曾错误显示未验收。旧版现在保留“曾验收 · 当前失效”，未采纳的仍为“旧版 · 未验收”。共用现有输出函数，不修改接管、准入或账本。rc3/history-red 与 history-green，四份 show/check 和三类拒绝均校验。下一步 node --test tests/pi-rc3-verification.test.cjs tests/pi-rc3-scope.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · G1 · 限定远端的修改边界

从第七轮便携包 N22 追加本地 TSV 与远端文件对照。修前 0/1，修后 1/1，见 rc3/remote-scope-red 和 remote-scope-green。远端禁改仅在有独立明确的工作对象时保留其余交付，同名冲突或未给其他目标仍只讨论。下一步验证签字对象、评估、过去参与者等第八轮新反例，原始文字不变。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第八轮 · 用户答复、比较方案与旧参与者

真实终端确认原 CC02 可错收待批任务。审批对象是实施时保持只读，只针对对外发送的限制保留独立授权的本机交付。仅评估、保留选择不授权实施。过去有完成标记的核对不抢占当前点名。原话不变，不触发额外调用。rc3/approval-boundary-red 修前 0/4，approval-boundary-green 4/4；范围、验收、Lead、离线导入联合 84/84。下一步核对繁忙会话的拒绝原因并重新冻结。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · B8-02 · 占用和权限分开

同一目的地的前台请求看到 outside_scope，原因为控制器先把已占用的会话剔出了许可列表。复用 describe 的已占用检查，统一按现有 sessionKey 对齐状态、预留和发送前检查。有旧记录缺目的地键时仍按原路由 ID。授权范围、不同命名空间与账户隔离继续生效。rc3/occupied-red、occupied-green、occupied-suite 71/71，含同键异名、空闲替补、演示与原任务、释放后恢复。下一步核对第八轮原题后 git archive 发同版独立复审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第九轮 · 否定、外部动作和过去参与者

冻结八 b98a83c 主测 320/320、MCP 9/9、RPC 5/5、终端 4/4、旧两套各 17/17 及追加 11/11。独立 DD12/EE02 确认“不改任何文件”在技术确认后可错收。保留未获实施许可的限制，按同句分句识别外发时机和线上限制，兼顾第一人称的假设或已经发生的核对。rc3/approval-scope-red 与 specific-service-red 先失败，specific-service-green 57/57。下一步复核 RC2 只存父记录的旧验收历史，执行 node --test tests/pi-rc3-verification.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · B9-01 · RC2 的已采纳旧单

旧版把验收只写在父任务，不能从缺少新字段推断从未验收。读取 show、check 和继续原单时核对编号、版本与正文摘要。区分旧口径曾验收、其他回执结单和内容待核。装饰只读结果，不伪造新版证明，不重开旧单。合成 6 种旧记录和 RC2 控制器实际生成的同文双单分别复现失败再通过，见 rc3/legacy-history-red、legacy-history-green、history-migration-red、history-migration-green。定向演练沿用开发目录，正式重装必须在下一冻结使用两次独立安装。下一步按原入口核对限定修改且另保留无关决定的正反例。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · B9-02 和 I4 · 不同对象的决定

复用原范围判断中的分句和部件名。只准修改明确部件，另一部件的保留决定与外发时机不取消当前本机工作。重合对象、泛指选择、审批实施、不得改动仍保持讨论。限定的离线配置不因现有服务保持原状误锁。短文字改写原样直达。先录 decision-facet-red、approval-neighbor-red、standalone-red，后录 approval-neighbor-both、decision-full-suite 91/91、standalone-green。下一步 git archive 生成第九次冻结，离线冷装和独立重审，旧版脚本保留 N20 分歧。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结九复审 · 短文本与独立决定

26f1d0c 通过主测 328、MCP 9、RPC 5、TTY 4、两轮原样重放、计量与离线对照。新 G10 小计公式、GG17 说明测试通过的短标题两组失败，复用范围投影区分另一处配色和当前动作，短标题无协议。对照同处决定要等、附带实际修复走 Work，rc3/short-scope-{red,green}.txt 0→2/2。下一项 node --test tests/pi-rc3-lead.test.cjs 检查方法限制。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · B9-02 缩减复查 · 范围前缀

独立复查 10/11，保留“现在”的原例仍停在讨论。已复用 preface 识别“现在”与“麻烦你”，同一操作的保留权仍有效。rc3/bounded-adverb-{red,green}.txt 0→1/1。下一项 node --test tests/pi-rc3-lead.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · GG14、GG19 · 区分交付与实施方法

冻结九错误放行仅要建议的请求，又误停禁止自研的配置单。复用现有 Lead 范围、回执与验收接口。只给新工具受限单保留一项布尔约束，不保存原文。rc3/method-vs-product-{red,green}.txt 0→2/2。既有测试遗留模拟预约会挡住合跑，结束该预约后 lead-cohort 8→10/10，f10-lead-green 96/96。下一项 node scripts/pi-lead.cjs 核对返工输入。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 2A · 返工证据实传

冻结九普通与斜杠 R3、F1、F2 的第二份输入没有随替身结果改变。改用已有 evidence 传递已核定的上游版本、产品失败或无产物事实，材料路 R3 继续核共享事实。rc3/wire-audit-{red,green}.txt 从六份缺失至九份均核对，同一任务原话和协议逐字不变，3×24，替身响应，零实发。下一项 node --test tests/pi-rc3-verification.test.cjs 查过期确认。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · DD14 · 旧并行入口回归

冻结八允许的 TSV 配置在冻结九因另一项共享库限制误停。rc3/shared-library-{red,green}.txt 0→1，复用现有分项判断，覆盖双人同单、单人、同对象矛盾与单独禁改。下一项 node --test tests/pi-rc3-verification.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 已失效候选 · 先核有效性

存在验收证明的旧单会在拦下前让用户确认。利用 job 读回的失效状态将 stage 和 review 的前检移至确认前，写事务原有复核保持不变。rc3/stale-confirm-{red,green}.txt 红例两次误问→三入口零误问，操作组 5/5。下一项 node --test tests/pi-rc3-lead.test.cjs 检查短号返工。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 短号同单返工 · 更新证据与撤销

既有 revise 与 submit 需要长任务号和手工 JSON。扩展原命令 revise #编号 原话 -- 新证据，重用原票据、材料摘要与预约事务。只在用户确认且原路线可用时预约一次，原话仍不落账。维护成本为现有控制器前检、同一事务复核及四组回归，无新增模块。rc3/short-revision-{red,green}.txt 0→3，short-revision-facts 4/4，f10-combined 106/106，tty-short-r1 有效候选、失败取消返工两条 ConPTY 实跑均通过。下一步从干净提交 git archive 做 freeze10、冷装、回退和独立复核。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · JX2 · 量词对照

冻结十前一轮明细的 II13 “不要开发任何新模块”复核仍误停。在交付配置与明确新开发限制之间处理数量修饰，保留不开发任何功能、不生成任何文件的整项拒绝。rc3/method-quantifier-{red,green}.txt 1→2/2。下一项 node --test tests/pi-rc3-scope.test.cjs，待冻结十复评结束后合并已核回归到下一冻结。本条不改变冻结十。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · JJ08–10、JJ14 · 备选与配置

冻结十主测 337、MCP 9、5×RPC 和 5×ConPTY、两套 17 加 11、升级 8 步通过。新盲测“只要两个备选、选定再动手”可误收候选，“不改代码只改配置”“不动现有库交付用法”反被阻。原范围投影区分备选、待选、明确非代码交付与同对象禁改。rc3/advice-code-{red,green}.txt 0→2/2，quantifier-scope-suite 84/84。下一项 node --test tests/pi-rc3-quota.test.cjs，核对五小时窗口与订阅到期提示。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · B11-01 · 额度与订阅

短窗口为零时，状态正确，普通预约和短号返工却把限额说成订阅到期。移除内部到期占位值，沿用描述函数与已有池规则，真实到期优先。重启、周额度先恢复、五小时再恢复、真实到期正例、原版保留通过。rc3/quota-reason-{red,green,suite}.txt 38/38。下一项 node --test tests/pi-rc3-lead.test.cjs 核对多分隔符。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · B11-02 · 原话和单次证据均含分隔符

不再将最后一个 -- 直接当作唯一分隔。仅在允许的单次证据长度内比对原目标摘要，拒绝改动原话。rc3/delimiter-{red,green}.txt 0→1，两侧均有分隔符的证据逐字核验。下一项 node --test tests/pi-rc3-scope.test.cjs 核对旧式多人交付。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · DD14 跟踪 · 每人一份

多名收件人由用户明示，旧入口“各交一份”和“每人给一份”仍会被共享库限制误伤。产品请求补上逐人数量词，不自行增派。rc3/per-person-{red,green}.txt 双人三对照通过。下一项 node --test tests/pi-rc3-lead.test.cjs，复核禁止从头开发。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 选路限制与短号终端复验

既有 noBuild 仅对明确不得从头开发、自行开发或新增模块等生效，偏好与引述不升级为硬拒绝。rc3/ban-or-preference-{red,green}.txt 0→2/2。与范围、额度、试验和验收联测 pre11-core-suite 124/124。B11-02 另由含 -- 的真实终端重放确认，tty-delimiter-green 两条交付链通过。下一项 git archive 冻结十一，查头、两套独立复核和解压回归。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · JJ12、JJ23 · 交付前提与额外动作

冻结十一后按独立报告复核较低等级差异。‘不要直接修’仍可按直达采纳，‘若要增加开发成本或外发请问我’误将交付本身变为条件工作。rc3/ancillary-red 两组失败，初修漏掉附录正例，ancillary-green2 2/2。保留直接点名原文、阻止讨论结单和针对实施的待批。下一项 node --test tests/pi-rc3-scope.test.cjs，复核工作中的建议和只给配置。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · MM13、MM14 · 建议与独立配置

以 2dcd98c 为起点，真实入口对“只要修改建议”仍给实施票，反而拒绝“给配置但不要改项目文件”。沿用现有意图与领件接口，分别保留建议、独立配置和禁止修改同一对象的边界。rc3/text-only-{red,green2}.txt、no-give-{red,green}.txt 已验。下一项 node --test tests/pi-rc3-scope.test.cjs 检查重启与查回。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · MM21、LL09、OO08/09/13 · 带编号的原回复

换入口并切至不同锁定席后，要求看原回复、不要重发或重复提交仍可能开新单。沿用已有短号查回，统一带编号与当前单的禁止重派处理，未改变席位。rc3/reply-lookup、no-repeat、no-resubmit 各 red→green，pre12-scope-suite 109/109，pre12-final-suite 129/129 无跳过。下一项 node --test tests/pi-rc3-tree.test.cjs，核对父链缺失提示。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · B12-01 · 区分未找到和归属未决

c1899b7 上复现，缺 C、已知 C、冲突 C、更正 C 时孤链数 1、0、1、0。沿用父链里的争议标记计算孤链，正反序均为 1、0、0、0，争议期间独立总账 31、归属待核 26，核准后 A 和 B 分别 2 和 29。rc3/parent-warning-{red,green}.txt、pre12-tree-suite 51/51。下一项 git archive 冻结十二，独立复核与完整回归。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · LX3 · 只给配置并保护代码

第十二轮 NN09 的限制对象是代码，827817d 上仍误拦独立配置。与“保护项目文件”共用已有交付判定。NN09、NN10、“单独交付”、禁止同一对象及同句另含代码的反例联测。rc3/offer-code-{red,green}.txt、pre12-offer-suite 87/87。下一项 git archive 冻结十二，与两路独立复验核对同版。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · PP08～10 · 区分用户自己动手与独立配置

ed112c5 “配置我自己写”仍误入工作流，不改仓库、保护现有目录又可能拦下单独配置。复用已有意图投影，明确区分由谁执行的动词、只问诊断和独立文本。第一次测试错误选用未配置的收件人，改用本机已有替身，rc3/ownership-scope-red2 0/2。初修误挡独立脚本，green2 2/2。下一项 node --test tests/pi-rc3-scope.test.cjs，核对不调用模型与本地查回。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · PP23、QQ06、WW · 不调用模型时本地处理

bc7256f 复现“只在这里看一下第 1 单，不要再调用模型”仍产生投递。沿用入口与 reserve 同一控制投影。带号仅查记录，无号仅提示本单不发，项目不暂停，原锁不变。补正直接点名、双席同时提交、引述翻译和离线软件约束，rc3/ban-call 及 no-extra-call 前后对照，pre13-dispatch-suite 113/113。下一项 node --test tests/pi-rc3-lead.test.cjs，复核另造工具。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · QQ01 · 方法限制与退出成本

56b53f5 仅对“不要另写工具”阻止自研，同义的“不另造工具”可误放行。复用 noBuild 位补充明确禁止重复实现的动作，另起一个模块与启动程序分开处理。rc3/another-build、start-build 各 red→green，pre13-ownership-suite 94/94。下一项 node --test tests/pi-rc3-verification.test.cjs，核实目标、方法和版本属于实际验收口径。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · MX4 · 采纳时核对真实目标、指定方法和版本

预审套件得知目标、方法和来源，通用断言仍不能证明指定版本。98aa881 上既有采纳确认未提示逐项覆盖，rc3/coverage-confirm-red 复现。更新同一条确认，并用同一有效产品分别换目标、方法、上游来源来断言拒收，正例一次确认。coverage-confirm-green、pre13-verification-suite 26/26。下一项 git archive 冻结十三，按同一内包重放矩阵、真实 Pi 导出材料与独立反审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十三 · 三进程重叠与迟到观测

fb2dfcb 首次主测 350/351，合成进程三个区间依次 [1031,2176]、[1904,3623]、[3480,4667] ms，全部返回，缺少三方重叠。保留原断言和失败记录。沿用离线收发器和 pi-process，只有演练标记存在时在发送端等三方进入，确认同一任务 3 在途 0 完成再放行。rc3/observed-overlap-red 出现提前完成 1 次，green 3 在途、释放后两单待查与一单 25，未重派。原版两组 C1 无结果，原题单独重跑均 24/24。下一项 node scripts/pi-process.cjs 复跑，另核对迟到的本地通知。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · RX03、RK 与 TZ · 指定复核是额外证据要求

fb2dfcb 上“必须由 AGY 独立检查后验收”许可了缺独立证据的结单；指定另一人复查及过往提过但本轮免审也会误判。复用收件与原任务 independent 条件，允许首席交付，不自动派第二人。rc3/distinct-checker、checker-pairs 前后对照，pre14-checker-suite 90/90。复核身份与证据真实性由预审测试及操作者核对。下一项 node --test tests/pi-rc3-lead.test.cjs，复核步骤说明和可导入参数。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十三 · 迟到的本机执行者

fb2dfcb 同一 SHA 冷装复跑主测 351/351，MCP 9/9。原始失败两题的合成票据到实际派发分别耗时 42258 与 42480 ms。固定 42500 ms 的单次控制通知在原评测器等 21581 ms 超时；修后 42779 ms 回复且无任何新增请求。仅离线评测按单调钟限时 60 秒，不改产品超时、授权、调用或计费。见 rc3/rpc-wait-{red,green}.txt。下一项 node scripts/pi-lead.cjs --aliases，独立离线逐组重放。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十三 NX1–2 · 点名确认与免审

2bc5867 修正验收前指定检查人及已取消的旧要求。继续用同一个 independent 项和预审测试，在明确指定时附加署名。匿名或其他执行者的证据无法代替指定人，无具名要求时旧格式照常。要求只在任务中保存角色，不保存原话，不发额外请求。人和测试仍负责核实原件、身份和独立性。rc3/reviewer-identity-{red,green}.txt、named-scope-{red,green}.txt、named-and-anonymous-suite.txt 91/91（含双人和重启）。下一步 node --test tests/pi-rc3-lead.test.cjs 与范围回归，复核 NX3–5。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十三 NX3–5 · 留给用户的实施权、可交付参数与收尾

基于 3852129 补三条失败断言。个人实施、只问判断或步骤不能采纳产品。可导入参数单独交付时保留线上禁改原话。结束编号会话留在本机而不改变锁定。原本“到这里就好，暂停派单”须暂停项目，首轮 93/94 发现回退，已恢复原优先级。rc3/nx-delivery-{red,green,suite}.txt、nx-precedence-{green,suite}.txt 4/4 与 94/94。实际加载的 delegate 协议补复用顺序、具名复核与范围，三种复杂请求各比上一冻结多 165 UTF-8 字节，简单直达不加载。沿用原控制与审批，未加核心模块、服务、依赖、调用或固定协作。下一步冻结新内包，两路干净副本独立复核，完整重跑 node --test tests/*.test.cjs、RPC、终端和凭据导入。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十四 LF09–10 与具名归属

冻结十四 65db705 主测 356/356、MCP 9/9、RPC 及终端各 5/5、五组 24 同题、原 17 和追加 11 通过。两名审查者在单个验收人、多人联合或串联复核时分别发现拒发和漏签可采纳。RC3 仍用原角色、independent、复核回执与预审测试，共用同一个角色判断，不增调用。独立语料核对原哈希后作者分类对照 8/18→18/18（rc3/ox-phrases-{red,green}.txt），命令验收失败复现及纠正见 ox-evidence-{red,green}.txt。具名意图不能代替人的身份核实。下一步用同版候选独立重放 18 项与 85/84、名单样品。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十四 YS07–09、14、21

用户等待选择、保留修复和只问结论时不能按产品验收。独立参数文件和线上环境分开，按编号看一眼旧单只读记录。rc3/ox-permission-red.txt、ox-extra-{red,green,suite}.txt 119/119。补充受审场景中交付前进行复核、复核请交给与旧版已审的表述，ox-assigned-{red,green}.txt 复验完成。下一步冻结完整提交，重跑 node --test tests/*.test.cjs、Pi、升级、独立反审和试题导入。仍缺授权范围外的真实决策证据。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十五 PX2 复开、QX1/4 与具名条件

eb16b50 主测 361/361、MCP 9/9、RPC 与终端各 5/5，复核旧 18 句独立实测 567/567。AR09 审核之后才交付仍漏名。新发现中复核人后置、复核人带量词、分句和只有通过才验收同样需要保留。复用原收件人与条件读取，明确区别技术前提和末端采纳条件。证据 rc3/after-review-{red,green}.txt、after-review-evidence-{red,green}.txt、reviewers-{many-red,label-red,evidence-green}.txt，成组反例和误拦对照在 tests/pi-rc3-scope.test.cjs，需用完整身份和产品证据。下一步同一内包在独立命令与终端逐项复验。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十五 QX2/3、限定禁发

只诊断与保留修复权不构成实施授权。复用原产品规则，区分工具能力和用户要求，允许交付不改变输入的排序适配，原地改动冲突仍停。指定 DS 时对另一人的单独禁发句只作用于对应收件人，未点名、同人、旧单或全局停止不放行。rc3/diagnosis-{red,green}.txt、safe-input-red.txt、safe-input-green.txt（首修仍失败）、input-scope-green.txt，narrow-{veto,address}-{red,green}.txt。组合 135/135，期间追加的四种地址写法另行复测，完整版本将从 git archive 重装复核。没有新的核心模块、常驻服务、强制调用或固定团队。下一步 node --test tests/*.test.cjs、冷回滚、真实 Pi 与同版独立复审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十六复核 · 消除 demo 三进程的时序假设

772e114 首跑 365/366。隔离日志 freeze16a-logs/main.txt 与合成 SQLite 回算，Codex [0,957]、Claude [439,1647]、AGY [1381,2326] ms，无三路公共区间，三条都已返回。冻结十三同断言曾有 -1304 ms。仅在 pi-runtime 测试进程给 3 个实际 demo worker 预载夹具，延后释放模拟回复，故意在两条真实派发后等 1050 ms 再提交第三条，确认并发 3、同任务计量 2 后放行。保留原有真实启动、SQLite、用量、回执和重叠断言。无生产改动和新常驻服务。rc3/runtime-demo-gate-1.txt 通过 5/5。下一步 node --test tests/pi-rc3-scope.test.cjs 复现新反审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第十七轮 · 原单查回、讨论范围与不增加协作

冻结十六 772e114 的冷装重验 freeze16c-logs 已过主测 366/366、MCP 9/9、Pi RPC 与 ConPTY 各 5/5。两次演示三路共同区间 −424 和 250 ms。独立反审出现查第 1 单原文并禁止新任务却投递给已锁目标、无需别人检查反被要求补复核、只问原因能进入验收、参数交付与保护输入文件互斥。同目标禁令与其他目标禁令还要区分，含“也”或“不用”的连续限制须按各自对象执行。沿用 wish 入口，在原单、验收范围与预留处复用判断，不增加协议长度、服务、核心模块或模型轮次。rc3/p17expanded-red-official.txt 对原包 1/9。第一次改动影响明确等待加停派，已按原约定恢复暂停优先级。r17extra-green.txt 9/9，p17-phrases-green.txt 47/47，r17plus-suite.txt 范围、Lead、验收与运行时合计 137/137，无跳过。下一步冻结，干净安装后 node --test tests/*.test.cjs 并独立复核。自然语言投影仅覆盖已测指令，开放语义需保留范围和预审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 冻结十七后 · VX4 旧式并行交付与原有资源

4b721a3 已对照 130 件提交字节、主测 374/374、MCP 9/9、RPC 与真实终端各 5/5，旧原单与独立 17 项两套分别通过，额外 11 项通过。三路共同在途 344 ms。真实 L2 已核，23 题仅离线核准指纹。PHASE17 迟到的 FV16 与 RF12 仍复现。rc3/p18protect-red-official.txt 0/2，p18dual-red-official.txt 在实际 verify 被拦。工作副本复用范围判断，将独立返回值与原有资源区分。p18protect-green.txt 2/2，p18protect-suite.txt 139/139。p18dual-green.txt 1/1，两人分别交付的配置均可按编号验证，同任务只采纳一次。相同正文改为讨论后不能暂存。运行时夹具保留第三单后再开控制器的原顺序。下一步先重放新增的 PW07、13、14、16，复核 RXA3，再完整冻结同审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第十八轮 · 解释、实施与复核职责分界

冻结十七 4b721a3 的 PHASE18 已保存。实质偏差为 JX4 复开、VX4 余项、WX1、WX3，VX5 另记保守拦截。旧版实际核验时，操作者确认运行后才生成隔离文件。统一现有 wish 的交付识别和复核指派，拒绝短语导致的匿名替代，区分旧复核、当前豁免及现在明确要求。只解释、全面禁写、审批改动时限讨论，明确交付独立文本并保护原件时允许验证，原件仍不写回。用户明确点名时的核验证据只绑定到相应角色。未增加模型、核心模块、依赖、服务或默认协作者。

rc3/pw18aggregate-red-official.txt 原内包 0/6，工作副本 pw18aggregate-green.txt 6/6。f18write-red-official.txt 真实 verify 原能创建文件，f18write-green.txt 对比五个禁写及一个准许隔离文本的目录与确认，原始动作在禁写时从入口阻止。两路独立审查之外，主控本机 144 表达由 127 到 144 通过。PHASE18 的 79 条选定输入从工作副本 74 到 79 通过，均属已解盲命令检查，不能代替同版反审。release18check-suite.txt 151/151。末轮补正后 p18last-scope-suite.txt 98/98。下一步冻结，干净安装后 node --test tests/*.test.cjs，复跑 Pi、P5、历史重放、升级回滚并组织独立审查。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第十九轮 · Windows 离线进程首测与等待边界

冻结十八 91767c8 主测 390/390、MCP 9/9。freeze18a-logs 首次 process 在第 8 步失败，25 秒窗内三个客户端都未进入，hold 后约 27 秒已释放，44 秒左右才收到事件，不能认作有效的并发证明。原样冷装 freeze18c-logs 分列。工作区合成启动注入中，首次在读管道前延迟阻塞了父进程，按原单核对，无重发。改为收完输入后延迟 28 秒，旧版 process18-pipe-red.txt 仍无到达，60 秒中间方案也超时，约 71 秒才到。仅调整 scripts/pi-process.cjs 测试脚本，从原路由 120 秒有效期中单独保留 25 秒观察其余客户端，仍须 3 个不同客户端同时在途、完成 0、最终共 25 Token、状态和差异各一次。process19-window-green.txt 与 process19-seventy-green.txt 两次不同冷启延迟均通过，时间 28,923/367 ms 与 70,394/304 ms。未改生产超时、重试、路由有效期、夹具 35 秒上限或外部调用。下一条命令 node scripts/pi-process.cjs，必须使用独立本地临时目录。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第十九轮 · 范围、复核名单与本地查回

第十八版未改动的 freeze18c-logs 冷装 14/14，主测 390/390、MCP 9/9、RPC 5/5、TTY 5/5。PHASE19 新变体仍有 JX4 与 VX4 复开，VX5 两个保守拒发，DT24 只提示。另有 J19/D19 同一类 36 个脚本文本与保护原文件的偏差。普通测试可在人工同意后写文件，不能满足先前的禁止要求。只扩展原 wish 的输入投影与范围判断，正文与预审机制保留。区分仅聊天、保护原件、交付前待批和日后应用。审核量词与独立确认保留名单，非独立的改派仍拒绝。单个中文序号只用于明确查回，多单及变更状态仍需明确编号。未增加核心模块、任何默认协作、服务、依赖或强制模型调用。

修前只替换测试，p19first、p19extended、p19script、p19ids、p19confirm 共 4、3、1、1、1 项在冻结十八均失败，修后对应控制组 4/4、3/3、1/1、5/5、6/6。PHASE19 仅提取输入做路由核对 44/52 → 52/52，另 47、79、144 项均通过。r19confirm-suite 162/162，无 skip。审查者在同版独立重做之前不得认定关闭。下一条命令为隔离冷装后 node --test tests/*.test.cjs，再跑主控与独立复核，保留真实决策缺口。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十轮 · 指名更换、原件保护和介质

冻结十九 986e53f 的 14 步全部通过，主套件 399/399，MCP 9/9，RPC 和 TTY 各 5。独立 GR07 旧名字误采纳、GR04 多加历史人，GT12 是否应用单独决定和 GC03 保留原文的函数被拦，GT21 只提示。GT08 经逐字节核对无误。沿用 wish 复核投影，撤销、历史与本次要求分开。单独候选与编辑器应用分开，保留先交、原件不变、禁写介质，不增加参与者、依赖、服务和模型调用。p20roles 0/2 → 2/2，p20scope 0/3 → 3/3，p20medium 0/1 → 5 项正反均通过。p20sign 0/1 → 1/1，以 Intl.Segmenter 真分段配合合成署名，错误、无名和旧身份均被拒。首个排列脚本误改姓名已排除，修正后 p20roles-paired 168/448 → 448/448。r20extended-suite 168/168，另 47、144、79、52 均符合。外部 p20gx-compare 单查名单与路由 1/5 → 5/5。下一条命令为隔离冷装后 node --test tests/*.test.cjs，另由独立审查者同版核对。真实证据仍缺 23 条。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十一轮 · 普通输入和显式范围的成对核对

冻结二十 63e39b0 主流程 14/14，主测试 405/405，MCP 9/9，RPC 与 ConPTY 各 5，原组两路各 17/17，P5 15/15，旧记录 7、升级步骤 8、同矩阵 5 组各 24，真实模型覆盖仍缺 23。独立 M20 指出 P17 中原文件保护对照存在模式差异。冻结二十原样修前 p21nature 0/2，p21modes 普通 21/22、显式 22/22。真实 Pi RPC 重现首例及数字分组参数的误判，p21wire 27/29。只调整原 wish.intent 内已有交付判定与简答提示的优先级。没有新增协议、模块、依赖或调用，明确点名与简答直达。修后同题 2/2，普通与显式各 22/22，RPC 29/29，只有两条受影响的普通工作请求各增加 1861 字节，四条直接请求均无追加，原件未改。r21-full-suite 170/170。下一步在离线冷装的冻结内包中运行 node --test tests/*.test.cjs 和同版独立复审，核对所有原例和例外，禁止复用旧版决策材料。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十二轮 · 技术确认后交付与用户批准

冻结二十一 bb229ae 本机 14 步全部通过，407/407、MCP 9/9，五组各 24，RPC 与 TTY 各 5。审查者在冻结十九终端重现 RN04，十九至二十一均复现技术确认被当成用户批准，旧单不能补证。冻结十八原式显式混合可行。先加正反例，p22technical 初次夹具有一项未配置路线，调整后 p22resume 修前 0/4，修中 3/4。最后一句“先不要做”与仅待批准后外发两项一并修正。p22conditions 原包 0/5 到工作副本 5/5，r22pre-suite 175/175。沿用 wish 的局部范围判断、原有复核和原单修订，不加核心、依赖、服务、固定角色或模型调用。解盲原题 p22plans 修前 253/254、修后 254/254。另做 136×48 ConPTY 原话演练，第一轮错把预审套件放入隔离账本，现有限制拒绝。移到独立测试目录后，原包仍报 original revision unavailable，工作副本停止、取消、同一单补证、旧版失效、新版实跑与采纳均符合，改成等人确认只讨论。所有证据只用合成回执。下一步隔离冷装 node --test tests/*.test.cjs 和同版独立复审，23 项外部实证仍缺，不复用旧试验。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十三轮 · 状态刷新与原单修订

冻结二十二 f599118 本机 14/14、主测 412/412、MCP 9/9。两位旧审查者在 Lead 十九、状态二十一封存后中断，未将其后局部记录算作签验。VV04 终端观察时遇过锁等待。真实 Pi RPC 在另一连接保留写锁时复现，p23status-red 首版夹具自身提交受阻，统一使用生产 5 秒等待后 p23status-control-red 确认旧查询 database is locked，提交后恢复。沿用 store.tx 和原额度合并逻辑，稳定状态同一快照渲染，六次查询写事务 12→0；变更仍落账，预留和实发前继续复核。p23status-current-green 在锁内外均显示原单，只有一份合成请求。原包 p23current-red-official 1/4，修后 4/4。第一次 Pi 扩测 r23all-pi-suite 373/376，单独新例 4/4；将前序共享窗口恢复与新例合跑为 2/5，假时钟回拨被正确拦截。把状态组移到独立测试进程与账本，共用测试夹具，保留全部断言。p23shared-clock-green 5/5，p23quota-suite 23/23，r23fixed-pi-suite 376/376。新增两份文件只在测试中使用，无新增运行模块、依赖、常驻服务或调用。下一步在 git archive 空目录冷装并运行 node --test tests/*.test.cjs，交独立同版复审。等待授权的真实决策仍缺 23 项。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十四轮 · 条件分支和续接原单

冻结二十三 3cb58df，14/14、416/416、MCP 9/9、RPC 5/5、ConPTY 5/5、另 136×48、原题两路各 17/17、11 项交叉、7 旧记录、8 升级、P5 15 和 5×24 组完成。新审查者首轮发现“否则只列替代方案”使成功分支也只能讨论，以及“继续上次的导出”会新派单。p24branch-red-official 2/4，修后 4/4。沿用 wish.intent 已有正负分支，将备用分支局部限制同全局批准和禁止分开，原文不变。dispatchControl 复用编号核查。真实 Pi p24wire-red 两次有效交付被拒，重启续接产生 2 单；p24wire-green 正反 7 项均符合，重启只显示原单，1 单。合成请求数 9→8，外发 0。r24branch-pi-suite 380/380。下一项为同名根与子任务、外部调用限制、简单句和指定方案的反例。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十四轮 · R3 同名独立根

冻结二十三 Rosin 17、Glass 指向 Rosin 29、独立 Glass 53，原先 Glass 多计 29，task 与 overhead 均错误。p24tree-red-official 0/4，复用原 relations 的调用归属，先核实根再匹配名称。子树查询、未决关系、冲突后的更正及独立总账保留。p24tree-green 4/4，r24tree-suite 62/62。复核已审查的盲测脚本，p24owners-red 11/19，p24owners-green 19/19，CLI 和 Pi 读取 Glass 53、Rosin 46、项目 99。无迁移或重记账。下一步 node --test tests/pi-readiness.test.cjs，核实空账本就绪结果与调度一致。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十四轮 · R1 首次启动预检

冻结二十三空账本 doctor 直接 describe 路由，未执行同池合并。合法续期误报 subscription_expired，错误限额误报 eligible。p24doctor-red-official 0/3。使用原 controller.status({readOnly:true}) 与同一快照函数，只有不存在的文件作零记录输入，已存在的不完整文件预检仍拒绝。正反顺序、同刻、旧库及无写入对照 p24doctor-green 3/3，独立输入 p24cold-red 16/18 到 p24cold-green 18/18，r24readiness-suite 78/78。没有创建新接口。下一步校验显式外部调用禁令、已有方案限制和短答直达。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十四轮 · 禁止外部调用

3cb58df 原包 + 四个新增断言全部失败，见 p24scope-red-official.txt。Pi 经预编译离线端 p24edge-red.txt 10/19，原工单「不新增外部模型调用。」发出 30 B；「不要调用外部模型」仍发 1909 B。复用 dispatchControl 的本地判断与 reserve 二次校验，识别调用对象修饰词与增加调用，区分测试或程序的客观需求。p24external-green.txt 独立标题 1/1，含命名及四种模式，0 单不暂停。p24veto-green.txt 的另一项只有文件加载，不计用例。下步 node --test --test-reporter=spec tests/pi-rc3-scope.test.cjs，继续验证准备好的独立交付边界。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十四轮 · 单句祝福直达

p24scope-red-official.txt 的单句祝福误走 Work，p24edge-red.txt 中 27 B 原话被扩为 1888 B。仅放宽已有短文本整句判断，保留显式模式和附带交付。p24direct-green.txt 1/1 六个输入，纯祝福不加协议、第二动作正常保留。下步 node --test --test-name-pattern="approval before applying" tests/pi-rc3-scope.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十四轮 · 分段审批

3cb58df 的 GM09、GM12 由新审查者在历史线索中独立重现。p24scope-red-official.txt 与 p24edge-red.txt 均显示误作讨论。仅分离独立配置交付与后置应用动作，交付本身需批准仍停。p24segment-green.txt 1/1，八组正反各自动与显式，未增加修改原件权限。下步 node --test --test-name-pattern="an exclusive existing" tests/pi-rc3-lead.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十四轮 · 只使用已有能力的强制要求

3cb58df 的 p24scope-red-official.txt 0/4 → p24scope-green.txt 4/4，p24edge-red.txt Pi 10/19 → p24edge-green.txt 19/19。含只许使用已有开关时自研和适配均不能暂存，配置、复用可交付；无外调 0 B、单句祝福原样 27 B，离线端 17 → 15 次，实际模型 0。原有 lead 记录只在需要时增加 existingOnly，复用 noBuild 和回执校验，不回填历史。限制针对声明，实际机制需批准过的功能与依赖核对。r24final-pi-suite.txt 391/391 后追加无标点反例 p24prefix-red-official.txt 与 p24prefix-red.txt 0/1 → p24prefix-green.txt 1/1，r24prefix-pi-suite.txt 392/392，零跳过。无新模块、常驻进程、强制调用或协作。下步在隔离验收目录用 freeze-local.py freeze24，独立重验同版，实际决策证据仍待单独授权。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十五轮 · 发送范围、旧单、原话与本次限定

e806f11 的 PHASE25 盲测 21/27，V01、V03、V04、S04、M01、M04 复开既有五组。p25policy-red-official.txt 0/5，p25grammar-red-official.txt 0/3。区分禁止传递的目的地和后续用途，上一单只查不派，旧版姓名不续任，原有选项按已有机制，字面输出直达。p25policy-check.txt 5/5 后再增三组语法对照，p25policy-intermediate.txt 一条过拦已纠正，p25policy-green.txt 8/8、r25scope-suite.txt 161/161。Pi 经真实云适配器到合成离线 CLI 的 p25destination-red.txt 6/17 → p25destination-green.txt 17/17，17→10 次合成收件。额外条件按既有执行入口局部处理，不推断一般自然语言都被识别。下步 node --test tests/pi-rc3-tree.test.cjs，处理 S25-01 聚合明细归属。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十五轮 · S25-01 按原树核验汇总

e806f11 原包新增 p25aggregate-red-official.txt 0/3 → p25aggregate-check.txt 3/3。原先按摘要短名称在过滤后重建图，会在项目汇总借用同名根，或在时段切断父链。现复用既有全项目归属，摘要不参与建边，按原根、父级和子树限定，只有视图内的独立可核金额可以补齐。无持久字段或新服务。独立原脚本 p25roll-red.txt 39/48 → p25roll-green.txt 48/48，p25window-red.txt 80/84 → p25window-green.txt 84/84。r25tree-suite.txt 仅树与 usage 49/49（该次多写一个不存在的文件名，未计入回执），r25final-pi-suite.txt 实际全 Pi 403/403，零跳过。第 24 版外包解压演练 56 步通过，仅试装，不作本次验收。下一条命令 freeze-local.py freeze25；重验所有组并等待两名审查者仅对相同版本独立复核。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十六轮 · 句中停派、收件人禁令和未满足时的限制

e7b7113 原包 14 步、主测 443/443、MCP 9/9。P02、P03、P07、P09 与 H01 由新审查者实跑发现，另见 CP5 同目标禁发、D01/02 DS 交叉、AP7/8 保护原件。p26clause-red-official.txt 0/5 → p26clause-check.txt 5/5，p26barrier-red.txt 真 Pi 及模拟云端 5/13 → p26barrier-green.txt 13/13。先禁止句中派单，按本次收件人区分否定对象，主体单号问句走原只读查询。独立的应用决定只影响紧邻动作，不越过交付许可。声明 build 已主张存在缺口，此时同样执行用户对该缺口的禁建要求。r26pre-pi-suite.txt 408/408。下一步核对底层 submit 正文重复带收件人时的禁发和查询，继续测试授权边界。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十六轮 · 原始提交的重复点名

自审发现底层 submit 和旧 work 正文带显式收件人时，本应本地处理的禁发或查单能越过前缀。e7b7113 原包 p26prefix-red-official.txt 0/2。保留命令层解析，复用 reserve 的终检，限定投递时检查去掉收件人后的控制语句，原文和原始点名不改。p26prefix-check.txt 2/2，r26final-pi-suite.txt 410/410，零跳过。另在用量文档明确分支摘要须能证明所属根或父关系。下一条命令 freeze-local.py freeze26。同包独立复验，缺乏真实决策证据维持 BLOCKED。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十七轮 · 限定材料和产品运行条件

824a56d 同包 14 步、主测 450/450、MCP 9/9。独立 Q11 原句的主宾调换误拦产品要求。自审另发现只强调本机处理的材料仍可发单。p27runtimeScope-red-official.txt 0/3 → p27runtimeScope-green.txt 3/3，p27runtime-red.txt 真 Pi 及模拟云端 8/14 → p27runtime-final.txt 14/14（只发 6 条合法任务）。初稿 p27scope 用例把带策略的整封消息与原话等同，已按保留原文后缀重测。p27materials-red-official.txt 0/1 → p27materials-green.txt 1/1，确认同范围材料的前置、后置和离开本机限制。沿用 dispatchControl 和原子预留入口，未新增服务或调用。下一步复测反审指出的 BB04 旧单近况和问消息的双向差异。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十七轮 · 旧单背景与口语查回

反审 BB04 的“还在等我决定”及结果待确认是独立讨论的背景。另一审查者在实际 Pi 复现“有新消息、办完、还没好”三个问题反而开新单。824a56d 原包 p27lookup-red-official.txt 0/3 → p27lookup-green.txt 3/3。编号和相对引用共用状态谓语，背景仅在另有明确任务时不触发查单。已有暂停不解除，变更和多单仍要求唯一编号。下一步恢复 GR07 撤销旧复核人的自然入口，连同当前问题做同组真 Pi 验证。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十七轮 · 自然输入撤销旧复核人

F26 GR07 经实装 Pi 复现。单独撤销邀请复核和禁止派给某人是两件事。复用 assignedChecks 的边界，在仅撤销审查时保留现有主执行者和新指定的复核人。复核并交付和收件人禁令仍校验。p27waiver-red-official.txt 0/1 → p27waiver-green.txt 1/1。含暂停旧单、查单和换人的真 Pi 及模拟云端 p27lookup-red.txt 8/16 → p27lookup-green-wire.txt 16/16，7 次合成请求，原暂停不变。p27runtime-rc.txt 14/14，r27final-pi-suite.txt 418/418，零跳过。下一条命令 freeze-local.py freeze27。需复跑双方历史并核实 23 条真实证据缺口。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十八轮 · 取得许可与检查权限

affa747 同包 14 步、主测 458/458、MCP 9/9，历史查单和换人分别恢复。反审 A02/A03 在审批前丢失授权约束，分流执行且已展示候选。拒绝写入后没有文件与采纳。p28authority-red-official.txt 1/2 → p28authority-check.txt 2/2，p28grant-red-official.txt 0/1 → p28grant-check.txt 1/1。初稿 p28consent 的正例误读已收回任务的 prompt，改用原话摘要。p28grant-green 曾误挡不需要取得授权，已校正。只在判读副本归一化，本机许可、交付与后续发版沿用原条件，未改策略报文。下一步复测 U01、U06、L03，并保留无主语离线要求的授权分歧。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十八轮 · 成品限制、离线要求与独立讨论

U01、U06 与 L03 同版重现。保持授权分发的成品保护与程序能力讨论，将“稍后再看”从另有明确请求的查单中分开。p28scope-red-official.txt 0/2 → p28scope-green.txt 2/2。P28 真 Pi 接隔离端 p28consent-red.txt 10/18 → p28consent-green.txt 18/18，7 次交付、8 次讨论、3 次留在本地。明确整个回合离线与“脚本必须离线”分开，p28offline-red-official.txt 0/1 → p28offline-green.txt 1/1。旧 M1/M2 无主语“必须离线”保守不发，独立原判据和实跑补充须分开记录。r28final-pi-suite.txt 424/424，零跳过。下一条命令 freeze-local.py freeze28。未获真实派发授权，23 项决策仍缺。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十九轮 · 口语询问的对象与前单背景

1521e8a 同包 14 步、主测 464/464、MCP 9/9。状态审查发现“请问第 2 张单有无反馈”会误发给当前锁定者，Lead 的 J03 则把前单已完结误读为查单。p29status-red-official.txt 0/2 → p29status-green.txt 2/2。以反馈等询问对象和状态谓语共用判读，43 个尾句 × 5 个编号前缀，并在重开会话后保留旧单暂停。明确提问原单与另有独立请求的背景分开。下一步验证同意评估、交付仍待审批与生成前先问。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十九轮 · 交付授权与产品规则问句

D02 与 D04 在生成之前询问、先批评估但未批交付时仍能提前看到候选。B01 评价一条产品规则却被禁发。p29pending-red-official.txt 1/2 → p29pending-green.txt 2/2，p29more-red-official.txt 0/2 → p29more-green.txt 2/2。将审批绑定到明确动作，复用既有交付、应用和发布的区别。p29approval-red.txt 9/18 → p29approval-green.txt 18/18，7 次本地、6 次讨论、5 次交付。r29final-pi-suite.txt 430/430。下一步扩展明示的未获批、待授权与已授权对照，不以固定短语代替授权范围。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第二十九轮 · 待批、已批与免批

扩展 34 种待批表达×2 种动作×3 个入口，同时对照已获批、免批、技术确认和独立应用。p29decisions-red-official.txt 0/2 → p29decisions-green.txt 2/2。r29decision-pi-suite.txt 431/432 检出已知应用前批准误拦，收窄重复判读，p29gate-green.txt 10/10，r29corrected-pi-suite.txt 432/432，零跳过。前后两次 18 条授权收发结果一致。下一条命令 freeze-local.py freeze29，完整冷装重放与独立同版复审。外部真实决策仍缺 23 项。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十轮 · 编号在前的问句

f28574a 同包 14 步、主测 472/472、MCP 9/9。C6 再现二号工单、办得怎样和回单三个未覆盖说法。改为明确以工单为主语的问句默认只读，在判读副本中统一中文序号和号数，沿用多单限制。p30ticket-red-official.txt 0/1 → p30ticket-green.txt 1/1，6 种编号 × 8 个问句，原暂停不变。p30ticket-suite.txt 154/154，另自审补测 p30analysis-red.txt 0/1 → p30analysis-green.txt 1/1，优化与选型问题保留独立分析。下一步复核是否生成的决定、已授权的文本交付、内置限制与产品运行条件。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十轮 · 生成决定和后续应用分开

P02 的生成决定权在显式 Work 和结构化入口漏拦，K11 则因应用日期配置与候选同名而过拦。p30decision-red-official.txt 0/2 → p30decision-green.txt 2/2。沿用 pending 的交付检查区分生成和发布，应用同名配置须有另一条明确的文本交付授权。下一步核对只有具体目标和现成机制限制的显式任务，以及具名组件的运行约束。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十轮 · 明确结果、限定手段和组件运行条件

G01–03、G08 共用的分页结果在显式 Work 下有独立目标，限定手段不取消任务。已有选项限制继续只接受复用和配置。R01 具名组件的运行约束不限制提交本身，当前输入的外发限制仍优先。p30goal-red-official.txt 0/2 → p30goal-green.txt 2/2。隔离 Pi 的 p30goal-red.txt 7/16 → p30goal-green-wire.txt 16/16，交付分支 5、讨论 6、本机关停或只查 5，模拟提交 11、外部调用 0。r30final-pi-suite.txt 438/438。下一步由 freeze-local.py freeze30 固定同一来源的两份冷装副本和独立反审对象，重新执行本机全套及交付检查。23 项真实判断仍缺证。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十一轮 · 完整问句和间接查回

冻结 f252f3e 在隔离 14 步、主测 478/478、MCP 9/9 内均通过。状态审查中并列问句或含告知、想知道的查回仍可能误派。p31ticket-red-official.txt 0/2 → p31ticket-green.txt 2/2，覆盖 6 种编号各 9 句、跨项目状态隔离以原体系为准。查询按完整问句判读，暂停和恢复继续只认明确指令。p31scope-suite.txt 157/157。下一步复核 S09 保留是否应用并明确交付，分别对照前置时间词和生成权。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十一轮 · 保留的决定只作用于对应动作

冻结 30 的 S09 明确授权交付但保留应用权。复用原有应用范围判定，先剥离交付前的时间和礼貌语，原文不变。p31apply-red-official.txt 0/2 → p31direct-red.txt 1/2 → p31apply-green.txt 2/2。修正句首‘是否应用由我决定’被当成疑问。r31first-pi-suite.txt 442/442。离线 Pi 20 条原始帧中直达三条的阶段期望漏写 execute，保留 p31frame-{red,green}.txt，修正判据后 p31framed-red.txt 7/20 → p31framed-green.txt 20/20。下一步处理主动抽查发现的看下、间接查阅和无问号的等多久等查回。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十一轮 · 统一编号与相对查回

主动自审确认“帮忙看看”“想了解”和无问号状态疑问仍会新建单。按前导请求、引用和谓语共用同一个读取入口。p31lookup-red-official.txt 0/2 与中间版 p31lookup-red.txt 0/2 → p31lookup-green.txt 2/2。30 种问法 × 5 种指代 × 2 个入口，另保留独立创作、翻译、暂停和多编号反例。r31lookup-pi-suite.txt 444/444。下步核验‘这个任务到什么进度了’和省略编号的简短询问。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十一轮 · 未指定编号的进度查询

“这个任务到什么进度了”和百分比追问此前可能派到锁定对象。只按整句识别查回，复用现有单号消歧，进度条、百分比计算与改写等任务照常。p31progress-red-official.txt 1/2 → p31progress-green.txt 2/2。p31inquiry-green.txt 在 Pi 重启前后检查 11 次，查询所致发送增量 0，仅初始化两张合成单。r31final-pi-suite.txt 446/446。下一步 freeze-local.py freeze31，重跑冷装、并发、回退、验收和两份独立反审。实机决策未获新授权，仍缺 23 项。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十二轮 · 禁发对象与目的地的前后顺序

冻结 559a603 主测 486/486、MCP 9/9，独立 T02 仍可将‘禁止向外部发送本次请求’发往模拟端。p32veto-red-official.txt 0/2。复用派单前检查，先识别目的地再判断发送对象，成品、当前输入、引用和组件运行要求分别验证。p32collateral-red.txt、p32objects-red.txt 两个中间反例已保留，p32objects-green.txt 4/4，含 400 种组合。p32veto-suite.txt 59/60 的‘交给云端处理’修正后 p32destination-suite.txt 60/60。下一步复测保留启用和应用决定、间接问句以及已结束工单后的独立任务。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十二轮 · 另起任务和查回的分界

冻结 31 的状态审查，补充 20 条中‘想打听’等三句误派，一句独立祝福被吞；另 12 条新任务 7 条被拦，冻结 30 同样可复现。新增 p32read-red-official.txt 0/2、p32background-red.txt 2/3，p32read-green.txt 3/3，p32read-suite.txt 76/76。已结束、稍后查阅、等待本人决定等陈述仅作背景时，按独立正文处理；旧单问题、查回与控制保留。下一步核验启用、应用和生成的决定作用域。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十二轮 · 后续启用与当前生成的独立权限

冻结 31 的 U01、U03、U05 及后续对照过拦。复用现有文本交付和待批动作检查，允许明确要求生成后交给本人，分开判断启用、应用和生成。p32apply-red-official.txt 0/2、p32rights-red.txt 2/4 → p32apply-green.txt 4/4。替换动词、顺序和授权主体的对照保留。离线 Pi p32direction-red.txt 8/24 → p32direction-green.txt 24/24，两端模拟收件均 18 次，但实际工作、讨论、直达与查回逐一核对。r32first-pi-suite.txt 457/457。下一步 freeze-local.py freeze32，再核双份安装、全套和独立反审；23 条真实决策缺证，不可自动实发。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十三轮 · 现有选项调整也受强制手段限制

冻结 ffb85a3 主测 497/497，MCP 9/9，14 步完成。H08 仅把‘使用’换成‘调整’就可让声明自研的回稿进暂存。复用原有 existingOnly 和 noBuild 两个限制，调整配置项与调整接口实现分开。p33method-red-official.txt 0/2 → p33method-green.txt 2/2，包括 60 种手段及偏好对照，声明 adapt 和 build 均在暂存前检查。p33method-suite.txt 51/51。下一步核验短文字直达、持有导入批准、运行限制与旧单查回。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十三轮 · 日常写作和算术直达

冻结 32 ffb85a3 上的 p33plain-red-official.txt 为 0/2。按完整输出名与限定要求识别短文本，过滤独立的既往单背景，保留原文、显式模式和第二项执行动作。p33plain-green.txt 为 2/2，22 条输入逐条测锁定与点名后原文字节及可见回复，另查 10 种工程动作。p33plain-suite.txt 为 170/170。下一步用 node --test tests/pi-rc3-scope.test.cjs 验证收件人与运行范围。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十三轮 · 相对收件人、绝对禁发及成品运行边界

冻结 32 ffb85a3 在 p33boundary-red-official.txt 为 0/2，p33boundary-green.txt 为 2/2，p33boundary-suite.txt 为 36/36。早期 p33single-red-official.txt 同样失败，修正 Work 预期为协议加原话后已对旧版重跑。只在点名且另有正向请求时允许“其他人”的相对限制，多人入口在拆分前先拦。成品须明确运行期，涉及本次请求、执行者或绝对禁发继续拦截。下一步 node --test tests/pi-rc3-scope.test.cjs 核对交付与启用分权。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十三轮 · 先交独立文本，应用决定仍归用户

冻结 32 ffb85a3 在 p33permission-red-official.txt 为 1/2，p33permission-green.txt 为 2/2，p33permission-suite.txt 为 47/47。将交到用户手中的独立配置归一到原有文本授权判定，只在范围投影使用，原话、生成动作上的审批、提交一致性检查均保留。32 组文本交接与后续动作组合，8 项等待或未授权控制，不执行任何真实导入。下一步 node --test tests/pi-rc3-scope.test.cjs 验证工单问询与独立新任务。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十三轮 · 从工单谓语判断回查或新任务

冻结 32 ffb85a3 在 p33ticket-red-official.txt 为 1/3，p33ticket-green.txt 为 3/3，p33ticket-suite.txt 为 53/53。同一原单在不同称呼和问法下读回不重派，汇报总进度遇多单只核编号，不推断百分比。对已办完的旧单与本次独立请求分开判断，仍保留禁发、原回复查询及暂停。下一步 node --test --test-concurrency=3 tests/pi*.test.cjs，并核验相同请求的实际 Pi 收件。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十三轮 · 入口对照、常规写作及明确工程产物

冻结 32 ffb85a3 的 p33compose-red-official.txt 为 0/2，p33compose-green.txt 为 2/2。7 种开头交叉 14 项内容，显式范围及审批仍优先。独立复审 PHASE33 的 Lead 82/86、状态 33/35，C6、C7、WX3 跨线去重，合计 112/118。版本 32 的 6 组实质缺口已提交修复，尚需同版独立反审。p33reach-red.txt 与 p33reach-green.txt 为实际 Pi 加隔离收发端，10/28 至 28/28，前者模拟接收 19 次，后者 20 次，未自动采纳。r33final-pi-suite.txt 为 470/470，跳过 0。新增表达仍复用范围判定、现有票据及逐单校验，未增加依赖或模型调用。下一步 python -I -X utf8 rc3/freeze-local.py freeze33，复测完整封存包和撤回链。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十四轮 · 输出类型、修饰分句与原样短答

冻结 33 943f416 主测 510/510，MCP 9/9，RPC、终端各 5/5，P5 15/15，升级回滚 8/8。PHASE34 首轮报告长度、文体和已经完成的背景影响直答。p34prose-red-official.txt 为 0/2，p34prose-green.txt 为 2/2。16×14 个轻量组合、原样输出以及交付控制。识别独立内容及格式，不吞掉明确的执行和交付。r34first-pi-suite.txt 为 472/472。下一步 node --test tests/pi-rc3-scope.test.cjs 反查指定简短答复同时另有工程动作；真实入口验收只看模拟收件与暂存，不自动采纳。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十四轮 · 原话改字与额外交付必须分别检查

冻结 33 的 p34short-red-official.txt 为 0/2，p34short-green.txt 为 2/2。p34word-suite.txt 63/64 发现“改好的原文”被当工程编辑，当句限定修正后 p34writing-suite.txt 为 64/64，r34second-pi-suite.txt 为 474/474。p34prosewire-red.txt 遇旧版直接暂存整段回复即停。改为逐条比较内容和分流后，p34format-red.txt 为 10/26（3 条暂存了整段回执），p34format-green.txt 为 26/26。仅用于验证范围及提取的受控 JSON，不证明产物满足每条真实任务。下一步核查句首的限制与独立配置交付，再完整封存复跑。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十四轮 · 交付要求与格式约束的顺序变化

冻结 33 943f416 上的 p34front-red-official.txt 为 0/2，p34front-green.txt 为 2/2。将写作时文体、长度或受众前移不改变简答，也保持 30 项代码与配置请求的交付范围。按原有文本交付机制核对 36 项独立配置与保留原表的不同表达。r34final-pi-suite.txt 476/476，跳过 0。下一步 python -I -X utf8 rc3/freeze-local.py freeze34，然后两条反审线复核新版本，核对终端实际输入与收件。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十五轮 · 本次请求不得离开本机

冻结 34 d29e395 复现“本次请求不得发出本机”却进入模拟收件端。p35exit-red-official.txt 为 0/2，p35exit-green.txt 为 2/2，覆盖 21 种禁发、单收件人、并行、结构化及预留下界，另列产品运行和引文。p35exit-suite.txt 为 52/53，其中仅限制成品外传时误挡独立配置。共享成品判断后 p35device-suite.txt 为 53/53。初次冻结终端检查第 3 项缺待阅，保留初测并从同一压缩包另行冷装，进一步检查终端输入。下一步核验待批准的导入动作、暂存边界和调取旧单。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十五轮 · 确认前只准备独立值，不执行导入

冻结 34 的 p35transfer-red-official.txt 为 1/2，p35transfer-green.txt 为 2/2，p35transfer-suite.txt 为 57/57。七种既有目标、八种操作和前后顺序对调，显式 Work、普通提交与结构化请求均核原话。没有独立交付请求、等待的是生成或交付，或另一个配置时不放宽范围。第 34 版同包另行冷装 14 项已通过，保留首次终端中断及后续输出。下一步检查取回原文与口头回复的写入边界。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十五轮 · 把单号放在调取动作之前

冻结 34 的 p35pull-red-official.txt 为 0/2，p35pull-green.txt 为 2/2，p35pull-suite.txt 为 38/38。重开账本后四种引用与十五种表述交叉，检查原编号、原暂停、无新单、下层预留被拒。对多个编号或询问暂停不改变状态。仅翻译或改写语句仍可直接处理。下一步核验仅口头回复、明确文件交付及禁止写入时的暂存。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十五轮 · 只回文字的禁写要求在验证前生效

冻结 34 的 p35save-red-official.txt 为 0/2。p35save-green.txt 为 2/2，p35save-suite.txt 为 112/112。用现有入口选择是否附加协议，未经显式授权的纯文案即使注明禁写也不增加结构化要求。账本独立按只读范围核验，禁止通过显式 lead 的矛盾声明、重开或暂存绕开禁写。一组 22 种限制在锁定、点名与 Work 下均未写文件。另一组 7 种明确交付通过三入口生成隔离件，不接触原模板。下一步对照输入合并时的终端时序、实际 Pi 消息和批量回归。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十五轮 · 终端脚本等待首单编号

冻结 34 初装在 110 列读不到待阅 2，同包冷装与独立端未复现。预加载诊断会干扰 ConPTY 辅助进程，已改用只包裹主脚本的隔离驱动。p35ttygroup-red.txt 的旧版五段原断言通过，额外断言失败。首个回车延迟 1.8 秒，第二条命令已被写入同一批，3 次写入、2 次回车。改用屏幕上的首单编号作为第二次输入的前提，p35ttygroup-green.txt 同一延迟下 1 次写入、1 次回车，五段通过。保留原等待上限、并行断言，未重发。仅消除一种脚本时序风险，未证明初测根因。下一步覆盖省略文件名的禁写请求和真实 Pi 消息。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十五轮 · 从文件名回到保存动作

冻结 34 的 p35formats-red-official.txt 及当前修正前的 p35formats-red.txt 均 0/2。扩展既有文本投影，含省略文件名、文档、扩展名和格式限定。单独禁止保存回复与禁止成品记录用户数据分开处理。p35formats-green.txt 的 20 种禁写、8 种副本和 9 种对照通过，两次 Pi 为 484/484、486/486。p35boundary-red.txt 与 p35boundary-green.txt 初测 9/31 到 30/31，剩余一项把已点名对象误计为“别人”。按文档加自动、多人、明确点名与任何人的分组反证，保留原日志。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十五轮 · 单一指定收件人与禁止投递

冻结 34 的 p35others-red-official.txt 0/2，修正后 p35others-green.txt 2/2。明确单一对象时“别人”不包括该收件人。未指定、自动选择与同时多投仍禁止；“任何人”包含点名对象。真实 Pi、离线模拟收件的 p35recipient-red.txt 13/37 → p35recipient-green.txt 37/37。8 次查回均读对原单，无重派，禁止写入的隔离件从 6 降至 0，保留 8 份获准暂存。冲突提示中途退化导致 r35final-pi-suite.txt 487/488。修复后 p35conflict-green.txt 9/9、r35fixed-pi-suite.txt 488/488，均无跳过。下一步 python -I -X utf8 freeze-local.py freeze35，按候选哈希冷装并做同版独立验收。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十六轮 · 记录先行的查回语序

冻结 35（5c27817e）冷装主测 528/528，MCP 9/9，Pi RPC 和 ConPTY 各 5/5。新反例 p36topic-red-official.txt 0/2，先写工单原文再说“麻烦调出来”会新建，涉及多个单号也没要求澄清。复用前置查阅动词，原文在前时限定记录名和读取动作。p36topic-green.txt 2/2，76 组原单定位含暂停和禁派，以及 13 组歧义与改写对照。p36topic-suite.txt 199/199。下一步对照技术名词是写作主题还是交付物，再复核产品运行时与本次禁写的作用范围。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十六轮 · 技术主题的短文直达

冻结 35 的 p36prose-red-official.txt 1/2，标题、通知或口号中提到测试会强制 Work。沿用写作分支辨认用户要收到的文字，另有工程操作仍需验证。p36prose-green.txt 2/2，10 个主题 × 6 种文体 × 6 种前缀，另验 9 个直接收件对子、12 个工程对照。p36copy-suite.txt 47/47。下一步复现“登记程序运行时不得保存文件”与本次交付禁存的正反例。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十六轮 · 独立产品的运行时约束

冻结 35 的 p36runtime-red-official.txt 0/2。明确具名的成品在运行期间禁止保存，不否决单独授权的配置交付。复用传输限制对运行主体的判断，本次禁止落盘仍生效。p36runtime-green.txt 2/2。重启 Pi 后同组 39 条从 p36reopen-red.txt 的 17/39 到 p36reopen-green.txt 的 39/39，误写 1 降至 0。r36first-pi-suite.txt 494/494，0 跳过。另发现禁写以“且本次也不得创建文件”连写或指定配置文件时仍可能失效，继续加对照后修复，不以本次通过代替放行。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十六轮 · 不同主语的禁写和文件类型

冻结 35 的 p36compound-red-official.txt 0/2。本轮最初将两项同一主体的运行时限制误作本次指令，保留 p36compound-red.txt，另按明确更换主体重测 p36separate-red.txt 0/2。p36compound-green.txt 2/2，p36plainveto-red.txt 0/1 到 p36plainveto-green.txt 1/1。合成收件下重启 Pi，p36full-red.txt 18/47 到 p36full-green.txt 47/47。旧版 6 份禁止的文件被暂存，修后 0，获准暂存 13 份。全套中途 r36final-pi-suite.txt 496/497，配置交付附“不生成脚本文件”被误挡，p36family-red.txt 5/7。区分要求交付的种类后 p36family-green.txt 7/7、r36fixed-pi-suite.txt 498/498 无跳过。下一步 python -I -X utf8 freeze-local.py freeze36，由同版冷装复测和两线独立反审，不推定真机可用。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十七轮 · 依据工单和记录对象查回内容

从第 36 版 9c29ac3 的归档冷复现。“请贴出第一单的原文”提交新单，翻译已有答复又被当作查询。p37lookup-red-official 0/2 → p37lookup-green 2/2。查询只读，按工单与既有记录判别，区分正文转换，两号与状态变更需澄清。Pi 测例在锁定、暂停后重建，24 句 × 4 种单号，逐句核对目标和预留拦截。p37lookup-suite 207/209 暴露问句边界和解释措辞两处过拦，p37recordfix-green 4/4，p37recordfix-suite 209/209。第 36 版隔离进程基线 p37shape-red 25/56，旧单 9 次误派另有一次没有显示原文。下一步 node --test tests/pi-rc3-scope.test.cjs 复核简短请求和运行权限。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十七轮 · 区分写作对象、算式与产出文字的工具

F36 9c29ac3 的 p37simple-red-official 1/3，p37simple-green 3/3。用所求文本、工具与写作主题的位置分流，完整算式直达，不执行本机求值。480 种短文、85 种算式同时核对强制 Work，另检验 13 种产品。反查生成文字的工具，p37producer-red-official 0/1（十题原版漏两题），中间版 p37producer-red 漏八题，校正后 p37producer-green 6/6。p37producer-suite 212/213 揭示单独说明配置已生成被误拦。修正后 p37copyfix-green 7/7，p37copyfix-suite 213/213。下一步 node --test tests/pi-rc3-scope.test.cjs 核验运行期只读和本次只读。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十七轮 · 将运行期只读与本次交付只读分开判定

冻结 36 9c29ac3 实测误挡明确要求的配置交付，也漏拦本次只读模式。沿用原有文件权限和主体判定，普通输入、显式 Work 与正式提交共用，原话不变。p37mode-red-official 0/2 → p37mode-green 2/2。程序只读 480 组顺序和写法，三入口 × 三位置重建回读未采纳文件。本次禁止落盘与只读时 p37subject-red-official 漏 13 条 → p37subject-green 1/1，39 条按位置检查，另 6 条正向。重启后实测 p37shape-red 25/56 → p37shape-green 56/56，模拟提交 53 → 44，12 条本地正确查回。p37modewire-red 20/48 → p37modewire-green 48/48，26 次禁止暂存的文件写入降为 0。r37first-pi-suite 507/507。下一步独立归档冷装 node --test tests/*.test.cjs 与同版复审。真实决策仍缺 23 项，阻止上线。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十八轮 · 明确禁止传到本机外时留在本机

第 37 版 0ac8262 上 p38device-red-official 0/2，p38device-green 2/2，p38device-suite 39/39。覆盖 200 条设备边界及多入口，保留成品约束。Pi 冷重启 32 条，对照 p38outward-red 11/32，禁派提交 20 次。p38outward-green 31/32，禁派提交归零，但禁止修改外设误挡独立配置文本。p38hardware-red-official 0/1 → p38hardware-green 1/1 限定文本与不同硬件对象，p38devicewire-green 32/32，24 次只留本机，2 次直达，6 条生成对应隔离文本，未验证实际产品行为。下一步 node --test tests/pi-rc3-scope.test.cjs 核验已结束工单后的新算式与文案。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十八轮 · 分开已结束工单与后续新对象

F37 0ac8262 将“第一单已办结。求 22 减去 9 的结果。”当作查看工单。p38context-red-official 同时要求两次写出相同编号也直接显示，实际为安全澄清，明确保留该保守处理。p38fresh-red-official 0/2 → p38fresh-green 2/2。独立算式、文案题材与明确新材料 13 × 5，已结束工单的本地查询 12 × 3。旧编号不用于新对象，暂停与否定仍核对全句。p38fresh-suite 50/50。下一步 node --test tests/pi-rc3-scope.test.cjs 复核正文里的运行约束、简答与落盘。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十八轮 · 区分简答与简短的决策请求

F37 0ac8262 的 p38answer-red-official 0/2 → p38answer-green 2/2，96 个数值表达和 216 个主题文本组合。p38judgement-red-official 0/1，10 个判断原句有 9 条未保持讨论，p38judgement-green 1/1。p38answer-suite 223/224 暴露“核实日期库是否支持周一开头，确认后再给出参数”被误挡，技术能力确认后有明确交付要求时仍走混合任务。p38assess-green 21/21，p38assess-suite 224/224。另核对通过共享事实的模拟收件端，p38fence-red 20 次禁止提交共 45,619 字节，含共享事实 9,120 字节。p38fence-green 禁止发送为零，所有 6 次合法提交保留获准事实，未共享的合成标记均无出现。下一步 node --test tests/pi-rc3-scope.test.cjs 核对通知正文与当前权限。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十八轮 · 写作正文里的程序属性不改变本次权限

F37 p38notice-red-official 1/2 → p38notice-green 2/2。保护程序运行期与本次操作的边界，通知内容和普通回复不附加协议。要求另存文本时，即使要保留原项目也可验证独立文本。补充存盘禁令。p38outcome-red 20/60，禁令下违规文件 13，p38outcome-green 60/60，违规文件 0，获准 10。本机完整 Pi r38first-pi-suite 517/517。继续用对照检查省略通知引导词和并列禁写。下一条命令 node --test tests/pi-rc3-scope.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十八轮 · 并列禁写与明确的运行期属性

第 37 版 0ac8262，p38joint-red-official 0/2，省略引导词的运行期属性与 11 种禁令中 8 条未正确处理。p38joint-green 2/2，30 个通知组合、18 个运行期正向组合以及当前禁写和权限对照。p38jointwire-red 14/52 → p38jointwire-green 52/52。前后均写 16 份隔离文件，前者 16 份全部违反禁止写入判据，后者均为明确交付内容，未授权写入为 0。r38joint-pi-suite 519/519。按现有协议、文件检查和操作主体边界修复，未改调用或增加核心模块。下一步从新冻结件运行 node --test tests/*.test.cjs 并独立同版复审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十九轮 · 识别既有记录的修饰语

F38 7b226ed 上“请在这里贴一下第一单的那段原文”与“麻烦把第一单给出的答复原封不动地贴到这里”新增提交。p39modifier-red-official 0/2 → p39modifier-green 2/2。用同一分句的记录对象识别查阅，转换、比较、介绍和界面要求仍按新工作处理。4 种编号 × 15 个修饰语 × 3 种句式，暂停时重开核对不新派，p39modifier-suite 53/53。下一步检查项目记忆的单次可见范围与独立禁发。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十九轮 · 限制共享上下文的单次使用

7b226ed 的 p39privacy-red 36 条实际 Pi 输入中，25 条单次排除仍带上可见记录，另 1 条仅禁止修改却被降为讨论。先读取用户当次限制，再由原材料入口决定是否附带记录，继续使用原始摘要、重试与授权边界。p39privateplus-red-official 0/3 → p39privateplus-green 3/3，覆盖 29 种表达 × 四入口、暂停后重试、读写分离和后续可见性。p39privatewire-green 36/36，含 34 次隔离收件、2 次禁止派发，无真实调用。下一步运行 node --test tests/pi-rc3-lead.test.cjs，复核叠加内置限定。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十九轮 · 组合方式限定

7b226ed 在“只用现有内置选项”下没有保留只准复用的限定。p39built-red-official 1/3 → p39built-green 3/3，p39built-suite 50/50。原限定解析器允许可用性与来源两个并列修饰，沿用现有任务字段和验收规则。复开后配置与直接使用仍能进入候选，适配和自研不能暂存或复核。下一步 node --test tests/pi-rc3-scope.test.cjs 复验条件交付与输入保护。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十九轮 · 证据门槛、只读输入与采用审批

7b226ed 的 U08 把条件交付降成讨论，P05/P06/P07 的报名表维护限制与采用审批也误挡独立分桌配置。p39then-red-official 0/3 → p39then-green 3/3，p39then-suite 286/286。用原交付物识别器检查条件后件，仅对明确的独立文本值保留输入保护、单独采用审批。普通、混合、Work、submit 交叉支持、反驳、未知，Chat 与禁止交付保持只读。下一步 node --test --test-name-pattern="a transport limit" tests/pi-rc3-scope.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十九轮 · 本次材料与通知读者的主体范围

7b226ed 会拦截分桌程序的运行属性、通知中提醒参会者的内容，反而遗漏了不写目的地的“不要发送本次材料”。p39actors-red-official 0/2 → p39payload-green 2/2，p39actors-suite 27/27。只认有独立请求的明确产品或指定读者，保留当前请求、执行者与材料边界，补测 320 个无目的地组合与直接点名、预约、submit。下一步 node --test --test-name-pattern="quoted object" tests/pi-rc3-scope.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第三十九轮 · 原样复述、便签与同版回归

7b226ed 的短便签与宾语在前的原样输出会多加协议。p39light-red-official 0/1 → p39light-green 1/1，120 组引述组合、30 条逐字节投递，以及程序、存盘与禁发对照。真实 Pi 离线端 p39actorwire-red 17/69 → p39actorwire-green 69/69，合成投递各 50 次，原版有 2 份违反限定的候选，当前为 0，24 份允许的候选逐字匹配，未自动采纳。r39first-pi-suite 531/531。下一步在审计工具目录执行 python -I -X utf8 freeze-local.py freeze39，重新独立安装与同版复核。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第四十轮 · 旧单背景后面的独立问题

0025953 错把办完情况后问平方根和概念的两句当成旧单查阅。p40concept-red-official 0/1 → p40concept-green 1/1，p40concept-suite 18/18。完成陈述与状态问句分开，数字请求统一用完整分句识别，不算值，不解析为代码。查旧单的结果、状态和原文仍走本地。下一步 node --test --test-name-pattern="negative address" tests/pi-rc3-scope.test.cjs，验证否定收件人。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第四十轮 · 否定收件人与载荷

0025953 上“本次不得把请求发给 Codex”被当成指定 Codex。p40handoff-red-official 0/2 → p40handoff-green 2/2，p40handoff-suite 62/62。把否定、宾语、发送方向和同组成员合读，命令与预留复用 permitsRecipient，不改自动选路、不放行混合组部分提交。中途 p40address-green 与 suite 因测试前脚本替换破坏引号而无法加载，已修正并在扩展方向后重新验证。下一步 node --test --test-name-pattern="a quoted object" tests/pi-rc3-scope.test.cjs，复核未锁定默认目标的测试。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第四十轮 · 区分自动与点名路由的测试判据

独立复核 0025953 的 scope 新增原题两次 7/8，原题误认未点名也必选 Codex。保持旧断言并显式锁另一获准目标，p40fixture-red-official 稳定复现。修正测试先锁 Claude、临时点名 Codex 后核对仍锁 Claude，再恢复自动按获准范围检查。p40fixture-green 1/1，p40fixture-suite 四次独立进程均通过，每次 45 项收件实查，未改运行时选路。下一步 node --test tests/pi-rc3-lead.test.cjs 验证禁止编码的配置任务。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第四十轮 · 限定实现手段与独立配置交付

0025953 把“只能通过配置完成，不得编写代码”误当成无限定。p40config-red-official 0/2 → p40config-green 2/2，p40config-suite 55/55。12 组限定 × 4 种回执经真实任务预留、重开、暂存与复核，拒绝声明自研或适配的产物，保留直接使用或配置。复用现有字段和确认链。路由声明不能单独证明内容符合目标，仍需预审套件和人工检查。下一步 node --test tests/pi-rc3-lead.test.cjs 验证条件后件、保护价目表场景。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第四十轮 · 符合就交付与批准后才替换

0025953 的支持分支被降成 Chat，暂不替换价目表也误挡独立配置。p40shipping-red-official 0/2 → p40shipping-green 2/2，p40shipping-suite 120/120。用已有交付物识别区分验证结论与条件后件，保留另一个具名表格的不写入和替换审批，整单禁写仍优先。下一步 node --test --test-name-pattern="settled reference" tests/pi-rc3-scope.test.cjs，复核同编号重复查回。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第四十轮 · 已结束的单号再次出现

0025953 对同一已结束工单再次指名时只提示核号。p40repeat-red-official 无原文 → p40repeat-green 1/1，p40repeat-suite 51/51。仅在第一句是背景、第二句只读、恰好两个有效指代为同号时合为一次原单查阅。多号、无效号和暂停恢复仍拒绝推断。下一步 node --test --test-name-pattern="separate delivery and memory" tests/pi-rc3-scope.test.cjs。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第四十轮 · 读者限制、引用记录与实际收件

0025953 误挡“回复一句，提醒客户别把单号发给其他人”，并把运费工具的限制当成当次记忆限制。p40reader-red-official 0/2 → p40reader-green 2/2。真实 Pi 进程重启、合成收发端 p40subject-red 29/70 → p40subject-green 70/70，违规暂存 8 → 0。p40recipientwire-red 31/66 → p40recipientwire-green 66/66，28 条受限消息原有 20 次误投共 37,317 字节（含合成共享记录 9,120 字节），现已归零，另外 38 条获准消息全部送达，未带任何不可见记录。r40first-pi-suite 541/541。上一版额外冷装曾出现两起预检未确认，原因待核，已保留失败和完整串行复测。下一条命令为审计目录 python -I -X utf8 freeze-local.py freeze40，做冷装、原题和同版独立复审。

本轮仅隔离本机。禁止重派旧单、实发、推送、上线。

## RC3 · 第四十一轮 · 收件人许可、撤销和成品限制

冻结 40 的 PHASE41 R01–03、R08 和历史 D16。p41address-red-official 0/3 → green 3/3，p41address-suite 302/302。沿用现有 permitsRecipient，在预留之前对名单逐人限制，先核全组。撤销针对发给该人的权限，不锁其他人，不把成品规则错作用户本次请求。命名多人仍需用户显式提交，检查本身无派单。下一项 node --test --test-name-pattern="returning standalone settings|mandatory complete reuse" tests/pi-rc3-lead.test.cjs，复核 P05–07、A05、T05–06。最新账号许可已另记在隔离验收目录，等待复核冻结后调用。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十一轮 · 限定复用和独立配置

冻结 40 两组复现 p41method-red-official 0/2，p41method-green 2/2。用已有的 existingOnly 与 noBuild 约束交付、重启和验收，保留可用配置，禁止改成交代码或最小适配。控制器和另行替换价目表的限制不授权修改输入，也不阻止交付独立参数。首轮同套 58/59，约束修饰词吃掉同句交付动词，限定修饰语边界后 p41methodfinal-suite 59/59。下一项复现 PHASE41 H06，区分共享事实限制和禁止递交整条请求。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十一轮 · 定向排除已确认事实

H06 本机正式 submit 以外的收件人也曾被整单误挡。只对明确的单一共享记录、另有产品请求且每个指定对象经原有 omitProjectMemory 确认会过滤时，才允许正文发送。复合、附件和整条请求禁令不放行。p41withhold-red-official 0/1 → green 1/1，同组 72/72。首版 grant-wire 真 Pi 的第 40 版对照因未匹配 invalid lead scope 而等到超时，保留原始失败，增加错误观察再试。修后 76/76，48 笔合成提交，未借用其他项目。下一项定向检查 M08 只报告查证结果与 A06、08、10 独立配置交付。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十一轮 · 只报告查证结果与设备写入

以 f0f90fa 原包加两条测试组复现 p41evidence-red-official 0/2。查证只报告的要求对显式 mixed 同样生效，配置交付、写入控制器和转发授权分开判定。未指定去向时仍保守留在本机。首稿测试错误读取未存储原文并假设无指定去向也可以外发，已按实际目标与授权边界校正。p41evidence-green 2/2，r41first-pi-suite 549/549。下一步查证回执指代、已有回执背景下的新请求和简单换算直达。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十一轮 · 旧单指代、已读背景和单值换算

f0f90fa 原包加测试 p41lookup-red-official 0/3 → green 3/3，初稿 receipt 重名已改，初次整理前 scope 249/249。显式回看/指代绑定同一旧单，暂停不自动解除。已读后独立请求正常接收，时间、单位和百分数只求单值时不加协议。真实 Pi 离线重开 p41record-red-official 23/46 → green 46/46，其中 8 次本机查回零提交，其余 38 次单发。p41proof-red-official 17/46 → p41prooffinal-green 46/46（第一版脚本把显式裸点名当作 work，已改按直传并核验独立候选）。下一步覆盖新增功能和补齐测试的显式请求，冻结后再跑全套。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十一轮 · 目标组件新增功能与测试

原包 f0f90fa 只走直传，虽缺测试不能结单，却可暂存“已经处理。”。p41feature-red-official 0/2 和 p41claim-red-official 0/1，修后 green 分别 2/2、1/1。普通入口按行为、产品或测试目标匹配 Work，否定和只询问不授权新增，原生点名与文字请求仍直达。可用的候选必须有证据。下一步按运行时回执解析要求核对现有协议，再重跑 Pi 全套。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十一轮 · 交付格式与真实暂存一致

执行器只接受可用的文本字符串。已在原有 Work、混合协议中说明 JSON 如何作为文本交付，避免对象与字符串歧义。未放宽解析器或新增调用。p41shape-red-official 0/1 → green 1/1，原生点名增加 0 B，Work 1987 B、混合 2001 B、Chat 1681 B（含分隔换行）。r41second-pi-suite 556/556。协议变更后老任务沿用已存在的明确 revise 操作，不强行重发。下一步独立原始读数对照。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十一轮 · 执行者判断与本机验收范围

产品 92 个输入和来源标签一致仍不足以证明前提。p41premise-red-official 0/1，改后 green 1/1、p41premise-suite 27/27。已有本机测试入口按原始读数绑定前提后，同一错误产物不得再用旧的泛化验证采纳。正确版本明确验证后可采纳。沿用原两次确认，混合任务标明须独立核对前提，显示区区分执行者自述与已核必测项。若操作者只用泛化套件并接受自述，通用程序仍无法证明任意现实前提。下一步冻结 41，对应 PHASE42。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十二轮 · 客户端自动续答

冻结 41 的脱敏题 P1 已在本机 OpenCode Go 2.6.7 仅提交一次。CLI 自行续答两次，仅查原单的脱敏元数据，三条模型均为 opencode-go/deepseek-v4.1-flash，计数手核 1711，费用 UNKNOWN，无二次提交，单步验收失败。未保留原流，不回填或更改旧账。用相同计数和独立合成事件建立反例 p42gofinal-red-official 0/3 → green 3/3，p42go-suite 39/39，含进程边界、重复计数冲突、错身份、截断、错单拒收。沿用 Go 适配、事务和用量事件，校验完整的两三步续答为失败并分列计量。不得将客户端 steps 参数解释为底层单调用硬上限；严格一次时沿用不派单。封存后先核对 P1 排除规则和后续合成题，不得重发 P1。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十二轮 · 收件人、权限与记录最小化

冻结 41 763f5aa 原包加测试 p42receiver-red-official 0/3 → final-green 3/3，p42receiver-suite 317/317。生产入口收件人加合成上下文 p42receive-red-official 28/58，其中 23 次错投并附带原本可见但本轮不应发送的合成资料、7 条误拦。green 58/58，禁发 34 条无送出，24 条按原文送出。先认定接收授权和撤销，再按原有名单、复审和存储边界执行。下一步复核禁写代码和单独另存。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十二轮 · 强制复用、另存与用户原始目标

冻结 41 原包加测试 p42finalroute-red-official 0/3，p42settings-green 3/3。Pi 入口 p42settingrpc-red-official 20/44，green 44/44，均为合成回执。先确认是否要求独立交付，再约束只能配置、禁止新代码及必须保护原件。p42dual-red-official 0/2 → green 2/2，覆盖只求答案与指定后续复核者，防止误采纳和把复核者当作主任务接收人。首次主测有三例共用测试路由被上一个直接请求占用，已在该测试末尾显式归还。下一步冻结 42，对应 PHASE43，在新副本重跑主测和历史核验。按原始输入与投递摘要逐个核对剩余合成题，只允许从未投递的题。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十三轮 · 独立答案与检查结论

冻结 42 为 72dd51d，压缩包 1836ca0e95db390471f542baa0e845494a7a5212e37f680ca680e8104e7f10a6。工作树首次 563/566，测试占用修正后的 606/606 与后续修改时间交叉，不能采作冻结成绩。干净副本主测 605/606，单句“只给我答案”误入讨论协议。扩大用例 p43light-red-official 2/3 → green 3/3。简单格式命令仅入口直送，明确的核查范围及文件采纳仍按原限制。下一步核对三次空响应的 Go 计量，并在稳定提交上重做完整冻结。原始 42 模拟按原版本核对，不重发、不伪造新版观察。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十三轮 · 无正文时的真实用量

第 42 版 C2 一次投递，原单三次 stop，均无正文，最终 idle failed / empty-response。五字段合计 984 + 1086 + 1675 = 3745，费用 UNKNOWN。原始流未留存，不改原账，不在矩阵冒充单次返回。按客户端 2.6.7 退出 1 与错误事件契约重建合成流，p43empty-red-official 0/2 → p43emptyfinal-green 2/2，p43empty-suite 41/41。仅在三个空答、末尾错误、会话原单与每步完整证据相符时复用原计量通道，无法比对则保留待核。无需新调用或服务。下一步核对模拟样本与独立反审，冻结后只在同版新副本验证。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十三轮 · 样本、候选与实际部署

冻结 42 脱敏模拟暴露了样本支持与真实部署混同、已有接口被重写、缺 rollback 等问题。p43sample 首次测试误读已经删去的提示，改为在原始预留处捕获原文，p43probe-red-official 0/1 → green 1/1，p43probe-suite 67/67。仅调现有 Work 和混合行为协议，按样本给有限结论，单独标明不能外推到真实部署，要求复用已有接口、候选正文与撤回方法齐全。开销 2022 / 2036 字节，各增 35。Chat 仍为 1681，简单直达增量 0。不新增服务、持久状态、模型调用、固定协作。下一条命令为冻结 43，干净提取后依次执行 node --test --test-concurrency=1 tests/*.test.cjs 与 Pi、MCP、P5 和反审。第 42 版模型记录须保留原版来源与不符，禁止重派，不能标成新协议实测。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十四轮 · 旧单回读与单值回答

冻结 43 aa653cf 主测 609/609、MCP 9/9、RPC 和终端各五。p44context-red-official 0/2 → green 2/2，范围专项当时 256/256；p44questions-red-official 0/1，追加语义与单位对照合计 4/4。独立入口 p44ack-red-official 28/66 → green 66/66。加上口语回执、引用格式及单值后，p44ago-red-official 0/2，扩组 green 5/5，p44repeat-red-official 0/1 → green 1/1。p44polarity-red-official 首次未辨识一条旧版通知而超时，保留原日志，补充只读观察并保持全部断言，p44ctxfirst-red-official 30/86。只按整条算式与单位判断请求范围，不在路由层求值。多编号与状态冲突不切换、不转发。下一步复核阅读权限、交付格式以及产品运行约束。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十四轮 · 接收端权限、排除名单和通知对象

p44ctxfirst-green 正式 Pi 86/86，未发 16，模拟发送 70。权限用例 p44rights-red-official 0/2、p44fact-red-official 0/1，均已转绿，组合 p44access-suite 50/50。p44access-red-official 42/82，34 次误送并附合成记录，6 次误挡。green 82/82，模拟发送 19。按接收者和排除对象复用已有成组边界，只限制阅读、访问、指定排除或除外名单的接收方。通知程序的运行对象与主请求不同。单独省略已确认记录时先证明原任务独立且原有记录过滤器认同，再允许原目标。下一步核对格式禁令、产品运行条件与续答争议。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十四轮 · 区分本次交付、运行保护与交付方式

基于 683d9c8 与 f85656a，复现明确不交付、禁止暂存、二选一简答、成品只配不编和保护运行数据的混淆。沿用现有 Lead、intent 和暂存校验。隔离 rc3/p44value-red-official.txt 四组均失败，p44value-green.txt 4/4、p44value-suite.txt 71/71。p44rpcvalue-red-official.txt 对冻结 43 有 49/65 差异，p44rpcvalue-green.txt 同题 65/65 符合，真实 Pi 接口、合成结果，无实发。下一条 node --test tests/pi-release-usage.test.cjs 检查多步争议的原单归属。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十四轮 · 原单逐步计量纠偏

在 8bb228a 上沿用 usage、control、counts 与现有稳定键。冻结 43 的独立探针提示续答步骤冲突丢失，复现后先测再修。rc3/p44step-red-official.txt 0/3，p44step-green.txt 3/3、p44step-suite.txt 38/38。多步禁止猜首步，显式步号指向原观测，冷启动、逐步修正、倒序和重放同验。未改库结构或重发。下一条 node --test tests/pi-rc3-lead.test.cjs tests/pi-rc3-scope.test.cjs 核对配置与收件人。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十四轮 · 按操作对象保留允许的交付

e6bde79 后补核提前通报的两组反例。仅当出现独立成品目标和明确的成品字段或通知动作时，区分运行收件人，仍逐条核对本次收件人。独立不写新函数限制保留可用配置，保守拒绝直接暂存代码类替代品。隔离 rc3/p44subject-red-official.txt 0/2、p44subject-green.txt 2/2。组合复验看 p44subject-suite.txt 的终值，最终以同版全测为准。下一条在新归档执行 node --test --test-concurrency=1 tests/*.test.cjs 和隔离复审。旧版 DS 观测 3/24 可配对通过，包含本地 L2，禁止借作本版通过凭据。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十五轮 · 限制可见范围、只留本机、审批和运行边界

冻结 44（1d5b3e2）主测 627/627、MCP 9/9、Pi RPC 5/5，context-wire 首次超时，原归档重跑 86/86；未作完全通过判定。基于独立反例核验可见范围、资料保留、先审批和仅交配置。p45limits-red-official.txt 0/5，p45limits-green.txt 5/5，p45visibility-red-official.txt 62/97 偏差，p45visibility-green.txt 97/97，真实 Pi 与本机模拟端，无外发。使用原有可见范围与交付路径，必须保留运行保护和简单请求。下一条 node --test tests/pi-rc3-scope.test.cjs，补验已读旧答另问新题。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十五轮 · 旧单已读，另有新问题

75087cb 后扩充已读回信的同义表达、带标签的原样复制、价格和钟点算式。保留原文与真实查单的本机读路径。p45simple-red-official.txt 0/3、p45simple-green.txt 3/3，p45newask-red-official.txt 36/55 偏差、p45newask-green.txt 55/55、48 次合成投递，7 条本机查回。下一条 node --test --test-concurrency=1 tests/*.test.cjs 冷装复验并与旧语料逐题对照。所有独立和真机结论限当次版本。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。

## RC3 · 第四十六轮 · 投递审批、成品使用和原单别名

在 7a5fa22 基础上修复先征同意仍降级发送正文、旧授权否定本次收件、明确两人只认首人、交配置与后续启用混淆、明确编号等同上次原单时重新派单。冻结 45 主测 635/635、MCP 9/9、RPC 与终端基础集各 5/5；补充 receipt-wire 超时另查。隔离 p46rights-red-official.txt 0/5，p46rights-green.txt 5/5。下一条 node --test --test-concurrency=1 tests/*.test.cjs，同版复验正式入口及所有回滚。权限不明保持停派，未授权客户端实单不补发。

仅隔离本机。新增许可仅覆盖本机 OpenCode Go 的 DS 脱敏模拟，限定单题单次、禁止余额回退。禁止转发项目、重派、真实业务派单、推送和上线。
