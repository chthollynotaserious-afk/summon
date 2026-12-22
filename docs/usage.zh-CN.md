# Summon 后台 CLI 手册

在仓库根目录运行 `node src/background.cjs <动作>`。

## 云端派单与本机迁移

先运行 `npm ci --prefix server --ignore-scripts`。MCP 的 `dispatch` 和 `node src/background.cjs dispatch` 使用同一组字段。每次显式指定 `action`。从标准输入传入下面一行即可离线检查，不会启动 CLI 工作进程。

```json
{"action":"plan","id":"review-01","target":"claude"}
```

返回 `blocked_by: "verify_cloud_destination"` 表明缺少已核实的目标。补全目的地后继续用 `plan` 检查。它只检查输入和本地占位，无法确认实际计费。使用稳定的 `id` 和下表对应的 `remote` 字段。

| target | remote 中需要核实的内容 |
| --- | --- |
| claude | 已有云端会话的 `session`。追加消息可能无法读取历史，实际模型和档位以服务端为准。 |
| agy | `project`，可选已有的 `conversation`。模型用 `gemini-4-neon-<effort>`，后缀与档位一致。 |
| codex | `environment` 和 `branch`，需要 ChatGPT 登录。 |
| codespaces | 已运行的 `codespace`、`repository`、40 位 `commit`、`suite`（head、node、python 或 npm）。需要 gh、已有 SSH 配置和支出硬限制，分别核实 `existing_ssh` 和 `spending_blocked`。仅对可信提交运行已授权的测试。 |

模型任务另传 `prompt`、`model`、`effort`、`mode`。仅在授权、目标和费用均已核实时设置 `authorized=true`、`remote.verified=true`、`no_extra_cost_confirmed=true`。Claude 还要确认额外用量和自动充值关闭，设置 `credits_off_confirmed=true`。确认后用 `action=send` 发送一次。省略动作也可能发送。用原 `id`、`target` 和 `action=status` 查本地记录。状态未知先核实原单，不自动转本机。

本机房间发送、临时任务和续聊也需要费用确认。省略 `remote`，按实际依赖指定 `local_reason` 为 `local_files`、`local_runtime`、`hardware`、`local_session` 或 `offline_only`。项目规则可先用 `project_preview` 预览，再把返回的 `pin` 作为 `project_pin` 与原规则一起发送。

### 监控与回收

- 运行 `node server/monitor.mjs`，打开 http://127.0.0.1:47631/ 。面板仅监听回环地址，约 30 分钟无人刷新后退出。MCP 的 `monitor` 读取本机账本，`monitor_observe` 记录经核实的元数据。Claude 上限 5（Goal 1、Team 2），AGY 上限 2（Goal 1、Swarm 1）。`allocation` 预留名额，不会开启供应商模式，其他设备独立运行的任务需另行核对。
- 可用 `SUMMON_QUOTA_DIR` 指向独立采集器输出的 `quota.json` 和 `fetch-state.json` 所在目录。默认读取账本目录下的 `quota`。缺失或过期时不要推算可用额度。
- 可选扩展需要在 Chromium 浏览器中手动加载仓库的 `CloudWatch` 目录。它读取已打开的 Claude Code 和 Antigravity 页面的可见指示信息，把会话标识摘要与状态元数据发到本机面板。页面结构或权限变化会影响显示，不能据此确认最终交付。
- MCP 的 `claude_cloud` 支持 `list`、`track`、`append`、`status`、`observe` 和 `collect`。核实最终回复后，可用 `node server/drive-collect.mjs "<已挂载的绝对目录>"` 校验 ZIP。标准输入要求原会话、私有文件及其父目录元数据和独立固定的 SHA-256，格式见[收件测试](../server/drive-collect.test.mjs)。需要 Python 3，命令不联网、不解压到工作树，也不会代替人工验收。

## Lead 的工作方式

除 `list` 外，每次从标准输入传一个 UTF-8 JSON 对象。先核对已有成果和有效授权。新通话先 `open`，后续动作均带返回的 `room` 和 `revision`。只在当前任务确有权限时传 `authorized=true`。

