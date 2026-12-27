# First ticket / 首张工单

从桌面 v1.1.0-rc.2 开始，第一次打开会显示六步提示。试用时双击应用，确认顶栏显示「离线演示」。

1. 点「填入离线示例」，下方输入框会出现 `@Lead 请合计活动预算：800 + 350 + 120`。可以先修改。
2. 看右侧成员。Lead 统筹，Work 处理具体步骤，问诊用于澄清需求，演示中关闭。点「下一步」。
3. 点击真实的「发送」。检查岗位、模型和原文。可以拒绝再试一次。只有「同意本次」会派出一单。
4. 查看群内的本机模拟结果 1270。右侧「任务」可查看原文和回执。点「结束」可释放岗位。
5. 插话会另请空闲岗位帮忙。急停随时可用，快捷键是 Ctrl + Shift + S。急停后仍需核对原单。
6. 打开「接入设置」。演示不会读取或修改真实的 CLI 配置。用核实过的项目配置启动 `--live` 后，可进入检查 CLI 和设置岗位。

可上一步、下一步、跳过，或用 Esc 收起提示。跳过和完成只在当前系统用户的 `~/.summon/desktop-intro-v1` 留一个空文件。更新和切换项目保留这个选择。通过「关于 → 新手引导」重看。

## English

Desktop v1.1.0-rc.2 introduces six tips anchored to the real chat, member list and tickets. **填入离线示例** only fills an editable draft in the offline demo. **发送** shows the real review step. **拒绝** cancels and **同意本次** approves one simulated ticket. Look for 1270 and inspect **任务**. The emergency button and Ctrl + Shift + S stay accessible. **接入设置** explains how to enable your own verified CLI setup. Use **关于 → 新手引导** to replay after skipping or completing the guide. The per-user preference is an empty file outside the installation directory.

## Native evidence / 原生截图

Actual Linux X11 windows under Xvfb, simulated local task, zero external provider calls. These tests do not establish native Windows DPI or IME behavior.

[First launch / 首启](guide-first.png) · [Receipt / 回执](guide-receipt.png) · [820 × 432](guide-small.png) · [150%](guide-150.png)

```sh
cargo build --locked --release --manifest-path desktop/Cargo.toml
export SUMMON_SHOTS=/tmp/summon-guide
xvfb-run -a -s '-screen 0 1880x1250x24 -dpi 96' python3 tests/ui-desktop.py --demo --onboarding
xvfb-run -a -s '-screen 0 1880x1250x24 -dpi 96' python3 tests/ui-desktop.py --demo --guide-scale
```

Each test starts with a fresh temporary user. The first covers skip, a full restart, replay, back/next, editing a draft, refusal, approval, receipt, setup, the minimum window and a real STOP request. The second exercises the sample and keyboard dismissal at 150% scale. See [the update test](updates.md) for preference survival across an isolated upgrade and rollback.
