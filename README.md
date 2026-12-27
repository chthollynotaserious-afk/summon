# Summon

[简体中文](README.zh-CN.md) · [Terminal demo](#terminal-demo) · [Desktop demo](#desktop-demo) · [Connect your own CLI](#connect-your-own-cli) · [Stop and exit](#stop-and-exit)

**Summon brings your AI command-line tools into one local group chat.** Ask Lead to check a delivery list, then give Review the parts you want double-checked. Each ticket shows who received what and how they replied. Use Codex, Claude Code, Antigravity (AGY) or your own CLI. Switch tools or accounts behind an idle role and keep the earlier tickets.

![Summon desktop in light mode with a Lead request and demo reply on the left, roles, tickets and quota on the right, and a red emergency stop button](docs/desktop/demo.png)

*Actual desktop window with a local echo and unknown quota. The interface is in Chinese. See [dark mode](docs/desktop/wine-accepted.png) and the [approval dialog](docs/desktop/approval.png).*

## First run

Start with Git and **Node.js 24**. Run the commands below from the repository root. Pick either demo. Neither needs a model, API key or subscription.

~~~sh
git clone https://github.com/chthollynotaserious-afk/summon.git
cd summon
~~~

Getting the source and dependencies takes a network connection or a complete cache. Once prepared, both `--demo` modes work offline with local stand-ins. Their histories live separately under your home directory in `.summon/pi-demo` and `.summon/desktop-demo`. For a mock interface only, open the local [ui/summon.html](ui/summon.html) in a browser.

### Terminal demo

Use an interactive terminal. The first line installs the pinned Pi 1.12.0 locally. You can append `--offline` if your npm cache is complete. No global Pi installation or GUI build is required.

~~~sh
npm ci --prefix pi-host --ignore-scripts --no-audit --no-fund
node scripts/pi-doctor.cjs --demo
node scripts/pi-start.cjs --demo
~~~

1. Look for `DEMO_READY`. You can ignore Pi’s `No models available` warning in the demo. Skip login.
2. In Pi, enter `@codex Check the list`. Expect `[DEMO codex] Check the list`. Type `/summon status` to find the ticket number, then `/summon show 1` to read ticket 1. Substitute your actual number throughout.
3. For browser approvals, enter `/summon ui`. Open the single-use link on the same computer within 60 seconds. Keep it private and leave Pi running. Send another `@codex` request and review the full text before declining or approving it. Exiting Pi closes this browser connection.

### Desktop demo

The native Rust and Slint window runs independently of the Pi terminal. Building from source requires Rust (tested with 1.101.0) and a native linker. On Windows use Visual Studio C++ Build Tools and the Windows SDK. On Linux prepare X11, Fontconfig, FreeType and Chinese fonts. See [build and packaging instructions](desktop/README.md).

~~~sh
cargo build --release --locked --manifest-path desktop/Cargo.toml
node scripts/desktop.cjs --demo
~~~

Lead and Review are assigned on first launch. Type `@Lead Check the list` and press **Ctrl + Enter**. Check the recipient, permissions and full outgoing text. Try Esc to decline, then send again and choose **同意本次** (approve once). After the `[DEMO codex]` reply, open the ticket on the right. **结束** (close) frees the role. Acceptance requires separate verification.

If you already built a [trial package](desktop/TRIAL.md), extract it in full and run `Summon.exe` or `./Summon`. These launch the demo by default. The Linux GUI ran under Xvfb and the Windows x64 executable ran under Wine. Native Windows input methods, system tray, mixed DPI and permissions still need testing on Windows hardware. See the [test record](docs/desktop/README.md).

## Connect your own CLI

Try the [offline bridge walkthrough](docs/absorb/cli-hotplug.md) first. Its `lab-green` example only counts input bytes. A real CLI runs with your local permissions and can send data to its provider.

1. **Keep configuration outside repositories.** In a private directory, create `pi.json` with, for example, `{"project":"local-trial","routes":[]}`. Copy the [CLI template](config/pi.clients.example.json) to `clients.json`, match the `project` values and remove unused entries. Set `SUMMON_PI_CONFIG` and `SUMMON_PI_CLIENTS` in the launching shell to the respective absolute paths. Use `SUMMON_ROOM_HOME` for a separate ledger directory. On Unix use mode `700` for private and profile directories and `600` for the manifest.
2. **Keep accounts separate.** Use the CLI’s own login with a stable `id`, `profile` and a distinct `home` for each account. Verify that the CLI honors that directory. Keep credentials out of the manifest and leave global login unchanged. Specify an absolute executable path, fixed arguments, allowed roles, models and effort levels. Use `text` for non-interactive stdin/stdout, or an audited external [bridge](scripts/example-cli-bridge.cjs) for `json-v1`. Never build a shell command from a prompt.
3. **Check before enabling.** Entries start disabled. Only after verifying read-only access and subscription coverage with no extra charges, set `enabled: true`, `readOnly: true` and `subscription: "no-overage"`, plus `SUMMON_PI_SUBSCRIPTION=no-overage` in the launching shell. These are user declarations.

Inspect the manifest, executable, bridge and all arguments locally. Run the PowerShell commands one at a time. Replace the placeholder on line two with the 64-digit hex digest you reviewed on line one. Chat messages and model replies cannot register programs or change startup arguments.

~~~powershell
node scripts/pi-clients.cjs review "$env:SUMMON_PI_CLIENTS"
node scripts/pi-clients.cjs trust "$env:SUMMON_PI_CLIENTS" "REPLACE_WITH_REVIEWED_SHA256"
node scripts/pi-doctor.cjs --json
~~~

The doctor checks local conditions, including the Pi installation. Investigate `BLOCKED` before proceeding. `LOCAL_CHECKS_PASSED` cannot verify login, billing or remote permissions. Desktop alone does not require Pi. Once verified, launch `node scripts/desktop.cjs` or `node scripts/pi-start.cjs` in that shell **without `--demo`**. Packaged launchers require `--live` for your project.

### Assign and switch roles

Click a desktop member or choose **换绑** in group settings to select a CLI, profile, model and effort. In Pi, try the following one line at a time with the offline bridge above. Wait for the reply before inspecting and closing its ticket.

~~~text
/summon clients refresh
/summon clients check lab-green
/summon slot set lead lab-green.standard
@Lead Check the list
/summon show 1
/summon close 1
~~~

- **Check who will receive the text.** Desktop and browser approvals expire after 60 seconds. The Pi terminal asks before sending to a custom CLI role. Direct terminal requests to an enabled built-in target such as `@codex` can dispatch immediately.
- **Name two people only for independent work.** In group chat, try `@Lead and @Review independently check the list` with both roles bound and idle. For ordered, conditional or exclusive assignments, send one request at a time and inspect the result before proceeding.
- **Switch when idle.** Resolve running, uncertain or unaccepted tickets first. After changing a manifest or program, review it again, approve and refresh. Old approvals expire. To remove a binding, use `/summon slot drop lead`. When environment variables change, restart Pi or stop and relaunch the desktop core.

## What Desk sends

**Desk triage is off by default.** An ordinary unaddressed request stays local when Desk is off. The demos do not call a triage model. The switch in the static preview only changes the simulation. A live project requires all of the following.

- Add a local OpenCode Go route for `opencode-go/kimi-k3.2-flash` to the project using the [built-in route template](config/pi.example.json). On Windows set `SUMMON_PI_OPENCODE` to the native executable’s absolute path. Set a valid `expiresAt` (UTC milliseconds), `pool: "go"` and `pinnedOnly: true`. Verify read-only access and subscription coverage. Set `SUMMON_PI_GO=balance-off` only after disabling balance payments and auto-recharge. List authorized built-in route IDs in `SUMMON_PI_ENABLE`, separated by commas.
- Set `SUMMON_PI_TRIAGE` to the **exact project ID** and supply verified effort levels in ascending order per model in `SUMMON_PI_LEVELS`. Restart the host. In Pi, bind the actual route ID with `/summon slot set triage kimi-final`. Triage needs the second level, Work the first. Neither accepts `default`. Bind Lead and Work as needed. To disable Desk, unset `SUMMON_PI_TRIAGE` and restart the host.
- In regular triage, the first approval sends the original request to Kimi and **uses a real model call**. Routing to Lead or Work needs another approval. Ambiguity, timeout or malformed output stops the handoff. Triage grants no write access. The separately preauthorized `/summon once` flow has its own call limits. See [roles and triage](docs/pi-slots.md).

## Permissions and quota

- **Share only what is needed.** Dropping a file or folder opens a local preview. Select one text file and one recipient, then confirm. [Local IDE tasks and memory](docs/pi-local-context.md) are off by default and read-only per project. Quoting a passage needs separate consent. Protect the local ledger since replies can repeat the input.
- **Check limits before dispatch.** Use `/summon status` for project status and `/usage` for usage. Token counts cannot establish your subscription balance. Custom CLI quota is unknown. By default, the project blocks new dispatches when recorded weekly remaining quota for Codex or AGY falls below **10%**. Missing readings give no guarantee. Check subscription coverage, task budgets and [quota rules](docs/pi-routing.md).

## Stop and exit

| Goal | Action and result |
| --- | --- |
| Pause or resume | `/summon pause` blocks new dispatches. `/summon resume` allows new work without replaying tickets. |
| Emergency stop | Click **急停**, send `STOP` on its own, or press **Ctrl + Shift + S** on desktop. This pauses dispatch and requests interruption of managed local processes. Check remote work separately. If the result is `UNKNOWN`, inspect the original ticket before retrying. |
| Leave and return | Closing the window hides it. **Ctrl + M** opens the mini window. **Ctrl + Q** exits only the GUI. Approved jobs continue. Run the same command to reconnect and read the original tickets. |
| Shut down | When idle, select **窗口 → 停止核心并退出 GUI** (stop core and exit) and confirm. To exit the Pi terminal, press **Ctrl + C** twice with the input empty. |

<details>
<summary>Optional · Install the local MCP plugin in Codex</summary>

With a plugin-capable Codex CLI, you can use background collaboration independently. Keep the checkout in place because the generated plugin uses absolute paths. Start a new Codex session after installation.

~~~sh
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
~~~

Run `npm test` and `npm test --prefix server` at the repository root for the offline and MCP suites.

</details>

[Pi commands](USAGE.md) · [Background CLI](docs/usage.zh-CN.md) · [Plugin guide](plugins/summon/skills/delegate/SKILL.md) · [Protocol](PROTOCOL.md) · [MIT license](LICENSE)
