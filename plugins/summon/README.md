# Summon for Codex · 0.9.0-rc.1

[简体中文](README.zh-CN.md) · [Desktop app](../../README.md)

Keep working in Codex and ask Claude Code, Antigravity (AGY) or Codex CLI for a second opinion when needed. The plugin uses a local background service. It runs without the desktop app, Rust or Desk.

> Use Summon to ask Claude to review this home screen sketch. Separately ask AGY what the original brief leaves out. Keep Claude’s comments out of AGY’s request. Compare the replies and tell me which changes are worthwhile.

Each background request goes to one target. Only the current message is sent by default. Select files and earlier replies explicitly. You can check progress, stop a request or take over. Sign in locally to the receiving CLI first. Calls may consume that account’s quota.

## Get the plugin without the desktop source

Use Git, Node.js 24, npm and a Codex CLI with plugin support. If you already have a full checkout, skip to installation at the repository root.

```sh
git clone --filter=blob:none --depth 1 --sparse --branch trial/preview-02 https://github.com/chthollynotaserious-afk/summon.git summon-plugin
cd summon-plugin
git sparse-checkout set plugins/summon scripts server src config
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

[Background commands (Chinese)](../../docs/usage.zh-CN.md) · [Delegation rules](skills/delegate/SKILL.md)
