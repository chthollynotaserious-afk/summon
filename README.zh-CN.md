# Summon

**More minds. Less overhead.** · 集众智，减负担。

[English](README.md) · [操作手册](docs/usage.zh-CN.md) · [Lead 指南](plugins/summon/skills/delegate/SKILL.md) · [验收范围](docs/rc.md)

**让 Codex、Claude Code 和 Antigravity CLI（AGY）在后台按需合作。** 你提出目标，Lead 自己动手，遇到具体缺口再请另一家补充或独立复核。你随时可以改方向或接管，最后拿到一份由 Lead 核验过的结果。

**0.9.0-rc.1 · 功能冻结，进入稳定性观察期。** 接下来根据实际使用中发现的问题修复。远程和移动端管理交给 IDE。

## Summon 有多轻？

派单前先查已有成果，能复用就省下一次调用。空闲时，MCP 服务可以保持连接，无需调用模型。

| Windows 本机实测 · 0.9.0-rc.1 | 结果 |
| --- | ---: |
| 单个空闲 MCP 服务 | 工作集 72.69 MiB · 私有提交内存 40.88 MiB |
| 空闲观察 20 秒 | CPU 时间增量 0 ms · 工作集变化 0 MiB · 模型调用 0 次 |
| 普通文本（`raw`） | 输入 137 Token **（增加 119）** |
| 工程复核（`engineering`） | 输入 360 Token **（增加 342）** |

我们用同一条 18 Token 的短消息，对比原文和 Summon 为 Codex 生成的输入。数字来自本地 `o200k_base` 分词，实际计费用量取决于服务商和宿主。

<details>
<summary>测量方法与适用范围</summary>

用 Node.js 26.13.0 启动一个 MCP 进程，完成握手并列出工具，等待 3 秒后每隔 5 秒采样一次，共 5 次。两项内存指标有重叠，不能相加。采样仅覆盖该进程，未计入 IDE 和模型工作进程。短时观察无法判断长期内存稳定性。

测试原文为「请核对 7 加 5 是否等于 12，只给结论。」两种模式都包含材料版本和回执要求，未附加文件或历史反馈。计数不含服务商提示词、模型回复及宿主上下文。另行统计的 10 个 MCP 工具名称、说明和输入结构序列化后共 2,596 Token。每轮实际加载多少取决于宿主和缓存策略。本次未调用外部模型。

</details>

## 一次协作是什么样的

假设你说「这个汇总不对，帮我修好，别动原文件。」

1. Codex 先检查原件和已有成果。已有合适的修改就直接验证，省掉一次调用。
2. 需要补写时，Lead 只把获准的文件发给 Claude。Claude 返回修改内容，Lead 在独立 Git 工作树或候选目录里检查。
3. 如果还有疑点，AGY 可以沿用同一版输入和 Claude 的结果核算。需要盲审时，只给原件。
4. Lead 自己复算，说明采纳了什么、依据是什么。中途你接管或改要求，旧答复随即失效。

整个过程走本机后台 CLI，无需打开其他 IDE 窗口。一次任务可以只找一家，也可以由 Lead 独立完成。

## 安装 Codex 插件

准备 Node.js 22.13+、npm 和已登录的目标 CLI。以下命令使用 RC 分支。

~~~sh
git clone --branch release/summon-090-rc1 https://github.com/chthollynotaserious-afk/summon.git
cd summon
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
~~~

保留检出目录，插件会引用其绝对路径。新建 Codex 会话后即可使用。可先运行 `node src/background.cjs list` 查看本机任务索引，这一步不调用模型。

- **CLI 路径**　Windows 默认查找 `~/.local/bin` 下的 Claude 和 AGY。其他路径可参考 [配置样例](config/local.example.json) 创建本地 `config/local.json`，建议使用绝对路径。可用 `SUMMON_LOCAL_CONFIG` 指定其他本地 JSON 配置文件。Windows 如需另起 Codex，设置 `CODEX_CLI` 指向可执行文件。
- **共享材料**　按任务选择文件和多张图片。安装 FFmpeg 和 FFprobe 后，可统一抽取最多 20 个视频位置，指定 `fps` 或时间点。可用 `FFMPEG` 和 `FFPROBE` 指定可执行文件路径。抽帧只能证明采样画面可用。原视频和音轨需分别授权，文件已送达也无法证明模型看懂或听懂。
- **防重与恢复**　相同请求可查原单，近似或跨模型命中供 Lead 判断。可限制一层子任务的模型、档位、材料和次数。中断后先查原单，结果不明时不自动重派。
- **数据与费用**　任务账本默认在 `~/.summon/rooms/room.sqlite`。结单清理临时正文和材料副本，保留结论、依据和指纹。获准内容会交给所选服务商，服务商可能另存记录。独立工作树不能提供系统级隔离。本地停止也无法保证远端停止计费。

派发前核对订阅和授权。Claude 需确认 Usage credits 和自动充值关闭。AGY 禁用额外积分。调用次数上限无法保证费用上限。本版本不提供付费生成或供应方房间工具。

## 开发与兼容

后台入口为 `node src/background.cjs <动作>`，除 `list` 外从标准输入读取 UTF-8 JSON。原文字入口 `node src/summon.cjs` 和 MCP 接口仍可用。从旧版本升级时，未结任务照常可用，普通对话（含 AGY 的 Neon 模型）不受影响。旧版本留下的生成授权、生成轮次和工具票据会在启动前被拒绝，仍可在 `status` 和 `trace` 中查看。带 `room`、`revision` 和 `operation_id` 执行 `revoke` 可作废尚未交出的授权。已交出的记录保持未确认，不能采纳或引用，`refresh` 只返回 `unavailable`，不联系服务商。正在运行的 MCP 宿主需重启才会加载新代码。

离线测试运行 `npm test` 和 `npm test --prefix server`。视频测试需设置 `FFMPEG` 或本机路径配置。

[通讯协议](PROTOCOL.md) · [协作实验](experiments/relay-studies/README.zh-CN.md) · [历史基准](experiments/K17-K18/) · [MIT](LICENSE)
