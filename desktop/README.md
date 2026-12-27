# Summon Desktop

[试用说明](TRIAL.md) · [English](README.en.md) · [v1.1.0-rc.1 复验](../docs/desktop/v1.1.0-rc.1.md) · [构建产物、运行截图和实测边界](../docs/desktop/README.md) · [Slint 和 Qt 对照](../docs/desktop/probes/README.md)

可选的 Rust + Slint 原生视图。原来的 Pi、CLI、MCP 和 HTML 入口均可独立使用。运行需要 Node.js 22.13 及以上版本，推荐 Node 24。只有从源码构建桌面端才需要 Rust 和本机链接器。

在仓库根目录执行以下命令，离线演示将使用本机用户目录下单独的 .summon/desktop-demo 测试账本。

~~~sh
cargo build --release --locked --manifest-path desktop/Cargo.toml
node scripts/desktop.cjs --demo
~~~

演示可以输入「@Lead 核对交付清单」。查看确认中的原文、完整材料与收件人。批准后会收到本地回声。点任务看详情，结束工单释放岗位。演示没有模型和真实验收证据。

使用「设置」选择项目，或运行 `node scripts/desktop.cjs --workspace "/绝对路径/项目"`。初次打开没有获准的程序。先在「设置」里发现或手动添加 CLI，核对路径、固定参数、专用账号目录、授权和费用，再绑定空闲岗位。可用的 [输入联想、消息菜单与分池额度](../docs/desktop/composer.md) 随项目状态变化。仅查看记忆可用 `--project` 加目录。

如需沿用已有 Pi 配置，按 [CLI 接入](../docs/absorb/cli-hotplug.md) 设置项目配置、登录和外部清单，去掉命令中的 --demo。点成员选择可用的 CLI、profile、模型和档位。请只启动自己信任的本地程序。再次运行启动命令唤起原项目，沿用该核心启动时的环境。要更换项目配置文件或环境变量，请先停止旧核心。已有清单内容可直接通过「设置 → 刷新清单」重读。

关闭窗口隐藏界面。按 Ctrl + Q 真正退出 GUI，已获批准的在途任务继续执行。通过「更多 → 窗口与退出」可单独停止该项目的桌面核心。在途操作会阻止关闭核心。重开后从同一 Pi 账本读取群组、岗位和工单，旧确认及未发送的文字不会恢复或重发。插话需明确点名另一个空闲岗位并确认独立任务。

Ctrl + Enter 发送，Esc 拒绝或返回，Ctrl + Shift + S 急停。急停先暂停新任务，再请求中断受控本机进程。结果未知时请查原单。

无图形环境可运行 node --test tests/pi-desktop.test.cjs。Linux 真实窗口测试需要 Xvfb、xdotool、xclip、ImageMagick、Python 3、psutil、中文字体和已构建程序，请仅在独立的虚拟桌面中运行。

~~~sh
xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" python3 tests/ui-desktop.py
xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" python3 tests/ui-desktop.py --manage
~~~

`--manage` 使用临时项目和两种协议的替身程序。Linux 端第一次移除 CLI 时会短暂锁住测试账本，复验一次同意后只撤销指定 profile。Windows 不模拟跨系统写锁，仍核对清单和授权记录均已更新。

托盘和 Ctrl + M 都能调出带急停的迷你窗。支持 Windows 通知区域与 Linux 的 StatusNotifierItem。桌面环境无托盘时，再运行一次相同的启动命令即可找回隐藏的窗口。GUI 运行时会用短暂的原生小窗提醒后台审批、回执及额度变化，只显示固定类别。退出 GUI 后不保留通知进程。Linux 的托盘测试还需要 dbus-run-session 和 Python 的 dbus-next。

~~~sh
dbus-run-session -- xvfb-run -a python3 tests/ui-tray.py
~~~

## 文件和目录

拖入小型文本可在本机预览。拖入目录只列当前层候选，最多查看 128 个目录项并列出 32 项，不递归。选用一份文件后，直接点名一个岗位并写任务，检查收件人、权限和完整材料，再同意单次发送。正文中的点名、命令和 STOP 都只是资料。外发只含名称与正文，不附本机路径。拒绝、移除、换群或退出后需重选。收到回复时，CLI 复述的资料可能按原有规则进入原单。

