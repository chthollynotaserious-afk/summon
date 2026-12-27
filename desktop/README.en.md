# Summon Desktop v1.1.0-rc.4

[简体中文](README.md) · Pre-release with a Chinese interface. The Windows executables were tested in Wine. Native Windows validation is pending.

Extract the entire ZIP to a trusted folder. Keep the directory layout intact. Windows portable includes Node.js 24.22.3. Windows lite and Linux use Node.js 24 on your PATH. Use x64 and install a Chinese font. Linux needs an X11 or XWayland session, Fontconfig and FreeType. No service or system-wide login is installed.

## Try the two-ticket exercise

On first launch choose **填入离线示例** to fill in a sample draft. Send and approve it yourself. **跳过** skips the guide. Reopen it with **关于 → 新手引导**, or choose **接入设置** to see CLI setup.

1. Double-click `Summon.exe` or run `./Summon` on Linux. The default offline demo uses a separate ledger in `~/.summon/desktop-demo`. No account, model or network is needed.
2. Enter `@Lead Total the event budget: 800 + 350 + 120` and press **Ctrl + Enter**. Check the recipient, scope and full text. You can press Esc to reject, then try again and click **同意本次** to approve once.
3. When Lead returns 1270, send `@Review Check the event budget: 800 + 350 + 120 = 1270` as a new message. Review and approve it separately. Try changing 1270 to 1271 to see a mismatch. The exercise runs a local integer sum. Other messages echo the supplied text.
4. Open each ticket on the right and choose **结束** to close it. Formal acceptance requires a separately reviewed test suite. With ordinary CLIs use **插话** to address a different idle role while a job is running. It needs its own confirmation and leaves the original CLI input intact.
5. Dragging in a file or folder shows a local preview. Select one small UTF-8 text file (up to 8192 bytes), name one recipient and check the outgoing text before approving. Sensitive-content detection can miss secrets.

## Control the session

**暂停** blocks new work. **急停**, standalone `STOP` or **Ctrl + Shift + S** also requests interruption of controlled local processes. Verify unknown outcomes on the original ticket before trying again. Resuming does not resend.

The **窗口** menu offers hide, mini window (**Ctrl + M**), quit GUI (**Ctrl + Q**) and stop core. Quitting the GUI leaves approved work running without notifications. Reopen the same project to reconnect. To exit completely, wait until idle, choose **停止核心并退出 GUI** and confirm.

## Read native memory

This build adds a [read-only memory panel and six-client support table](https://github.com/chthollynotaserious-afk/summon/blob/codex/summon-native-memory-02/docs/desktop/native-memory.md). Use `--project` with an absolute project folder and choose **记忆**. Check the location and scope, grant access, search, preview and revoke. Select another profile without writing a manifest or moving data. Global or uncertain matches require separate permission. This mode disables dispatch.

Linux checks used real Codex and Claude Code binaries with synthetic inputs. Antigravity IDE Knowledge Items were tested with fixtures. AGY CLI 1.6.4 long-term memory remains unverified. Quoting from a configured `--live` project needs an explicit line selection, one recipient and separate approval. The recipient may keep the text.

## Continue a native session

This build supports [project and profile scoped sessions](https://github.com/chthollynotaserious-afk/summon/blob/codex/summon-native-session-03/docs/desktop/native-sessions.md). Open **会话** in a reviewed live project, authorize discovery, verify the ID and bind the role. Send `@Lead Check printing costs first`. Check whether the prompt says **实时插话** (current turn) or **空闲续聊** (next turn). Regular CLI interjections still create a separate ticket.

Codex same-turn steering and Claude Code idle continuation ran against local fixtures with real Linux clients. AGY discovery requires authentication. Check the matrix for IDE and Windows limitations. Memory access requires separate consent. Unbinding leaves the original task alone.

## Your own tools

Only use `.\Summon.exe --live` or `./Summon --live` when you have reviewed your project configuration and CLI permissions. Set `SUMMON_PI_CONFIG` to the absolute project configuration path in that shell. Use `SUMMON_PI_CLIENTS` for a private, user-approved catalog outside the project. Check the executable, fixed arguments, optional script, per-profile home, scope and cost. The examples in `config/pi.clients.example.json` are disabled. Keep credentials out of these files and use the CLI's own login. Your read-only and billing declarations cannot verify the account.

Run `node scripts/pi-clients.cjs review <catalog>`, then `node scripts/pi-clients.cjs trust <catalog> <reviewed SHA256>` only after inspecting that exact configuration. Portable users can run `.\runtime\node.exe` in place of `node`. Click **刷新** beside **成员** to refresh. Click an idle role to change the tool. Changes to the catalog require review and trust again. Stop the old core before changing startup settings. See the [versioned guide](https://github.com/chthollynotaserious-afk/summon/blob/v1.1.0-rc.2/README.md) for the full steps and cost controls.

## Verify or remove

This unsigned trial includes `MANIFEST.sha256`, `LICENSE` and `licenses/`. Portable also includes `runtime/LICENSE.txt`. Check the archive against the release's SHA256SUMS before running it. To remove it, stop the core and remove the extracted folder. Your ledger and private configuration remain outside the app directory.

## Desktop updates

**更新** checks this repository's Releases at startup and every 12 hours, and stages verified same-package minor releases. Disable it or check manually there. Set SUMMON_DESKTOP_OFFLINE=1 to launch without update traffic. Finish work, close other project cores and save drafts before confirming a restart. Keep all user files outside the application folder. See [updates and recovery](https://github.com/chthollynotaserious-afk/summon/blob/v1.1.0-rc.2/docs/desktop/updates.md).
