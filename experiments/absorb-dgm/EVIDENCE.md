# 源码证据索引

[Summon 基线](https://github.com/chthollynotaserious-afk/summon/tree/ca5c2fab9d1c6d6d5eaa468fa06bf52e163503a1) 为 `ca5c2fab9d1c6d6d5eaa468fa06bf52e163503a1`，树 `94689cad5f644574d96b3eb0695509290fc004d8`。开工读取实际 origin/main，与参考提交一致，工作树干净。没有叠加其他工单。[独立首稿](SUMMON-FIRST.md) 保留原判断。另两仓的检出、许可证与行号分别见 [DGM](DGM.md) 和 [autoresearch](AUTORESEARCH.md)。

## 沿着一份候选查证

|固定源码路径和行号|实际边界|离线证据|
|---|---|---|
|AGENTS.md 3–17，plugins/summon/skills/delegate/SKILL.md 5–38，CAPABILITY_MATRIX.md 1–15、30–41|按授权派发，先查复用，恢复查原单。既有矩阵把隔离测试、历史真机与未覆盖能力分开|本次仅本地替身。真实 CLI、付费或远端会话、桌面真机均未启动|
|src/store.cjs 6–44 的 tx，src/room.cjs 146–182、236–315 的 publish、staleIds、grant|本地 SQLite 事务绑定原件版本和工作范围。精确重复在新授权前返回，实际新增才占房间预算|tests/room.test.cjs、tests/candidates.test.cjs、tests/scopes.test.cjs|
|src/candidates.cjs 6–70 的 prepare、find、review、add、drop|同工作、版本、材料和反馈范围内各键至多 32 条提示。盲审屏蔽跨模型提示。结单后仅已采用项能作提示，不能据此绕过审批|tests/candidates.test.cjs 覆盖跨模型提示、撤销、过期和改向|
|src/scope.cjs 8–75 的 policy、handoff、validate，src/work.cjs 9–92 的 control、begin、end、watch|可选的单层子单限制、交接顺序、核实后恢复。未决占位，接管推进 epoch，协作停止不能证明远端已停|lifecycle.test.cjs 的 unknown 例与 tests/scopes.test.cjs|
|src/room.cjs 370–401 的 claim、finish，src/background.cjs 93–169、172–188 的 local、recent、run|每次显式发送，回执绑定原单。stop 撤销，close 要有效 ID、无未决，结单留下删减 trace，删除临时正文与未采纳提示|lifecycle.test.cjs 检验重复回执、重复与冲突结单、接管后失效|
|src/implementation.cjs 8–49、54–131 的 files、run、checkClose，src/sandbox.cjs 49–124、150–201 的 validate、stage、verify、dispose、recover|只允许约定路径，整文件、摘要、原件、部分语法。先写 preparing 再留可复核回执。支持副本或分离 worktree，不执行候选脚本|lifecycle.test.cjs 在回执写完后让子进程退出，按原 ID 恢复和清除。tests/sandbox.test.cjs 的 Git 调用为模拟|
|src/pi/approval.cjs 7–24 的 prepare，src/pi/control.cjs 193–216、733–770 的 revision、rework、reserve|审批预览绑定材料、版本和范围。前台短式返工须再次明确确认，保持原目标，有预算、未改变拦截及累计返工上限。没有自动搜优的默认授权|tests/pi-rework.test.cjs。once 表示单次明确授权，不能据此断言现有流程只能尝试一次|
|src/pi/control.cjs 1130–1179、1394–1418、1453–1559 的 receive、pause、revise、stage、verification、review|重复终态不覆盖原件，迟到内容另记。暂停和版本变更阻止签收。当前 Work 产品预审须通过全部必测，凭证与当前版本、产物一致|pi-lifecycle.test.cjs、tests/pi-rc3-receipt.test.cjs 和 tests/pi-rc3-verification.test.cjs。非产品原始问答不一概套用此路径|
|src/pi/artifact.cjs 6–72，scripts/pi-verify.cjs 23–85 的 run|套件在账本外，按摘要选定。核真实读取的产品、测试名、通过数、跳过项、加载输入及凭证。套件是受信代码，隔离 HOME 不构成任意代码安全沙箱|pi.cjs 使用固定套件消费两组 JSON 工具名，成功才调用 review。可见全过仍可能漏行为|
|src/pi/routing.cjs 57–159 的 describe、choose，src/pi/usage.cjs 89–111、146–250、585–598 的 write、record、resolve、query|路由按授权、能力与负载筛选。重复用量事件去重，争议不推断为已知。调用、模拟步和 Token 不能互换|tests/pi-routing.test.cjs 与 tests/pi-rc3-receipt.test.cjs。实验不改授权字段，不接真实额度|

## 运行入口与可信边界

- 根 package.json 要求 Node ≥22.13.0，无根锁文件。pretest 执行 desktop/build-broker.cjs，仅 Windows 编译。test 为 Node TAP 和注释报告器，匹配 77 个 tests/*.test.cjs。server/package-lock.json 为 v3，锁定 SDK 1.32.2 和 zod 4.6.7。pi-host/package-lock.json 为 v3，锁 Pi 1.12.0。desktop/Cargo.lock 为 v4。未启动 Pi 宿主或构建桌面。
- tests/mock.cjs、tests/background-fixture.cjs 及 .github/workflows/test.yml 说明测试使用离线替身。执行前另隔离 HOME、临时目录、PATH、配置和凭据。服务器依赖按锁文件忽略安装脚本，测试本身离线。Linux 自动跳过的路径不算通过。
- [预注册](FREEZE.md) 和 INPUTS.sha256 固定任务、分母和指标。ENGINE.sha256 固定执行器、观察者和关键产品路径。run.cjs 的 attempt 只传可见材料，score 在子进程退出后解封观察。worker.cjs 的 search 决定停手，checks.cjs 使用真实 choose 及独立价表规则，pi.cjs 负责原生票据，audit.cjs 不导入这些模块。summary.py 按族复算。全部新行为仅在实验入口。
- 产品验证读取实际字节，候选只含数据。控制器进程得到模拟报价流，按序取用，不能看到隐藏断言。隔离来自固定代码和数据格式，同机操作者仍能读取文件。公开后这些题只能用作回归，未来比较须另封新题。
