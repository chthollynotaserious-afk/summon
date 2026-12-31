# Summon

[快照 3.0 · 更新与试用说明](SNAPSHOT-3.0.md) · 源码预览

**你可以喜欢 Claude 设计的界面，也喜欢 Codex 写的后端，还想听听 Gemini 有没有别的思路。** 在 Summon 里，这三件事可以放在同一个任务里做。

[桌面完整版](#先试一单) · [Codex 小插件](plugins/summon/README.zh-CN.md) · [简体中文](README.zh-CN.md) / [English](README.md) · [MIT](LICENSE)

## 我该选哪个？

| 你平时怎么干活 | 建议先用 | 你可以这样开始 |
| --- | --- | --- |
| 想说一句需求，让 AI 自己找人分工，随时看进度、插句话 | [桌面完整版](#先试一单) | “给我一份记账软件的首页和数据方案，找人交叉检查。” |
| 已经在 Codex 里写代码，只想临时请另一家帮忙 | [Codex 小插件](plugins/summon/README.zh-CN.md) · [源码 ZIP](https://github.com/chthollynotaserious-afk/summon/archive/refs/heads/trial/plugin-0.9.0-rc.1.zip) | “请 Claude 看这个表单，让 AGY 单独找漏掉的情况，你来整合。” |
| 习惯终端，喜欢自己点名、查单和控制交接 | [Pi 终端](USAGE.md) | 用 `@Work` 指定成员处理一项任务 |
| 一家模型就够，很少来回复制材料 | 继续用原来的工具 | 等需要第二意见时再试小插件 |

两个版本可以分开用。小插件需要支持插件的 Codex CLI 和 Node.js，桌面端可以从离线演示开始。

## 为什么用 Summon？

> 帮我做个记账软件。平时英镑、人民币都用，打开就想知道这个月花了多少。

假设你习惯这样分工。请 Claude 画首页，让 Codex 设计账本和汇率计算，等两份方案都出来，再让 Gemini 对照着挑毛病。

比如，首页只有一个“本月支出”，后端却按每天的实时汇率重新折算。那我今天一分钱没花，昨天的支出怎么变了？

这时你只要补一句 **“按交易当天的汇率记，别让旧账跟着汇率跑。”** 这条决定和前面的方案留在一起。下次复核，可以只引用汇率规则和相关代码，看看两边是否一致。

### Summon 有什么特色？

- **按需找人。** 查一笔账可以直接 @ 一位成员。碰到跨界面、跨数据的需求，可以交给 Desk 选人、分工、追问和汇总。上面的搭配是一个例子，谁做什么由你和 Desk 决定。
- **控制交接内容。** 想让人挑盲点，就把两份方案一起交过去。想听独立意见，就只给原始需求。任务时间线记录谁已回复、哪一步还在等你。
- **岗位和模型分开。** 用你已有的命令行工具。岗位空闲时能换 CLI、模型和档位，旧回复仍归原任务。共用额度的成员可以按同一份余量管理。
- **随时接手。** 桌面端可以在群里补条件、点名或暂停。已经在 Codex 里干活，就用小插件请另一家看一眼，不用把项目搬到新窗口。

如果一个模型已经能把事情做好，直接用它就行。你经常要把 A 的结果交给 B，再把 B 的疑问带回 A 时，Summon 才最省事。

## 桌面完整版 · 1.1.0-preview.3

[Windows 使用说明](desktop/PREVIEW.zh-CN.md)

![中文版桌面离线演示，用户把一笔活动预算交给 Lead，再请 Review 复核](docs/desktop/ui-i18n/demo-review-zh-CN-1280.png)

*早期桌面版的离线演示。图中使用本地模拟回复，当前预览版的布局和成员选择已有调整。*

## 先试一单

这是预览版源码。[Releases](https://github.com/chthollynotaserious-afk/summon/releases) 中的旧包和本分支功能可能不同。准备 Git、Node.js 24 和支持 Rust 2024 的工具链。首次构建需要下载依赖，Linux 还需桌面图形环境和中文字体。

```sh
git clone --branch trial/preview-03 https://github.com/chthollynotaserious-afk/summon.git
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

## Summon 小插件 · 0.9.0-rc.1

已经在 Codex 里写代码时，直接说“用 Summon 把这段汇率计算交给 Claude 复核，再请 AGY 独立列出三个会算错的例子。先别改文件。”

[只安装插件，跳过桌面源码](plugins/summon/README.zh-CN.md) · [后台命令](docs/usage.zh-CN.md)

## 离开电脑前

- **信息范围**　聊天和任务记录保存在本机。发出的内容会交给选定工具及其服务商。不要把密钥写进聊天、参数或备注。
- **费用**　按量付费需单独开启。美元账户默认保留 5 美元，这是余额底线。预留金额是估算值，最终费用以服务商账单为准。STOP 后，已经发出的调用仍可能计费。
- **只读值守仍在试验**　确认截止时间、调用次数和参与者，保持电脑唤醒并联网。它能整理分析和交接记录，不能替你修改项目或跑测试。整夜运行尚未完成实机验收。

[后台命令](docs/usage.zh-CN.md) · [通信协议](PROTOCOL.md) · [Windows 接入与费用说明](desktop/PREVIEW.zh-CN.md)
