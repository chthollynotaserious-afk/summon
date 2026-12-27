# 简体中文和英语 · 桌面与 Pi 网页

本页记录独立试用版 `1.1.0-rc.7`，源码基线为 [#26](https://github.com/chthollynotaserious-afk/summon/pull/26) 的 `4222b2e5`。图片是云端 Linux 原生窗口和 Chromium 的离线演示。没有调用订阅或翻译服务。[后续群聊和窗口修改](https://github.com/chthollynotaserious-afk/summon/pull/29) 单独交付。

## 自己试一次

1. 在单独的目录里解压，保留全部文件。Windows 便携版运行 `Summon.exe`，轻量版需另有 Node.js 24。Linux x64 需要 Node.js 24、X11 或 XWayland、FreeType、Fontconfig 和中文字体，启动方式见[包内说明](../../desktop/TRIAL.md)。使用离线演示，不打开真实项目。
2. 打开「设置 / Settings → 界面语言 / Language」。可选跟随系统、简体中文或 English。中文系统使用简体中文，其他语言回退到英语。浏览器跟随浏览器语言。
3. 输入 `@Lead 请算 800 + 350 + 120`，切换语言，原稿应逐字保留。发出后检查接收者和全文，第一次拒绝，确认没有新增任务。再主动发一次，选同意，等 Lead 回答后，用 `@Review` 复核。
4. 在待确认时退出窗口，再打开检查所选语言、原单和回执。旧确认不能重放。关闭窗口可隐藏到托盘，退出界面与停止核心是不同操作。
5. 实时 Pi 网页与桌面分别保存选择，换端口也能恢复。静态 HTML 演示仅在当前浏览器保存。切换时不翻译模型原文、输入、路径、ID、命令、往来协议或实际发送的正文。核对时看到中文协议块属于正常情况。

| 场景 | 简体中文 | English |
| --- | --- | --- |
| 首单确认 | [桌面](ui-i18n/zh-CN-review-request.png) | [Desktop](ui-i18n/en-review-request.png) |
| Lead 和 Review 回复 | [桌面](ui-i18n/zh-CN-receipts.png) | [Desktop](ui-i18n/en-receipts.png) |
| 语言设置 | [桌面](ui-i18n/zh-CN-settings-system.png) | [Desktop](ui-i18n/en-settings-system.png) |
| 双人演示 | [Pi 网页](ui-i18n/demo-review-zh-CN-1280.png) | [Pi Web](ui-i18n/demo-review-en-1280.png) |
| 窄屏确认 | [390 px](ui-i18n/confirm-zh-CN-390.png) | [390 px](ui-i18n/confirm-en-390.png) |

![Lead and Review, offline](ui-i18n/en-receipts.png)

## 实现和验证

- [桌面偏好](../../desktop/src/language.rs)和[Pi 网页偏好](../../src/pi/language.cjs)各保存一个短值，位于用户目录下的 `.summon/desktop-language-v1` 和 `.summon/web-language-v1`。界面资源随包提供。[共享提示](../../src/pi/ui-strings.json)和 [Web 本地文案](../../ui/language.js)只在显示时使用。确认令牌、收件人和权限检查仍交给原控制器。
- Linux 的 Rust 测试 12 项通过，Clippy 按警告为错误检查。Slint 13 个文件检查了 319 组文案。浏览器在 1280 和 390 像素宽度使用脚本验证派单、拒绝、语言切换、输入法事件和重连。真实系统输入法另在 Linux Fcitx 拼音验证了 125% 和 150% 的选词、键盘拒绝和急停。
- Linux 桌面以全新用户目录在 100%、125%、150% 分别运行两种语言。每次拒绝后 0 单，Lead 同意后 1 单，Review 复核后 2 单。验证了草稿、重启、过期确认和 STOP。模拟更新源从 rc.6 升级并回滚，原单不重发。Wine 运行 Windows x64 便携版完成离线首单和三次托盘恢复。
- Windows 交叉编译与 Wine 不是 Windows 实机验证。中文输入法候选框、不同显示器间拖动、辅助技术、系统通知与真实 CLI 登录仍需用户在本机核对。云端仅使用合成内容。

在已按[桌面开发说明](../../desktop/README.md)准备依赖的隔离环境执行下列命令。图形测试另需 Xvfb、xdotool、xclip、ImageMagick、psutil、Playwright 和 Chromium。

```sh
python3 -B tests/ui-slint-i18n.py
node --test tests/pi-display.test.cjs tests/pi-browser-language.test.cjs
cargo test --locked --release --manifest-path desktop/Cargo.toml
cargo build --locked --release --manifest-path desktop/Cargo.toml
for scale in 1 1.25 1.5; do
  SLINT_SCALE_FACTOR=$scale xvfb-run -a -s '-screen 0 2560x1600x24 -dpi 96' python3 -B tests/ui-languages.py
done
python3 -B tests/ui-browser.py
```

## 包体

三包来自干净的 `50726b5`，其中原生编译输入与 `d68c9d2` 一致。与 rc.6 使用相同的 bundle 配置和架构。只比较 ZIP 字节数。rc.6 原件、历史标签和公开发布均未改动。

| x64 | rc.6 字节 | rc.7 字节 | 增量 |
| --- | ---: | ---: | ---: |
| Windows 便携，含 Node.js 24.22.3 | 41,320,174 | 41,411,395 | +91,221 |
| Windows 轻量 | 6,366,765 | 6,457,985 | +91,220 |
| Linux | 7,823,384 | 7,919,300 | +95,916 |

已核对 SHA-256、ZIP 路径、CRC、清单、许可证和共同文件。试用包随私下交付的校验文件分发。
