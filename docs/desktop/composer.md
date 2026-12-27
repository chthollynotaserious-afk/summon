# 桌面群聊输入与额度

在群聊输入 `@` 或 `＠`，从当前可点名的岗位中选择。支持 `@Lead.red` 这样的附加岗位。输入 `/` 查看可用命令，输入 `/st` 可以找到 `/summon status`。候选列表随岗位、问诊、暂停和会话授权状态变化。选中只会补全草稿，发送时由核心重新核对收件人、权限和额度。

| 操作 | 效果 |
| --- | --- |
| ↑、↓ 或滚轮 | 在候选中移动 |
| Tab、回车或单击候选 | 在光标处补全，保留后面的文字 |
| Esc | 收起候选，保留输入 |
| Shift + 回车 | 换行 |
| Ctrl + 回车 | 提交当前草稿 |
| Ctrl + Shift + S | 急停 |

中文输入法正在组词时，输入框将选字交给输入法。切群会清空草稿、引用和撤销记录。拒绝发送后，原话可以回填到同群空白输入框，后写的新草稿优先。

右击提问或回复，核对单号与文字后选择「复制文字」或「引用回复」。键盘选中消息后可用菜单键或 Shift + F10 打开回复菜单。菜单仅显示该条气泡的文本，长文本可滚动。引用单独显示在输入框上方，不参与点名和命令解析。请明确点名一个接收岗位，写下要做的事，在确认框核对收件人和发送全文。引用只用于这一次发送，拒绝后需要重选。记忆、受控会话、文件、插话、问诊与命令不可和消息引用一起发送。来源失效时必须重选或移除。

右栏按池展示余量。周窗口的竖线标记停派线，点击「周停派线」可申请修改百分比。确认后以核心回传的读数为准。旧读数标「上次」，未知额度无进度条，未知重置时间不估算。

## Linux 离线复验

需要已准备好本仓库 Rust 和 Node 工具链、离线 Cargo 缓存、Python 3、psutil、Xvfb、xauth、xdotool、xclip、ImageMagick 的 import、dbus-run-session 及中文字体。使用独立虚拟显示和会话总线，测试会操作剪贴板。切勿直接在个人桌面执行脚本。

```sh
cargo test --offline --locked --release --manifest-path desktop/Cargo.toml
cargo build --offline --locked --release --manifest-path desktop/Cargo.toml
shots="$(mktemp -d)"
printf '截图目录 %s\n' "$shots"
for scale in 1 1.5
do
    SLINT_SCALE_FACTOR="$scale" SUMMON_SHOTS="$shots/$scale" \
        xvfb-run -a -s '-screen 0 1920x1350x24 -dpi 96' \
        dbus-run-session -- python3 -u tests/ui-composer.py
done
```

首段用编译好的桌面程序与合成帧验证菜单、编号、错误拦截、引用字段、明暗主题、小窗和阈值移动。第二段在临时用户目录启动仓库内 `--demo` 离线核心，确认修改停派线，交给 Lead 计算预算，拒绝一次提问引用，再选回执交给 Review。测试只读取本次演示生成的临时账本，核对收件人、工单数量及状态，末尾切群并关闭桌面和核心。

另用现有 `tests/ui-desktop-input.py` 和 Fcitx 5 的拼音输入法检验真实 X11 组词。Slint 当前锁定版本为 1.19.1，输入法预编辑文字和 UTF-8 光标偏移使用该版本 TextInput 暴露的内部属性。升级 Slint 后请复验光标、输入法和跨群撤销。上述流程不验证 Windows 真机输入法、真实订阅、实际重置时间和外部会话控制。
