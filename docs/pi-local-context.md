# SUMMON-LOCAL-CONTEXT-01 · 本地任务和记忆

桌面源码构建 1.1.0-rc.3 新增[原生自动记忆](desktop/native-memory.md)，按需发现，使用独立的临时授权。下文描述原有 Pi 入口的项目指令、自选笔记和会话进度。

UI 验收提交 `1355ed2` 之后的独立增量。顶栏「本地」打开按项目选择的来源。未配置时不扫描用户目录。配置后每个来源的任务和记忆仍须分别启用。授权保存在当前 Pi 进程，退出即失效。没有定时采集、后台守护进程、全库导入、回写或模型调用。

## 支持范围和依据

| 来源 | 任务进度 | 记忆检索与预览 |
|---|---|---|
| Codex | 用户选定一份 [rollout JSONL](https://github.com/openai/codex/blob/4d32230489316df6b9faeff3d30bcadbabecdc75/codex-rs/rollout/src/recorder.rs)。校验 session_meta 的 cwd 与文件名 ID，读取[回合开始、结束或中断事件](https://github.com/openai/codex/blob/4d32230489316df6b9faeff3d30bcadbabecdc75/codex-rs/protocol/src/protocol.rs)。 | 项目根的 [AGENTS.md 或 AGENTS.override.md](https://github.com/openai/codex/blob/4d32230489316df6b9faeff3d30bcadbabecdc75/codex-rs/core/src/agents_md.rs)。不读取可能混合多个项目的[统一自动记忆](https://github.com/openai/codex/blob/4d32230489316df6b9faeff3d30bcadbabecdc75/codex-rs/memories/README.md)。 |
| Claude Code | [官方 SDK 的会话读取实现](https://github.com/anthropics/claude-agent-sdk-python/blob/6194733ee06e0a032d1c34afaafe0363d23aeb1e/src/claude_agent_sdk/_internal/sessions.py)确认存在项目 JSONL。只接受用户指定的 UUID 会话文件，核对 cwd、sessionId。转移或混合项目记录拒读。仅报告主会话的输入、助手更新和回合结束。 | [项目指令](https://github.com/anthropics/claude-code/blob/31efb8eb37/CHANGELOG.md)选 CLAUDE.md 或 .claude/CLAUDE.md。不按模糊目录名自动匹配用户级记忆。 |
| Antigravity | [官方变更记录](https://github.com/google-antigravity/antigravity-cli/blob/d7c413c43d8e5c2f995c7e4181aa473fb46fc652/CHANGELOG.md)确认 task.md 工件。只统计项目现有 task.md 或 .agents/task.md 内的 Markdown 复选项，显示已完成、进行中和总数。 | 同一变更记录确认 GEMINI.md、AGENTS.md 和 .agents/rules/*.md 规则文件。仅选一个项目内文件，忽略包含指令，不追踪链接。 |

Codex 本机 0.172.0-alpha.2 的 app-server 模式生成了 thread/list 和 thread/read 协议定义。为保持原地只读，本实现不启动 app-server。Antigravity [statusLine](https://github.com/google-antigravity/antigravity-cli/blob/d7c413c43d8e5c2f995c7e4181aa473fb46fc652/examples/statusline/statusline.sh) 是进程输入，示例没有足以验证项目归属的本地持久化读取契约，因此未接脚本。上述资料来自公开仓库，三家文档站点在云环境返回 403。

**待本机验证**包括各 IDE 的具体文件版本、权限及更新频率，尤其是 Antigravity 工件是否在用户工作区落盘。未发现可验证项目归属的 Antigravity 私有知识库接口，保留关闭。最近事件和文件时间不能证明进程正在运行、任务已验收或原生数据已同步。三家还可选择项目内自备的 .codex/memory/MEMORY.md、.claude/memory/MEMORY.md 或 .agents/memory/MEMORY.md，分别对应三种来源。这是 Summon 接受的本地笔记约定，不代表 IDE 默认生成这些文件。

## 本机选择

在本机建立一个仅自己可改的来源清单，放在仓库之外。以下只示意格式，按本机现有文件填写，删除不用的字段。project 必须和当前 Pi 配置完全一致，root 必须是该项目的真实绝对路径。相对路径以 root 为准。任务 JSONL 可指定项目目录外的原始文件，内部 cwd 仍须完全匹配。无需将文件复制进仓库。

~~~json
{
  "project": "example",
  "root": "/projects/example",
  "sources": {
    "codex": {"work": "/local/rollout-2026-01-01-aaaaaaaa-bbbb-cccc-dddd-000000000001.jsonl", "memory": "AGENTS.md"},
    "claude": {"work": "/local/aaaaaaaa-bbbb-cccc-dddd-000000000002.jsonl", "memory": "CLAUDE.md"},
    "agy": {"work": "task.md", "memory": "GEMINI.md"}
  }
}
~~~

在已有本机 Pi 配置的终端执行下列命令。--demo 故意不透传本地来源。

~~~sh
export SUMMON_PI_CONTEXT=/absolute/path/local-context.json
node scripts/pi-doctor.cjs
node scripts/pi-start.cjs
~~~

1. 在 Pi 输入 `/summon ui`，打开「本地」。确认项目、来源和文件后点「启用」，核对一次性会话授权。
2. 再次进入「本地」，点「进度」查询任务，或「检索」输入关键词。面板展示来源和文件修改时间。每次最多 20 条匹配行，每行最多 512 个字符。清空关键词可预览前 20 条可读内容。
3. 如需引用，点「选择片段」，选择一个空闲岗位，输入本次任务，再点「预览派发」。核对实际收件人、路线、引用及发送全文后才可同意。只发选中的一行及出处。普通派发不拼接来源。引用文本可能出现在接收方记录和回执中，发送前请自行核实内容及权限。
4. 「撤权」撤回当前会话的本地读取授权，旧片段立即失效。已送达的引用无法追回。删除环境变量并重启可整体停用。配置、来源更新、过期引用、文件缺失及权限失效均需重新检查，不会切到其他项目或来源。

在同一个交互式 Pi 终端也可管理和查询。单独执行一次性 CLI 不会跨进程保留授权。引用入口只在网页提供。

~~~text
/summon context
/summon context enable codex work
/summon context read codex work
/summon context enable claude memory
/summon context read claude memory 关键词
/summon context revoke claude memory
~~~

## 安全边界与复验

只读普通单链接文件。拒绝符号链接、清单之外的路径、超限文件和无法解析的记录。清单上限 64 KiB，工作文件 8 MiB，记忆 256 KiB。只在显式读取时解析所选文件，工作记录不返回对话正文。记忆复用 Summon 的敏感标记过滤，遇到常见密钥标记整份拒读。过滤不保证识别所有秘密，请仅选已核准的非敏感项目文件。清单由本机用户信任，必须与项目绑定，不能交给模型生成后自动启用。

在仓库根目录使用 Node.js 24、Python Playwright 和 Chromium 复跑。测试只生成临时项目、SQLite 和模拟来源，未读取私人数据。自动化覆盖三家来源原地不变、项目不匹配、混合工作目录、迁移、丢失、链接、凭证标记、撤权、旧引用、拒绝和选择单一接收方。截图见 [桌面](absorb/local-1280.png) 与 [窄屏](absorb/local-390.png)，完整结果见[追加回归记录](absorb/local-results.txt)。

~~~sh
node --test tests/pi-local-context.test.cjs tests/pi-ui.test.cjs tests/pi-start.test.cjs
python tests/ui-browser.py
python tests/ui-tty.py
~~~

最终根套件 337 项、MCP 9 项全部通过，无跳过。按 UI 简报同一口径，加入本地读取后源码 53 个文件共 423551 字节，UI 13 个文件共 70964 字节。本增量无新运行依赖和常驻进程。回滚前先退出 Pi，移除 SUMMON_PI_CONTEXT。仅撤销本增量的提交即可恢复到 UI 验收状态。
