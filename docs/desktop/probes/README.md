# 两个 500 × 220 原生窗口的对照

在接入 Summon 前先编译运行 [Rust + Slint 1.19.1](slint.rs) 和 [C++ + Qt Quick 6.8.2](qt.cpp)。两个窗口都包含标题、可编辑中文和按钮或发送标签。Qt 用系统 QML 模块及软件后端，Slint 用软件渲染和 Winit。探针不链接业务代码，不读配置。以下数据来自同一台 Debian x64 主机上的 Xvfb，不能直接推算 Windows 安装体积或打字延迟。

|观察|Slint|Qt Quick|
|---|---:|---:|
|已剥离符号的探针程序，字节|15,820,496|14,744|
|进程映射的 Qt 动态库和插件文件，字节|0|34,194,648|
|完成中文粘贴后两次独立运行的 RSS，KiB|17,392 / 17,376|36,968 / 36,972|
|中文拼音候选|[XIM](Slint-candidate.png)|[Qt 输入法插件](Qt-candidate.png)|
|选词后编辑框|[中文](Slint-ime.png)|[中文](Qt-ime.png)|

Qt 的小可执行文件动态加载运行库。表中只累加 /proc/PID/maps 里出现过、路径含 libQt 或 /qt6/ 的不同 .so 文件，未打完整分发包。两者都使用系统窗口、字体和输入法。RSS 含共享页，取样窗口很短。另一次输入法测试使用 Fcitx 5.1.12，禁用云拼音，在隔离 X11 会话内切到本地拼音，逐键输入 zhongwen，空格选词。Qt 和 Slint 都出现候选并提交了中文。主应用还做了独立的[中文与缩放测试](../../../tests/ui-desktop-input.py)。

选择 Slint 的依据是该 Linux 探针的内存占用、软件绘制和编译式界面，以及已验证能够交叉编译的单一 Windows GUI 可执行文件。界面依赖固定在 desktop/Cargo.lock，代价是 Rust 编译时间和 Winit 版本绑定。后续升级需要复核托盘、拖放和输入法。Qt Quick 同样能完成输入和窗口交互，但本次分发还要维护 QML 模块、平台插件、动态库组合及对应许可。没有对 Qt 作商用报价或 Windows 性能推断。

## 复现

使用与[客户端](../../../desktop/README.md)相同的 Rust 工具链。另需 Qt 6.8.2 的 QtGui、QtQml 开发包、QtQuick、QtQuick.Window 的 QML 运行模块和 xcb 平台插件。以下命令在仓库根目录运行，探针使用 release，客户端分发使用带 LTO 的 bundle。

~~~sh
p=$(mktemp -d)
mkdir -p "$p/src"
cp desktop/Cargo.toml desktop/Cargo.lock "$p/"
cp docs/desktop/probes/slint.rs "$p/src/main.rs"
CARGO_TARGET_DIR="$p/target" cargo build --release --locked --manifest-path "$p/Cargo.toml"
g++ -std=c++17 -Os -s -fPIC docs/desktop/probes/qt.cpp $(pkg-config --cflags --libs Qt6Gui Qt6Qml) -o "$p/qt"
stat -c '%n %s' "$p/qt" "$p/target/release/summon-desktop"
QT_QUICK_BACKEND=software QT_IM_MODULE=fcitx "$p/qt"
XMODIFIERS=@im=fcitx "$p/target/release/summon-desktop"
~~~

在有输入法的独立显示会话中分别运行最后两行。在另一个终端，将 pid 设为对应窗口进程号，输入中文后取样。

~~~sh
ps -p "$pid" -o pid,rss,time,cmd
awk '/\.so/ {print $6}' "/proc/$pid/maps" | sort -u | grep -E '(libQt|/qt6/)' | xargs -r du -Lcb | tail -1
~~~

## 官方资料和许可核对

