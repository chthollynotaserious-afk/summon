# Summon 跨模型通讯协议 · 0.5 WORK 精简版

工程模式 engineering 的实际注入文本见 [wish.cjs](src/wish.cjs)。状态评估本单，正确识别某项待授权不妨碍复核本身完成。正文为短 JSON，非 OK 时附 handover。Lead 核对证据、缺口和验收项，返工只发受影响部分。creative 和 raw 保留自由正文，不加工程规则。所有模式都附身份要求，raw 并非零提示。

首行形如 `@work {"model":"...","effort":"..."}`。正文在 output。缺行或无法解析时保留原答。requested 来自 Lead，reported 来自 Work 自报，provider 只摘取 CLI 结果中的 model、唯一 modelUsage 键或 effort。UNKNOWN 或 null 表示无可用值。自报可能出错，不据此自动改派。tokens 仅含 CLI 返回的整型 token 字段。

returned 表示收到答复。failed 表示厂商返回失败。unknown 包括进程异常、响应无法解析或任务不在本进程。stopped 仅指本地中止。若结果不明，核实原单，勿盲重发。
