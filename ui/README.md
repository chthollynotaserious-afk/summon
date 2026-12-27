# Summon 群聊

在 Pi 输入 `/summon ui` 打开本机账本。直接打开 summon.html 只使用模拟数据。右上角半黑半白按钮切换主题。详见[启动和验收](../docs/absorb/README.md)。

### 界面语言 / Language

在设置里选择跟随系统、简体中文或 English。跟随系统按浏览器语言判断，中文环境显示简体中文，其他环境显示英文。Pi 把选择保存在本机用户目录，端口变化后仍有效。静态原型单独使用浏览器的本地存储。切换语言不会重新派单、修改草稿或翻译发送内容。

In Settings, choose Follow system, 简体中文 or English. With Follow system, Chinese browser locales use Simplified Chinese. Other locales use English. Pi remembers your choice in your local user directory across port changes. The standalone prototype uses separate browser storage. Switching languages preserves drafts, pending approvals and the original request.

## 以下为接入前的原型交接记录


现状：`summon.html` 是独立原型，**全是模拟数据**，不调模型、不读写账本，刷新即清空。设计和接口对照见 `DESIGN.zh-CN.md`。
基于 `codex/lean-wish` 的 `d078064`。设计稿对照的是它之前一版（a3f3ace）；`d078064` 加了可选的一档 Work 授权席位（见 `docs/pi-slots.md`），页面还没体现。

## 建议顺序
1. 只读接入：Pi 扩展按需起本机服务（如 `/summon ui`），把 `c.positions()`、`c.status()`、`c.job()` 给页面。只听 127.0.0.1，带一次性令牌并校验 Origin。按钮先不可点。
2. 动作接现有命令（`command()` / `ask()`）。页面不写账本，不自己判断自然语言，不解析显示文案当业务状态。
3. 后端还没有的再议：群、Desk 按需拉人、实际档位、额度停工线。

## 保持不变
- 界面锁定 Desk（Kimi K3.2 Flash，二档）和 Work（DeepSeek V4.1 Flash，一档）。
- 确认条不能在非交互时自动同意。“无人值守”是一次预授权，不代替验收。
- 读不到的值写“读不到”，不拿设置值顶替。

## 云端限制
云端看不到本机账本和登录状态：可以用 `node scripts/pi-start.cjs --demo` 接离线演示数据；真实派单和额度要回本机验。接入本身不包含真实派单、花费或上线的授权。

## 素材
`logos/` 来自 npm 包 `@lobehub/icons-static-svg` 1.107.0（该包标注 MIT）。各标志商标归各自公司，仅用于标明所用模型；本项目与这些公司没有隶属关系。