| 动作 | 关键字段和行为 |
| --- | --- |
| `open` | 需要授权。默认纯文字。材料用 `files` 数组，每项含 `file`。抽帧改用单个 MP4 的 `file`，可指定 `fps` 或 `seconds`，最多 20 个位置。原视频与音频分别用 `include_original`、`include_audio` 明确授权。 |
| `find` | 需要授权。传拟派单字段，可省略 `id`。只查相似成果，不启动模型。 |
| `send` | 需要授权。一次选一个 `target`，取值为 `codex`、`claude` 或 `agy`。传稳定的 `id`、`model`、`effort`、`mode`、`prompt`。模式为 `raw`、`engineering` 或 `creative`。用 `include` 选文件别名，用 `feedback` 选同版有效回执 ID，默认均为空。 |
| `status` | 查每轮进度、所选材料、反馈来源和回执摘要。派发端返回 `queued` 后可退出。相同请求复用原 ID，冲突与未确认任务均不自动重派。 |
| `result` | 需要授权和 `id`。仅在结单前按需读取仍然有效的原答。不得把未经核实的回复直接当作最终结论。 |
| `stop` | 需要授权和 `id`。中止该轮本地执行，作废该轮及引用它的后续反馈。 |
| `close` | 需要授权。传最终结论 `conclusion`、依据 `basis` 和采纳的回执 ID 数组 `adopted`。只留必要判断，禁止复制私密正文。执行中或结果未确认时拒绝结单。 |
| `trace` | 读取结单记录。若 `current=false`，该单所属工作已换版或被接管。复用前仍需检查当前原件和要求。 |

每次派发只启动一个隐藏的临时执行进程。没有常驻服务、自动转发、固定轮次或失败后换模型。Lead 已做过的工作无需再叫同一家重做。请求正文和一次性票据不进命令行参数。

## 避免重复做工

同一目标再次开单时，把之前返回的 `work` 原样传给 `open`，用当前材料重新计算版本。改向后须更新 epoch。同一工作版本、材料版本、选中附件、引用和模式下，优先查本模型，再查其他模型及档位。查看 `candidate.cross_model` 和 `candidate.source` 判断来源。独立盲审用 `blind=true` 跳过跨模型提示，不带反馈和交接。每个范围最多保留最近 32 条候选索引。中文和中英混合的部分近义词、语序及礼貌用语可匹配。评分是规则分级，复杂改写仍可能漏检。

- `send` 自动检查。精确重复仍返回 `duplicate`。返回 `review` 时尚未启动模型，查看 `candidate` 对应的 `status`、`result` 或 `trace`。同一单内还在执行的工作应先等原回复。
- 结单后只保留采纳项的检索特征、指纹及必要的决策信息。复用前核实原始要求和实际产物。若需独立复核，把刚核对过的 `candidate` 放入 `reviewed` 再发。状态变化必须重新核对。相似命中不会自动采纳或触发写操作。
- 0.7 的同模型索引可沿用，跨模型索引从 0.8 新单开始。更早的结单通过 `trace` 查阅。工作范围、材料或引用变化后，不把先前的命中当作新单依据。

## 受限子任务

在 `open` 可用正整数 `budget` 限制本单所有派发次数。父任务 `send` 可附 `children`，例如 `{"limit":1,"allow":[{"target":"claude","model":"opus","effort":"medium"}]}`。父任务返回后，Lead 根据实际缺口或其建议，用新 ID 发送子任务，附 `parent` 父任务 ID 和 `step` 稳定步骤名。Lead 负责核对每次授权，Claude 仍核对本对话订阅条件。

只允许一层，每个父任务最多 8 次。子任务只能选父单已选文件、父答及父单可见反馈。撤销父任务会使子任务及引用失效。已占用的步骤及次数不因撤销返还。上限按派发次数计算，不保证实际 Token 或费用。模型不持有派单密钥，原生子代理和绕开 Summon 的调用不受此账本控制。

## 换人或中断恢复

用 `handoff` 带 `expected`（首次为 0，此后为当前序号）、`done`、`verified`（已验收的回执 ID 数组）、`remaining`、`avoid`。交接内容只写允许下一家看到的摘要。保存后暂停新派发。重新启动后从 `list` 找到房间，用 `recover` 查看摘要、未决工作及回执。待核操作先对账。状态为 `ready` 时，Lead 选择接手者，用新 ID 和 `resume` 当前序号发送。一次只能领取一回，引用的原回执撤销后续接结果也会失效。新版本工作不得沿用旧授权。结单后只留交接摘要指纹、序号和接手任务 ID。