每次一份 UTF-8 文件，最大 8192 字节。支持 txt、md、csv、diff、patch、js、cjs、mjs、ts、rs、slint、py、css、html 和 json。跳过隐藏路径、链接、网络 UNC 路径、二进制和超限文件。沿用本地记忆的保守检查，网址、绝对路径或疑似凭据可能被拒绝。检查无法识别所有敏感信息，发送前请自行核对。只拖入自己有权分享的材料。

测试文件拖放可另外编译 Qt 6 的测试源。它只负责从外部窗口发起标准文件拖放，客户端和发行包不依赖 Qt。

~~~sh
g++ -std=c++17 -fPIC tests/fixtures/desktop-drag.cpp $(pkg-config --cflags --libs Qt6Gui) -o /tmp/summon-drag
SUMMON_DRAG_SOURCE=/tmp/summon-drag xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" python3 tests/ui-desktop.py --drag
~~~

## 从源码构建试用包

从仓库根目录构建。这里用 Rust 1.101.0 和 Cargo.lock，Python 3.10+ 只负责打包。需要 rust-docs 中的标准库版权清单。使用 rustup 的 minimal 配置时请单独添加该组件。打包器离线读取 Cargo 元数据和许可证，首次编译要允许 Cargo 获取依赖。使用本地目标目录或绝对路径的 CARGO_TARGET_DIR。

### Windows x64

日常试用只需完整解压，见 [TRIAL.md](TRIAL.md)。自行构建可用 Visual Studio C++ 生成工具、Windows SDK 和 Rust MSVC 工具链。以下是 PowerShell 原机构建路径，云端未运行 MSVC。

~~~powershell
rustup component add rust-docs
rustup target add x86_64-pc-windows-msvc
cargo build --locked --manifest-path desktop/Cargo.toml --profile bundle --target x86_64-pc-windows-msvc
python desktop/package.py --target x86_64-pc-windows-msvc
~~~

