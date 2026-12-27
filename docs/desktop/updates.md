# Desktop updates / 桌面更新

## 第一次升级

桌面 v1.1.0-rc.2 首次带更新器。rc.1 和更早的包需要手动升级一次。先在所有项目结束工单，停止旧核心。把新包解压到独立目录，保留原包和用户目录。用相同的启动方式打开。真实项目继续使用原来的外部配置路径。请勿把 CLI 或配置放到安装目录里。

「更新」面板显示当前版本、目标版本、说明和下载进度。默认在启动时异步检查，此后运行期间每 12 小时检查一次。可关闭自动检查并手动检查。设置 `SUMMON_DESKTOP_OFFLINE=1` 可让这次启动完全不检查更新。源码模式没有自动更新。仅检查原仓库最近 50 个发布项，传输使用 GitHub 的 HTTPS 连接，不传群聊、账本、路径、授权信息或本机版本。GitHub 可见网络地址和所请求的包。访问受限时继续使用当前版本。

- 只接受本主版本内更高的语义版本。正式版只取正式版，RC 可取新的 RC 或正式版。使用原来的 Windows x64 便携版、轻量版或 Linux x64，不切包型。
- 在本地暂存已核验的包。所有工单须空闲，请先结束或验收回执、处理待确认事项、关闭其他项目并保存草稿。选择「安装更新」后还有一次 60 秒重启确认。新操作、切群、撤销或断开窗口会使确认失效。更新不会发 STOP、杀外部 CLI、清空队列或补发旧单。
- 更新只交换应用目录。发现额外文件、改动、链接或权限不足会拒绝安装。新程序启动失败时先恢复旧目录再重启。状态无法判定时保留两个版本，避免再次启动。检查相邻的 `.summon-update-*/result.txt`。如遇进程崩溃或停电，先核对并关闭所有核心，再从相邻的 `previous` 恢复，或重新解压旧包。请保留外部配置和账本。
- 更新依赖在线签名验证。仅凭下载页上的 SHA256SUMS 不会触发升级。Windows 包未作 Authenticode 签名，Windows 真机的文件占用和重启仍需验证。

## First update

Desktop v1.1.0-rc.2 introduces the updater. On rc.1 or earlier, finish open work and stop each old core. Download once, extract into a fresh directory, retain the original folder and reopen with the same external settings. Keep application files separate from your data.

Use **更新** to inspect the current and proposed versions, notes and progress, disable background checks or request a manual check. The installed host checks asynchronously at startup and every 12 hours. Set `SUMMON_DESKTOP_OFFLINE=1` to disable all update requests for this launch. Source checkouts do not self-update. GitHub receives the ordinary HTTPS request and the selected public package name. No private token, project information or application data is sent. The demo works offline.

The updater considers the latest 50 releases within the same major version. Stable tracks stable. A release candidate can advance to another RC or a stable release. No downgrade or change to the current Linux x64, Windows x64 lite or Windows x64 portable package is permitted. The approved download is cached outside the application folder. A separate 60-second confirmation is required to restart. Save edits, finish approvals and outstanding tickets and close other project cores first.

The installer refuses a modified application directory. A temporary helper validates the exact archive again, probes the new runtime and native window, swaps same-volume directories and waits for the new host's ready event. A definite launch failure restores the old application. An ambiguous launch is left for inspection without a second start. For a power loss or process crash, stop all cores, inspect the adjacent `.summon-update-*/result.txt`, and restore `previous` or extract the previous package again. User profiles, bindings and task data stay outside these directories. Remove old backups manually after checking the new install.

## Trust and reproducible packaging

1. Build the three packages from a reviewed candidate with identical source and toolchain inputs. Use one clean output directory. The final invocation of `desktop/package.py` writes `desktop-update.json` and prints two trailers once all three ZIPs exist. The index binds the desktop version, concise notes, file names, exact sizes and SHA-256 digests. Update the notes in `desktop/changes.txt` before packaging.
2. Run the normal pull request checks. Include the exact `Summon-Desktop-Tag` and `Summon-Desktop-SHA256` lines in the **GitHub-signed merge commit**. Use a two-parent merge by the repository owner. Wait for successful main push CI on that exact commit. Rebuild the tagged sources and require byte equality before attaching the index and packages. Never replace a published artifact. A changed output requires a new reviewed version.
3. Online verification trusts GitHub's HTTPS endpoint, its verified PGP signature result and the repository owner's account. It checks the actual signed payload, both parent IDs, the GitHub web-flow committer, owner, exact tag and index digest, reachability from main, and successful main push CI. It accepts only owner-authored releases with owner or official GitHub Actions uploads in this repository. This is an online signature check. It does not provide offline publisher identity, Authenticode or protection against compromise of the trust provider.
4. The ZIP reader accepts the limited format written by the packager. It verifies both headers, bounded sizes, regular modes, safe path components, case collisions, CRCs and internal SHA-256 entries. The installer never executes a program named by release notes. A failed proof, partial download, unsafe archive, unavailable network or unsupported installation never auto-installs.

## Recheck

Run `node --test tests/pi-updates.test.cjs tests/pi-desktop.test.cjs` on a clean checkout. For the Linux desktop test, build an isolated rc.2 package and a second test build with the desktop crate and lockfile version advanced to rc.3. Keep the latter local.

```sh
SUMMON_SHOTS=/tmp/summon-test-screens xvfb-run -a -s '-screen 0 1600x1000x24 -dpi 96' \
  python3 tests/ui-update.py /absolute/rc2/Summon /absolute/rc3/Summon-linux-x64.zip
```

The test serves synthetic GitHub metadata through an external test fixture. It runs actual desktop binaries, the installer process, a simulated offline task and the second boot. The second case deliberately fails the new host after the exchange. A recorded rc.3 here is a local fixture only. Linux Xvfb passed both cases. Windows restart behavior remains unverified.

[Actual Linux restart confirmation with the offline fixture / Linux 离线升级确认截图](update-confirm.png)
