# Pi 岗位切换与问诊

仅供本机预发布审核。默认不开问诊。沿用原有项目、路由白名单、订阅校验、只读环境、任务预算、SQLite 账本和 Pi 命令。无新增服务、依赖或固定编制。未开启问诊时，普通自然语言仅提示可用命令。显式点名用 @目标 正文，发给当前焦点用 /summon ask 正文。

## 先离线复验

在 Windows 的独立源码副本中，按 [本机复验](pi-release.md) 安装锁定依赖、隔离临时目录并关闭真实派发。执行以下命令。

~~~powershell
node --test tests/pi-slots.test.cjs
node scripts/pi-slots.cjs
~~~

第二条在临时目录编译替身，实际启动 Pi RPC 和独立 CLI 进程。假环境 fixtureA 和 fixtureB 共享程序与模型名。测试从收件文件核对原话，从模拟回执核对归属。问诊和 Work 也使用替身。没有外部账号认证结论。

## 绑定与手动交接

仅在核实环境、授权、工具权限和费用后使用真实路线。下例假设配置中已有 A、B 两个独立 Codex cloud 路线，分别指向不同的已核实 remote.environment。命令中的数字用 status 查到的本项目实际单号替换。close 需要本地交互确认。

~~~text
/summon slot set lead A
/summon run lead 核对样例的可行性
/summon status
/summon check 1
/summon close 1
/summon slot set lead B
/summon slot
/summon run lead 对第二份样例给出建议
~~~

- 仅调整同一项目、同一真实或演示环境内的岗位指针。受理与切换共用原账本事务。选中的别名、请求的模型与档位以及绑定摘要留在原单。每单独立启动。别名和请求参数不能证明远端实际身份、档位或扣费。
- 受理、启动、运行、等待、未决、子单未收齐及待验收均阻止切换。先核实原单再操作。相同绑定不重发，失败不排队。确认取消才可释放。主单 close 释放整组，不给通过。需要验收时应先 verify 和 review，通过后释放。岗位子单只提供证据。旧版待办先在原版本结清。
- 需要增加成员时用 /summon slot set review.a C，再用 /summon join 2 review.a 核对给定证据。可同法添加 lead.b、work.dev 等。join 的参数须包含该成员获准接收的必要材料，不转发整段聊天。子单最多并发两份。只有主 Lead 下发的这组任务可以挂成员。用 /summon slot drop review.a 移除空闲成员。按路由会话排除自审，实际人员与证据来源独立性另核。
- Pi 控制的是经 run 或问诊转交的 Lead。已打开的外部 Codex 主会话由其宿主掌控。先结清并保存交接，退出旧会话，用宿主支持的独立配置打开新会话，核实环境后只交接已准许的摘要。本机未找到可核实的 CC Switch 隔离接口。拒绝标记 globalSwitch 的路线。无法拦截其他程序修改共享登录态，不能用外部全局切号模拟隔离。

## 问诊和执行

自然语言的条件、实施权限与反审要求由 Kimi 判断。核对问诊回执后再确认。Lead 可附 `limits`，其中 `mixed` 表示先验证，`noBuild` 禁止自研，`existingOnly` 只用现有能力，`independent` 要求独立复核，`reviewers` 指定复核者。只传适用的 true 字段或非空名单。名单不触发派单。一次性无人值守遇到附加限制时保留问诊单并停止，避免超出预授权。旧单缺少范围时须由操作者用 `/summon verify 编号 --work 原话` 确认实施权限并核对原话指纹。

### 成员模型和思考等级

在桌面成员行点击模型名或思考等级。先核对 CLI、profile、供应商及计费来源，再选择模型和等级，一次应用。切回以前用过的型号时，界面显示该配置上次保存的值。滚动别名跟随客户端，只有回执中的完整 ID 能说明本次报告的具体版本。

- 客户端清单、全局目录、手动配置及缓存会分别标识。清单无法证明当前订阅、余额或用量。下架或失效的选择需要重选，离线时保留原记录。已有原生会话、固定 Windows 映射和远端授权需单独核实。
- 「推荐 / 重置思考等级」显示客户端声明的建议和默认值。确认单个或全部成员后，清除当前模型的手动等级，调用时省略该参数。只有带等级的完整 ID、缺少基础型号的客户端需要手选。未决授权、值守、协作组、暂停待恢复的任务和自由讨论先收尾。
- OpenCode 保留 provider/model 和原生 variant。DS 和 Kimi 的选择分别保存，共享 Go 额度，继续检查岗位、订阅、有效期和禁止余额扣费。其他 provider 要有独立确认的预设。
- 自定义客户端的授权层级 tier 只决定可用岗位。固定参数、用户确认的模型和实际回执分别核对。新增预设会显示完整程序与计费范围，确认后才更新本地清单。外部 CLI 的全局配置不变。