默认打轻量包，运行时需要 PATH 中的 Node 24。在最后一行后追加下方参数会同时生成含 Node 的便携包。使用 [Node 官方原始 ZIP](https://nodejs.org/dist/v24.22.3/node-v24.22.3-win-x64.zip)。脚本先比较固定 SHA256，匹配才会取出 node.exe 和许可文件。文件名和版本必须对应。

~~~text
--node-zip .\node-v24.22.3-win-x64.zip
~~~

### Debian x64 构建 Linux 和 Windows GNU 包

实际采用此路径。构建机需要 C/C++ 编译器、pkg-config、libfontconfig1-dev、libfreetype-dev、gcc-mingw-w64-x86-64-posix 和 g++-mingw-w64-x86-64-posix。下面假定已把官方 Node ZIP 放到仓库外，环境变量 NODE_WIN_ZIP 指向这个文件。

~~~sh
rustup component add rust-docs
rustup target add x86_64-pc-windows-gnu x86_64-unknown-linux-gnu
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc-posix
export CC_x86_64_pc_windows_gnu=x86_64-w64-mingw32-gcc-posix
export CXX_x86_64_pc_windows_gnu=x86_64-w64-mingw32-g++-posix
cargo rustc --locked --manifest-path desktop/Cargo.toml --profile bundle --target x86_64-pc-windows-gnu -- -C link-arg=-Wl,--no-insert-timestamp
python3 -B desktop/package.py --target x86_64-pc-windows-gnu --node-zip "$NODE_WIN_ZIP"
cargo build --locked --manifest-path desktop/Cargo.toml --profile bundle --target x86_64-unknown-linux-gnu
python3 -B desktop/package.py --target x86_64-unknown-linux-gnu
~~~

GNU 目标的链接参数消除 PE 文件头的编译时刻。已获取全部依赖时，给 Cargo 加 --offline 即可断网复建。输出位于 desktop/dist。可用 --output 改到仓库外。两个 Windows 目标使用同一输出文件名，请为不同构建指定不同目录。测试解压包时将 SUMMON_PACKAGE_ROOT 指向含 Summon 可执行文件的解压目录。不要把源码、ZIP、解压目录或测试夹具放在正式的用户配置目录中。

## 只测试本地构建

在仓库根目录运行下方包检查。参数是新解压的、已核对摘要的 Summon 目录。Windows 便携包使用包内 runtime/node.exe 执行。脚本检查文件清单与当前检出源码，并且仅在新建临时目录内测试本仓库的离线字节计数示例、拒绝和关闭工单。不要对不可信的下载运行这段测试。

~~~sh
node tests/package-desktop.cjs "$SUMMON_PACKAGE_ROOT"
~~~

源码和原生窗口复验使用以下命令。

~~~sh
cargo fmt --manifest-path desktop/Cargo.toml --check
cargo clippy --locked --release --manifest-path desktop/Cargo.toml --no-deps -- -D warnings
node --test tests/pi-desktop.test.cjs tests/pi-clients.test.cjs
xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" python3 tests/ui-desktop.py --demo
xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" python3 tests/ui-desktop.py --rooms
SUMMON_DRAG_SOURCE=/tmp/summon-drag xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" python3 tests/ui-desktop.py --quota --drag --measure
dbus-run-session -- xvfb-run -a python3 tests/ui-tray.py --wm-close
SLINT_SCALE_FACTOR=1.5 dbus-run-session -- xvfb-run -a -s "-screen 0 1366x768x24 -dpi 96" python3 tests/ui-desktop-input.py
~~~

--wm-close 用到 python-xlib。中文输入测试需要 fcitx5、拼音词库、XIM 和中文字体。测试仅限隔离的 Xvfb 和独立会话总线，脚本会模拟真实按键、占用剪贴板并关闭它自己创建的进程。可设 SUMMON_SHOTS 为一个新目录以保留截图。对运行中窗口不要在共享桌面直接执行这些脚本。

## Windows 交叉构建物的兼容层复验

以下命令仅用于隔离的 Debian 测试机。运行的是已解压的 Windows x64 二进制。请另备 Wine 64 位环境、Xvfb、xfwm4、dbus-run-session、xprop、xwininfo、stalonetray、xdotool、xclip、ImageMagick、Python 及 psutil。指定全新的测试用 WINEPREFIX 和独立 HOME，勿使用日常的 Wine 配置或桌面。两种 Windows 包放在路径含空格的两个目录下，逐项测试。

- WINELOADER 和 WINESERVER 分别指向可启动该 64 位 Wine 的加载器和服务端绝对路径。WINEPREFIX 需有默认 C 盘及映射 Unix 根目录的 Z 盘。
- SUMMON_PACKAGE_ROOT 是解压后的 Summon 目录。SUMMON_WINE_NODE 是官方 node.exe 的 Unix 绝对路径。便携版自行使用包内运行时，轻量版应额外在 WINEPATH 加入 Windows 形式的 Node 目录。
- SUMMON_TEST_WINE_NOTO 指向本地 NotoSansCJK-Regular.ttc。普通试验需预先将字体装入独立前缀的 drive_c/windows/Fonts。演示模式会新建一次性前缀并自动复制该测试字体，关闭 Slint 字体覆盖。前缀若缺少 Wine 所需的 zlib1.dll，可单独通过 SUMMON_TEST_WINE_ZLIB 提供本机运行库。没有任何字体或 Wine 库进入试用包。
- 各项单独运行，先结束同一测试前缀的其他进程。Windows 拖放使用仅测试用的 CF_HDROP 源。空格路径用另一个小型 Win32 程序验证标准输入逐字回传。SUMMON_TEST_WIN_ECHO 只能指向自己编译的该程序，未设置时 Windows 会跳过此项。

~~~sh
x86_64-w64-mingw32-g++-posix -std=c++17 -Wall -Wextra -Werror -O2 -municode -static -s tests/fixtures/desktop-drag-win.cpp -lole32 -lshell32 -luuid -luser32 -o /tmp/drag.exe
x86_64-w64-mingw32-gcc-posix -std=c11 -Wall -Wextra -Werror -Os -s -static tests/fixtures/cli-echo-win.c -o /tmp/cli-echo.exe
export SUMMON_DRAG_SOURCE=/tmp/drag.exe
export SUMMON_TEST_WIN_ECHO='Z:\tmp\cli-echo.exe'
xvfb-run -a "$WINELOADER" "$SUMMON_WINE_NODE" --test tests/pi-clients.test.cjs tests/pi-desktop.test.cjs
dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" bash tests/fixtures/desktop-wm.sh --demo --wine-tray
dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" bash tests/fixtures/desktop-wm.sh --quota --drag --measure --check-wine-idle
xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" python3 tests/ui-desktop.py --rooms
~~~

--measure 输出前台、隐藏和退出后的进程抽样，并检查限时通知自行消失、同一窗口再次唤起和零重发。可选 --check-wine-idle 只用于发现 Wine 下持续空转的回归。它要求采样窗口内 GUI 低于单核 20%，不改变产品的额度、性能目标或行为。Windows 原机的通知区域、输入法、缩放和系统权限仍应另测。
