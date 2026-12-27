# Summon

[简体中文](README.zh-CN.md) · [Download and try](#download-and-try) · [Roles and models](#roles-and-models) · [Connect your CLI](#connect-your-cli) · [Terminal and source builds](#terminal-and-source-builds)

**Bring your AI command-line tools into one local group chat.** Mention `@Work` to give one agent a task. Want a second opinion? Pick a reply and send it to `@Review`. You can change the CLI, profile or model behind an idle role without changing how you address it.

[Download Windows x64 Portable · rc.2](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64-portable.zip) · [All public builds](https://github.com/chthollynotaserious-afk/summon/releases/tag/v1.1.0-rc.2) · [rc.6 candidate test results](docs/desktop/cloud-final-02.md)

![Summon group chat with tickets and replies on the left, members and weekly quota thresholds on the right](docs/desktop/cloud-final-02/after.png)

*The screenshot shows the rc.6 Linux demo with simulated quotas. The public download is rc.2. Build the candidate from source to use features marked rc.6.*

## Why Summon?

You're tracking down a double-counting bug. Work has the steps to reproduce it. Lead is busy with a separate ticket. Should a quick check of the logs have to wait for the whole team?

- **Call only the roles you need.** Mention an available role directly. With one-shot routing configured in rc.6, a job can bypass a busy role it doesn't need. If that role is essential, Summon returns `HOLD` with the original ticket number.
- **Choose what to hand over.** In rc.6, right-click Work's reply, quote it to Review and check the excerpt before sending. You can leave the rest of the chat out. Earlier replies stay with their original tickets when you switch models.
- **Keep your existing tools.** Use your own CLIs and profiles. The Rust and Slint desktop app and the Node.js core run locally. The desktop works without Pi. The public Windows Lite ZIP is **5.56 MiB**, excluding Node.js.

If you mostly work in one CLI, staying there may be simpler. Summon helps when you often copy context between tools, switch profiles or check multiple subscription limits. [Download sizes and idle measurements](docs/desktop/v1.1.0-rc.2.md) don't establish token or cost savings on real workloads.

## Download and try

| Public build (rc.2) | Requirements | Extract the entire ZIP and open the `Summon` folder |
| --- | --- | --- |
| [Windows x64 Portable](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64-portable.zip) · 38.89 MiB | Includes Node.js 24.22.3. Start here on Windows. | Double-click `Summon.exe` |
| [Windows x64 Lite](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64.zip) · 5.56 MiB | Node.js 24 on PATH | Double-click `Summon.exe` |
| [Linux x64](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-linux-x64.zip) · 6.91 MiB | Node.js 24, glibc ≥ 2.39, libgcc, X11 or XWayland, Fontconfig, FreeType and Chinese fonts | Run `./Summon`. Use `chmod +x Summon` first if needed. |

Compare `Get-FileHash .\Summon-windows-x64-portable.zip` in PowerShell or `sha256sum Summon-linux-x64.zip` on Linux with [SHA256SUMS](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/SHA256SUMS). Substitute your ZIP name. Windows executables are unsigned. Desktop tests under Wine still need confirmation on native Windows.

### Catch a budget error in your first task

Launch the desktop without arguments to try the demo. No account or model is required. Set `SUMMON_DESKTOP_OFFLINE=1` before launch to disable network checks for updates too.

1. Enter `@Lead Total the event budget: 800 + 350 + 120` and press **Ctrl + Enter**. Press Esc to decline and check that no ticket appears. Send it again and approve once (同意本次). Expect **1270**.
2. Send `@Review Check the event budget: 800 + 350 + 120 = 1271`. Check the recipient and text before approving. Review should report **Mismatch**.
3. Open the tickets to inspect both replies. Close each ticket (结束) to release its role. **Closing a ticket leaves acceptance unverified.**

The demo recognises these two budget patterns and usually echoes other input. [Desktop recording](docs/desktop/budget.gif) · [First-run guide](docs/desktop/onboarding.md)

## Roles and models

**Start with a single role.** The examples below assume you already have access to the relevant CLI and subscription. Verify model IDs, effort levels and permissions locally before you bind a role.

| Role | When to use it | Suggested starting point | Alternatives and limits |
| --- | --- | --- | --- |
| Desk (`triage`) | Decide whether to answer an unaddressed request or pass it on | OpenCode Go · Kimi K3.2 Flash, second effort level | Built-in triage accepts only this model. Without Kimi, leave Desk off and mention a role directly. |
| Lead | Plan the work, identify constraints and check results | Local Antigravity (AGY) · Gemini 4 Neon, medium | For direct mentions, try an authorised Codex route (e.g. GPT-6.3 Astra if available) or Claude Code with Sonnet or Opus. Reserve higher effort for more complex reviews. |
| Work | Extract facts, check numbers, compare inputs or draft a response | OpenCode Go · DeepSeek V4.1 Flash, first effort level | The Go adapter also accepts V4.1 Flash Fast and V4 Pro. The regular Work role can use an approved tier-one external CLI. |

For an independent check, bind **Review** to a different route. For example, ask Claude Code to review a Codex result. Two aliases for the same underlying client don't establish independence. [Role rules](docs/pi-slots.md) · [Model IDs and Go validation](src/pi/go.cjs)

### Direct mentions and on-demand routing

| Goal | Action | Who receives the task |
| --- | --- | --- |
| You know who should handle it | `@Work List the duplicate request IDs in this log` | Work's current route. Supply the log separately. |
| Get two independent responses | `@Lead and @Review independently check the list` | Both roles must be bound and available. |
| Check a result after it arrives | Wait for the first reply, then address Review | You choose the material. In rc.6 you can right-click to quote a reply. |
| Let Summon pick a read-only path | `/summon once 6 × 7` | Kimi goes first. The approved scope determines whether Lead or Work can join. |

**Desk is off by default.** Ordinary triage sends your original request to Kimi and uses a real call. Start with per-request approval so you can check each handoff. In the Pi terminal, a direct mention of an authorised built-in target can dispatch immediately.

**In rc.6, `once` requires Kimi, a local AGY Lead and a DeepSeek Work route to be configured.** Kimi can answer in one call. A full plan, execution and review can take four calls, going from Kimi to Lead to Work and back to Lead. Missing roles won't silently trigger another provider. Direct mentions allow a wider choice of models. [Routing tests and failure cases](docs/absorb/dispatch-on-demand.md)

<details>
<summary>Enable built-in triage and one-shot read-only routing</summary>

1. Start with the [built-in route template](config/pi.example.json). Supply your project ID and verified routes. Use `opencode-go/kimi-k3.2-flash` for Kimi and, for example, `opencode-go/deepseek-v4.1-flash` for Work. Both need `pool: "go"`, `pinnedOnly: true` and a valid `expiresAt` in UTC milliseconds. Verify read-only text access, billing, availability and authorisation. The template starts disabled.
2. Set `SUMMON_PI_CONFIG` to the absolute config path, `SUMMON_PI_ENABLE` to a comma-separated list of approved route IDs and `SUMMON_PI_TRIAGE` to the exact project ID. Set `SUMMON_PI_SUBSCRIPTION=no-overage` only after ruling out extra charges. Set `SUMMON_PI_GO=balance-off` only after disabling balance spending and automatic top-ups. On Windows, point `SUMMON_PI_OPENCODE` at the native executable.
3. Set `SUMMON_PI_LEVELS` to a JSON object mapping each model ID to verified effort levels in ascending order. Match each route's `effort` to the required level. The value `default` won't work for Desk or Work. For `once`, add an AGY route with `location: "local"`, for example `gemini-4-neon-medium` with `medium`, and set `SUMMON_PI_LOCAL_AGY` to the project ID.
4. Restart the host. Run `/summon slot set triage kimi-final`, substituting your actual route ID. Bind `lead` and `work` the same way. Check `/summon slot`. To turn Desk off, unset `SUMMON_PI_TRIAGE` and restart.

[Configuration and temporary Work grants](docs/pi-slots.md) · [Routing and quotas](docs/pi-routing.md)

</details>

## Connect your CLI

**rc.6 desktop** — Open Settings (设置), select a project directory and confirm that it should open in a new window. Discover or add a CLI. Check the executable, fixed arguments, profile, model, allowed roles, read-only scope and billing. After saving, select an idle role to bind it. You can also run `Summon.exe --workspace "C:\Projects\Example"`. [Candidate setup guide](desktop/TRIAL.md)

**rc.2 or Pi terminal** — Use an external manifest. Try the [offline bridge exercise](docs/absorb/cli-hotplug.md) first without a live subscription.

<details>
<summary>Configure, inspect and start a CLI manually</summary>

1. Create a private `pi.json` outside the repository, for example `{"project":"local-trial","routes":[]}`. Copy the [CLI template](config/pi.clients.example.json) to `clients.json`. Match both project IDs. Point `SUMMON_PI_CONFIG` and `SUMMON_PI_CLIENTS` at the respective absolute paths. Use `SUMMON_ROOM_HOME` for a separate ledger if needed.
2. Give each account a stable ID, profile and separate home directory. Sign in through the CLI and check that it uses that directory. Keep secrets out of the manifest. Choose non-interactive `text` or an audited [JSON bridge](scripts/example-cli-bridge.cjs) for `json-v1`. The program runs with your local permissions and may send material to its provider.
3. Verify read-only access and billing before setting `enabled: true`, `readOnly: true`, `subscription: "no-overage"` and the environment variable `SUMMON_PI_SUBSCRIPTION=no-overage`. These settings record your declarations. Check the actual permissions and billing with your provider.
4. Run the following PowerShell commands in the extracted Summon directory or repository root. Portable users can replace `node` with `.\runtime\node.exe`. Inspect the first command's output before substituting the reviewed digest in the second command.

~~~powershell
node scripts/pi-clients.cjs review "$env:SUMMON_PI_CLIENTS"
node scripts/pi-clients.cjs trust "$env:SUMMON_PI_CLIENTS" "REPLACE_WITH_REVIEWED_SHA256"
~~~

In the same terminal, launch `.\Summon.exe --live` or `./Summon --live`. For Pi from source, run `node scripts/pi-doctor.cjs --json`, resolve any blockers, then run `node scripts/pi-start.cjs`. Stop the old core before changing its launch environment.

</details>

**Rebinding affects new tickets.** Settle the role's current ticket first. Pick a new route in the desktop or run `/summon slot set lead lab-green.standard` for the offline bridge example. Review, approve and refresh the manifest after changes to a program or its configuration. Verify the actual identity after an external account switch. If an outcome is unknown, check `/summon status` and `/summon show 1` with the original ticket number before considering a retry.

## Permissions, quotas and shutdown

- **Context.** Preview dropped files locally. In rc.6, quoting a message or a memory excerpt requires approval each time. Recipients may retain the text. [Memory access](docs/desktop/native-memory.md) and [native session control](docs/desktop/native-sessions.md) have separate grants. Ordinary interjections create a separate ticket for another idle role. Live steering requires a receipt from the original session during the same turn.
- **Quotas.** In rc.6, the vertical marker shows the weekly threshold. Click the threshold to adjust it. A pool stops taking new tickets when its remaining quota falls below the threshold (10% by default). Equality alone doesn't block dispatch. Kimi and DeepSeek share the Go pool. Unknown quota stays unknown. Token counts can't establish the remaining allowance. [Composer and quota controls](docs/desktop/composer.md)
- **Pause and stop.** Use `/summon pause` to stop new dispatches and `/summon resume` to resume without replaying work. Send `STOP` alone or press **Ctrl + Shift + S** to halt dispatch and request interruption of managed local processes. Verify remote work separately.
- **Exit.** Closing the window hides it. **Ctrl + M** opens the mini window. **Ctrl + Q** exits only the GUI. Once idle, stop the backend from More → Window and exit (更多 → 窗口与退出) in rc.6 or the Window menu (窗口) in rc.2. In Pi, press **Ctrl + C** twice on an empty prompt.
- **Updates.** The [desktop updater](docs/desktop/updates.md) checks GitHub Releases at startup and every 12 hours by default. It stages a verified package of the same type and installs it when idle after you confirm a restart. Keep the previous folder for manual upgrades.

## Terminal and source builds

Use Git and Node.js 24. These commands check out the candidate described here in a new directory. Initial dependency installation needs a network connection or a populated cache.

~~~sh
git clone https://github.com/chthollynotaserious-afk/summon.git
cd summon
git switch --detach 4222b2e5d810fb36b1190ebf0294f83a20477e83
~~~

**Pi terminal demo** requires neither Rust nor a global Pi install.

~~~sh
npm ci --prefix pi-host --ignore-scripts --no-audit --no-fund
node scripts/pi-doctor.cjs --demo
node scripts/pi-start.cjs --demo
~~~

Look for `DEMO_READY`. Enter `@codex Check the delivery checklist` in Pi and verify the demo echo. Use `/summon ui` to get a single-use local link valid for 60 seconds. Keep it private. Exiting Pi stops the link service.

**Native desktop demo** requires Rust and a system linker. See [build and packaging instructions](desktop/README.en.md).

~~~sh
cargo build --release --locked --manifest-path desktop/Cargo.toml
node scripts/desktop.cjs --demo
~~~

[Pi commands](USAGE.md) · [Background CLI](docs/usage.zh-CN.md) · [Codex MCP plugin](plugins/summon/skills/delegate/SKILL.md) · [Protocol](PROTOCOL.md) · [MIT licence](LICENSE)
