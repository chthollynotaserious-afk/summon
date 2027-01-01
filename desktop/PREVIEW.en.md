# Summon 1.1.0-preview.4 · Windows x64 Preview

> For separately built portable packages only. This snapshot provides [source and build instructions](../README.md).

**Give Desk a request and let the team compare notes.** Desk can invite members, ask follow-up questions and summarize findings. Each role can change models. Add impressions on member cards. Desk considers the request and availability first.

## First run

1. Run Get-FileHash .\Summon-1.1.0-preview.4-windows-x64.zip -Algorithm SHA256 in PowerShell and compare with the adjacent .sha256 file. Extract everything to an empty directory. Open Summon.exe. This unsigned package has automatic updates disabled. Offline-demo.cmd runs offline.
2. Sign in through your own command-line tool (CLI). Check permissions and billing. Choose Desk first. Discovery never starts a candidate. Click the model to cycle presets. Review the path, arguments, fingerprint and billing. With just one program you can already chat.
3. Select members and confirm the group once. Type “看看还有谁能用” to reopen the card. Try once consumes one call. For manual setup, add a CLI in Settings and click an idle role to bind its program, model and effort.
4. Try “Ask one member to compare paper and digital notes and give me a recommendation.” Add requirements, mention a member with @, pause or send STOP. Sent calls may still be billed. Select a task to see its timeline.

## Connecting models

Use your own text CLI. Check that it reads stdin, writes only the answer to stdout and runs without tools or interactive questions. Enforce read-only operation, model and effort in the CLI or fixed arguments. Select text protocol. Windows accepts an exe or a fixed Node or Python script. cmd and bat files cannot run directly. Recognized npm shims resolve to Node scripts. Never enter keys in paths, arguments, notes or chat.

Synthetic tests covered five built-in targets and a custom Desk, including a team of two custom programs. Two independent test CLI processes completed a gathering and summary. Presets include Codex, Qwen Code, Claude Code and Ollama with local manifests. Availability depends on version, model access and login. Collaboration with Chinese providers, live model calls and actual balance reads remain unconfirmed.

Try Codex as Desk with Qwen Code as a member. Codex runs ephemeral and read-only, ignoring user configuration. Qwen Code uses plan mode with restricted core tools. On Windows, version 0.32.0 received a write request from a local mock service and did not create the target file. This single probe cannot guarantee isolation across versions, extensions or tools. Check plugins, MCP and hooks. Kimi Code lacks confirmed noninteractive read-only operation and is unsupported. Use Volcengine Ark Coding Plan only through supported official tools. Do not use a plan key for API access.

## Billing and privacy

- Messages go to selected providers. Chats and tickets stay on your computer. You confirm permissions and billing. Fingerprints cannot establish compliance. Check terms before noninteractive, automated or batch use. Preview subscription CLIs are off by default overnight. Opt in individually. Do not connect plans that prohibit scripting or noninteractive use.
- Subscription mode requires no overage or an offline tool. Enable metered billing separately for each program in Settings. Within one project use the same alias, currency, source and floor for a shared account. Separate projects do not share reservations. USD defaults to a minimum balance of 5. CNY requires a floor and unit price. No currency conversion.
- Reconcile manual balances in CLI details. Without a USD rate each call reserves 0.25 USD. With pricing the estimate uses input bytes plus an 8192 output allowance rounded up to thousands of tokens. Estimates can differ from charges. The floor cannot guarantee the final bill. Verify with the provider, set spending limits and check automatic top-ups.
- Live DeepSeek queries require the same account independently configured with a Windows user-level DEEPSEEK_API_KEY. A separately authorized helper calls the [official balance endpoint](https://api-docs.deepseek.com/zh-cn/api/get-user-balance/) and returns only amount, currency and time. Failures block dispatch. Reconfigure to switch to manual mode. Keep system script policies intact.
- Reservations precede dispatch. Missing balance or falling below the floor blocks dispatch. Timeouts receive no automatic refund. Refresh details after a top-up. Metered tools require separate consent for each overnight task.

## Read-only overnight work (experimental)

Try “我睡了，明早 7 点看。请比较两种笔记方式”. Check the deadline and call limits before approving. Keep the computer awake and connected after closing the window. Open the chat handoff or check .summon\desk-handoffs under your home directory. It records progress and blockers even without a conclusion. Members provide text analysis only and do not run tests or edit project files. Full overnight operation remains untested.
