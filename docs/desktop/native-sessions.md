# 原生会话控制 / Native sessions

**1.1.0-rc.4 源码构建**。rc.2 发布包尚未包含。界面里先看「会话」的实例和岗位，再核对原生客户端里的会话 ID。选择「实时插话」时，必须看到同一会话、同一回合的接收确认，随后才是该回合结束。原生客户端会使用已有上下文，有可能向其服务商发送数据和消耗订阅。

## 六项能力矩阵

以下实测环境为 Linux x64，原生 CLI 进程使用临时配置和合成项目。Codex 与 Claude 的服务端由回环地址上的离线程序模拟。未测试真实账号、IDE 插件、Windows 真机或实际计费。所有平台都不自动排队、重试或在插话失败后改成新一轮。

| 来源 | 发现与空闲接续 | 外部运行中 / Summon 发起 | 排队与中断 |
| --- | --- | --- | --- |
| Codex CLI 0.180.0 | 通过同一 app-server 过滤项目和 profile。已加载的空闲线程可以开始下一轮。原进程退出并交接后还可用独立 stdio 恢复。 | 已运行服务和独立恢复进程都验证了同轮插话。外部实测使用受控的本机传输桥，默认 daemon proxy 仍待本机核验。普通独占终端未必开放控制通道。 | 不排队。显式中断匹配回合已用协议替身验证。STOP 只对 Summon 发起的回合请求中断。 |
| Codex IDE | 仅当 IDE 使用同一个已核验、可多客户端接入的服务及同一配置根。无共享端点时请在原窗口操作。 | 协议与已测 app-server 相同，未实测 IDE 实例。 | 未核验，不能据此推断可排队或中断。 |
| Claude Code CLI 2.1.358 | 实测 `agents --json --cwd` 发现活跃客户端。原进程退出后，已核验本地记录并用 `--resume` 在同一 ID 续聊。 | 活跃外部写入时禁用。Summon 的单次恢复进程也不接受同轮插话。 | 实测 stream-json 另起一轮，未接成插话。STOP 可结束本机恢复子进程，原生状态需另查。 |
| Claude Code IDE | 仅尝试识别同一 profile 中有明确项目归属的 CLI 兼容存档。IDE 单独存储或仍在写入时不可接续。 | IDE 实例未测。没有可信的外部同轮控制证明。 | 未提供。 |
| Antigravity CLI 1.6.4 | 实测 ACP 初始化声明 list、load、resume。匿名 `session/list` 和 `session/resume` 均返回 -32000。授权后列表仅有样本验证。 | 仅展示匹配的会话，不允许控制。ACP 没有证明原轮 ID、独占写入或受限沙箱。可在 AGY 自己的界面选择恢复。 | `--input-format stream-json` 的帮助说明每条消息各起一轮。无已核验的外部中断。 |
| Antigravity IDE | 未核实 IDE 是否共享 CLI 的会话或允许附着。实际请回原 IDE 查看。 | 没有经验证的入口。 | 未提供。 |

## 如何安全试用

1. 先跑下方离线测试。真实接入时，先在原生客户端单独核实账号、订阅、只读权限、沙箱和所选会话。只用信任的项目、客户端及扩展。个人目录中不要混放多个账号。会话控制独立于[只读记忆](native-memory.md)，不会授权读取记忆文件。
2. 沿用[项目外 CLI 清单](../absorb/cli-hotplug.md)。入口、程序、可选独立桥脚本、profile 的 home 及 sessionRoot 均须使用规范绝对路径，清单放在仓库和安装目录外。Unix 下两个目录均须私有。用户登录保留在原生程序内。下例只展示一条记录，默认关闭，按自己的实际路径与模型替换。不得在清单或聊天中粘贴密钥。

```json
{
  "id":"lab-session", "label":"Local session", "profile":"lab",
  "home":"/home/example/lab", "sessionRoot":"/home/example/lab/.codex",
  "executable":"/opt/reviewed/codex", "protocol":"codex-proxy",
  "roles":["lead"], "timeoutMs":120000,
  "enabled":false, "readOnly":false, "subscription":"unknown",
  "variants":[{"id":"normal","model":"replace-me","effort":"default","tier":1}]
}
```

3. 选择一个协议。不同协议不能共用同一程序和账号反复注册。不要添加自定义参数。Codex 的 `sessionRoot` 是 CODEX_HOME，Claude 对应 CLAUDE_CONFIG_DIR，AGY 对应 --gemini-dir。Windows 请使用用户自己的规范目录与真实 .exe。源码启动用 `node scripts/desktop.cjs`，打包后为 `Summon.exe --live` 或 `./Summon --live`。设置 SUMMON_PROJECT_ROOT 为当前项目真实绝对路径，使用独立项目 ID 和账本。清单的 review、trust、费用声明与刷新步骤见[配置说明](../absorb/cli-hotplug.md)。订阅和登录无法自动核实。只在亲自确认无额外计费和权限后启用。
4. 将该路线绑给空闲岗位。打开「会话 → 发现会话」，核对本机目录与项目后授权。检查时间及完整会话 ID，再点「绑定会话」。如需交接存档，**必须保证其他客户端已经结束写入**。外部进程不会遵守 Summon 的本地锁。发现列表有数量上限，未看到目标时请核对原生客户端，不猜测最近一条。
5. 输入 `@Lead 优先核对印刷费`，核对本次操作、目标 ID、回合、模型、档位和全文。选择拒绝应为零派发。「插话」键用于已绑定的活动原轮，当前空闲时会提示改用普通发送。未绑定会话的普通 CLI 仍可另请空闲岗位协作。需要依次协作时逐单确认。
6. 在「会话」解绑后再次点名不会偷偷新开会话。切群、换岗位、退出窗口后要重新授权。隐藏不等于退出。断线或超时必须核对原单，未知状态占用岗位。中断外部回合需另行明确确认，解绑不会中断。已授权的在途任务仍由核心接收回执。仅保留状态与不可逆标识，原生正文留在原客户端。使用结束结单，脱敏回执不能用于验收。

