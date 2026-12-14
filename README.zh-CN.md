# Summon

[English](README.md) · [派单指南](plugins/summon/skills/delegate/SKILL.md) · [Summon 跨模型通讯协议](PROTOCOL.md) · [派单成本、交接完整性与协议遵循实验](experiments/relay-studies/README.zh-CN.md)

Lead 决定何时派单、派给谁、用什么档位、如何验收。Summon 每轮启动一次 Claude 或 AGY CLI，传入文本并取回结果。没有额度查询、型号目录、档位探测、路由、自动重试或降级。

> **从 0.2 升级**　Relay 移除了 sigbox 命令、调度器和预检接口。旧任务和会话凭据不能自动迁移，请在[旧版本](https://github.com/chthollynotaserious-afk/summon/tree/1018c2a6889cd0b8f51130255d9aa30de623439a)收尾。

## 使用

需要 Node 20.11+ 和已登录的厂商 CLI。使用订阅前自行确认计费设置。Windows 默认在用户目录的 .local/bin 查找 exe，其他平台使用 PATH。自定义路径可复制 config/local.example.json 为 config/local.json，或用 SIGNALBOX_LOCAL_CONFIG 指向本机路径配置。不要放入密钥。

~~~sh
git clone https://github.com/chthollynotaserious-afk/summon.git
cd summon
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
~~~

新开 Codex 会话试用。生成的插件使用绝对路径，请保留仓库目录。试用时指定可用型号与档位，确认仅发送获准材料。Claude 需确认 Usage credits 和自动充值均已关闭。AGY 以关闭 Google AI 积分的设置启动。

> 请用工程模式复核虚构清单 A、B、C。B 待授权，C 只读，列出可写项。保留本次会话，第二轮只补充 B 已获授权，核验新名单。

预期首轮为 A，第二轮为 A、B。核对两轮内容，收到回执本身不等于验收通过。

## 调用方式

- spawn 每轮显式传 id、target、model、effort、prompt、mode 和 authorized。Claude 还需 credits_off_confirmed。只有当次授权和计费条件已满足才能填 true。
- spawn 和 followup 默认等 45 秒，收到回稿直接返回。并行时设 wait_seconds=0。仅在 running 时用 status 等待原单。
- status 用 id 取回结果，可带 wait_seconds。stop 只终止本地进程。任务记录仅在当前 MCP 进程有效。
- 首轮 retain=true 后用 followup 传 checkpoint、新 id、完整选择及增量。串行续接。保留会话会用到厂商历史。本机 ~/.summon/relay 只存厂商和会话编号。未要求保留时不返回续接凭据，厂商仍可能记录历史。
- 终端用 `node src/summon.cjs` 从 stdin 读单个 JSON，字段同派单，省略 id，续接加 checkpoint。旧 sigbox 参数不兼容。

工程模式的回执规则和字段来源见 [Summon 跨模型通讯协议](PROTOCOL.md)。CLI 是文本协作入口，工具限制来自 CLI，自身不提供沙箱。不要将未获准的材料交给外部模型。离线验证用 `npm test` 和 `npm test --prefix server`。
