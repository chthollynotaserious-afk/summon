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
