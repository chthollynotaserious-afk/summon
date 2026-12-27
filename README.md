# Summon

[简体中文](README.zh-CN.md) · [First two tickets](#check-an-event-budget-in-two-tickets) · [Connect your own CLI](#connect-your-own-cli) · [Terminal demo](#terminal-demo) · [Stop and exit](#stop-and-exit)

**Bring your AI command-line tools into one local group chat.** Ask Lead to total a budget, then send Review just the figures you want checked. Each ticket shows the recipient, outgoing text and reply. Switch an idle role between Codex, Claude Code, Antigravity or your own CLI and keep the earlier tickets.

**[Download Windows x64 portable · Node included, no build needed](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64-portable.zip)**　[Pre-release v1.1.0-rc.2](https://github.com/chthollynotaserious-afk/summon/releases/tag/v1.1.0-rc.2) · [SHA256SUMS](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/SHA256SUMS)

| Pick one download | Requirements | Start inside the extracted `Summon` folder |
| --- | --- | --- |
| [Windows x64 portable](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64-portable.zip) · 38.89 MiB | Includes Node.js 24.22.3. Recommended for a first run. | Double-click `Summon.exe` |
| [Windows x64 lite](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-windows-x64.zip) · 5.56 MiB | Node.js 24 on PATH | Double-click `Summon.exe` |
| [Linux x64](https://github.com/chthollynotaserious-afk/summon/releases/download/v1.1.0-rc.2/Summon-linux-x64.zip) · 6.91 MiB | Node.js 24, glibc ≥ 2.39, libgcc, X11 or XWayland, Fontconfig, FreeType and a Chinese font | Run `./Summon`. If needed, run `chmod +x Summon` first. |

The Windows binaries have no Authenticode signature. Compare `Get-FileHash .\Summon-windows-x64-portable.zip` or `sha256sum Summon-linux-x64.zip` with the published checksum. Extract the whole ZIP and keep its subfolders. The UI is in Chinese. Windows binaries ran in Wine. Input methods, tray, mixed DPI and permissions still need native Windows testing.

![Native Linux desktop recording of a budget request, approval for Lead, a receipt and a second approval and reply from Review](docs/desktop/budget.gif)

*Actual rc.1 desktop recording in Chinese with synthetic inputs. A local stand-in adds integers in the two exercise formats. Other messages echo the input. No model or subscription was used. [Still image](docs/desktop/budget.png) · [Dark mode](docs/desktop/wine-accepted.png) · [Approval dialog](docs/desktop/approval.png)*

## Check an event budget in two tickets

The default **offline demo** needs no login or subscription. On first launch, choose **填入离线示例** to fill in the example, then review the ticket yourself. Skip at any time or replay the [six steps](docs/desktop/onboarding.md) from **关于 → 新手引导**.

Imagine a book club spending 800 on a venue, 350 on refreshments and 120 on printing.

1. Enter `@Lead Total the event budget: 800 + 350 + 120` and press **Ctrl + Enter**. Check the recipient, permissions and full text, then choose **同意本次** (approve once). Esc declines.
2. When `[DEMO codex]` returns 1270, send `@Review Check the event budget: 800 + 350 + 120 = 1270`. Confirm that Review receives only that line. The second reply should report a match.
3. Open each ticket on the right and click **结束** (close) to free the role. Try 1271 in the second message next time to see a mismatch. Acceptance requires separate verification.

**Need to interject?** On rc.2 or with ordinary CLIs, click **插话** while a job runs and address another idle role, for example `@Review Check whether the list includes 120 for printing`. Review and confirm the new ticket separately. The running CLI keeps its original input. If Review needs Lead’s result, wait for that receipt first.

## Updating from an older version

**rc.2 is the first version with [desktop updates](docs/desktop/updates.md).** Finish outstanding tickets and stop the older core, then download once and extract into a fresh folder. Keep settings and user data outside the application folder.

The installed app checks this repository’s GitHub Releases on startup and every 12 hours. It stages the matching package after signature and digest checks. Open **更新** to see progress, check manually or disable automatic checks. Installation requires an idle core and your confirmation to restart. For a fully offline demo, set `SUMMON_DESKTOP_OFFLINE=1` before launch.

## Desktop at idle

These v1.1.0-rc.2 readings cover 12 seconds with the window visible after offline tasks on Debian 13 x64. Each cell shows final RSS and mean CPU as a percentage of one core. A zero means no CPU time registered in this sample. [Measurements, ZIP sizes and reproduction](docs/desktop/v1.1.0-rc.2.md)

| Extracted package and environment | GUI | Node core | External CLI |
| --- | ---: | ---: | --- |
| Portable · Wine 10 | 70.6 MiB · 1.08% | 141.7 MiB · 0.00% | Exited |
| Lite · Wine 10 | 70.9 MiB · 1.50% | 141.9 MiB · 0.17% | Exited |
| Linux · Xvfb | 26.1 MiB · 1.16% | 55.5 MiB · 0.17% | Exited |

These process samples exclude Wine services and test tools. RSS can include shared memory. Active CLIs add their own costs. Native Windows measurements are pending. The figures say nothing about model usage or token savings.

## Connect your own CLI

**Source candidate 1.1.0-rc.6** adds a native setup flow. The rc.2 downloads above use the catalog instructions below. In the candidate, open **设置**, enter your project folder and confirm the new window. Choose **发现程序** or **添加 CLI**, review the executable, fixed arguments, profile, costs and read-only permissions, then save. Click an idle role to bind it. Inspection does not launch a program. Use **刷新清单** to adopt an externally changed catalog. See the [candidate guide](desktop/README.en.md) and [cloud test results and local checks](docs/desktop/cloud-final-02.md).

Type `@` or `/` for members and commands. Right-click a message to choose **复制文字** (copy) or **引用回复** (quote) on an eligible excerpt. Name one recipient, then check the excerpt and recipient before approving. Each pool shows its own balance, available reset times and weekly stop level. Missing data stays unknown. In the candidate, stop the core in **更多 → 窗口与退出**.

### Catalog and terminal setup

Try the [offline bridge walkthrough](docs/absorb/cli-hotplug.md) first. Its `lab-green` example only counts input bytes. A real CLI runs with your local permissions and can send data to its provider.

1. **Keep configuration outside repositories.** In a private directory, create `pi.json` with, for example, `{"project":"local-trial","routes":[]}`. Copy the [CLI template](config/pi.clients.example.json) to `clients.json`, match the `project` values and remove unused entries. Set `SUMMON_PI_CONFIG` and `SUMMON_PI_CLIENTS` in the launching shell to the respective absolute paths. Use `SUMMON_ROOM_HOME` for a separate ledger directory. On Unix use mode `700` for private and profile directories and `600` for the manifest.
2. **Keep accounts separate.** Use the CLI’s own login with a stable `id`, `profile` and a distinct `home` for each account. Verify that the CLI honors that directory. Keep credentials out of the manifest and leave global login unchanged. Specify an absolute executable path, fixed arguments, allowed roles, models and effort levels. Use `text` for non-interactive stdin/stdout, or an audited external [bridge](scripts/example-cli-bridge.cjs) for `json-v1`. Never build a shell command from a prompt.
3. **Check before enabling.** Entries start disabled. Only after verifying read-only access and subscription coverage with no extra charges, set `enabled: true`, `readOnly: true` and `subscription: "no-overage"`, plus `SUMMON_PI_SUBSCRIPTION=no-overage` in the launching shell. These are user declarations.

Run these PowerShell commands in the extracted `Summon` folder or the repository root. Portable users can replace `node` with `.\runtime\node.exe`. Inspect the manifest, executable, bridge and all arguments before trusting them. On line two use the 64-digit hex digest you reviewed on line one. Chat messages and model replies cannot register programs or change startup arguments.

~~~powershell
node scripts/pi-clients.cjs review "$env:SUMMON_PI_CLIENTS"
node scripts/pi-clients.cjs trust "$env:SUMMON_PI_CLIENTS" "REPLACE_WITH_REVIEWED_SHA256"
~~~

**For your own project**, launch `.\Summon.exe --live` or `./Summon --live` from the same shell. A running core keeps its startup settings. Stop it before changing project configuration. Desktop alone does not need Pi.

From a source checkout, `node scripts/pi-doctor.cjs --json` checks the local configuration and Pi dependencies. Investigate `BLOCKED` before proceeding. `LOCAL_CHECKS_PASSED` cannot verify login, billing or remote permissions. Once verified, launch `node scripts/desktop.cjs` or `node scripts/pi-start.cjs` without `--demo`.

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

The candidate’s [one-time read-only request](docs/absorb/dispatch-on-demand.md) still needs a configured Kimi desk, local AGY Lead and DS Work. When an unrelated role is busy, `/summon once` previews only eligible paths. If the task needs the busy role, the handoff stops and keeps the original ticket. Without Kimi, name an available role explicitly.

## Read native memory

**Desktop source build 1.1.0-rc.3** adds a [read-only memory panel and six-client support table](docs/desktop/native-memory.md). The rc.2 downloads above predate it. Use `--project` with an absolute project folder and choose **记忆**. Check the location and scope, grant access, search, preview and revoke. Select another profile without writing a manifest or moving data. Global or uncertain matches require separate permission. This mode disables dispatch.

Linux checks used real Codex and Claude Code binaries with synthetic inputs. Antigravity IDE Knowledge Items were tested with fixtures. AGY CLI 1.6.4 long-term memory remains unverified. Quoting from a configured `--live` project needs an explicit line selection, one recipient and separate approval. The recipient may keep the text.

## Continue a native session

**Desktop source build 1.1.0-rc.4** adds [project and profile scoped sessions](docs/desktop/native-sessions.md). The rc.2 downloads predate this feature. Open **会话** in a reviewed live project, authorize discovery, verify the ID and bind the role. Send `@Lead Check printing costs first`. Check whether the prompt says **实时插话** (current turn) or **空闲续聊** (next turn). Regular CLI interjections still create a separate ticket.

Codex same-turn steering and Claude Code idle continuation ran against local fixtures with real Linux clients. AGY discovery requires authentication. Check the matrix for IDE and Windows limitations. Memory access requires separate consent. Unbinding leaves the original task alone.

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

## Terminal and source builds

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

See the [trial guide](desktop/README.en.md), the [offline bridge in PowerShell](desktop/TRIAL.md) and [desktop test record](docs/desktop/README.md).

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
