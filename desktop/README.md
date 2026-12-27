# Summon Desktop

可选的 Rust + Slint 原生视图。原来的 Pi、CLI、MCP 和 HTML 入口均可独立使用。运行需要 Node.js 22.13 及以上版本，推荐 Node 24。只有从源码构建桌面端才需要 Rust 和本机链接器。

在仓库根目录执行以下命令，离线演示将使用本机用户目录下单独的 .summon/desktop-demo 测试账本。

~~~sh
cargo build --release --locked --manifest-path desktop/Cargo.toml
node scripts/desktop.cjs --demo
~~~

演示可以输入「@Lead 核对交付清单」。查看确认中的原文、完整材料与收件人。批准后会收到本地回声。点任务看详情，结束工单释放岗位。演示没有模型和真实验收证据。

用自己的项目时，先按 [CLI 接入](../docs/absorb/cli-hotplug.md) 设置项目配置、登录和外部清单，去掉命令中的 --demo。点成员选择可用的 CLI、profile、模型和档位。请只启动自己信任的本地程序。再次运行启动命令唤起原项目，沿用该核心启动时的环境。要更换项目配置文件或环境变量，请先停止旧核心。已有清单内容可直接通过「刷新」重读。

关闭窗口隐藏界面。按 Ctrl + Q 真正退出 GUI，已获批准的在途任务继续执行。通过「窗口」菜单可单独停止该项目的桌面核心。在途操作会阻止关闭核心。重开后从同一 Pi 账本读取群组、岗位和工单，旧确认及未发送的文字不会恢复或重发。插话需明确点名另一个空闲岗位并确认独立任务。

Ctrl + Enter 发送，Esc 拒绝或返回，Ctrl + Shift + S 急停。急停先暂停新任务，再请求中断受控本机进程。结果未知时请查原单。

无图形环境可运行 node --test tests/pi-desktop.test.cjs。Linux 真实窗口测试需要 Xvfb、xdotool、xclip、ImageMagick、Python 3、psutil、中文字体和已构建程序，请仅在独立的虚拟桌面中运行。

~~~sh
xvfb-run -a -s "-screen 0 1600x1000x24 -dpi 96" python3 tests/ui-desktop.py
~~~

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
