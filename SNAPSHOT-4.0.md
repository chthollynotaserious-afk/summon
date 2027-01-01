# Summon 快照 4.0 · Snapshot 4.0

2027-01-01 · 桌面源码预览 · `1.1.0-preview.4`

3.0 的 Desk 主要负责分工和汇总文字。4.0 起，它可以安排成员动手做事，再检查做出来的东西。

这份快照只提供源码，没有新的安装包。下载源码不会恢复任何人的工作区。

## 新增

- **真正动手的工单。** 说清目标和材料路径，Desk 判断要不要开工。确认卡会列出材料、网址、本机工具、调用上限和归档位置，确认一次即可开始。
- **独立副本。** 材料复制到本单的工作区，原件不会被修改。隐藏文件、依赖目录、链接和名称像密钥的文件会跳过，并写进记录。
- **运行 Python 和 Node.js。** 程序在 Codex CLI 自带的沙箱里运行，不能联网，也不能访问工作区以外的文件。
- **浏览器和图片。** 可以给成果网页截图、操作并检查报错，也可以读取原话中给出的公开网址。看图只交给能读图片的成员。
- **交付说明写明没通过的检查。** 程序根据检查记录生成这段提示，不靠 Desk 自己想起来。
- **Drive 取材和归档。** 只用于已配置的私人交换区，逐件上传后回读核对。归档失败可以只重试上传，不再调用模型。

## 改进

- 「技术记录」不再右移或被裁切，内容改为谁做了什么、结果如何。
- 简单问题 Desk 直接回答，不会因为话里出现「分析」「核验」就强行找人。
- 沿用 3.0 的自由讨论历史、项目工作区、服务商图标和 STOP 确认。

## 试用条件

- 只支持 Windows。离线演示不包含这类工单。
- 需要先配置 Desk 和不额外扣费的订阅成员。能否改文件、看图取决于所接客户端。[接入说明](docs/absorb/cli-hotplug.md)
- 运行程序需要 Codex CLI，以及本机的 Python 或 Node.js。网页检查需要 Edge 或 Chrome。
- 每单默认最多 8 次调用，上限可设到 12 次。步骤多的任务用 8 次可能不够，用完会停下来问你。
- 用表格快速分析的专用流程默认不启用。[文件工单说明](docs/desktop/desk-file-jobs.zh-CN.md)

## 实测情况和限制

- 在一台已配置好的 Windows 电脑上，问答、读文档、Python 小工程、前端修改、网页资料、看图和综合任务各有真实订阅调用跑通的记录。次数很少，不能当成功率看。
- 综合任务在 8 次上限下没有做完，提高到 12 次后两次都交付了。其中一次的成品有外观瑕疵。
- 没通过检查的提示用旧记录回放验证过，还没有在新的真实任务里触发过。
- 从这份公开源码全新配置、macOS、Linux、长时间无人值守和 Drive 取材都没有实测。
- Drive 归档会把原文件装进一个 HTML 成果包，下载后打开才能取出。

## English

Desk in 3.0 mainly divided up and summarized text. In 4.0 it can have members do the work and then check what they made. This is a source snapshot with no new download, and it does not restore anyone’s workspace.

### What’s new

- **Orders that do real work.** Describe the goal and give the file paths. One approval card lists the materials, addresses, local tools, call limit and delivery location.
- **Separate copies.** Materials are copied into a workspace for that order. Originals are not modified. Hidden files, dependency folders, links and files whose names suggest secrets are skipped and noted.
- **Python and Node.js.** Programs run in the sandbox that ships with the Codex CLI, with no network access and no access to files outside the workspace.
- **Browser and images.** Take screenshots of a result, interact with it and check for errors. Read public addresses given in your request. Images go only to members that can read them.
- **Failed checks are stated.** The app writes this notice from the check records, so it does not depend on Desk remembering.
- **Drive input and archiving.** Limited to a private exchange area you have configured. Uploads are read back, and a failed upload can be retried without calling a model.

Technical records no longer shift or get cut off and now show who did what. Simple questions are answered directly.

### Requirements

- Windows only. The offline demo does not include these orders.
- Desk and members on subscriptions without overage charges. Editing files and reading images depend on the connected client.
- The Codex CLI plus Python or Node.js to run programs. Edge or Chrome for page checks.
- Up to 8 calls per order by default, adjustable to 12. Longer tasks may not finish within 8 and will stop to ask you.

### What was tested

- On one configured Windows computer, each of seven task types completed at least once with real subscription calls: questions, document reading, a small Python project, a front-end fix, web research, image reading and a combined task. The sample is too small to indicate a success rate.
- The combined task did not finish within 8 calls. With 12 it was delivered twice, once with visual flaws.
- The failed-check notice was verified by replaying earlier records. It has not yet appeared in a new real order.
- A fresh setup from this public source, macOS, Linux, long unattended runs and Drive input have not been tested.
- Drive archiving puts the original files inside one HTML package. Download and open it to extract them.
