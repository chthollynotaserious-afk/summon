# Summon

**Tell Summon what you need. Bring in help only when it adds something.** Desk can answer directly or decide who to invite, what to ask and which replies need to arrive first. You can add a constraint or @ a member at any time.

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

You might like Claude’s screen layouts and want Codex’s take on currency conversion. Ask for those opinions explicitly, or send just the brief above and let Desk decide who can help.

Suppose one proposal shows a single monthly total, while another converts every purchase at today’s exchange rate. Put the two together and a question jumps out. **Why did yesterday’s spending change when I bought nothing today?**

Add “Keep the exchange rate from the day of each purchase.” One person might be enough to check that rule. If the screen needs another look, the person reviewing it can wait for the revised calculation. On the next task, the person who drafted the design might be the one looking for flaws.

### What makes Summon useful?

- **Choose people for each request.** Desk considers the task, available tools and who is free. Your notes about members are optional guidance. Each invitation explains the assignment and expected result.
- **Share only what the next person needs.** Share both drafts to uncover inconsistencies, or send only the original brief for an independent opinion. The task timeline shows who replied and what still needs you.
- **Change assignments without reconfiguring anything.** The same member can design one day and review the next. You can also change an idle member’s CLI, model or effort level without losing earlier replies.
- **Step in where you work.** Add a constraint, mention someone or pause in the desktop chat. Already coding in Codex? Ask another provider for a review through the plugin without moving your project.

When one model can finish the job, use it directly. Summon earns its place when you repeatedly carry drafts, questions and decisions between tools.

## Project workspaces on main

Open a project and ask for a change, for example “Rename the Save button to Export and check the result.” Review the proposed files and steps before starting. Each project keeps its own history.

- Follow independent tasks in separate threads. Pause one, add a note or change the reviewer without stopping the others.
- Preview local documents and check which excerpts will go to each member. An independent reviewer can work from the brief without seeing another answer.
- Review edits line by line, approve file changes and check run results. Undo restores eligible edits. It cannot undo side effects from commands.

**Windows source builds** need the project helper for file selection and edits. Run `node desktop/build-broker.cjs` from the repository root with the .NET Framework 4.x compiler before launching. The helper manages files and child processes. Commands run with your permissions. Try a disposable project first.

These changes are on main. The previous preview download is unchanged.

## Desktop app · Snapshot 4.0

[快照 4.0 · Snapshot 4.0](SNAPSHOT-4.0.md) · `1.1.0-preview.4` · [Previous: 3.0](SNAPSHOT-3.0.md)

**Ask for work that needs doing, not just an answer.** Try “Read this table, write a script that totals it by month and turn the result into a web report.” Desk decides who to involve, which tools to use and how to check the result. You approve the scope once.

- **Work on files, write code and run it.** Members work in a separate copy and your originals stay unchanged. Programs run in a sandbox without network access.
- **Check pages, read images and look up public pages.** Only addresses you typed in the request are visited.
- **Hear about checks that did not pass.** If Desk delivers anyway, the delivery note opens with what failed and why.

This currently works on Windows only and needs Desk plus members on subscriptions without overage charges. Running programs needs the Codex CLI. Page checks need Edge or Chrome. Each request uses up to 8 calls by default and can be set as high as 12. [Requirements and known limits](SNAPSHOT-4.0.md#requirements)

Desk can also follow up on missing permissions and show the evidence behind a delivery. Reopen discussions from the sidebar. Drive archiving requires explicit setup.

Share only files the selected providers may read. Attachments become part of the meeting record. Replies, passes and closing turns count toward the limit. Ending a discussion saves the transcript and any available minutes locally. Discussion does not apply edits to the project. Existing downloads and the Codex plugin have separate versions.

[Windows guide](desktop/PREVIEW.en.md)

![English offline desktop demo showing a budget sent to Lead and a second check requested from Review](docs/desktop/ui-i18n/demo-review-en-1280.png)

*An earlier desktop build running an offline example with simulated replies. The current preview has a different layout and member picker.*

## Try one task offline

This branch contains preview source. Older [release downloads](https://github.com/chthollynotaserious-afk/summon/releases) may have different features. Install Git, Node.js 24 and a Rust toolchain with 2024 edition support. The first build downloads dependencies. On Linux, use a graphical desktop with fonts for your chosen language.

```sh
git clone --branch main https://github.com/chthollynotaserious-afk/summon.git
cd summon
cargo build --release --locked --manifest-path desktop/Cargo.toml
node scripts/desktop.cjs --demo
```

Enter `@Lead Total the event budget: 150 + 320 + 90` in the offline demo. Decline once and check that nothing was sent. Send it again and approve. The total should be **560**. This exercise uses a local stand-in and needs no account. It tests the handoff, not model quality.

To connect a real tool, sign in through its CLI first. Run `node scripts/desktop.cjs --workspace "/absolute/path/to/project"` with your own absolute path. In Settings, discover or add a CLI. Review the executable, fixed arguments, permissions and billing before connecting it to an idle member. Start with a short, non-sensitive message. Real calls can consume quota.

## How should I use the tools I have?

**Connect one working CLI first. Add another when you know what you need from it.** On desktop, Desk handles the conversation, follows up and summarizes. You can choose a compatible model for Desk. Other members join as needed.

| What you have | What to try |
| --- | --- |
| One CLI, such as Codex or Qwen Code | Start with a conversation. Connect a second tool when you want another opinion. |
| OpenCode Go | Try Kimi K3.2 Flash and DeepSeek V4.1 Flash. They share the Go quota, so skip a second call when the first answer is enough. |
| Several subscriptions | Compare Codex, Claude Code and Antigravity on a familiar task. Add specific observations to member cards to guide future invitations. |
| A local Ollama model | Check whether it preserves key facts in familiar material. Ask someone else to review any uncertainties. |

For a model comparison, try candidates already available to you, such as GPT-6.3 Astra, Claude Sonnet / Opus or Gemini 4 Neon. Check local availability and whether your plan permits the intended non-interactive use. Summon supplies no credits. The Kimi example uses OpenCode Go. Non-interactive read-only use of Kimi Code remains unverified.

### Why does the demo show `@Lead`, `@Work` and `@Review`?

In desktop group requests, these names identify recipients and permission boundaries. **`@Review` can draft the first design. `@Lead` can check just one number.** Group requests are read-only and cannot install software or edit files. For work that changes files, Desk opens a separate order and asks you to approve its scope first.

The separate `/summon once` command requires Desk, a local Lead and Work to be configured. You can chat, mention a member or ask Desk to bring in help without filling all three slots.

## Summon for Codex · 0.9.0-rc.1

In an existing Codex session, try “Use Summon to have Claude review this conversion function. Separately ask AGY for three cases where it could give the wrong answer. Leave the files untouched.”

[Install only the plugin and skip the desktop source](plugins/summon/README.md) · [Background commands (Chinese)](docs/usage.zh-CN.md)

## Before you step away

- **Privacy** — Chat and task records stay on your computer. Selected tools and their providers receive the text you send. Keep keys out of chat, arguments and notes.
- **Cost** — Enable metered access separately. The default USD balance floor is $5. Reservations are estimates. Check your provider’s bill, including calls already sent before you pressed STOP.
- **Experimental read-only shifts** — Confirm the deadline, call limit and participants. Keep the computer awake and connected. A shift can collect analysis and leave a handoff. It cannot edit your project or run tests. A full overnight run still needs verification on real hardware.

[Background CLI (Chinese)](docs/usage.zh-CN.md) · [Protocol](PROTOCOL.md) · [Windows setup and billing](desktop/PREVIEW.en.md)
