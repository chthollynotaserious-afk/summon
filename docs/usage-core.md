# 用量事件与查询契约 v1

`src/pi/usage.cjs` 是一个同步本地库。调用方只向它传已授权的计数和必要标识。`usage.example.json` 的输入与手算期望值全是合成数据。

## 写入

`record(event)` 打开本机 Summon 的 `room.sqlite` 写事务。`write(get,put,event)` 供已有 `store.tx` 回调使用，避免嵌套事务。两者都返回 `{state}`。成功写入为 `recorded`，相同事件重放为 `duplicate`，没有可信调用标识为 `pending`，缺必要元数据为 `invalid`。外部适配器须独立处理统计异常，不能因统计异常重派、放行或改变原工作状态。

| 字段 | 要求 |
| --- | --- |
| `project, task, root?, parent?, session?` | 稳定字符串。可凭 root 或沿 parent 链向下聚合。项目标识不能用同名文件夹代替。|
| `localId?, provider?, account?, callId?, eventId?` | 优先组合供应商、匿名账号或工作区、原生调用 ID。全局唯一 localId 可把开始登记和终值关联起来。每次真正重试都用新的 localId。eventId 仅标识观察事件，不能当调用 ID。|
| `target, model?, pool?, location?, source?` | target 在 codex、claude、agy、ds、kimi 中选择。model 只填实际回报的短名称。pool 为匿名公开标签。location 支持 cloud、linux、local。source 支持 pi、native、summon。|
| `at, attempt?, phase?, background?, flagship?` | at 用 UTC 毫秒。终值传完成时刻，已核实时传 timeBasis=completion。只有到件时间时必须传 receipt，在途开始用 start。attempt 从 1 开始。phase 支持 plan、handoff、discuss、execute、review、rework、unknown。按发起时元数据归类。布尔字段须来自已核元数据。|
| `state?, mode?, stream?, sequence?, reset?, revision?` | 默认 returned 和 call。running、snapshot、unknown 单列在途，failed、cancelled、timeout、missing 与 returned 一同归集。确认未投递用 not_sent，排除应计。aggregate 是含子调用的摘要，排除加总。cumulative 需可靠的计数流及连续序号。第一项从 1 开始，确认从零重置时可显式传 reset:true，序号仍须递增。更正用同一调用和更高 revision。单次计数按实填字段更正，累计快照和汇总必须完整。|
| `tokens?, semantics?, context?, bytes?` | 只取允许的原生数值字段。semantics 中 read、write、reasoning 分别取 included、separate、na 或 unknown。context 需 used、capacity、window，换焦点或压缩后更换 window。bytes 仅记录内部传输字节。|

凭据、路径、聊天、盲评材料、完整回执均不得传入。项目、任务、会话、窗口及关联键仅落地摘要。model 和 pool 会展示，必须使用不含个人信息的标签。

### 字段与语义

| 输入形态 | 接受的数值 | 计算约束 |
| --- | --- | --- |
| Codex 单次 `turn.completed` | `input_tokens`、`cached_input_tokens`、`output_tokens`、`reasoning_output_tokens` | 读缓存计入输入，推理计入输出，默认没有独立缓存写入。|
| Claude Code `result.usage` | `input_tokens`、`cache_read_input_tokens`、`cache_creation_input_tokens`、`output_tokens` | 读写缓存是独立项，三项齐全才有完整输入。推理默认已计入输出。|
| AGY | `input_tokens`、`output_tokens`、`thinking_tokens`、`cache_read_tokens`、`total_tokens` | 仅按原生已报告数和官方总数列示。缺少包含关系时不计算命中率。|
| OpenCode 的 DS 或 Kimi | `input`、`output`、`reasoning`、`cache.read`、`cache.write`、`total` | 嵌套读写可由适配器映射成 cacheRead、cacheWrite。仅对已核实的 OpenCode 2.6.7 单步事件把两种缓存与可见输入分列、推理与可见输出分列。其他版本没有已核口径时不相加。|
| Pi 归一化事件 | `input`、`output`、`cacheRead`、`cacheWrite`、`totalTokens` | 按真实执行者填写 target、模型、匿名身份与 semantics。Pi 仅作为来源，避免把同一调用再算一遍。|

