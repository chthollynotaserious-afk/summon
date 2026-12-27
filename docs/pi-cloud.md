# 官方云端工作区适配

`src/pi/cloud.cjs` 复用 Summon 的客户端路径、受限子进程环境和严格 JSON 解析。命令及回执检查参考了 `37d532c` 的 `server/route.mjs` 与 `server/cloud.mjs`。任务登记、控制权、重试条件和版本归主控制器负责。适配器没有单独的任务表，也不会自动重发或转本地。

## 当前能核实的边界

| 入口 | 可执行的操作 | 仍需人工核实 |
| --- | --- | --- |
| Codex Cloud | 提交到指定环境和分支，按回执中的任务 ID 查询状态，准备好后读取第 1 次尝试的差异摘要 | 云环境实际选择的模型与档位、回复正文、撤销、原生 IDE 同线程接管 |
| Claude Code | 向已核实的既有云端会话追加一条消息，确认入队 | 会话中实际的模型和档位、执行状态、原文、撤销与控制权 |
| Antigravity Remote Agents | 给出按项目和会话打开原生交互入口的参数，核对一条手动提供的回执 | 原生界面确认目的地及权限并发送，手工传回获准正文。当前禁用自动云端派发 |

本轮仅核对了本机帮助、官方资料及合成进程。这里的“可执行”指实现了相应客户端调用或手工接口。上述云端模型任务、真实计费、额度、原生线程状态均未由这些测试证明。

## 适配器调用

`validate(route)` 仅检查本地配置，失败抛出固定原因。`send(route,{id,prompt,preflight,permit})` 需要已经登记的本地任务 ID，`preflight` 是可选的同步预检函数，`permit` 是必需的一次性同步派发许可。通过登录检查后，适配器再次核对目的地和准入状态，最后只消费一次许可。失败时按以下方式处理。

- `blocked` 表示没有发起模型任务。可查明原因，交由控制器判断下一步。
- `unknown` 表示投递无法确认。必须查原单，不能据此派发副本。
- `waiting` 表示有队列回执或查询结果，不能当成已读到原文。只有 `returned` 才能携带原文，验收另行核实版本和证据。

调用方必须为本次操作核实 `authorized:true`、`billing:"subscription"`、`noExtraCost:true`、`location:"cloud"` 和 `remote.verified:true`，对 Claude 还要核实 `creditsOff:true`。这些声明、客户端登录和额度是三件独立的事。模型或付费条件不明时不要启用。实际子进程只接收环境白名单，提示走标准输入，没有 shell 解释或用户项目文件打包步骤。客户端在独立临时目录启动，限制等待时长和输出体积。已有的远端资源及工具权限需要单独检查，不能依赖本地选项替云端实施只读隔离。

### Codex CLI 0.172.0

`remote.environment` 使用独立核过的环境 ID，`remote.branch` 指向已许可的分支。命令固定 `cloud exec --attempts 1`。Windows 按原有 Summon 路径机制设置进程级 `CODEX_CLI` 指向原生可执行文件。登录状态只认可 [ChatGPT 登录结果](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/cli/src/login.rs)，不会记录登录输出。

