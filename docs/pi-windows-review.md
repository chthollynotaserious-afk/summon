# Windows 本地 Review 和 Review.b 接力

适用包含 [Windows 映射工具](../scripts/pi-windows.cjs) 和 [执行适配器](../src/pi/windows-text.cjs) 的构建。保留原来已可用的 Lead、Work、Kimi 和各自的启动条件。两条旧路线仍用 `location: "local"`、原来的 ID、模型、思考档位和计费池。只开放用户核对过的两个 Review 岗位。演示模式、只读目录窗口和新建的托管工作区不会继承这些授权。

## 修复依据和边界

在可见历史查找 `windowsText` 和旧授权入口，未找到用户本机定制实现。基线 `d68c9d2` 的 `src/pi/config.cjs` 33–42 行把本地 Codex、Claude 导向 Linux 授权。即使放行，`src/pi/runtime.cjs` 90–91 行仍会选到 Go，路由层也会拒绝普通 local。当前实现按已知契约重新接入，不声称移植了私有补丁。

- 使用既有 [CLI 信任校验](../src/pi/clients.cjs)、[无 shell 的有限时进程](../src/pi/cli-adapter.cjs)、[Codex 只读参数](../src/codex.cjs) 和同一份派单账本。角色、账号、模型、档位、预览范围和授权批次一起核对。项目文件、聊天和回执不能指定可执行文件或附加启动参数。
- 项目配置保持原样。授权只写在仓库外的新映射旁。旧程序、旧配置、旧批准、旧头像和本地移植均不覆盖。用户名、邮箱、访问令牌和原生登录文件不要发给维护者。
- 每次派发先在独立临时目录查询选定 profile 的账号状态，不发送任务正文。通过后重新核对配置、程序、授权批次和最终派单许可，正文仅通过 stdin 进入已确认的进程。拒绝、路径或摘要漂移、登录不明或账号不符都不会自动改派。使用 `/summon check 编号` 查看原单。断线、超时、重启和重复查看都不会补发。
- 当前按原目标保留旧额度限制。默认账号的历史百分比不能证明专属 profile 还有多少余额，界面显示未知。手动刷新跳过这两个默认账号，旧低余额停派继续有效。不能用切号、改时钟或清空账本解除限制。

## 本机迁移预览

1. 将候选包解压到新目录，在原终端记下旧版启动方式和三个正常岗位的设置。核对在途与待验收工单。处理完再停止原核心。只关窗口会保留核心。预览阶段无需停机。
2. 在候选目录打开 PowerShell，沿用原来配置的绝对路径和账本。使用本人可写、项目和仓库外的独立目录保存新映射。目录层级、映射、程序、脚本和 profile 目录都使用真实本机路径。不要用快捷方式、链接、网络共享、`.cmd`、shell 或仓库里的启动器。

```powershell
$node = if (Test-Path .\runtime\node.exe) { (Resolve-Path .\runtime\node.exe).Path } else { (Get-Command node.exe).Source }
$env:SUMMON_PI_CONFIG = (Resolve-Path (Read-Host '原项目 JSON 路径')).Path
$env:SUMMON_PROJECT_ROOT = (Resolve-Path (Read-Host '实际项目目录')).Path
$dir = Join-Path $env:LOCALAPPDATA 'Summon\WindowsReview'
New-Item -ItemType Directory -Force $dir | Out-Null
$env:SUMMON_PI_WINDOWS = Join-Path $dir 'project-review.json'
Read-Host 'Claude 登录邮箱' | & $node .\scripts\pi-windows.cjs fingerprint
Read-Host 'Codex 登录邮箱' | & $node .\scripts\pi-windows.cjs fingerprint
```

3. 上面最后两条只在本机对手输的邮箱去首尾空格、转小写后计算 SHA-256，不启动 CLI。邮箱摘要仍属私人元数据。请分别填入下面示例，用新的 UTF-8 文件保存到 `$env:SUMMON_PI_WINDOWS`。不要覆盖已有映射。把 `project` 和两个 `route` 替换为原配置中的真实标识，`home` 分别对应已有的 `CLAUDE_CONFIG_DIR`、`CODEX_HOME` 目录。两个 profile 名只作本机界面标识，请用小写字母开头的短名称。选定的目录必须各自独立。只迁一个岗位时删去另一个对象。

```json
{
  "version": 1,
  "project": "replace-project",
  "clients": [
    {
      "route": "replace-claude-route",
      "position": "review",
      "target": "claude",
      "profile": "review-green",
      "home": "C:\\Replace Me\\Claude Profile",
      "executable": "C:\\Replace Me\\Claude\\claude.exe",
      "accountSha256": "replace-with-claude-email-digest"
    },
    {
      "route": "replace-codex-route",
      "position": "review.b",
      "target": "codex",
      "profile": "review-blue",
      "home": "C:\\Replace Me\\Codex Profile",
      "executable": "C:\\Replace Me\\Codex\\codex.exe",
      "accountSha256": "replace-with-codex-email-digest"
    }
  ]
}
```