兼容 `prompt_tokens`、`completion_tokens`、`promptTokenCount`、`candidatesTokenCount`、`thoughtsTokenCount`、`cachedContentTokenCount`、`totalTokenCount` 等别名。只保留允许字段中的非负安全整数。字段支持不代表实际接入，客户版本和在线证据见总体说明。不同字段定义须显式覆盖 semantics。官方 Total 保留优先级，`totalDifference` 是可复算调用中官方总数减分项合计的净差。

同一来源应使用稳定的 eventId，跨入口对同一原生调用须使用相同的 provider、account 与 callId。调用级快照不用逐项相加。结束回执优先，冲突的同级终值保留待核。跨调用的累计计数使用独立 stream、连续 sequence 及经确认的零基线。缺前一项、计数回退、重复序号均需核实。离线乱序补齐后重算，无需再次调用模型。配置导入不能把多个账户的流混作一个。

### 重放与争议

- 发起时登记的 running 固定原任务、阶段和会话。若缺少可靠起点，同一调用同级终值在任务、父级、会话、主要阶段、前后台或终态方面矛盾时，保留观察并标为 pending。受影响的根任务都提示缺口。争议关系不把同一子任务的其他调用分给无关的根。不同根复用子项名称时，不能确定归属的后代仅作待核。
- 已证实的完成时刻优先于到件时刻，补充型号或计数不把原单移到到件日。相同版本的显式完成时刻冲突时待核。旧版未标记时间来源的终值按完成时刻处理。更正时提供实际核实的计数、正确时间来源及更高 revision。
- 累计流的 stream、sequence、reset 也属于应当一致的证据。基线或重置有争议时，本次及依赖它的后续差分均待核。父级只有可推导的 Input、Output 时，也会将归一化合计与子项比较，父级不再单独加总。
- 失败、取消、超时仍可有用量。OpenCode 的可核单步 length、error 等终止记录保留允许计数，不采纳残缺回答。异常退出只在能核实单步边界和身份时为原单保留计数，未决期间单列在途，确认终态后再并入总数。相同正文重复观察时，互补字段可合并，同级冲突待核。
- `calls` 只含可归属的已结调用。inFlight 和 pending 单列。缺少可信分母时，expected 与 full 为 UNKNOWN。阶段、分组和协调占比使用同一份已结明细。已知数量并不保证覆盖全部活动。

## 读取

`query({project,scope,task?,session?,workspace?,timezone?,now?,details?})` 与 `format(result)` 无远程调用。scope 可取 default、session、task、today、week、project、overhead。默认取当前项目今日，session 仅含前台，task 与 overhead 递归包含子任务、后台和重试。today 与 week 使用调用方已授权的 workspace 项目列表，未给时仅查当前项目。其余范围只读当前项目。timezone 采用 IANA 名称，缺省跟随系统。周一当地零时为一周起点。now 供复跑使用，单位为 UTC 毫秒。

