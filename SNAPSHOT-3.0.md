# Summon 快照 3.0 · Snapshot 3.0

2026-12-31 · 桌面源码预览 · `1.1.0-preview.3`

这份快照用于实际试用。下载源码不会恢复任何人的工作区。旧版安装包不包含这轮更新。

## 这次可以试什么

- **交给 Desk 一件事。** 说清目标、范围和验收条件，留空分工。复杂任务允许 Desk 选人。DS 负责盘点时列事实、出处和缺口，Desk 独立核对后给结论。
- **故意少给一份材料。** 遇到阻塞，先看现有授权能否补足证据。超出范围时应请求决策。检查重派记录，确认没有重复执行结果未知的步骤。
- **检查最终交付。** 主对话优先显示结果。打开详情看引用、限制和技术记录。表格、标题、列表、代码与长回复应可读。状态应区分已交付、需要决策和不建议继续。
- **重看自由讨论。** 在侧栏按议题进入历史。打开历史只读查看，不自动调用模型，也不把旧材料交给新会话。
- **可选的 Drive 流程。** 在已配置交换区与订阅客户端的项目里发送 `Drive 帮助`。确认待办来源、分工、预算和目标后再执行。检查 Result 和 Report 分开归档并回读。未配置时没有默认上传目标。[操作说明](docs/desktop/desk-delivery.zh-CN.md)

## 试用边界

从 [中文说明](README.zh-CN.md) 的源码构建步骤开始。离线演示不需要账号。真实模型、文件授权和外部服务需要自行配置，可能消耗额度。源码中的自动化测试使用测试数据，不包含实际工单、对话、运行账本或操作者的账号设置。长时无人值守和外部交付仍需在使用者自己的环境中验收。

## English

This is a source snapshot for hands-on evaluation. Start with the [build instructions](README.md). Try automatic team selection, evidence checks, permission requests, readable replies and read-only discussion history. In an explicitly configured workspace, verify that Drive results and reports are archived separately and read back. No operator settings, live tasks, chat histories or default Drive destination are provided. Offline tests do not establish unattended reliability or access to external services.

## 桌面阅读更新 / Desktop reading update

- 在批次卡片点「查看交接」，可直接阅读交付正文、复核意见和 Desk 结论。技术记录保留原始要求与校验信息。关联单号只在原群可用。
- 讨论串、交接和 Markdown 文件预览支持标题、列表及表格。文件预览可以切回原文。代码差异和审批仍展示原始文本。
- Open handoffs inside Summon, follow related tickets in the original room and switch between formatted Markdown and source in file previews.
- 自由讨论历史的概览按轮次排列，详情保留完整记录。首轮并行发言共用轮次，随后每次回应计一轮。
- STOP 按钮新增悬停说明与确认。确认会暂停本项目的新派单并请求中断执行，远端结果仍需复核。
- Discussion history now has a turn overview and full details. STOP asks for confirmation before requesting interruption across the project.
