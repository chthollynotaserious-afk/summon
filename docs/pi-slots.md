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

使用项目级启动环境。SUMMON_PI_LEVELS 是按模型 ID 索引、从低到高排列的已核实档位 JSON。Work 锁第一项，triage 锁第二项且仅允许 opencode-go/kimi-k3.2-flash。不能用 default 代替。实际使用前独立核对该版本、模型及订阅支持的档位，未知就不启用。以下仅为离线替身的示意值。

~~~powershell
$env:SUMMON_PI_LEVELS='{"opencode-go/deepseek-v4.1-flash":["low","high"],"opencode-go/kimi-k3.2-flash":["low","high"]}'
$env:SUMMON_PI_TRIAGE='替换为已核实的项目ID'
~~~

重启隔离的 Pi，使用已有、已启用且 effort 匹配的路由别名。

~~~text
/summon slot set triage desk
/summon slot set work isolate
/summon slot
~~~

- 普通原话先经本地确认再问诊。分类回执不授权执行。含糊、超时或格式错误停止转交，核对原单。讨论只给 Lead，留计量记录，不能挂执行子单或验收。简单交付交 Work，复杂任务交 Lead，均需再次确认。分类不可靠时可直接用明确命令。启用档位后 /work 走固定 work，其他点名命令仍是独立接口。
- /summon pause 只暂停新派发。/summon stop 或直接输入“急停”暂停项目并请求中断本机运行中的 Go 客户端。加主单或子单号只影响该任务组。请求不经问诊或 Lead。远端、其他客户端和子孙进程是否停止须另核。中断后按 UNKNOWN 查原单，不凭进程退出重发。/summon resume 解除暂停，不重放原话。
- 同目标返工用 /summon revise #2 完整原话，用户确认后在原预算内最多两次，旧版本失效。岗位模式只接受相同原话。不同任务的语义是否相同交 Lead 判断。反审按风险、分歧、证据缺口或明确要求展开。普通结果看可复验证据，复杂结果由主负责人综合，执行者自报不足以通过。当前只允许隔离文本，不提供付款、删除、外发或写回能力。持续研发仍依赖已获授权的外部宿主。
- 关停时先停止受理、核实所有未决单、保存并关闭已结任务。退出全部写账本的进程，冷备份原目录。清除本次进程环境变量，换回原源码及其配套的升级前隔离账本。不要让旧版读取仍在运行的新单，也不要覆盖新版证据。

## 临时加入 Work

默认 work 继续给 DS。临时加入只增加一个 work.<目标> 岗位，沿用项目已有的订阅、只读、额度、路线白名单和一档限制。Desk 仍是 Kimi K3.2 Flash 二档。只提到“AGY 五小时后额度补满”不会产生授权或修改真实额度。问诊已开启时，可说“授权 AGY 加入 Work，仅限下一项使用它的任务”。第一步只同意问诊，第二步核对实际路线、模型、档位及范围，确认后仅登记岗位。Kimi 不能自行授权。未指定时，提示词要求建议 next。多条路线匹配时改用显式路线 ID。

例如已核准本机一档路线 neon-low（模型 gemini-4-neon-low，档位 low），并配置 SUMMON_PI_LOCAL_AGY 和该模型的 SUMMON_PI_LEVELS。中档 Lead 的配置不能直接拿来做一档 Work。以下是独立命令示例，授权范围四选一。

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
