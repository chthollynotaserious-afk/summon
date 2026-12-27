# 本地原生记忆 / Native memory

桌面源码构建 `1.1.0-rc.3` · [English](#read-only-check) · [来源](memory-sources.png) · [刷新](memory-local.png) · [单次引用](memory-quote.png)

## 第一次只读自检

1. 用本机原生客户端确认已有记忆，记下一条无敏感信息的关键词和实际项目根目录。不要为了测试打开真实账本。双击的演示隔离本机数据。可把项目文件夹拖到 Windows 的程序图标上，也可用以下命令打开纯只读项目。这个入口隔离已有 Summon 配置、账本和 CLI。程序仅在用户目录保存自己的界面状态。
2. 点群聊下方「记忆」。先看项目和来源路径。只有进面板才检查已知位置。自定义 profile 在底部填写**配置根目录**的绝对路径，选 Codex、Claude 或 AGY。Claude 改过 `autoMemoryDirectory` 时，在 Claude 的 `/memory` 核对当前项目，改选「Claude 记忆目录」并输入该专用目录。不要选择凭据目录、项目指令目录或其他项目。
3. 点「启用」，核对项目和读取范围，批准后点「检索」。输入关键词，点一行预览来源、文件时间和行号。若原生客户端更新了文件，点「检索 / 刷新」重新读取。可撤销、切群或退出窗口，再打开确认需要重新授权。隐藏窗口仍保留当前会话。
4. **只读到此结束**。真实项目引用需要先按[接入说明](../../README.zh-CN.md#接入自己的-cli)配置自己的工具。启动 `--live` 前可设 `SUMMON_PROJECT_ROOT` 为本地项目绝对路径。未指定时在面板内单独选择。引用一行后直接输入 `@Lead 请核对这条记录`，先点拒绝。确认确实要交给这个 CLI 时重新选择、检查收件人和实际发送全文再同意。可能产生真实费用，接收方可以保存内容。

```powershell
.\Summon.exe --project "C:\Projects\Reading Club"
```

```sh
./Summon --project "/home/me/Reading Club"
# Source checkout after building the Rust release binary
node scripts/desktop.cjs --project "/home/me/Reading Club"
```

## 六项支持矩阵 / Six client surfaces

`~` 在 Windows 指当前用户的个人目录（通常为 `%USERPROFILE%`），在 Linux 指用户主目录。下表中的实测为 **Linux x64 客户端程序 + 临时用户目录 + 合成输入**，没有真实模型、私人数据或登录。Wine 下只复验了 Windows Node 读取逻辑。未实测 Windows 真机或三家原生 IDE。

| 客户端 / Client | 本机位置与归属 / Storage and scope | 证据与限制 / Evidence and limits |
|---|---|---|
| Codex CLI 0.180.0 | `~/.codex` 或 `CODEX_HOME` 下的 `memories` 和 `memories_v2`。两个目录分别授权。 | Real app-server returned the corresponding synthetic V1 and V2 summary with `thread/memory/read`. Exact-project generated files tested with fixtures. |
| Codex IDE | 同一机器和配置根下的同一目录只列一次。远程开发环境需在实际存储所在主机上运行。 | Shared-store case tested with fixtures. No claim that all IDE builds enable memory or use the same home. |
| Claude Code CLI 2.1.358 | `~/.claude` 或 `CLAUDE_CONFIG_DIR` 下的 `projects/<sanitized-project>/memory/`，也可指定实际的 `autoMemoryDirectory`。 | Real binary opened the synthetic `MEMORY.md` under default and alternate homes and a custom memory path. Verified with file-open tracing and loopback responses. |
| Claude Code IDE | 只有实际目录相同才共用。主检出与 worktree 可能共用目录。用 `/memory` 确认。 | VS Code behavior documented upstream. Path mapping tested with fixtures. Folder names can collide, so this scope needs separate consent. [Preview](memory-claude.png) |
| Antigravity IDE | `~/.gemini/antigravity/knowledge/<id>/metadata.json` 和同级 `artifacts/**/*.md`。也可选其他 Gemini 根。 | Community-documented Knowledge Items, sample only. No verified native IDE build or stable public contract. Exact workspace required for project results. [Preview](memory-agy.png) |
| Antigravity CLI 1.6.4 | `--gemini-dir` 与 CLI 会话位置不能证明共享 IDE 知识库。面板标明未确认。 | Blocked. No verified local long-term memory API or shared store. Anonymous ACP returned authentication required. No use of conversation protobufs, rules or credentials as a substitute. |

## 边界

- Codex 项目结果只显示 `MEMORY.md` 带明确同一 cwd 的任务组、`raw_memories.md` 同项目归纳和生成的 `rollout_summaries/*.md`。忽略指向会话的链接。混合或格式不明的路径记录跳过。全局 `memory_summary.md` 和未标项目的旧归纳另行授权。全局内容可能涉及其他项目。读取位置与原生客户端当前是否启用记忆并非同一件事。
- Claude 只读取自动记忆目录中的索引与带原生类型头的主题文件。转换目录名会丢失信息。该来源明确标为「归属待确认」，不会依据同名授予项目权限。若工作树、长路径或非 ASCII 的实际命名不同，请在客户端确认实际目录。AGY 知识项没有工作区引用时只能通过全局授权查看，有混合工作区时跳过。
- 项目指令（AGENTS.md、CLAUDE.md、GEMINI.md）、自选笔记和会话进度仍由[原有来源](../pi-local-context.md)区分。原生记忆面板不导入这些文件，不跟踪 Markdown 链接，不启动厂商程序，不读设置和凭据，也不回写。目录、项目标识或文件发生替换时，原授权或引用会失效。无法判断原生目录内的文字由人或模型撰写，请将内容视为不可信输入。
- 仅当前 GUI 和群有效。每次检索现场读取，最多检查 768 个目录项、128 个文件和 8 MiB。Codex 固定索引上限 2 MiB，单个普通文档 256 KiB，AGY 元数据 64 KiB。仅显示可读的 UTF-8 安全行，每行至多 512 字符，每页 20 条。排除链接、硬链接、损坏或超限数据和已知敏感标记。过滤不能保证识别所有秘密。
- 选中一行不等于授权派发。选中后五分钟内还需单个收件人、现有额度检查和独立的 60 秒确认。派发前再次比较原文、行号和文件版本。引用正文、可能回显的 CLI 回执和搜索词不写入 Summon 账本。工单保留状态和摘要标识。脱敏回执只能结单，不能用作验收证据。已发送的内容无法通过撤权收回。

## Read-only check

Desktop source build **1.1.0-rc.3** adds a native **记忆** button. The rc.2 downloads predate this feature. Open an absolute project path with `--project` as shown above, choose a provider and verify the directory and scope before approving. For custom profiles enter the configuration root. Use **Claude 记忆目录** only for a dedicated auto-memory directory checked in Claude’s `/memory`. Search for a harmless known word, preview the file and line, refresh and revoke. Changing groups or exiting the GUI drops grants. This mode never enables dispatch.

The matrix above separates actual Linux client checks from fixtures. Same store paths are deduplicated. IDE builds and native Windows need local checks. Global summaries, unmapped records and lossy Claude path matches require independent approval. Instructions, notes and transcript files do not count as automatic memory. The native reader follows no document links, launches no provider, and reads no settings or credential stores. Searches are bounded. Missing, malformed, sensitive or unsupported content may be skipped.

To quote in a live project, set `SUMMON_PROJECT_ROOT` or pick the folder in the panel. Select one line, name one role, inspect the exact outbound text and approve separately. Revocation blocks future use. Recipients can retain a sent excerpt. Summon withholds quoted response bodies from the ledger and excludes redacted receipts from acceptance.

## Sources and verification

- [Codex resolved summary](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/app-server/src/request_processors/thread_memory.rs) · [V1/V2](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/protocol/src/memory_version.rs) · [generated records](https://github.com/openai/codex/blob/b78f3a1653d39a37b975a8a8c1a0b9e7a6ff1b4e/codex-rs/memories/write/src/storage.rs). The API requires a loaded thread and returns the enabled global summary. Local files avoid acquiring thread control.
- [Anthropic CLI and VS Code changelog](https://github.com/anthropics/claude-code/blob/31efb8eb37ffc7b2539f508ff5acb7f89f4ae754/CHANGELOG.md) · [SDK path convention](https://github.com/anthropics/claude-agent-sdk-python/blob/6194733ee06e0a032d1c34afaafe0363d23aeb1e/src/claude_agent_sdk/_internal/sessions.py). Only the path convention is relevant to the reader.
- [Google CLI changelog](https://github.com/google-antigravity/antigravity-cli/blob/d7c413c43d8e5c2f995c7e4181aa473fb46fc652/CHANGELOG.md) · [community KI format](https://github.com/pikapikaspeedup/Antigravity-Mobility-CLI/blob/3842844835196b566afc167226a41c5d169fa729/docs/guide/knowledge-api.md). No third-party service or vendor binary is bundled.

Run the GUI tests on an isolated Linux X display only. They generate their own configuration, data and offline CLI stand-ins. One test edits a synthetic source to check refresh. The product never writes it.

```sh
node --test tests/pi-native-memory.test.cjs tests/pi-desktop.test.cjs
cargo build --locked --release --manifest-path desktop/Cargo.toml
export SUMMON_SHOTS="$(mktemp -d)"
xvfb-run -a -s '-screen 0 1600x1000x24 -dpi 96' python3 tests/ui-desktop.py --memory-local
xvfb-run -a -s '-screen 0 1600x1000x24 -dpi 96' python3 tests/ui-desktop.py --memory
```
