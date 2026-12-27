# 一次只读派单如何避开无关的忙岗

`/summon once 只读核算 6 × 7` 仍须启用 Kimi，指定本机 AGY Lead 和 DS Work。问诊与实际需要的岗位都要经过预览。只有 Lead 忙时，用户可批准 Kimi 判定后直接交给 Work。只有 Work 忙时，用户可批准 Kimi 交给能独立答复的 Lead。若任务确实需要那个忙岗，返回 `HOLD` 和原单号。可用 `/summon show 3` 查阅未结的 Lead 计划，核实后用 `/summon close 3` 结束，验收另走原流程。

## 复现

在 [rc.2 的 bd7afcfd](https://github.com/chthollynotaserious-afk/summon/blob/bd7afcfd0f8bb7fa26214ac3c1cdc26063291566/src/pi/commands.cjs#L221-L238) 和 [PR 25 的 d44abf1](https://github.com/chthollynotaserious-afk/summon/blob/d44abf1d27cf0d2fe280cf684d485e4d95155f22/src/pi/commands.cjs#L258-L281) 各复现六次。两个版本都在确认前抛出 `configure idle triage, local AGY lead and DS work`，每例均为零预览、零调用。修复后相同六例均通过。

以下 Bash 命令在各自独立的临时目录中运行旧版。须先有两个基线提交和本次[测试文件](../../tests/pi-once.test.cjs)。旧版预期出现六条失败，正常执行结束后可删除命令打印的临时目录。

```bash
for rev in bd7afcfd d44abf1; do
  dest=$(mktemp -d)
  echo "$rev $dest"
  git archive "$rev" | tar -x -C "$dest"
  cp tests/pi-once.test.cjs "$dest/tests/"
  (cd "$dest" && node --test --test-reporter=tap \
    --test-name-pattern='^once (while |reports HOLD when )' tests/pi-once.test.cjs)
done
node --test --test-concurrency=2 --test-reporter=tap \
  tests/pi-{once,slots,ui,addressing,clients,desktop-clients,continuity,release-recovery,rc3-stop-guard,runtime,operations}.test.cjs
```

Linux x64、Node 24.22.3 在 [候选源码 3f2ced1](https://github.com/chthollynotaserious-afk/summon/commit/3f2ced131279d197bc3bfde3437576fbaeff1393) 复跑上面 11 个文件，**122/122** 通过。单跑新增的 `pi-once.test.cjs` 为 **52/52**。每例使用隔离的临时 SQLite 账本。入口覆盖 Pi 终端命令与群聊 `execute`。测试中的提交函数在同一进程运行原版 `reserve → worker → claim → permit → receive`，Go 流仍由原解析器处理。替身只接管 Go 子命令、AGY 转发和云端请求。以下只计本次通过执行许可后实际进入替身的调用，排除初始占岗、并发插单和仅预留的工单。TAP 输出给出 `previews`、`calls` 和按时间排列的 `targets`。未调用订阅，也未验证真机费用、外部模型的分类准确度或延迟。

50 次 `once` 流程共弹出 36 次预览，24 次流程没有调用替身。另 26 次流程共调用 49 次，Kimi 26 次、AGY 15 次、DS 7 次、授权给临时 Work 的 Codex 1 次。这些数字来自 TAP 诊断行。另两项测试专门检查点名和桌面命令建议，单点名的 1 次 DS 调用单列。这里的计数包含故意模拟的错误回执，不能用来预估实际成本。

|起始状态、回执或时序|预览次数|新增调用及收件顺序|原单与结果|
|---|---:|---|---|
|Lead #1 前台运行中，或已返回待结束，Kimi 选 dispatch|1|2，Kimi → DS|#1 原样保留，#2、#3 已结束，未验收|
|Work #1 前台运行中，或后台等待，Lead 直接答复|1|2，Kimi → AGY|同上，#1 的迟到回执仅归 #1|
|Lead #1 忙，Kimi 要求 Lead|1|1，Kimi|HOLD，#1 保留，可结清|
|Work #1 忙，Kimi 要求直交 Work|1|1，Kimi|HOLD，不能改交 Lead|
|Work #1 忙，Lead 需要 Work|1|2，Kimi → AGY|HOLD，#1 保留，#3 计划可查、可单独结束|
|Lead 忙，Kimi 自己答复|1|1，Kimi|只结束问诊单|
|三岗空闲，Lead 交给默认 Work 再复核|1|4，Kimi → AGY → DS → AGY|同一 Lead 主单，PASS 只结束，不给验收|
|三岗空闲，另行授予临时 Work 单次授权|1|4，Kimi → AGY → Codex → AGY|原授权只绑定该主单|
|两岗忙、Kimi 忙、无关前台、两个在途、同客户端别名占用唯一执行路径，或周停派|0|0|原单不变|
|Lead 忙且 Kimi 与 DS 共用池只够一次|0|0|HOLD，保留最后一次额度|
|Kimi 未开启、岗位缺失、角色错误或绑定模型漂移|0|0|要求核对配置|
|确认拒绝、过期、先解绑再同名换回、插单、目标模型变更或 STOP 后恢复|1|0|原确认失效，不派新单|
|确认时旧 Work 释放或额度恢复，Kimi 要求 Work|1|1，Kimi|HOLD，原预览未批准 Work|
|问诊预留后，在 claim 或 permit 前插单|1|0|问诊单 blocked，保留插单|
|Kimi 后插单、STOP、共享池周停派，或 Work 预留后周停派|1|1，Kimi|不得再交接，恢复无补发|
|临时授权撤销再授予、执行许可前撤权，或 Lead 选预览外岗位|1|2，Kimi → AGY|不调用替代成员，Lead 原单可查|
|主单预算 1 或 2 用尽|1|2，Kimi → AGY，或 3，再到 DS|不另开主单补预算|
|Work 返回后插单|1|3，Kimi → AGY → DS|不触发 Lead 复核，可结束原主单|
|Kimi、AGY、DS 分别回错会话或型号|1|1、2 或 3，止于错误端|对应单 unknown，重建运行时不重发|
|拿已结束的旧回执充当新 Work 回执|1|2，Kimi → DS|旧单仍已结束，新单留待核对|

未启用 Kimi 时，普通消息维持提示。显式 `@Work` 可单独确认调用 DS 一次，有无关前台占用时新增零次。

## 执行边界与回滚

- [commands.cjs](../../src/pi/commands.cjs) 中的 `once` 按配置、占用、同一会话、实际额度和授权过滤候选。确认有效期 60 秒。仅当忙岗占据原前台且用户明确确认独立后台处理，才走受限后台路径。无关前台和已有两项在途都会阻止启动。受限预览最多 Kimi 一次、所列岗位一次，不提供额外 Work 候选。
- [control.cjs](../../src/pi/control.cjs) 的 `onceScope` 在同一事务内读取岗位、工单索引和额度，确认后再查一次。授权只会收窄。问诊仍由 Kimi 执行，交给谁由已校验的问诊回执及 Lead 计划决定。已知同池调用次数必须能覆盖问诊和该次交接。未知次数保持原策略，不从百分比推算可调用数。
- `reserve` 保留原 `p.lastNumber`、`expectRoute`、`expectGrant`、父单、预算、客户端与验收保护。单次链路额外核对岗位版本和预期单号，`claim` 与 `permit` 再核对。每次返回核对工单、岗位、路线、授权、发送状态及原材料摘要。确认后可用性变化可能提前中止，须人工查原单。没有补发、轮询服务、路由模型或新依赖。
- [只读对照](agent-parliaments.md) 列出了 AutoGen 83909851 的候选过滤、Agents JS f0012518 的启用条件和材料边界、Semantic Router 6f239128 的信号与规则分离。本次仅借鉴思路。RouteLLM 与 LLMRouterBench 均未接入。
- 回滚时暂停新任务，核清在途原单，依次撤回本单的候选复核、按需派单和新增复现测试提交。若后续已改同一文件，按上述函数审查差异并保留后来的独立修改。没有数据库迁移，无须重建账本或重放任何工单。
