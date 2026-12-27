# Pi 选路与额度

`src/pi/routing.cjs` 提供同步选路、状态与额度投影。`choose(routes,request,usage,now,readings)` 返回原路线对象或抛出脱敏原因，`describe(routes,usage,now)` 返回同顺序的状态行。状态包括 `idle`、`running`、`waiting`、`manual`、`exhausted`、`offline`、`unknown`。这些状态只覆盖已接入的工作。没有登记的原生 IDE 占用仍需人工确认。

## 调用方责任

- 在同一个 SQLite 写事务中，先检查暂停、控制权、工作版本、总预算、上传范围和计费授权，再读所有相关预留、选路并登记。提交事务后才派发。选路模块没有网络、文件或模型调用，也不自行重试。
- `route` 由可信配置及适配器预检生成，含唯一 `id`、`target`、`model`、`effort`、`tools`、`location`、`online:true`、`authorized:true`、`billing:"subscription"`。配置 `disabled:true` 即停用。配置值本身无法证明官方订阅、登录或无额外费用。
- `request.target` 默认 `auto`。点名请求只允许相同目标。可用 `allow` 限定路线 ID，`tools`、`model` 和 `effort` 约束能力。默认只选 `cloud`。调用方核实本地依赖及授权后才能传 `location:"linux"`，不会因云端不可用自动切到工作机。DS 限 `general:true`，Kimi 限终验 `acceptance:true` 或显式启用的 [问诊岗位](pi-slots.md)。状态和确定性程序操作直接在调用方解决。
- 相同条件下，优先保留仍合格的 `previous` 路线。其余路线按可用比例、距重置时间和当前目标并发数选择。距重置越近，权重由 1 逐渐增至 2，再除以 1 加并发数。可靠正余量优先于无读数，同分使用配置顺序。
- 可选的 `readings` 仅由控制器从当前项目取得。Codex 与 AGY 的官方百分比只在五分钟内且未重置时参与比较。多窗口分别按余量和重置时间算权重，取最紧的一个，与计次上限并用。确认耗尽后跨项目拦截对应客户端，过时不能自行解除。不能把百分比换算成次数。工作进程在发送前还会核对同池其他路线的计次快照和期限，无需接收其他目标地址或材料。
- 这里的 `usage` 是控制账本中的预留和已结记录，与只读 Token 统计分离。每笔预留只出现一次，含 `route`、`target`、`pool`、`state` 和 `at`。未完结的同路线禁止再次派发。`manual` 阻止整个目标。`running`、`waiting`、`unknown` 跨刷新继续占用。`done` 的时间取完成时刻，保留至晚于它的读数到达。未确认产生相同副作用的旧单，须由调用方完成原单对账。

## 额度口径

- 所有时间均为 UTC 毫秒。`pool` 默认用目标名，DS 和 Kimi 默认共用 `go`，忽略 Go 大小写。共用订阅时必须配置同一稳定池名。池中有效的最早 `expiresAt` 到期即拦截该池。带日期的记录按 `subscriptionObservedAt` 比较，必须使用核实订阅的真实 UTC 毫秒。同一观测时刻取更早期限。无观测日期的期限作为保守上限，只有严格晚于该期限的已核续期才能解除它。无日期的旧配置无法撤销在其期限之后核实的续期。旧路线自身若已过期仍不可用。
- 可选的 `quota` 是同一池的调用次数快照。它需要 `remaining`、`limit`、`source`（公开短标签）、`observedAt`、`resetAt`。单位 `unit` 固定为 `calls`，每次预留扣一次。仅适用于官方明确按调用计数的窗口或注明来源的本地合成预算。禁止填 Token、百分比、额度点数或账单金额。
- 同一账本按匿名池键持久化有效的计次约束与截止时间。读入配置时先记下约束，在预留和最终放行的事务中各自读取当前限制。拒绝派发不回滚其依据。其他项目或进程省略旧快照时，仍沿用账本的约束。存储不包含项目目的地、材料或凭据。旧版本未记录的池读数无法从历史 Token 还原，首次升级须核实并带入有效限制。
- 池内取最新快照。相同时间的冲突数值、未来时间、过时快照和无效口径都阻止该池。超过 `maxAgeMs`（默认五分钟）或到达 `resetAt`，须更新读数，不自动补满。扣除未结和读数之后完成的预留时包含同毫秒完成的调用。
- 完全没有次数快照时显示 `UNKNOWN`，仍依赖独立总预算、订阅与授权检查。无可靠数据时无法保证供应商外部活动后的余额。`quota.remaining` 是原始快照，`quota.available` 是扣除本地 `reserved` 后可用的次数。`quota.fresh`、`source` 与 `observedAt` 供界面标注可靠程度。

百分比窗口保留项目内详情，跨项目只共享阻断状态及观测指纹。相同毫秒的冲突观测不会用更高的读数覆盖已知耗尽。其他项目更新后，本项目的过时值显示 UNKNOWN。只有新的可信读数能解除先前的耗尽。暂停独立于额度，恢复需显式操作。

`reserve` 在选择重试路线前核对上一次的可见正文、材料别名顺序和每份内容摘要。自动接力优先选满足全部条件的其他成员。指定的模型、工具、地点或文件不符时不会剔除仍然合格的原路线。已绑定到其他项目的原生会话在状态、就绪检查和事务内选路时都不可用。