## 实施候选

1. 用 `raw` 给执行者提供获准的文本文件，要求只回 `{"edits":[{"name":"asset0.js","text":"完整文件内容"}]}`。执行者只交付内容，Lead 核验并指定路径。改稿中同一对象的字段名在转义解码后必须唯一。重复字段会让 `stage` 拒绝暂存并保留原回执，不自动重派。文件正文里的 JSON 示例不受此限制。
2. 用 `stage` 指定任务 `id`、从 `status` 取得的结果 `digest`、工程绝对根目录 `source` 和 `paths`。例如 `[{"name":"asset0.js","path":"src/main.js"}]`。新增文件用 `new-` 开头别名和 `create=true`。最多 24 项，每项 64,000 字节，总计 512 KiB。只自动检查 JSON 和 JS 系列文件的语法，其他类型标为 unchecked。
3. Git 工程用独立的 detached worktree，仅写入选中文件，不检出整仓。按宿主要求关联到当前对话。非 Git 使用本地临时目录。使用 `draft` 加任务 ID 取目录，不能依赖临时目录永久存在。用 `verify` 加 ID、结果 digest、`candidate` 候选编号复核原件和候选。结单后也必须提供同一回执的输出摘要。归档缺少该摘要时仍可查看 `trace`，但无法通过复核。仅验内容一致性，功能验收由 Lead 在获准环境完成。不会执行模型提供的命令或自动合入。
4. 候选写入中断时先核实原进程已停止，`recover_draft` 加任务及候选编号、`verified_idle=true` 可恢复完整回执。没有回执时必须先检查残留，`inspected_partial=true` 仅解除占用，不清理残留。结单保留候选供复核。另行确认清理范围后，用 `discard` 加任务及候选编号清理未变化的副本。原件和用户改动不自动删除。

## 接管和留痕

- 可在 `open` 传入已有的 `work`，默认用 room 作为 work ID，初始 epoch 为 0。整单改向或接管用同目录 `work.cjs`。先传 `id` 和 `action=status`，再带当前版本 `expected` 和授权执行 `revise`、`takeover` 或 `handback`。交还后按新 work 引用补缺。遇到中断先查原记录，只有人工确认遗留工作已停止，才能在交还时声明 `verified_idle=true`。
- 默认账本位于 `~/.summon/rooms/room.sqlite`，测试可用 `SUMMON_ROOM_HOME` 隔离。后台记录与旧窗口记录分开。结单前材料与回复临时保留，中断后用 `list` 找回并处理。结单在同一个事务中删除临时正文和材料副本，保留决策、任务 ID、所选反馈、模型、时间、状态、文件及结果指纹等回执。没有定时清理进程。
- 回执分别标注附件传递、抽帧时间、工具读取线索及未验证的理解能力。供应方没有提供的模型、档位或用量不能推定。停止本地进程或清理本地记录都无法证明供应方已停止或删除。
- 只走授权的订阅。Codex 要求 ChatGPT 登录，Claude 要求同一主对话确认 Usage credits 和自动充值均关闭并传 `credits_off_confirmed=true`，AGY 设置 `useG1Credits=false`。不开放终端、生成权限或默认转发。Claude、Codex 请求临时会话，AGY 只对本单目录与会话 ID 均吻合的记录尝试清理。

## 付费生成

本版本不提供付费生成、生成审批或模型可调用的房间工具。`preview`、`approve`、带 `generation` 的 `send` 和带 `ops` 的派单都会被拒绝，普通 AGY 对话（含 Neon 模型）不受影响。旧版本留下的生成记录仍可在 `status` 和 `trace` 的 `generation` 字段查看。带 `room`、`revision`、`operation_id` 和授权可执行 `revoke`：尚未交出的授权随即作废，已交出的记录只留撤销痕迹，无法远程取消。`refresh` 只返回本地记录并标注 `refresh: unavailable`，不联系供应方，不关联任务号。未确认完成的记录不能采纳或引用，也不释放已占用的名额。
