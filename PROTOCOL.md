# Summon 跨模型通讯协议 · 0.5 WORK 精简版

工程模式 engineering 的实际注入文本见 [wish.cjs](src/wish.cjs)。状态评估本单，正确识别某项待授权不妨碍复核本身完成。正文为短 JSON，非 OK 时附 handover。Lead 核对证据、缺口和验收项，返工只发受影响部分。creative 和 raw 保留自由正文，不加工程规则。所有模式都附身份要求，raw 并非零提示。

首行形如 `@work {"model":"...","effort":"..."}`。正文在 output。缺行或无法解析时保留原答。requested 来自 Lead，reported 来自 Work 自报，provider 只摘取 CLI 结果中的 model、唯一 modelUsage 键或 effort。UNKNOWN 或 null 表示无可用值。自报可能出错，不据此自动改派。tokens 仅含 CLI 返回的整型 token 字段。

returned 表示收到答复。failed 表示厂商返回失败。unknown 包括进程异常、响应无法解析或任务不在本进程。stopped 仅指本地中止。若结果不明，核实原单，勿盲重发。

## Pi 的按需 Lead 文本

[delegate Skill](plugins/summon/skills/delegate/SKILL.md) 的 Lead 段是规则来源。Pi 输入拦截后，由 [wish.lead](src/wish.cjs) 在已选路线的一次请求中加上范围和回执约定。裸点名和普通直达不插入这个段落。已有后台 CLI 的 engineering、creative、raw 约定不变。元信息必须和 @work 在同一行，不能吞掉下一行正文。

本入口的 s 只表示回稿状态。goal、result、basis、why、limit、next 和 sources 分别提供目标、结果、证据、选路、边界、下一步与来源。decision 取 supported、refuted、uncertain。choice 取 use、configure、adapt、build、stop。适配和自研须说明 gap。仅 Work 或混合流程可给出 artifact 和 rollback。正确答复仍需另行核对证据，任何模型输出都不能指定验收命令、授权、费用或写入路径。详见 [验收](docs/pi-lead.md)。