- 返回 version、scope、timezone、timezoneSource、from、through、firstAt、calls、inFlight、pending、excludedAggregates、metrics、hit、models、pools、phases 与 coordination。时间以 UTC ISO 字符串输出。details:true 附脱敏逐调用计数和来源。
- metrics 的 input、output、reasoning、cacheRead、cacheWrite、total、bytes 都含 known、covered、expected、na、full。known 只合计可核值。若包含关系不明，input 和 output 保留原生值，full 仅在适用调用全部覆盖且口径完整时给出。缺失为 UNKNOWN，明确不适用为 N/A，真零保留。未决身份和缺子项的汇总会使可靠分母缺失。
- `receiptTimes` 单列无法取得原始完成时刻、暂按到件时刻分组的条数。明细 `timeBasis` 为 completion、receipt 或 start。OpenCode 的已核单步或本地房间若返回合法完成时间，优先按其归属。
- `excludedNotSent` 表示确认未发送的登记，`excludedAggregates` 表示排除的父级汇总。无对应明细或已知子项少于父级报告时 `unverifiedAggregates` 提示缺口。子项后来追加，累计超过旧摘要时仍按子项归集。旗舰类别仅按发起时显式布尔值统计，`flagship.unclassified` 保留无标记数量。
- hit 百分比由可比调用的缓存读取之和除以完整输入之和，保留两位小数。部分覆盖的数字仅描述该子集。footer 不展示缺覆盖的命中率。
- `footer({project,session,target,model,window?,now?})` 返回 target、model、input、output、hit 与 context。只取当前会话的前台累计。上下文必须同时匹配最新观测的目标、实际模型与窗口。没有证据时显示 UNKNOWN。

## 存储边界

v1 在原有 records 表使用独立前缀，不迁移、不回填旧记录，不读取原生历史。不启用采集时旧版读取器会忽略该前缀。停用扩展或回退二进制后保留原库及用量记录。查询采用只读事务，空库返回无覆盖，不因统计创建数据库。未登记的原生 IDE 活动、未接入前的任务与其他工作区不可推算。订阅余额、窗口占比、账单金额相互独立。

### 同文重放与争议

AGY 人工回执只接收核实过的 SUCCESS 终值。先核对原任务、远端项目、会话和正文，再把同正文的数字交给原计量记录。原始正文、已采纳摘要和首次回执不被覆盖。英文别名表示同一字段。零为有效计数，缺失可由同级观测补全。逐次 snapshot 仅是进行中的调用，不与终值相加。跨调用累计读数仍用累计流。

同级终值不同，`countDisputes` 单列争议调用，逐项 `countDispute` 留痕。Pi 部件、status、show、check、counts、/usage 与命令行 JSON 显示待核。普通重放不解除。原单核实后通过 counts 增加更高的 revision，明确提供争议字段的核实值。对同一调用、同一终态的普通计量，每一类计数采用确实提供该字段的最高修订。别名归并，0 有效，空缺不抹掉上一修订。部分补充不能替代争议字段，也不会重新打开已核实的其他字段。不同模式、累计快照和含子汇总不拼接。完整更正仍兼容。采纳后计量中断时，重放会先恢复首次结果再对比新观察。程序不自动重派。仅在当前进程按项目、账本修订与时间界限缓存一份只读提示，未增加表或服务。

### RC3 的分配与总账

项目是本地调用号、事件号与累计流的命名空间。在跨项目时间视图下，若完整供应商、账号和原生调用 ID 指向同一笔账而项目冲突，保留待核。任务只能聚合同项目的明细。明确的 root 限定整条链。同名的中间步骤按根区分，缺失父记录只按已有标识统计。父子明确指向两个已知根、环或不能唯一解析的后代不分摊。真实重试有不同调用号。父级摘要只核对覆盖，从不再次加总。核对时沿用本项目在筛选前解析的根和父链，摘要范围外的同名明细不能填补缺口。时间或会话范围外的节点可以连接父链，其金额不参与当前覆盖。不足时保留已知量，并将完整总量标为 UNKNOWN。省略 root 和 parent 的摘要只声明同名根。分支摘要须给出该分支的 root 或能唯一解析的 parent。只有同名明细、没有归属声明时，即使目前只有一条分支，也不能证明它们对应同一笔汇总。核对原单后可对同一摘要用更高 revision 补全关系和计数。后续同一调用的确认修订触发重算，不能以一条无关新归属覆盖相互矛盾的发起记录。