## 协议与证据 / Protocol and evidence

- `codex-proxy` uses `app-server proxy` or a separately trusted stdio bridge to the **already running** service. `codex-stdio` starts `app-server --stdio` for a deliberate idle handoff. The client checks the reported home, exact project and workspace, loaded status, model, effort and read-only policy without sandbox network access or approval escalation. It calls `thread/resume` without providing history. The turn ID comes from the most recent turn of the selected thread. A change before confirmation invalidates the request. A steering command has an `expectedTurnId`. Idle `turn/start` has no comparable atomic precondition. Other clients must stay idle.
- `claude-resume` checks active agents and a saved JSONL session under the selected project. The adapter parses the local records to verify the exact cwd and ID, drops message data, rechecks the file and denies ambiguous evidence. It does not guarantee that another client cannot start between checks. A one-shot resume disables tools, skill commands and user hooks and checks the terminal session ID and model. Native policy, extensions, login and the existing conversation remain under the user's control.
- `agy-acp` exposes only project-filtered discovery. The real binary required authentication. The alternative `conversations list` reports disk usage and rejected `--json`. No guesses based on filenames, device UI injection, credential reading or background agents.
- The UI asks separately for discovery, control of one session and each send. Only one recipient is allowed. Native control is unavailable in demo, library-only mode, terminal commands, MCP and the HTML preview. Existing quota, pause and budget checks apply. Unbind or disconnect revokes further control. No provider response body goes into the ticket. Active turns time out after the reviewed CLI timeout, at most ten minutes. A timeout requires verification in the original client.

**Linux x64 capture**, build `21697f4`. An external Codex 0.180.0 app-server had already started an isolated thread before Slint opened. A temporary, locally authorized WebSocket bridge carried stdio messages and held no real account. The GUI granted discovery and binding to Lead. The offline endpoint held completion until the Summon ledger recorded a matching steering receipt. The follow-up request in that same turn contained the added PINE-FIRST requirement. A deterministic test provider changed its response. The original process was still alive after unbinding. Another explicit send on the idle thread used a new turn.

| Check | Evidence |
| --- | --- |
| External thread | `01a2b7f7-d74a-70b0-8bf1-cf058095fcb0` |
| Expected and acknowledged turn | `01a2b7f7-d766-7883-b154-1b972460f7e4`, stream events **28 → 38** |
| Managed Codex, separate test with real stdio binary | Old process exited. Resumed thread `01a2b7f6-e0eb-77e1-9639-4a8d56c80b29`. Start 23, steer 36 and completion 47 on `01a2b7f6-e20c-7ea3-a7aa-86324da46fe5`. |
| Claude Code 2.1.358 | The native stream emitted its first result at 7, next initialization at 10 and second result at 13. This is queued input. A separate adapter test blocked the active writer and verified the original session ID on idle resume. |
| Antigravity 1.6.4 | Real anonymous ACP denied list, resume and new. The live adapter displayed the authentication requirement. Only fixtures cover returned list filtering. |

[选择会话](session-list.png) · [核对目标和原文](session-confirm.png) · [空闲后另起一轮](session-idle.png)

| 收到同轮确认，原轮尚未结束 | 原轮完成，确认事件早于结束 |
| --- | --- |
| ![同轮接收中](session-ack.png) | ![原轮完成](session-result.png) |

### 可重复的本机检查 / Repeat locally

Use a dedicated test account and disposable directory. The following uses a synthetic executable fixture and needs no client login, real subscription or vendor network access. See [desktop prerequisites](../../desktop/README.md). For a native check, use the separate reviewed profile described above. Verify the thread ID and status in the original application before binding. Decline the first prompt. Only approve a real send if you intend to expose the text and incur possible usage. Compare the acknowledged turn and completion, then verify that unbinding leaves the original process alive. The browser preview is unrelated to this test.

```sh
node --test tests/pi-native-session.test.cjs
cargo build --locked --release --manifest-path desktop/Cargo.toml
export SUMMON_SHOTS="$(mktemp -d)"
xvfb-run -a -s '-screen 0 1600x1000x24 -dpi 96' python3 tests/ui-desktop.py --sessions
```

Reviewed upstream references include the [Codex protocol](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/app-server/README.md), [steering tests](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/app-server/tests/suite/v2/turn_steer.rs), [daemon sharing](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/app-server-daemon/README.md), [Claude session SDK](https://github.com/anthropics/claude-agent-sdk-python/blob/6194733ee06e0a032d1c34afaafe0363d23aeb1e/src/claude_agent_sdk/_internal/sessions.py), [Claude changes](https://github.com/anthropics/claude-code/blob/31efb8eb37ffc7b2539f508ff5acb7f89f4ae754/CHANGELOG.md) and [AGY changes](https://github.com/google-antigravity/antigravity-cli/blob/d7c413c43d8e5c2f995c7e4181aa473fb46fc652/CHANGELOG.md). Recheck the installed versions before using a new profile.
