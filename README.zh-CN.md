# Summon

**More minds. Less overhead.** · 集众智，减负担。

[English](README.md) · [操作手册](docs/usage.zh-CN.md) · [Lead 指南](plugins/summon/skills/delegate/SKILL.md) · [验收范围](docs/rc.md)

**让 Codex、Claude Code 和 Antigravity CLI（AGY）在后台按需合作。** 你提出目标，Lead 自己动手，遇到具体缺口再请另一家补充或独立复核。你随时可以改方向或接管，最后拿到一份由 Lead 核验过的结果。

**0.9.0-rc.1 · 功能冻结，进入稳定性观察期。** 接下来根据实际使用中发现的问题修复。远程和移动端管理交给 IDE。

[原生桌面试用](desktop/TRIAL.md) · [桌面构建与实测](docs/desktop/README.md) · [Pi 群聊与黑白主题](docs/absorb/README.md) · [本地 CLI 热插拔和离线试用](docs/absorb/cli-hotplug.md)

## 云端协作成果与稳定性

**开发预览版 [`37d532c`](https://github.com/chthollynotaserious-afk/summon/tree/37d532c59111d57c2b2eb2853b2bc9472241544b)** 支持向 Claude、AGY 和 Codex 云端派单，在已运行的 GitHub Codespaces 中核对指定提交，并用本机三列面板跟踪任务。下方安装步骤对应的 0.9.0-rc.1 尚未包含这些功能。

| 核验项目 | 结果 |
| --- | --- |
| 实际交接 | 在一次由主控协调的协作中，135 份已归档工单均找到对应回执，其中 Claude 133 份、AGY 2 份。另核对了 38 个验收包内的 622 项文件摘要。这些数字反映交接记录的完整性，不能据此计算任务成功率。 |
| 重复运行 | 在 Windows 上连续跑了三轮相同的 117 项离线测试，每轮全部通过，零失败、零跳过。每轮使用独立账本和模拟服务。 |
| 异常处理 | 测试覆盖并发重复提交、重启恢复和投递不明。结果不明时保留占位，等待核实原单，不自动重发或转本机。重复回收同一份已验证文件时，文件内容保持一致。 |

**真实环境的限制**　在另一次 Claude Cloud 实测中，派单 CLI 退出后，已有会话仍能继续执行。Desktop 全程开着，测试账号仍需通过 Desktop 查看最终回复。Claude 和 AGY 的网页状态自动同步尚未完成端到端验证。现有测试也不足以判断长期可用性。

<details>
<summary>复跑 117 项离线测试</summary>

使用[开发预览版的干净副本](https://github.com/chthollynotaserious-afk/summon/tree/37d532c59111d57c2b2eb2853b2bc9472241544b)，准备 Node.js 26.13.0 和 Python 3.14.8，并将 `FFMPEG`、`FFPROBE` 分别设为对应可执行文件的路径。先安装依赖，再运行 91 项 Node 测试和 26 项 Python 归档校验测试。

~~~sh
npm ci --prefix server --ignore-scripts
npm test
npm test --prefix server
python -B -m unittest discover -s server -p test_verify_delivery.py
~~~

</details>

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

准备 Node.js 22.13+、npm 和已登录的目标 CLI，然后运行：

~~~sh
git clone https://github.com/chthollynotaserious-afk/summon.git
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

派发前核对订阅和授权。Claude 需确认 Usage credits 和自动充值关闭。AGY 禁用额外积分。调用次数上限无法保证费用上限。本版本不提供付费生成。

## 开发与兼容

后台入口为 `node src/background.cjs <动作>`，除 `list` 外从标准输入读取 UTF-8 JSON。原文字入口 `node src/summon.cjs` 和 MCP 接口仍可用。从旧版本升级时，未结任务照常可用。旧版留下的生成记录只能在 `status`、`trace` 中查看或撤销，详见 [CLI 手册](docs/usage.zh-CN.md)。正在运行的 MCP 宿主需重启才会加载新代码。

离线测试运行 `npm test` 和 `npm test --prefix server`。视频测试需设置 `FFMPEG` 和 `FFPROBE`，或在仓库根目录创建已忽略的 `runtime-paths.json`，例如 `{"ffmpeg":"C:/tools/ffmpeg.exe","ffprobe":"C:/tools/ffprobe.exe"}`，相对路径从仓库根目录解析。

[通讯协议](PROTOCOL.md) · [协作实验](experiments/relay-studies/README.zh-CN.md) · [任务拆分实验](experiments/conquest-task-split-study/) · [历史基准](experiments/K17-K18/) · [MIT](LICENSE)