运行 `node --test tests/pi-routing.test.cjs tests/pi-release-quota.test.cjs tests/pi-release-round2.test.cjs` 复验。

### RC3 的用途与时间边界

`config.configure` 和 `controller` 接受本机已核设置。订阅到期与计次快照在 `quota.policies` 按池合并，在共享 SQLite 事务登记。每次状态、预留和最终许可都核验。医生检查只做同等的只读投影，不登记新观测，不替代续期确认。首次判断超前的观测会留下匿名拒绝指纹，不能等到钟点再当续期。无法排序的计次读数保持待核。核实时间必须严格晚于限制并且已经发生。已跨越的截止点和已过时的快照保留在账本中，不靠时间回拨恢复。旧配置的本地截止仍约束它本身。同一池有效新配置可恢复。复用旧版的未知字段向前兼容，回退旧版必须保持实际派发关闭。

独立计次合同使用各自的固定 `pool`。DS 和 Kimi 在同一 Go 客户端下共用 go，不能用别名或换项目拆池。Codex 与 AGY 的官方百分比以本机客户端为边界，读取只用于排序，零余量会拦截，解除拦截的观测必须有效。一个账本对应每个官方客户端的一个登录身份。独立登录身份使用隔离的系统用户、客户端资料及账本。不要在同一客户端切账号后仅凭改变项目名声明独立额度。无法从无身份信息的元数据自动识别多账号或跨设备活动。测试用合成独立账本和进程验证隔离，未读取账号资料。

复跑 `node --test tests/pi-rc3-quota.test.cjs`。使用固定时钟、固定种子、多个写进程和进程中断，不请求官方服务。

官方 AGY、Codex 读数按发起时刻排序，取得写锁时再次检查。响应到达时已过重置点、恰逢重置或已满五分钟都标为已忽略，不登记新读数，保留原停派。正常新观测按原规则恢复。同一 Pi 进程只读预览遇到已登记的到期边界，会记住该边界，下一次正常写事务持久化。独立 `pi-doctor` 全程只读，单独启动并退出不会为其他进程登记观测或时钟历史。请使用正常 `status` 或派发入口登记实际限制。

### Codex 部分读数与兼容性

依据 [Codex App Server 协议](https://learn.chatgpt.com/docs/app-server)、[公开快照类型](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/schema/typescript/v2/RateLimitSnapshot.ts) 与 [窗口定义](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/schema/typescript/v2/RateLimitWindow.ts) 的核对，沿用一次性 `codex app-server` 默认 stdio 与已有的 `account/rateLimits/read`。多桶只用 codex，未提供多桶视图时兼容旧单桶，拒绝其他桶和重复时长。没有新增后台进程或模型调用。文档与声明文件属于上游滚动版本，测试为合成协议流，不能证明任一已登录客户端支持全部字段。

每个窗口按时长比较时间，省略或换序不等于恢复。5h 和 weekly 分别解除本窗口已核停派。同刻以耗尽为准。只报周额度的账户可以凭新周读数恢复。服务器明确给出的限制与支出限制独立保留，前者需明确返回 `rateLimitReachedType:null`，后者需 `spendControlReached:false`。缺字段、不可比的读数或支出状态未知均不能解除已知限制。无法解释的格式拒绝更新。与其他项目只共享时刻、停派位和读数指纹，部分回包不能用来显示可派。若服务变更窗口类型，先核对账号和实际套餐。

旧账本首次更新在同一事务按原指纹恢复已知窗口。若只有耗尽标志且找不到对应的原始百分比观测，默认 5h 和周窗口都需有效确认。旧版本从未记录或已丢失的观测不可反推，升级时应先在停派状态重新核实。

## 桌面与 Pi 的订阅余量

正式桌面核心和 Pi 会话启动后，约每三分钟检查启用且已授权的订阅路线。离线演示不采集。使用「刷新全部额度」或运行 `/summon quota all` 手动刷新。命令也接受 agy、codex、go 或 claude。只读取额度元数据，不发送测试提示。请确认本机登录与目标订阅一致。

- Codex 从 app-server 读取账户限制。AGY 从本机 usage 命令读取。
- Go 使用已登录的 OpenCode CLI，需支持 GET /api/experimental/usage/limits。可用 SUMMON_PI_OPENCODE 指定可执行文件。Kimi、DS 共用 Go 周、月及五小时窗口。
- Claude 每约 30 秒读取本机采集器的两个 UTF-8 文件。默认目录为 ~/.summon/quota，可用 SUMMON_PI_CLAUDE_QUOTA_DIR 指定绝对目录。采集器需另行提供。fetch-state.json 的 claude 字段为采集时间（Unix 毫秒）。quota.json 提供 generated_at_utc 和 providers 数组。Claude 项需有 id 为 claude、status 为 ok，bars 内用 label 标记「本周」「5 小时」或「本周 · Opus」，used 为已用百分比，reset 为 ISO 时间。未使用的窗口可无重置时间。更新中的旧文件不刷新采集时间。

周余量严格低于 10% 才触发默认停派线。指定成员受限时不自动换人，自动选路可使用其他合规目标。任何窗口耗尽仍会暂停本池。Claude 记录超过 15 分钟、其他读数超过 5 分钟或跨过重置时刻时，界面标记上次读数。读取失败不解除已知限制，等待新读数。问诊单只显示分流结果，转交受限时保留原因，不作产品验收。