SUMMON_PI_LEVELS 只标记启动方按型号明确列出的历史选项，不按序号选择。以下为离线示例，真实账号只填写当前程序、供应商及模型支持的值。

~~~powershell
$env:SUMMON_PI_LEVELS='{"opencode-go/deepseek-v4.1-flash":["low","high"],"opencode-go/kimi-k3.2-flash":["low","high"]}'
$env:SUMMON_PI_TRIAGE='替换为已核实的项目ID'
~~~

重启隔离的 Pi，使用已启用且获准的路由别名。

~~~text
/summon slot set triage desk
/summon slot set work isolate
/summon slot
~~~

- 普通原话先经本地确认再问诊。分类回执不授权执行。含糊、超时或格式错误停止转交，核对原单。讨论只给 Lead，留计量记录，不能挂执行子单或验收。简单交付交 Work，复杂任务交 Lead，均需再次确认。分类不可靠时可直接用明确命令。已绑定 Work 时，优先使用 /summon run work 原话。
- /summon pause 只暂停新派发。/summon stop 或直接输入“急停”暂停项目并请求中断本机运行中的 Go 客户端。加主单或子单号只影响该任务组。请求不经问诊或 Lead。远端、其他客户端和子孙进程是否停止须另核。中断后按 UNKNOWN 查原单，不凭进程退出重发。/summon resume 解除暂停，不重放原话。
- 同目标返工用 /summon revise #2 完整原话，用户确认后在原预算内最多两次，旧版本失效。岗位模式只接受相同原话。不同任务的语义是否相同交 Lead 判断。反审按风险、分歧、证据缺口或明确要求展开。普通结果看可复验证据，复杂结果由主负责人综合，执行者自报不足以通过。当前只允许隔离文本，不提供付款、删除、外发或写回能力。持续研发仍依赖已获授权的外部宿主。
- 关停时先停止受理、核实所有未决单、保存并关闭已结任务。退出全部写账本的进程，冷备份原目录。清除本次进程环境变量，换回原源码及其配套的升级前隔离账本。不要让旧版读取仍在运行的新单，也不要覆盖新版证据。

## 临时加入 Work

默认 work 继续给 DS。临时加入只增加一个 work.<目标> 岗位，沿用已有的订阅、只读、额度和路线白名单。临时岗位需要确认模型控制范围，旧授权不会自动扩大。只提到“AGY 五小时后额度补满”不会产生授权或修改真实额度。问诊已开启时，可说“授权 AGY 加入 Work，仅限下一项使用它的任务”。第一步只同意问诊，第二步核对实际路线、模型、档位及范围，确认后仅登记岗位。Kimi 不能自行授权。未指定时，提示词要求建议 next。多条路线匹配时改用显式路线 ID。

例如已有获准的本机路线 neon-low，且实际清单包含相应的完整 ID。原 Neon 范围仅允许 Neon 系列，其他系列另需明确的本机型号授权。任意路线都要先通过程序指纹校验。以下是独立命令示例，授权范围四选一。

~~~text
/summon slot grant neon-low next
/summon slot grant neon-low #12
/summon slot grant neon-low +90
/summon slot grant neon-low manual
~~~

- next 在事务中绑定首次成功占用该岗位的任务，重启仍有效，不转给其他任务。已有 Lead 主单请用实际编号替换 #12，仅能通过该单 join。+90 为预览时起算的 90 分钟，也可写带时区的 ISO 8601 截止时间。manual 持续到撤销。额度重置时刻不自动成为截止时间。
- `/summon slot` 查看 grant.scope、grant.state、grant.task 和 grant.until（毫秒时间戳，按范围提供）。使用 `/summon run work.agy 原话` 或 `/summon join 12 work.agy 原话`。没有新增自动派单。默认 /work 仍走原绑定。
- `/summon once` 预览会列出空闲的临时 Work。主 Lead 可在原派工 JSON 加 worker 指定其中一个岗位名，默认仍用 work。未预览、授权变更或已失效则不向该岗位发送，也不静默改派。问诊返回授权建议时 once 停止，不能自己批准。原有调用上限不变。
- `/summon slot revoke work.agy` 即使在忙也可撤销。创建任务、领取、发出前都检查授权。已获发送许可的任务可收尾，不能据此再开单。到期或撤销后保留原记录，核对并结清后用 `/summon slot drop work.agy` 释放空位，再次加入要重新确认。只撤销这个临时岗位，不修改其他岗位或账号级授权。

