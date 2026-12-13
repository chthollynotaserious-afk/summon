# Summon · 召唤

[English](README.md) · [命令行参考](docs/USER-GUIDE.zh-CN.md) · [MIT 许可](LICENSE)

**让 Codex 里的 Agent 按需调用 Claude Code 和 AGY。** 主控可以把一段代码交给另一个模型复核，也可以请它为一段旁白设计分镜。主控在等待期间可以继续独立工作，最后核对回稿、决定是否采纳。每次派单都要明确选择接收方、模型和思考档位。

Summon 在本机启动已登录的 CLI。提交的文字会发往所选服务商。插件不会自动附加项目文件或聊天历史。请只交付获准外发的材料。

## 安装 Codex 插件

准备好 Node.js 20 以上版本、npm、Git、支持 `codex plugin` 的 Codex CLI，以及至少一个已使用订阅登录的服务商 CLI。选择准备长期保留的目录运行以下命令。

```sh
git clone https://github.com/chthollynotaserious-afk/summon.git
cd summon
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
codex plugin list --marketplace summon-cli
```

准备脚本会生成指向本机 Node 和服务端的插件市场，仅在缺少 `config/routing.json` 时复制示例路由。移动仓库后需重新生成并刷新插件。安装后开启新会话。

可以直接对 Agent 说：

> 用 Summon 查一下 AGY 当前有哪些模型，选一个适合润色旁白的型号和档位。只发送下面这段文字，保留停顿和换行，直接给我改稿。

| 工具 | 用途 |
|---|---|
| `models` | 查询 AGY 单模型目录或 Claude 别名。别名无法证明账号有权使用。 |
| `check` | 预检指定 CLI，不发起工作推理。 |
| `spawn` | 明确提供唯一 ID、目标、型号、档位、模式和获准文本，启动一名协作者。 |
| `status` | 查询任务或等待回执，单次最多等待 25 秒。 |
| `stop` | 请求终止本地执行，随后复查状态。远端计算可能已经发生。 |

**工程模式**（engineering）使用《祈愿与神谕》0.5 的精简回执，区分产物、依据与待补项。**创作模式**（creative）保留输入的空行和缩进，允许模型自由回稿。模型仍可能改变文字或排版。收到回执后，主控需自行验收。

## 不调用模型的命令行演示

命令行主体只使用 Node 内置模块。若跳过插件安装，先将 `config/routing.example.json` 复制到 `config/routing.json`。以下示例只模拟路由，实际使用时按账户目录选择型号和档位。

```sh
echo '{"task_id":"review-001","intent":"code_review","allowed_paths":[],"require_write":false,"context_payload":"Check whether 8 // 3 equals 2 in Python."}' | node src/summon.cjs agy --model gemini-4-carbon-medium --effort medium --dry-run
```

用 `--check` 预检，`--creative` 开启创作模式，`--help` 查看参数。需要全局命令时先检查已有链接，再运行 `npm link`。旧命令 `sigbox` 继续支持原有路由、[多步接力](PROTOCOL.md)、[自定义节点](docs/CUSTOM-NODES.zh-CN.md)和补丁交付。已有的 `SIGNALBOX_*` 配置和 `~/.signalbox` 状态目录继续生效。

## 使用边界

- 插件只派给指定的单模型，不自动换厂。示例配置允许同时运行一个 Claude 和一个 AGY。使用同一状态目录的进程共享槽位。
- AGY 需使用完整模型 ID 和匹配的档位后缀，驱动禁用积分回退。Claude 需先确认额外用量和自动充值均已关闭，才能传入 `credits_off_confirmed` 或 `--credits-off-confirmed`。参数仅记录使用者的声明。可选的 PTY 辅助程序读取 Claude Pro 额度面板。Summon 明确派给 Claude 时，额度不明会阻止推理。
- 可参照 `config/local.example.json` 配置 CLI 路径。账号套餐、终端格式与 CLI 版本可能变化，订阅检查不能保证具体账单金额。
- 回执保存在当前 MCP 进程中，断开前请取回。插件在 `~/.summon/submitted` 保留工单 ID 摘要以阻止重复提交。结果不明先查原单。独立命令行不共享这份防重记录。
- 将回稿视为外部输入，先检查再采纳。进程隔离不能替代操作系统沙箱。

## 测试

```sh
npm test
npm test --prefix server
```

测试使用模拟执行端和临时目录，无需服务商账号。另见[协作指南](docs/COLLABORATION-GUIDE.example.zh-CN.md)。

Summon 原名 SignalBox，保留原仓库历史和旧命令。
