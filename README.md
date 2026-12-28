# Summon for Codex · 0.9.0-rc.1

[简体中文](README.zh-CN.md) · [Desktop app](https://github.com/chthollynotaserious-afk/summon/blob/trial/preview-02/README.md)

Keep working in Codex and ask Claude Code, Antigravity (AGY) or Codex CLI for a second opinion when needed. The plugin uses a local background service. It runs without the desktop app, Rust or Desk.

> Use Summon to ask Claude to review this home screen sketch. Separately ask AGY what the original brief leaves out. Keep Claude’s comments out of AGY’s request. Compare the replies and tell me which changes are worthwhile.

Each background request goes to one target. Only the current message is sent by default. Select files and earlier replies explicitly. You can check progress, stop a request or take over. Sign in locally to the receiving CLI first. Calls may consume that account’s quota.

For group chat, automatic invitations and quota tracking, choose the desktop app linked above.

## Get the plugin

[Download and extract the standalone source ZIP](https://github.com/chthollynotaserious-afk/summon/archive/refs/heads/trial/plugin-0.9.0-rc.1.zip) or use Git below. You need Node.js 24, npm and a plugin-capable Codex CLI. If you have the full checkout, go straight to installation at its root.

```sh
git clone --depth 1 --branch trial/plugin-0.9.0-rc.1 https://github.com/chthollynotaserious-afk/summon.git summon-plugin
cd summon-plugin
```

## Install

```sh
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
```

Keep the checkout in place. The generated plugin points to the local service by absolute path. Copying only `plugins/summon` leaves out the service and shared code. Regenerate and reinstall after moving the checkout.

Start a fresh Codex session and try “Use Summon to list recent local tasks without calling another model.” An empty list is normal on a fresh setup. Try a real review with non-sensitive text next. Keep credentials out of prompts.

[Background commands (Chinese)](docs/usage.zh-CN.md) · [Delegation rules](plugins/summon/skills/delegate/SKILL.md)
