# Summon 小插件 · 0.9.0-rc.1

[English](README.md) · [返回桌面版](https://github.com/chthollynotaserious-afk/summon/blob/trial/preview-02/README.zh-CN.md)

在 Codex 里继续做主线工作，需要第二意见时，再把选中的问题交给 Claude Code、Antigravity（AGY）或 Codex CLI。插件使用本地后台服务，不需要桌面窗口、Rust 或 Desk。

> 用 Summon 请 Claude 看这份首页草图，再单独请 AGY 根据原始需求列出遗漏。先别把 Claude 的意见发给 AGY。你最后对照两份结果，告诉我哪几处值得改。

每次后台派单只发给一个目标。默认只发本轮文字，文件和已有回复要另选。可以查进度、停止单项或接管任务。接收方需要在本机可用并已登录，调用可能消耗对应账号的额度。

想在群聊里让 Desk 选人、跟进任务和查看额度？请选上方的桌面版。

## 获取小插件

[下载独立源码 ZIP](https://github.com/chthollynotaserious-afk/summon/archive/refs/heads/trial/plugin-0.9.0-rc.1.zip) 并解压，或使用下面的 Git 命令。准备 Node.js 24、npm 和支持插件的 Codex CLI。已有完整版源码时，可直接在仓库根目录执行安装命令。

```sh
git clone --depth 1 --branch trial/plugin-0.9.0-rc.1 https://github.com/chthollynotaserious-afk/summon.git summon-plugin
cd summon-plugin
```

## 安装

```sh
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
```

保留这个目录。安装程序会把本机服务的绝对路径写进插件，单独复制 `plugins/summon` 会缺少共享代码和服务。移动目录后需重新生成并安装。

新开 Codex 会话，先试“用 Summon 列出最近的本地任务，不调用模型”。新环境可以返回空列表。再选一段不敏感的文字做真实复核。不要把账号密钥放进提示词。

[后台用法](docs/usage.zh-CN.md) · [委派规则](plugins/summon/skills/delegate/SKILL.md)