[同版本任务创建代码](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/cloud-tasks/src/lib.rs#L237)没有把本机模型和档位作为单独参数传给创建任务的调用。即使提供了 `-c`，也不能证明云端采用了它们。仅在人工核实 `remote.model`、`remote.effort` 与本次请求一致时开放。仍然不把请求值记录成供应商实报。

`inspect(route, remoteId)` 只查原单，不列出其他会话。[状态命令实现](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/cloud-tasks/src/lib.rs#L576)中只有 `READY` 返回 0，`PENDING`、`APPLIED` 和 `ERROR` 对应退出码 1。适配器同时检查首行和退出码，忽略任务标题。仅在 `READY` 时尝试一次 [cloud diff](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/cloud-tasks/src/lib.rs#L663)，保留字节数和 SHA-256。终端如需查看经许可的差异，可用 `codex cloud diff <原任务ID> --attempt 1`。不执行 `apply`。无差异不表示没有回答，差异也不能充当回答。

### Claude Code 2.1.336

`remote.session` 限已核实的 `session_…` 或 `cse_…`，`remote.model` 和 `remote.effort` 要与已确认的会话设置一致。使用 [官方账号状态](https://code.claude.com/docs/en/cli-reference) 核实第一方 Pro 或 Max 登录。当前适配器仅支持这一范围。

[官方云端追加说明](https://code.claude.com/docs/en/claude-code-on-the-web#send-follow-ups-from-the-cli)允许从标准输入提交到既有会话并取得入队信息。适配器校验 JSON 成功标记及所有返回的会话 ID 和链接，不创建新云端会话。需要到目标云端会话核对后续状态。

### Antigravity CLI 1.6.4

[Google Remote Agents 文档](https://antigravity.google/docs/remote-agents/#current-limitations)列明远端模式不支持 `--print`，项目未找到时可能回落到默认项目，远端权限也单独设置。因此 `validate` 拒绝远端自动派发，`send` 返回 `agy_remote_print_unsupported`，不会启动 CLI。

对既有 `remote.project` 和 `remote.conversation`，`agyHandoff(route)` 返回交互命令的参数数组。它不会自行启动客户端。使用 `manual:true` 的手工接力路由时，在 Pi 显式登记本次交接，保留本地任务 ID。已整家接管期间不能在 Pi 新建交接单。进入原生界面后先查项目、会话、模型、档位、资源和远端权限，再决定是否发送。有项目回退提示立即停止。不要使用“最近一个会话”替代原会话 ID。

仅在人工核实原任务后，可信入口可以用 `agyReceipt(route, rawJson, {confirmed:true,id:本地任务ID})` 检查手动整理的单条回执。此接口只做解析，不创建任务或改变账本。示例中的所有值均为合成材料。

```json
{
  "localId": "local-1",
  "project": "project-1",
  "conversation_id": "thread-1",
  "status": "SUCCESS",
  "response": "本次获准的原文",
  "usage": {"input_tokens": 7, "output_tokens": 0}
}
```

RC2 在交接登记时保存原生项目标识的摘要、会话、型号和档位，用于本机入站核对。撤去派单许可、移除路线或暂停后，仍可对这张原单执行 `agy-receipt`。对于缺少入站快照的旧单，保留原始路线定义即可核验，无需重新启用。项目、会话或原任务不一致即拒绝。手工报告的型号单列，不把它视为已核实的供应商实报。

同一回执重复导入不再次采纳正文，不同正文被拒绝。正文一致而计数不同时，保留第二份计量证据，显示用量待核。核实后通过 `counts` 提交更高 revision 和已核实的争议字段。完整数字仍适用，补录其他字段不能消除争议。未确认的交接显示在途，不表示一定已在原生端执行。明确未发可用 `observe` 登记 `not_sent`，重试入口见 [USAGE.md](../USAGE.md)。

缺少精确读数时省略 `usage`。解析器只保留白名单中的非负整数，不接收历史文件、整段会话或授权信息。手工回执保留 `receiptSource:"manual"`，无法凭此独立证明供应商实际选择的模型和计费情况。

## 复验

在仓库根执行 `node --test tests/pi-cloud.test.cjs`。测试包含合成命令注入和独立 Node 子进程，覆盖标准输入、登录状态、一次性许可、错误目的地、撤权、回执身份、未知送达、原单状态、差异摘要与手工回执。未调用真实模型，不消费供应商订阅。

### 绑定、恢复与授权交接

RC3 继续使用原生客户端与经核实的会话 ID 一起标识目的地。AGY 的项目名可为别名，且 [Google 官方文档](https://antigravity.google/docs/remote-agents/) 说明错误名称可能回落到默认项目。项目名、路线名、配置路径、工作目录均不能证明是另一个会话。Claude 的会话与 AGY 的同号独立。[Claude 官方说明](https://code.claude.com/docs/en/claude-code-on-the-web#send-follow-ups-from-the-cli) 只承诺对已知 ID 追加和入队。Codex 新任务以环境与分支互斥，查回仅限已登记的任务 ID。配置恢复允许新单只读查回时同一目标的路线改名与 JSON 字段重排，旧单仍可用原配置。派发和重试继续核对原指纹。

`project` 是严格区分大小写的固定本地 ID。Windows 配置或账本路径的大小写、相对拼写和盘符不能替代这个 ID。所有入口指向同一物理账本。旧版保存的项目摘要视作绑定版本 0。Pi 状态只向绑定双方显示版本。就绪检查、正式接管、预留、领取、许可、查回、回执与采纳都校验原归属。手动 take、release 仍是整个客户端的控制权，释放控制不会转让原生会话。

若确实需要在两个项目之间转移同一原生目标，先核实有权操作，并在原生端确认旧上下文已经清空、没有在途或手工占用、编号和目的地正确。不能确认时改用新的空会话。以下是脱敏示例，只有在两个入口均获准时才执行。

1. 原项目在 Pi 查看 `/summon status`。假设路线 remote、当前绑定版本 0，执行 `/summon release-session remote next-project 0` 并核对指纹和项目。进入待接收状态，所有人停派。
2. 指定项目在同一账本使用相同原生目标，核实后执行 `/summon bind-session remote 1`。旧项目在对方接收前也可用同一操作撤回。两方并发时至多一个成功，成功后版本为 2。不得复用旧版本。
3. 再看 status。交接仅更新本地绑定，不清空供应商的历史，也不替代原生权限核查。旧结果保留在来源项目，不迁移正文、记忆、用量或未结任务。交接前的候选与旧重试票据失效。真实服务端隔离仍需在获准环境验证。

用 `node --test tests/pi-rc3-binding.test.cjs` 复跑并发、绑定变更、旧格式及回退。