4. 原配置中的两条路线须已指定 `target`、`model`、`effort`、`authorized: true`、`online: true`、`readOnlyVerified: true`、`billing: "subscription"` 及 `tools: ["text"]`，不能指定远端或全局切号。若已有 `profile`，必须同名。未知或缺失请先在本机核实，不能直接把这些声明改成已确认。继续使用旧启动器的 `SUMMON_PI_ENABLE`，确保只包括本人核准的路线 ID。只有实际核实了订阅、无超额付费和 Claude 关闭额外用量及自动充值，才保留 `SUMMON_PI_SUBSCRIPTION=no-overage` 与 `SUMMON_PI_CLAUDE=credits-and-recharge-off`。以上声明不能替代真实计费核验。
5. 用下面的命令检查原配置摘要、新映射摘要、每岗的 ID、程序路径、程序摘要、账号摘要、profile 目录和固定参数。只在本机查看。通过 `Get-FileHash -Algorithm SHA256` 或自己的可信安装记录独立比对程序。生成的 `proof` 与程序摘要不同，它覆盖本次整体授权。预览不启动 CLI，不会写入批准。

```powershell
& $node .\scripts\pi-windows.cjs review
```

## 一次性批准和首单

核对无误后手工输入刚才的完整 `proof`。没有批准或批准失效时，两岗会保持不可用。若同时批准两个岗位，任一程序、映射或原配置变动都要重新审阅这批授权。

```powershell
& $node .\scripts\pi-windows.cjs trust (Read-Host '核对过的 proof')
.\Summon.exe --live
```

在群聊或 Pi 终端中逐行执行，替换两个实际路线 ID。旧绑定缺少新授权摘要时，须在空闲状态下重新确认同一岗位。岗位在途、待验收或账户已占用时先查原单。

```text
/summon status
/summon slot set review replace-claude-route
/summon slot set review.b replace-codex-route
/summon slot
```

先输入 `@Review 核对示例金额`，在预览里确认收件人、profile、模型、档位、原文，然后选择拒绝。核对没有新工单。对 `@Review.b` 重复一次。**真实环境点击同意可能产生用量**。仅在自己允许实际调用时，逐岗发无敏感信息的短任务，核对 `/summon check 编号`，再用 `/summon close 编号` 释放岗位。结束不会自动验收产物。需要立即停止时用 `STOP`。已外发的内容不能撤回。

## 撤销与回退

```powershell
& $node .\scripts\pi-windows.cjs revoke
Remove-Item Env:SUMMON_PI_WINDOWS
```

撤销删除这份工具创建的 `.trusted` 文件，保留映射、项目、历史和登录。已发出的任务继续归原单。恢复相同文件并重新批准也会产生新的授权批次，旧确认无效。要退回本机定制版本，先查清在途任务并正常退出候选核心，再用原目录、原配置和原启动环境打开旧版。必要时在空闲后按旧版规则复核原岗位绑定。

## 兼容性和验收

| 范围 | 已核验内容 | 待本机核对 |
| --- | --- | --- |
| Codex | Windows 离线替身使用 `app-server` 的 `initialize`、`initialized`、`account/read` 且不刷新令牌。仅允许已识别的 ChatGPT 订阅和匹配邮箱。派发使用临时、只读的 `exec --json`，禁用工具及用户规则 | 本机 CLI 版本、可用标志、账号字段、计费、实际生效的模型及档位 |
| Claude Code | Windows 离线替身使用 `auth status --json`，要求 `claude.ai`、`firstParty`、Pro 或 Max 和匹配邮箱。派发使用一次 `--print`，关闭工具、MCP 外接配置、命令与会话持久化 | 本机 CLI 版本、账号字段、受限模式、额外付费设置及模型别名 |
| 五岗 | [持续回归](../tests/pi-windows.test.cjs) 使用隔离账本、合成资料和两个独立固定脚本。Wine x64 与 Windows Node 24.22.3 已跑通两岗。还用两支独立 x64 PE 替身核验原生程序入口 | Windows 真机、原用户定制、真实账号和系统 ACL |

在源码目录运行 `node --test tests/pi-windows.test.cjs`。Windows 的自动测试将真实启动两个临时的、分别固定 SHA-256 的 Node 脚本，核实申请与拒绝、stdin、输出、回执、只读参数、仓库路径与硬链接拦截、二进制和脚本篡改、错账号、非订阅、重新授权、额度停派、撤权、重启及查单。Linux 会跳过 Windows 进程用例，仍验证平台隔离和原 Go/Linux 路线。测试不需要 GUI 或真实账号。

此适配器只核对 CLI 报告的登录类型、订阅和邮箱摘要。它无法区分同一邮箱下的所有机构身份，无法跨两个独立 CLI 进程原子锁住登录，使用期间请勿切号或替换客户端。真实 CLI 可能读取或更新自身的登录状态，Summon 不读写其凭据文件。账户元数据缺失、返回未识别套餐、模型或档位与已批准值冲突都会阻断或拒收。旧的付费状态及版本差异仍需用户核实。受信任的程序本身必须安全，参数限制无法把恶意程序变成安全沙箱。

### 对齐本机定制所缺的最少材料

如需进一步确定与原定制的等价性，只需提供脱敏后的旧 `config.cjs` Windows 分支及其校验函数、旧 `runtime.cjs` 的 Windows 进程和回执分支、固定路径及哈希批准工具的字段与版本规则，以及示例路线和回执的字段名。将路径、账户和标识全部替换为合成值。无需提交实际配置、登录文件、账本、密钥或任何原始会话。
