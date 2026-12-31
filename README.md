# Summon

[Snapshot 3.0 · Changes and trial guide](SNAPSHOT-3.0.md) · Source preview

**You might like Claude’s interface designs, prefer Codex for backend work and want Gemini to question both.** Summon lets you bring those choices together on one task.

[Desktop app](#try-one-task-offline) · [Codex plugin](plugins/summon/README.md) · [English](README.md) / [简体中文](README.zh-CN.md) · [MIT](LICENSE)

## Which one should I use?

| How you work | Start with | First request |
| --- | --- | --- |
| You want to describe a goal, let Desk bring in help and follow progress in one window | [Desktop app](#try-one-task-offline) | “Draft a home screen and data model for an expense tracker. Have someone check that they agree.” |
| You already work in Codex and occasionally want another opinion | [Codex plugin](plugins/summon/README.md) · [Source ZIP](https://github.com/chthollynotaserious-afk/summon/archive/refs/heads/trial/plugin-0.9.0-rc.1.zip) | “Ask Claude to review this form and AGY to look for omissions independently. Reconcile their feedback.” |
| You prefer a terminal and want to manage handoffs yourself | [Pi terminal](USAGE.md) | Address one task to `@Work` |
| One model usually covers the job and you rarely copy material between tools | Keep your current setup | Try the plugin when you need another opinion |

You can use either version independently. The plugin requires a plugin-capable Codex CLI and Node.js. Desktop includes an offline demo.

## Why Summon?

> Build me an expense tracker. I spend in pounds and yuan and want to see this month’s total as soon as I open it.

You could ask Claude to sketch the home screen and Codex to design the ledger and currency conversion. Once you have both proposals, ask Gemini to compare them.

Suppose the screen shows one monthly total, but the backend converts every purchase at today’s exchange rate. Why did yesterday’s spending change when you bought nothing today?

Add one instruction to the conversation. **“Keep the exchange rate from the day of each purchase.”** The decision stays with the proposals. For the next review, quote just the rule and the relevant code to check whether they agree.

### What makes Summon useful?

- **Invite people as needed.** Mention one member for a quick calculation. For a larger task, Desk can choose members, divide the work, ask follow-up questions and summarize. The assignments above are examples you can change.
- **Choose what goes forward.** Share both drafts to uncover inconsistencies, or send only the original brief for an independent opinion. The task timeline shows who replied and what still needs you.
- **Keep the role, swap the model.** Connect the command-line tools you already use. Change an idle role’s CLI, model or effort level without losing earlier replies. Members that draw from one quota can share a usage pool.
- **Step in where you work.** Add a constraint, mention someone or pause in the desktop chat. Already coding in Codex? Ask another provider for a review through the plugin without moving your project.

When one model can finish the job, use it directly. Summon earns its place when you repeatedly carry drafts, questions and decisions between tools.

## Desktop app · 1.1.0-preview.3

[Windows guide](desktop/PREVIEW.en.md)

![English offline desktop demo showing a budget sent to Lead and a second check requested from Review](docs/desktop/ui-i18n/demo-review-en-1280.png)

*An earlier desktop build running an offline example with simulated replies. The current preview has a different layout and member picker.*

## Try one task offline

This branch contains preview source. Older [release downloads](https://github.com/chthollynotaserious-afk/summon/releases) may have different features. Install Git, Node.js 24 and a Rust toolchain with 2024 edition support. The first build downloads dependencies. On Linux, use a graphical desktop with fonts for your chosen language.

```sh
git clone --branch trial/preview-03 https://github.com/chthollynotaserious-afk/summon.git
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

## Summon for Codex · 0.9.0-rc.1

In an existing Codex session, try “Use Summon to have Claude review this conversion function. Separately ask AGY for three cases where it could give the wrong answer. Leave the files untouched.”

[Install only the plugin and skip the desktop source](plugins/summon/README.md) · [Background commands (Chinese)](docs/usage.zh-CN.md)

## Before you step away

- **Privacy** — Chat and task records stay on your computer. Selected tools and their providers receive the text you send. Keep keys out of chat, arguments and notes.
- **Cost** — Enable metered access separately. The default USD balance floor is $5. Reservations are estimates. Check your provider’s bill, including calls already sent before you pressed STOP.
- **Experimental read-only shifts** — Confirm the deadline, call limit and participants. Keep the computer awake and connected. A shift can collect analysis and leave a handoff. It cannot edit your project or run tests. A full overnight run still needs verification on real hardware.

[Background CLI (Chinese)](docs/usage.zh-CN.md) · [Protocol](PROTOCOL.md) · [Windows setup and billing](desktop/PREVIEW.en.md)