## 本地 AGY Lead 与单次自动交接

本地 AGY 的额外开关 SUMMON_PI_LOCAL_AGY 必须等于项目 ID。沿用前述全局和项目授权检查。仅给已经核实的只读订阅路线使用。示例路由对象如下，示例自身不能开通账户或取代授权。

~~~json
{"id":"neon","target":"agy","location":"local","model":"gemini-4-neon-medium","effort":"medium","tools":["text"],"billing":"subscription","authorized":true,"online":true,"readOnlyVerified":true}
~~~

在前述 desk、isolate 已就绪时，将 neon 加入已授权白名单，在原 Pi 窗口执行下面两条命令。Lead 每次调用均新开临时会话，复用已有 relay 的严格权限与关闭额外积分设置。沿同一任务号传递明确材料，不复制原生会话。

~~~text
/summon slot set lead neon
/summon once 请统筹只读核算。先由 Work 计算两件单价 30 的物品八折后的金额，再由 Lead 核对。
~~~

当前源码的 [按需调度与调用记录](absorb/dispatch-on-demand.md) 覆盖无关岗位忙碌的情况。仍要配置 Kimi、本地 AGY Lead 和 DS Work。Lead 忙时可预览问诊后直达 Work，Work 忙时可预览问诊后由 Lead 直接答复。需要占用中的岗位时返回 `HOLD`，查原单再决定如何继续。没有可用路径或拒绝确认时，调用数为零。

once 需要启动前一次性确认可用路线和原文，最多问诊一次、Lead 两次、Work 一次。只允许这一条文本任务。Kimi 可以拒绝、澄清、只讨论、直达 Work 或交 Lead。Lead 可直接答复、挂起，或给出验收条件和一份 Work 指令。派工后由同一岗位依据实际回执复验。模型只能提出内容，不能改岗位或开放额外调用。需要独立反审时 HOLD，等待另行授权。原有 run、join 和默认路径不自动启动这个流程。

无人值守限已明确授权的一单。宿主可使用现有 command(runtime, args, confirm) 接口，把启动授权绑定到预先审核过的原文、项目及路线。禁止对任意输入一律同意。未收到授权、票据不明、格式错误或中断时不自动重发。用 /summon status 和 /summon show 编号 查原单，核实后再决定处置。一次性文本答复完成后释放岗位。PASS 只表示 Lead 对文本的裁决，产品验收仍走原来的预审测试和人工确认。不启用定时器、后台驻留或定时换岗。AGY 补满福利的对照实验只用于观察问诊建议，未接入实际额度调度。


## 按任务申请原生工具

纯讨论使用原有文本通道。需要查阅源码时，在项目窗口用相对路径说明范围。把下面的文件和岗位换成本项目的实际绑定。确认单列出接收方、文件、权限、最大调用次数和到期时间。客户端会向模型发送授权范围内的内容。请先排除私人资料、凭据和不适合交给该供应商的文件。

~~~text
/native read work | src/example.js | 核对函数返回值
/native execute work | src/example.js | 修改示例函数，保留对外签名
/native apply #12
/native undo #12
/group read src/example.js | DS 盘点源码，Claude 设计最小方案，Codex 独立验收
/group execute src/example.js | DS 修改函数 [fallback=review]，Codex 独立验收
/group GROUP_ID apply
/group GROUP_ID undo
/group GROUP_ID revoke
~~~

- 单人和组队都使用所选项目里的文件快照。副本仅含所列文件，证据按行号与唯一原文片段核对。多个文件用逗号分隔。只读任务用星号时，最多选择 32 个文件、合计 768 KiB。漏选文件时请直接列出相对路径。隔离副本不具备完整项目的构建环境。
- 组队修改使用现有项目授权和日志，最多 12 个文件，材料还受原有长度限制。成员只在副本内操作，实际差异会留在本地记录。原件写回先单独确认，文件变动时拒绝写入。组队审核看写回后的版本，退回和撤销仍沿用项目事务。工具成功、源码片段匹配和功能验证分别记录。
- 原生权限仅限本次任务，最长一小时。组队可用 revoke，急停用 STOP。已发送的内容无法撤回。状态未知时先查原单。账号切换、指纹改变、过期、撤销或不受支持的客户端需要重新核实。
- Windows 固定版本的 Codex 使用限制读写范围的命令沙箱，Claude 使用受限的内置文件工具，OpenCode Go 使用仅允许指定提供方与文件工具的独立配置。通用 OpenCode 目前仅有只读调查适配。AGY 的工作区权限未核实，保持拦截。原生搜索和 Lead 插件需要另行确认，普通讨论或组队不会继承。
