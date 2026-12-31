# 快照 3.0 · 目录只读试用

## 在对话中使用

- 发「目录读取能力」查看本机解析组件及当前绑定。该命令不派单。
- 发「仅本地预览 “D:\资料\活动”」先在本机看提取结果。未配置 Desk 时直接贴路径也只预览。
- 有 Desk 后可发「阅读“D:\资料\活动”里的四份文件，按来源比较报价」。可在开头加 @Desk 禁止转交，或点名单个空闲的只读成员。多个路径请分开发送。建议始终用双引号框住目录，尤其是有空格或中文介词的路径。
- 第一次授权允许程序在本机读取目录当前层。发给模型前，每一单都需要核对接收方和完整内容。自动派发设置不会跳过这些确认。拒绝、到期或关闭窗口会结束后续授权，已发出的单子仍可能交回和计费。
- 模型可收到文件名、文字和来源位置。提供商及本机回执可能保留内容。请勿选择包含私人或敏感信息的目录。常见凭据标记会整份排除，自动检查无法识别所有敏感资料。

## 范围

每次限一个本机目录，最多检查 1024 个条目、读取 32 份，单份 16 MiB，合计 64 MiB，提取文字合计 30 万字符。避开链接、隐藏路径、安装及账本目录。未授权子目录、脚本、写入、联网搜索、原生会话续接或后台值守。每次重新提交都要重新授权。

PDF 使用文字层并标注页码。扫描页提示缺口，没有 OCR。Word 提取正文，DOCX 另列正文表格，不含图片、页眉和批注。Excel 提取可见工作表，包含表内隐藏行列。XLSX 显示公式和已有缓存，缓存可能过期。XLS 只读取已有值。也支持 UTF-8 TXT、MD、CSV、TSV。解析未覆盖的内容不能当作已核实。

Desk 每批约 3.6 万字符。单批可由 Desk 建议其他成员分析指定文件，逐单确认，仅一轮。大材料按批交 Desk，再将各批回执合并，不默默截断。超出次数或输入上限时会中止。只给单个成员的任务适合较短摘录。请在原群核对已发出的单号，避免重发。

## 复用与边界

- 使用现有 Pi 调度、岗位、授权、计费、任务和回执。文件路径只由本机桌面用户输入，成员只能建议已有材料的编号。路径不由成员解析，文中出现的工具请求不会获得新权限。发送前复核目录、文件身份和摘要。
- 本地文档适配器通过标准输入接收单文件字节。Python 使用 pypdf、python-docx、openpyxl、xlrd，旧 DOC 使用 word-extractor。适配器不执行宏，限制导入和文件操作；不能替代操作系统级沙箱。为安全起见请只打开可信来源的文件。
- Pi 独立入口仍关闭内置工具和 MCP。Codex、Claude、AGY 原生会话保持既有检查。命令行帮助能证明参数存在，不能证明 IDE 正在共享会话或提供受限目录。
- 文档适配器需要额外的本机依赖。源码快照不附带运行环境。

## 本机构建与验证

在 win 目录执行。需要现有的便携版 Node、Windows GNU Rust 工具链、uv 和 npm。准备依赖需要访问公开软件包源。目标目录为同级 ux-build/folder-read-01，stage 只创建新目录。

```powershell
$env:CARGO_TARGET_DIR = Join-Path (Resolve-Path ../ux-build) 'folder-read-01/target'
cargo build --manifest-path desktop/Cargo.toml --locked --offline --target x86_64-pc-windows-gnu --release
python -B desktop/folder-preview.py prepare
python -B desktop/folder-preview.py stage
uv pip install --target ../ux-build/folder-read-01/samples --python ../ux-build/folder-read-01/Summon/runtime/python/python.exe --only-binary :all: reportlab xlwt
& ../live-ux/Summon/runtime/node.exe --test tests/pi-folder.test.cjs tests/pi-desktop-clients.test.cjs
& ../live-ux/Summon/runtime/node.exe tests/folder-preview.cjs
```

独立试用入口为 Open-Summon.cmd。直接双击试用文件夹中的 Summon.exe 打开演示模式。
