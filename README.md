# Summon

**Bring your AI command-line tools into one group chat.** Tell Desk what you need, or @ a member directly. Desk can invite people for specific parts of the work, ask follow-up questions and bring their answers together.

**English** · [简体中文](README.zh-CN.md) · Desktop **1.1.0-preview.2** · [Windows guide](desktop/PREVIEW.en.md) · [MIT](LICENSE)

> I want a desktop expense tracker. I pay in pounds and yuan. Sketch the home screen and work out how to show what I spent this month.

One member can sketch the screen while another works through exchange rates and refunds. When the replies arrive, add “Leave reimbursed travel out of personal spending” or quote a paragraph for an independent review. The task timeline shows who took each part, who replied and what needs your attention.

![English offline desktop demo showing a budget sent to Lead and a second check requested from Review](docs/desktop/ui-i18n/demo-review-en-1280.png)

*An earlier desktop build running an offline example with simulated replies. The current preview has a different layout and member picker.*

## Choose an entry point

| What you want to do | Where to start |
| --- | --- |
| Chat, inspect tasks, switch models and check usage in one window | **Desktop**, available in English and Chinese. Try the offline example below. |
| Ask another provider to review work without leaving Codex | **MCP plugin**, which runs independently of the desktop app |
| Work in a terminal | [Pi command guide](USAGE.md) |

Summon is useful when you keep copying requests, answers and corrections between windows. You can change the CLI and model behind an idle role and still find earlier replies on the original task. If one tool handles most of your work, you may prefer to use it directly.

## Try one task offline

This branch contains preview source. Older [release downloads](https://github.com/chthollynotaserious-afk/summon/releases) may have different features. Install Git, Node.js 24 and a Rust toolchain with 2024 edition support. The first build downloads dependencies. On Linux, use a graphical desktop with fonts for your chosen language.

```sh
git clone --branch trial/preview-02 https://github.com/chthollynotaserious-afk/summon.git
cd summon
cargo build --release --locked --manifest-path desktop/Cargo.toml
node scripts/desktop.cjs --demo
```

Enter `@Lead Total the event budget: 150 + 320 + 90` in the offline demo. Decline once and check that nothing was sent. Send it again and approve. The total should be **560**. This exercise uses a local stand-in and needs no account. It tests the handoff, not model quality.

To connect a real tool, sign in through its CLI first. Run `node scripts/desktop.cjs --workspace "/absolute/path/to/project"` with your own absolute path. In Settings, discover or add a CLI. Review the executable, fixed arguments, permissions and billing before binding it to an idle role. Start with a short, non-sensitive message. Real calls can consume quota.

## Which plans and models should I use?

**Start with what you already have.** These combinations are suggestions. Check which models your CLI offers and whether your plan allows the intended non-interactive use. Summon provides no model credits.

| What you have | Start with | When to add another member |
| --- | --- | --- |
| One working CLI | Use Codex or another configured tool as Desk for direct chat | Add a second tool such as Qwen Code for an independent check |
| OpenCode Go | Kimi K3.2 Flash as Desk and DeepSeek V4.1 Flash as Work | Both draw from the Go pool. Add Lead for difficult trade-offs |
| Two subscriptions | Try Codex as Lead and Claude Code as Work, or swap them for the task | Address them directly, then set up Desk if you want it to invite members |
| Local models | Try an available Ollama text model for extraction and an authorized Lead for harder questions | Check for omissions on familiar material before expanding its role |

| Role | Typical assignment | Candidates to try |
| --- | --- | --- |
| Desk | Interpret the request, decide who to invite, follow up and summarize | Kimi K3.2 Flash or a configured Codex CLI |
| Lead | Plan the work, resolve conflicts and check acceptance criteria | GPT-6.3 Astra via Codex or Gemini 4 Neon via Antigravity |
| Work | Check figures, extract facts and draft deliverables | DeepSeek V4.1 Flash, or Claude Sonnet for interface design and copy |
| Review | Look for omissions, counterexamples and risks | Claude Opus or a model that did not draft the answer |

Role names grant no file permissions. Direct mentions can work with fewer roles than `/summon once`, which needs Desk, a local Lead and Work configured. Kimi here uses OpenCode Go. Non-interactive read-only use of Kimi Code remains unverified.

## Install just the Codex plugin

After cloning the repository, run these commands from its root with a plugin-capable Codex CLI. You can skip the Rust build.

```sh
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
```

Keep the checkout in place because the generated plugin uses absolute paths. Start a new Codex session and follow the [plugin guide](plugins/summon/skills/delegate/SKILL.md) to configure a recipient. Try “Use Summon to ask Claude to review just this change and list any missing edge cases.”

## Before you step away

- **Privacy** — Chat and task records stay on your computer. Selected tools and their providers receive the text you send. Keep keys out of chat, arguments and notes.
- **Cost** — Enable metered access separately. The default USD balance floor is $5. Reservations are estimates. Check your provider’s bill, including calls already sent before you pressed STOP.
- **Experimental read-only shifts** — Confirm the deadline, call limit and participants. Keep the computer awake and connected. A shift can collect analysis and leave a handoff. It cannot edit your project or run tests. A full overnight run still needs verification on real hardware.

[Background CLI (Chinese)](docs/usage.zh-CN.md) · [Protocol](PROTOCOL.md) · [Windows setup and billing](desktop/PREVIEW.en.md)
