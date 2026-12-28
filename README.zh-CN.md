# Summon

**把你已经在用的 AI 命令行工具拉进一个群聊。** 先把需求告诉 Desk。想听谁的意见，直接 @ 它。想让大家分工，就让 Desk 按需邀请成员、追问，再把结果交给你。

**简体中文** · [English](README.md) · 桌面预览版 **1.1.0-preview.2** · [Windows 使用说明](desktop/PREVIEW.zh-CN.md) · [MIT](LICENSE)

> 我想做个电脑上用的记账软件，平时英镑人民币都用。给我画一下首页，再想想怎么算这个月花了多少钱。

你可以让一个成员设计首页，另一个检查汇率和退款怎么记。两份意见回来后，补一句“出差报销别算进个人支出”，或者引用其中一段交给第三个人复核。打开任务就能看谁接了哪一部分、谁已回复、哪里还在等你。

![中文版桌面离线演示，用户把一笔活动预算交给 Lead，再请 Review 复核](docs/desktop/ui-i18n/demo-review-zh-CN-1280.png)

*早期桌面版的离线演示。图中使用本地模拟回复，当前预览版的布局和成员选择已有调整。*

## 选哪个入口？

| 想做什么 | 从这里开始 |
| --- | --- |
| 在一个窗口里聊天、看任务、换模型、查额度 | **桌面端**，支持中英文，可从下面的离线示例开始 |
| 已经在 Codex 里写代码，偶尔想请另一家复核 | **MCP 插件**，留在原来的会话里派单，无需启动桌面端 |
| 喜欢在终端里操作 | [Pi 命令指南](USAGE.md) |

如果你常在几个窗口之间复制需求、回复和修改意见，Summon 可以省下这部分工作。岗位空闲时可以换掉背后的 CLI 和模型，之前的回复仍归原任务。只用一家、很少交接时，直接用原来的工具就够了。

## 先试一单

这是预览版源码。[Releases](https://github.com/chthollynotaserious-afk/summon/releases) 中的旧包和本分支功能可能不同。准备 Git、Node.js 24 和支持 Rust 2024 的工具链。首次构建需要下载依赖，Linux 还需桌面图形环境和中文字体。

```sh
git clone --branch trial/preview-02 https://github.com/chthollynotaserious-afk/summon.git
cd summon
cargo build --release --locked --manifest-path desktop/Cargo.toml
node scripts/desktop.cjs --demo
```

在离线演示里输入 `@Lead 请合计活动预算：150 + 320 + 90`。先拒绝一次，看有没有发出去。再发一次并同意，合计应为 **560**。演示只走本机模拟流程，不需要账号，也测不出真实模型的能力。

接入真实工具前，先在终端登录。用 `node scripts/desktop.cjs --workspace "/你的项目绝对路径"` 打开项目，按实际路径替换引号里的内容。在设置中发现或手动添加 CLI，核对程序路径、固定参数、权限和计费方式，再绑定空闲岗位。先试一句不含隐私的短消息，真实调用可能消耗额度。

## 套餐怎么搭，谁当 Lead 和 Work？

**先用手上的账号。** 以下是搭配建议，具体模型以本机 CLI 可选项为准。先确认套餐允许相应的非交互调用。Summon 不提供模型额度。

| 已有资源 | 建议搭配 | 什么时候值得加人 |
| --- | --- | --- |
| 一个可用的 CLI | 用 Codex 等先做 Desk，直接对话 | 需要独立复核时，再接 Qwen Code 等第二个工具 |
| OpenCode Go | Kimi K3.2 Flash 做 Desk，DeepSeek V4.1 Flash 做 Work | 两者共享 Go 额度。遇到复杂取舍时再加 Lead |
| 两家订阅 | Codex 做 Lead，Claude Code 做 Work，或按任务互换 | 需要自动召集时再配置 Desk，日常可以直接点名 |
| 已有本地模型 | 让 Ollama 上可用的文本模型先做提取或整理，难题交给已授权的 Lead | 先用同一份材料检查遗漏，再考虑交给它更多任务 |

| 岗位 | 适合交给它的事 | 可先试的模型 |
| --- | --- | --- |
| Desk | 理解需求、决定是否找人、跟进和汇总 | Kimi K3.2 Flash 或已配置的 Codex |
| Lead | 定方案、处理冲突、按要求验收 | Codex 上的 GPT-6.3 Astra，或 Antigravity 上的 Gemini 4 Neon |
| Work | 核对数据、整理资料、产出具体草稿 | DeepSeek V4.1 Flash，界面与文案可试 Claude Sonnet |
| Review | 检查遗漏、反例和风险 | Claude Opus 或未参与起草的另一款模型 |

岗位名不会赋予文件写入权限。普通点名和 `/summon once` 的要求也不同，后者需要配齐Desk、本地 Lead 和 Work。表里的 Kimi 走 OpenCode Go，Kimi Code 的非交互只读接入尚未确认。

## 只装 Codex 插件

克隆仓库后，在仓库根目录执行以下命令。需要支持插件的 Codex CLI，无需构建 Rust 桌面端。

```sh
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
```

保留仓库目录，生成的插件使用绝对路径。新开一个 Codex 会话，按[插件指南](plugins/summon/skills/delegate/SKILL.md)配置接收方。可以试试“用 Summon 请 Claude 只复核这段改动，列出可能漏掉的边界情况”。

## 离开电脑前

- **信息范围**　聊天和任务记录保存在本机。发出的内容会交给选定工具及其服务商。不要把密钥写进聊天、参数或备注。
- **费用**　按量付费需单独开启。美元账户默认保留 5 美元，这是余额底线。预留金额是估算值，最终费用以服务商账单为准。STOP 后，已经发出的调用仍可能计费。
- **只读值守仍在试验**　确认截止时间、调用次数和参与者，保持电脑唤醒并联网。它能整理分析和交接记录，不能替你修改项目或跑测试。整夜运行尚未完成实机验收。

[后台命令](docs/usage.zh-CN.md) · [通信协议](PROTOCOL.md) · [Windows 接入与费用说明](desktop/PREVIEW.zh-CN.md)