`allocationPending` 表示目前无法安全分配的调用数，`orphanLinks` 表示没有完整父记录的链接。项目、会话、日、周与默认视图额外给出 `ledger.calls` 和 `ledger.total`，包含能独立核实金额但父关系仍有争议的调用。`unallocated` 是其中的待分配子集，已在总账内。不要把这三组数再加在一起。原 `calls` 与 `metrics` 保持原口径，可能包含父关系待定但明确属于本项目的单项。任务及 overhead 对可能属于多个根的调用只作提示。争议终值和缺明细的摘要不能填补总账缺口。

运行 `node --test tests/pi-rc3-tree.test.cjs tests/pi-rc3-receipt.test.cjs`。固定种子重排、匿名双方、迟到、同名子树、暂停后重启和触发器故障都使用独立临时目录。

同一分支的父指针可混合填写或省略根标识。先按可达根核对，再在每个根内核对实际父边，避免漏掉中间节点下的调用。若 B 的明确后代声称在 C 下，但当前只有 A 内有同名 C，则保留 B 的调用并标记 B 内缺父记录，A 及其 C 不借用该调用。若唯一的父记录本身存在归属争议，无明确根的后代随它待核。已有独立、无争议的同名兄弟可单独支撑归属。

单次调用没有 running 起点时，补录计数不代表更换父任务、根、会话或阶段。对同一终态按每个字段最后一次实际声明取值。同级双父争议仍提示双方，须在更高修订明确写入正确的 parent，后来只补数字不会复原旧争议。若要取消旧父边，明确填写 root 等于 task 并省略 parent。发起记录已明确的归属优先，多条起点有冲突时，仅可用更高修订明确确认其中一个归属。要更正前后台归属，须同时重述 session 和 background，旧版有会话但未显式标后台的记录沿用前台语义。

计数争议不会删除归属已核实的父边。争议本人的 Token 保持待核，依据明确的后代仍可计入已知数。若父边本身也冲突，无法唯一归属的后代仍不分配。补正其中一类证据不会顺带解除另一类争议。会话证据与父关系分开读取，已更正的旧父不会再收到无关的计数争议。

查询名本身对应独立根时，只计入归属该根的调用。同名子项只提供 parent 时也按该调用自己的父边解析。例中 Rosin 自用 17，子项 Glass 指向 Rosin 用 29，另一独立根 Glass 用 53。task 与 overhead 的 Rosin 均为 46，Glass 均为 53，项目总账 99。仅用量争议留在所属分支。若 Glass 从未作为独立根登记，按该中间名称仍可汇总各分支的同名子树。

## OpenCode 2.6.7 的空回复续答

`steps:1` 限制常规工具轮次。该版本在没有可见正文的 stop 后，仍可追加至多两次自动续答。参见上游 [停步判断](https://github.com/anomalyco/opencode/blob/v2.6.7/packages/core/src/session/runner/step.ts#L421-L424)、[自动续答](https://github.com/anomalyco/opencode/blob/v2.6.7/packages/core/src/session/runner/llm.ts#L507-L528)和[计数口径](https://github.com/anomalyco/opencode/blob/v2.6.7/packages/core/src/session/usage.ts)。只允许一次底层推理、或无法接受客户端内部续答时，不应授权这条路线。

- 只核对刚产生的原单脱敏元数据，禁止重新投递。一个用户任务、一次许可、一个客户端会话可能有两到三条已完成的模型记录。符合该版本完整模式时，本单标为失败 `go_continued`，不采用后续正文，不启动新任务。
- 每条计算独立计量。首条沿用本机编号，后续按原编号和顺序稳定去重。原话字节只归首条。自动续答字节无法得知时留空。模型计数和订阅扣费分开。
- 会话、消息、模型、顺序、结束状态或任一已报计数无法互证，沿用 `unknown`，不拼接跨身份记录。未能保存的原始事件流不能事后用导出内容伪造。旧单保持原状。