- [Slint 桌面许可 2.0](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/LICENSES/LicenseRef-Slint-Royalty-free-2.0.md)第 2(a) 条允许在从顶层进入的关于对话框展示 AboutSlint。本应用保留顶栏的[关于对话框](../about.png)，分发包带许可正文。第 3 条限制单独分发工具包、嵌入式使用和对外暴露其 API。探针只用于本机评估，未分发二进制。
- [Slint 固定版本的 Winit 适配器](https://github.com/slint-ui/slint/blob/5d235f5fbf237c74d18c1c6af4dd1821fe46acd0/internal/backends/winit/winitwindowadapter.rs#L1672-L1681)处理预编辑和提交。本应用使用同一后端的编辑控件，键盘操作和 DroppedFile 事件见 [main.rs](../../../desktop/src/main.rs)。
- Qt 6.8.2 的 [QInputMethod](https://github.com/qt/qtbase/blob/v6.8.2/src/gui/kernel/qinputmethod.cpp)、[QSystemTrayIcon](https://github.com/qt/qtbase/blob/v6.8.2/src/widgets/util/qsystemtrayicon.cpp) 和 [Qt Quick](https://github.com/qt/qtdeclarative/tree/v6.8.2/src/quick) 可用于核对能力与模块范围。若选择 Qt 分发，需要逐模块检查商业、GPL 或 [LGPL v3](https://github.com/qt/qtbase/blob/v6.8.2/LICENSES/LGPL-3.0-only.txt) 等可用授权。采用 LGPL 时需核对声明、对应源码、替换库和重新链接等条件。Summon 桌面包未带 Qt。拖放测试用的 Qt 发送窗口也只在测试机运行。

## 单独排查 Windows 二进制在 Wine 下的空闲开销

同一独立 Xvfb、xfwm4、64 位前缀和本机中文字体下，分别运行普通 [GetMessageW 窗口](win-idle.cpp)、只有 Slint 控件的探针和没有管道输入的客户端视图。后两者在 Wine 10 与 12 RC3 均能重现空转。示例只负责重现，不要对已有个人会话运行。准备独立的 Wine 前缀，安装字体或使用相应前缀内的 SLINT_DEFAULT_FONT。

~~~sh
x86_64-w64-mingw32-g++-posix -Os -static -mwindows docs/desktop/probes/win-idle.cpp -o "$p/control.exe"
CARGO_TARGET_DIR="$p/target" cargo build --release --locked --target x86_64-pc-windows-gnu --manifest-path "$p/Cargo.toml"
cp "$p/target/x86_64-pc-windows-gnu/release/summon-desktop.exe" "$p/plain.exe"
cp desktop/src/win_idle.rs "$p/src/"
sed -i '/^fn main/i mod win_idle;' "$p/src/main.rs"
sed -i '/let win =/i\    win_idle::configure(slint::BackendSelector::new()).select()?;' "$p/src/main.rs"
CARGO_TARGET_DIR="$p/target" cargo build --release --locked --target x86_64-pc-windows-gnu --manifest-path "$p/Cargo.toml"
cp "$p/target/x86_64-pc-windows-gnu/release/summon-desktop.exe" "$p/wait.exe"
~~~

用相同的 WINELOADER 分别运行 control.exe、plain.exe、wait.exe，保持窗口空闲。用 xdotool getwindowpid 取窗口实际 PID，静置两秒，记录随后 6 秒的进程线程 CPU 增量。不能把 Wine 服务端和测试脚本的 CPU 算到 GUI 进程里。[实测记录](../results.txt)保留了主线程计时，以及成品操作后 12 秒的正式测量。

[Winit 0.30.13 的 Windows 事件循环](https://github.com/rust-windowing/winit/blob/e9809ef54b18499bb4f2cac945719ecc2a61061b/src/platform_impl/windows/event_loop.rs#L730-L762)等待包含已读事件在内的所有输入。在隔离的 Wine 消息跟踪中，队列反复报告旧的 QS_PAINT，实际取不到一条可处理的消息。对照 [GetQueueStatus](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getqueuestatus) 和 [MsgWaitForMultipleObjectsEx](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-msgwaitformultipleobjectsex) 语义，现有[兼容处理](../../../desktop/src/win_idle.rs)只在检测到 Wine、连续发生快速空唤醒、只有旧绘制标记且实际没有消息时，等待新消息或下一次原有计时器。事件仍交给 Slint 处理。Windows 原机不安装这个等待钩子。

另在同一最小窗口按 Ctrl+C，用 on_winit_window_event 查看 KeyboardInput。Wine 12 RC3 将物理 KeyC 映射到了 AudioVolumeDown，组合文本仍是 U+0003。直接按字母 C 及 Ctrl+V 都能输入。主界面只对 Ctrl 单独作为修饰键、物理键确为 C、组合字符确为 U+0003 且逻辑键被识别为音量减的非合成按下事件修正复制行为。原生音量键不满足这些条件。完整测试先在剪贴板写入一个哨兵值，再从窗口实际选取和复制文字，拒绝将未改变的剪贴板当作界面结果。
