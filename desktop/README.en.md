# Summon Desktop v1.1.0-rc.7 candidate

[简体中文](README.md) · Private bilingual test build. The Windows executables were tested in Wine. Native Windows validation is pending.

Extract the entire ZIP to a trusted folder. Keep the directory layout intact. Windows portable includes Node.js 24.22.3. Windows lite and Linux use Node.js 24 on your PATH. Use x64 and install a Chinese font. Linux needs an X11 or XWayland session, Fontconfig and FreeType. No service or system-wide login is installed.

## Choose the language

The first launch follows your system language. Choose **Settings → Language** to switch to **English**, **简体中文** or **Follow system**. Your choice stays on this device. The Pi browser has its own setting. Changing language never translates a draft, model output, command or CLI argument.

## Try the two-ticket exercise

On first launch choose **Try offline example** to fill in a sample draft. Send and approve it yourself. **Skip** skips the guide. Reopen it with **More → Quick tour**, or choose **Settings** to see CLI setup.

1. Double-click `Summon.exe` or run `./Summon` on Linux. The default offline demo uses a separate ledger in `~/.summon/desktop-demo`. No account, model or network is needed.
2. Enter `@Lead Total the event budget: 800 + 350 + 120` and press **Ctrl + Enter**. Check the recipient, scope and full text. You can press Esc to reject, then try again and click **Approve once** to approve once.
3. When Lead returns 1270, send `@Review Check the event budget: 800 + 350 + 120 = 1270` as a new message. Review and approve it separately. Try changing 1270 to 1271 to see a mismatch. The exercise runs a local integer sum. Other messages echo the supplied text.
4. Open each ticket on the right and choose **Close ticket** to close it. Formal acceptance requires a separately reviewed test suite. With ordinary CLIs use **Follow-up** to address a different idle role while a job is running. It needs its own confirmation and leaves the original CLI input intact.
5. Dragging in a file or folder shows a local preview. Select one small UTF-8 text file (up to 8192 bytes), name one recipient and check the outgoing text before approving. Sensitive-content detection can miss secrets.

## Control the session

**Pause** blocks new work. **Stop**, standalone `STOP` or **Ctrl + Shift + S** also requests interruption of controlled local processes. Verify unknown outcomes on the original ticket before trying again. Resuming does not resend.

The **More → Window and quit** menu offers hide, mini window (**Ctrl + M**), quit GUI (**Ctrl + Q**) and stop core. Quitting the GUI leaves approved work running without notifications. Reopen the same project to reconnect. To exit completely, wait until idle, choose **Stop the core and quit** and confirm.

## Chat and limits

- Type `@` for available members or `/` for commands. Select a suggestion with the arrow keys and edit the draft before sending. Ask for independent parallel work explicitly. Send sequential requests one step at a time.
- Right-click and choose **Copy text** (copy) or **Quote** (quote the visible excerpt). Name a single recipient and review the full outgoing message before approving. Changing groups clears the draft and this window’s memory and session grants. Keep secrets off the clipboard.
- Start with **Ask first** (ask first). Broader access can send tasks or selected files directly. Quoting a message, sharing a memory and controlling a session each require their own consent.
- Check **Quota** for separate pool balances and reset times where available. Select **Weekly pause threshold** to review a change to the project threshold. Each pool stops new work below that weekly percentage. A short-window refresh alone cannot lift a weekly stop. The missing weekly balance and reset stay unknown. A stale or missing reading does not verify available funds.

## Read native memory

This build adds a [read-only memory panel and six-client support table](https://github.com/chthollynotaserious-afk/summon/blob/codex/summon-cloud-final-02/docs/desktop/native-memory.md). Use `--project` with an absolute project folder and choose **Memory**. Check the location and scope, grant access, search, preview and revoke. Select another profile without writing a manifest or moving data. Global or uncertain matches require separate permission. This mode disables dispatch.

Linux checks used real Codex and Claude Code binaries with synthetic inputs. Antigravity IDE Knowledge Items were tested with fixtures. AGY CLI 1.6.4 long-term memory remains unverified. Quoting from a configured `--live` project needs an explicit line selection, one recipient and separate approval. The recipient may keep the text.

## Continue a native session

This build supports [project and profile scoped sessions](https://github.com/chthollynotaserious-afk/summon/blob/codex/summon-cloud-final-02/docs/desktop/native-sessions.md). Open **Sessions** in a reviewed live project, authorize discovery, verify the ID and bind the role. Send `@Lead Check printing costs first`. Check whether the prompt says **Steer** (current turn) or **Resume** (next turn). Regular CLI interjections still create a separate ticket.

Codex same-turn steering and Claude Code idle continuation ran against local fixtures with real Linux clients. AGY discovery requires authentication. Check the matrix for IDE and Windows limitations. Memory access requires separate consent. Unbinding leaves the original task alone.

## Your own tools

1. Click **Settings**, enter the absolute project folder, and confirm opening its own window. You can also run `./Summon --workspace "/absolute/path/to/project"` or `.\Summon.exe --workspace "C:\Projects\Example"`. The project ledger and initially empty catalog live under your user directory.
2. Choose **Settings → Find CLIs** for a folder outside your project or **Add CLI** for manual entry. Pick noninteractive `text` or a reviewed `json-v1` bridge. Verify the fixed script, arguments, account home, model, level and roles. Discovery and inspection do not run the program. An approved CLI can act with your permissions and send tasks to a provider. Check the login, read-only restrictions and billing before granting access.
3. Click an idle role and confirm the exact change of CLI, profile and level. Send a harmless `@Lead` request. Resolve active, uncertain or pending tickets before switching. Unbind first, then remove the authorization in **Settings**. This preserves external logins and old tickets.

### Existing Pi configuration

Only use `.\Summon.exe --live` or `./Summon --live` when you have reviewed your project configuration and CLI permissions. Set `SUMMON_PI_CONFIG` to the absolute project configuration path in that shell. Use `SUMMON_PI_CLIENTS` for a private, user-approved catalog outside the project. Check the executable, fixed arguments, optional script, per-profile home, scope and cost. The examples in `config/pi.clients.example.json` are disabled. Keep credentials out of these files and use the CLI's own login. Your read-only and billing declarations cannot verify the account.

Run `node scripts/pi-clients.cjs review <catalog>`, then `node scripts/pi-clients.cjs trust <catalog> <reviewed SHA256>` only after inspecting that exact configuration. Portable users can run `.\runtime\node.exe` in place of `node`. Click **Settings → Refresh list** to refresh. Click an idle role to change the tool. Changes to the catalog require review and trust again. Stop the old core before changing startup settings. See the [versioned guide](https://github.com/chthollynotaserious-afk/summon/blob/v1.1.0-rc.2/README.md) for the full steps and cost controls.

## Verify or remove

This unsigned trial includes `MANIFEST.sha256`, `LICENSE` and `licenses/`. Portable also includes `runtime/LICENSE.txt`. Check the archive against the accompanying SHA256SUMS before running it. To remove it, stop the core and remove the extracted folder. Your ledger and private configuration remain outside the app directory.

## Desktop updates

**More → Desktop updates** checks this repository's Releases at startup and every 12 hours, and stages verified same-package minor releases. Disable it or check manually there. Set SUMMON_DESKTOP_OFFLINE=1 to launch without update traffic. Finish work, close other project cores and save drafts before confirming a restart. Keep all user files outside the application folder. See [updates and recovery](https://github.com/chthollynotaserious-afk/summon/blob/v1.1.0-rc.2/docs/desktop/updates.md).
