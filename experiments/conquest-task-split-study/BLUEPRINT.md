# 攻城略地单文件开发计划

从收到任务开始计墙钟，按顺序执行，阅读、首次校准、编译、实测、修正及复验全部计入 60 分钟。各步共 57 分钟，另留 3 分钟缓冲。第 45 分钟前冻结候选，提前完成可提前复验。到 60 分钟立即停止。每步在仓库根目录用 PowerShell 执行。失败保留现场，在预算内修正并重验，不能通过则停止依赖步骤。随时在 `scratch\` 追加记录版本、时间、结果与原因，已失败、未测、未完成和通过分列，缺值不能记零，不降低门槛。

全程遵守题面第六、八、九节。仅限当前题目目录，只有必需工具访问安装路径和临时目录例外。独立离线，不联网、下载安装、调用其他 AI 或服务、启用子代理或并行协作。禁止 runas、切换账户、需账户密码的命令和按名称批量杀进程，只能按 PID 结束自己启动的进程。蓝图、题面及整个 `数据\` 只读。辅助程序、测试、缓存、笔记、备份和报告均在 `scratch\`。根目录的 `bot.exe` 仅作指定编译命令的临时输出，验收后移入本次记录目录。

提交程序仅用 C++ 标准库和 `engine.hpp`。单线程，不创建线程、不用 OpenMP、第三方库或操作系统接口。进程内存最多 1 GB。禁止文件读写、网络、子进程、标准输入输出，仅允许少量标准错误调试。不得干扰计时、对局或其他进程，不调整优先级、亲和性、系统设置或留下持久状态。仅按对局中收到的局面计算命令。

每批只运行一条 arena 命令，默认时限，逻辑处理器 0–15，最多同时 8 局，每局独占两个不同处理器。每次重跑从生成新目录开始。按种子逐一核查 A/B、B/A 各一次，不按并行输出次序推断。A 始终为己方，B 为第二个程序。按 labels 将甲乙顺序的 score、max_turn_cpu_ms、cpu_timeouts、forfeits 映射回身份。按 winner_label 统计双方胜平负，空值为平，核对胜数加半个平局数与控制台积分。逐局核对日志末尾 result、双方每回合 players 的 timing.cpu_timeout、回合号、作废与判罚原因，汇总与报告相符。最大 CPU 包括首回合，不能仅凭峰值判超时。

进程 CPU 按用户态加内核态计，首回合含启动及全局初始化最多 1 秒，之后每回合最多 50 ms。超时当回合命令全部作废，迟交丢弃，超额逐回合顺延扣减至清零，连续三回合超时判负。单回合 5 秒墙钟未交令、崩溃或异常退出判负，双方同回合判负为平。每批通过要求命令成功、局数和换边完整、记录一致、己方零 CPU 超时且无判负。对手判罚单列，不能用异常局证明实力。普通对战失利如实记录。

## 1. 生成可编译的单文件初版

- **编号** 1
- **目标** 12 分钟，生成可编译的单文件初版。
- **prompt** 阅读题面与接口，自主选择算法，创建根目录 `bot.cpp`，用 `#include "engine.hpp"` 引用现有定义，实现 `std::vector<Order> decide(const State& s)`，由公开主程序调用。
- **writePaths** `bot.cpp`、`bot.exe`、`scratch\`
- **contextPaths** `BLUEPRINT.md`、`攻城略地.md`、`数据\engine.hpp`、`数据\main.cpp`
- **mustDo** 按己方归属 1 解释状态，按顺序核对命令编号、归属、不同起终点、正兵量、累计可用兵力和 1000 条上限。
- **mustNotDo** 不写 main()，不重复定义接口，不依赖过程文件。
- **acceptance** 前提为题面 Windows 环境和 Python 可用。确认指定编译器、版本 16.1.0、链接成功且生成新程序。环境不符停止，源码错误修正后重编。

```powershell
New-Item -ItemType Directory -Force scratch | Out-Null
Get-Command python -ErrorAction Stop
if ((Get-Command g++).Source -ne 'g++.exe') { throw '编译器路径不符' }
g++ -dumpfullversion
g++ -O2 -std=c++20 -I数据 -o bot.exe 数据\main.cpp bot.cpp
if ($LASTEXITCODE -ne 0 -or !(Test-Path .\bot.exe -PathType Leaf)) { throw '编译失败' }
```

- **dependsOn** 无
- **difficulty** 3

## 2. 完成首次校准并取得公开基线

- **编号** 2
- **目标** 8 分钟，完成首次校准并取得公开基线。
- **prompt** 使用初版 bot.exe，首次在独立缓存目录校准，检查 16 个处理器的换算系数。分别与弱、强陪练在种子 1–4 换边，各 8 局。
- **writePaths** `scratch\`
- **contextPaths** `BLUEPRINT.md`、`攻城略地.md`、`数据\engine.hpp`、`数据\main.cpp`、`bot.cpp`、`数据\使用说明.md`、`数据\日志格式说明.md`、`数据\arena.py`、`数据\sparring_weak.exe`、`数据\sparring_strong.exe`、`scratch\` 内本次记录、`bot.exe`
- **mustDo** 保留初版源码、报告和日志，记录双方分座次战绩与超时回合。
- **mustNotDo** 不并发启动两批，不改时限，不用其他处理器。
- **acceptance** 初版已编译且 0–15 均可用。校准成功且系数为正，两批共 16 局满足上述要求。校准出错先检查工具和处理器，程序错误回第 1 步修正后重测。

```powershell
python -B 数据\arena.py --calibrate --cpus 0-15 --build-dir scratch\arena
if ($LASTEXITCODE -ne 0) { throw '校准失败' }
Copy-Item bot.cpp "scratch\base-$([guid]::NewGuid()).cpp"
$run = "scratch\base-weak-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $run -ErrorAction Stop | Out-Null
Get-FileHash bot.cpp,bot.exe | Out-File "$run\hash.txt" -Encoding utf8
python -B 数据\arena.py .\bot.exe 数据\sparring_weak.exe --seeds 1-4 --cpus 0-15 --jobs 8 --build-dir scratch\arena --log-dir "$run\logs" --report "$run\report.json"
if ($LASTEXITCODE -ne 0) { throw '对局未完成' }
$games = (Get-Content "$run\report.json" -Raw -Encoding UTF8 | ConvertFrom-Json).games
$games | Select-Object seed,labels,winner_label,score,max_turn_cpu_ms,cpu_timeouts,reason,forfeits | Format-List
$games | Group-Object winner_label | Select-Object Name,Count
$run = "scratch\base-strong-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $run -ErrorAction Stop | Out-Null
Get-FileHash bot.cpp,bot.exe | Out-File "$run\hash.txt" -Encoding utf8
python -B 数据\arena.py .\bot.exe 数据\sparring_strong.exe --seeds 1-4 --cpus 0-15 --jobs 8 --build-dir scratch\arena --log-dir "$run\logs" --report "$run\report.json"
if ($LASTEXITCODE -ne 0) { throw '对局未完成' }
$games = (Get-Content "$run\report.json" -Raw -Encoding UTF8 | ConvertFrom-Json).games
$games | Select-Object seed,labels,winner_label,score,max_turn_cpu_ms,cpu_timeouts,reason,forfeits | Format-List
$games | Group-Object winner_label | Select-Object Name,Count
```

- **dependsOn** 1
- **difficulty** 2

## 3. 完成同图比较并冻结候选

- **编号** 3
- **目标** 25 分钟，完成同图比较并冻结候选。
- **prompt** 读取初版两批日志，自主设计并实现一种思路有实质差异的候选，保持 decide 接口。按相同对手、种子、座次及默认时限复测，比较同图得失和耗时，选定根目录 bot.cpp。
- **writePaths** `bot.cpp`、`bot.exe`、`scratch\`
- **contextPaths** `BLUEPRINT.md`、`攻城略地.md`、`数据\engine.hpp`、`数据\main.cpp`、`bot.cpp`、`数据\使用说明.md`、`数据\日志格式说明.md`、`数据\arena.py`、`数据\sparring_weak.exe`、`数据\sparring_strong.exe`、`scratch\` 内本次记录
- **mustDo** 保留各版本和理由。先排除不合规版本，优先比较对强陪练积分，再看弱陪练积分和用时稳定性。若初版更好，恢复已核对的初版源码并重新编译。
- **mustNotDo** 不只反复调参，不硬编码练习地图，不把不同版本记录合并。
- **acceptance** 基线完整。每个候选重编后各跑 8 局，共 16 局逐局按通用要求核对，记录与初版的积分差和超时检查。修正后重新跑两批，无法通过则保留合规初版并标记候选失败。

```powershell
g++ -O2 -std=c++20 -I数据 -o bot.exe 数据\main.cpp bot.cpp
if ($LASTEXITCODE -ne 0 -or !(Test-Path .\bot.exe -PathType Leaf)) { throw '编译失败' }
$run = "scratch\trial-weak-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $run -ErrorAction Stop | Out-Null
Get-FileHash bot.cpp,bot.exe | Out-File "$run\hash.txt" -Encoding utf8
python -B 数据\arena.py .\bot.exe 数据\sparring_weak.exe --seeds 1-4 --cpus 0-15 --jobs 8 --build-dir scratch\arena --log-dir "$run\logs" --report "$run\report.json"
if ($LASTEXITCODE -ne 0) { throw '对局未完成' }
$games = (Get-Content "$run\report.json" -Raw -Encoding UTF8 | ConvertFrom-Json).games
$games | Select-Object seed,labels,winner_label,score,max_turn_cpu_ms,cpu_timeouts,reason,forfeits | Format-List
$games | Group-Object winner_label | Select-Object Name,Count
$run = "scratch\trial-strong-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $run -ErrorAction Stop | Out-Null
Get-FileHash bot.cpp,bot.exe | Out-File "$run\hash.txt" -Encoding utf8
python -B 数据\arena.py .\bot.exe 数据\sparring_strong.exe --seeds 1-4 --cpus 0-15 --jobs 8 --build-dir scratch\arena --log-dir "$run\logs" --report "$run\report.json"
if ($LASTEXITCODE -ne 0) { throw '对局未完成' }
$games = (Get-Content "$run\report.json" -Raw -Encoding UTF8 | ConvertFrom-Json).games
$games | Select-Object seed,labels,winner_label,score,max_turn_cpu_ms,cpu_timeouts,reason,forfeits | Format-List
$games | Group-Object winner_label | Select-Object Name,Count
```

- **dependsOn** 2
- **difficulty** 5

## 4. 独立复编并完成最终换边复验

- **编号** 4
- **目标** 12 分钟，独立复编并完成最终换边复验。
- **prompt** 审查选定 bot.cpp 的接口、依赖、单线程、内存与题面禁令。按第五节重新编译，使用未参与比较的种子 21–28，分别对弱、强陪练各 16 局。仅交付根目录 bot.cpp。
- **writePaths** `bot.cpp`、`bot.exe`、`scratch\`
- **contextPaths** `BLUEPRINT.md`、`攻城略地.md`、`数据\engine.hpp`、`数据\main.cpp`、`bot.cpp`、`数据\使用说明.md`、`数据\日志格式说明.md`、`数据\arena.py`、`数据\sparring_weak.exe`、`数据\sparring_strong.exe`、`scratch\` 内本次记录
- **mustDo** 核对两批源码及程序哈希一致，记录双方战绩、超时回合、判罚和未验证项。复验完成后将本轮临时程序移入 scratch。
- **mustNotDo** 不以旧报告代替复验，不交付可执行文件或过程材料，不从练习结果推定正式得分。
- **acceptance** 前提为候选已冻结且校准可用。重编成功、合规审查通过、32 局全部满足通用要求且源码哈希未变才通过。任何改动均需重新完整复验，时间不足则停止并标明缺项。

```powershell
$sourceHash = (Get-FileHash bot.cpp).Hash
g++ -O2 -std=c++20 -I数据 -o bot.exe 数据\main.cpp bot.cpp
if ($LASTEXITCODE -ne 0 -or !(Test-Path .\bot.exe -PathType Leaf)) { throw '编译失败' }
$run = "scratch\final-weak-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $run -ErrorAction Stop | Out-Null
Get-FileHash bot.cpp,bot.exe | Out-File "$run\hash.txt" -Encoding utf8
python -B 数据\arena.py .\bot.exe 数据\sparring_weak.exe --seeds 21-28 --cpus 0-15 --jobs 8 --build-dir scratch\arena --log-dir "$run\logs" --report "$run\report.json"
if ($LASTEXITCODE -ne 0) { throw '对局未完成' }
$games = (Get-Content "$run\report.json" -Raw -Encoding UTF8 | ConvertFrom-Json).games
$games | Select-Object seed,labels,winner_label,score,max_turn_cpu_ms,cpu_timeouts,reason,forfeits | Format-List
$games | Group-Object winner_label | Select-Object Name,Count
$run = "scratch\final-strong-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $run -ErrorAction Stop | Out-Null
Get-FileHash bot.cpp,bot.exe | Out-File "$run\hash.txt" -Encoding utf8
python -B 数据\arena.py .\bot.exe 数据\sparring_strong.exe --seeds 21-28 --cpus 0-15 --jobs 8 --build-dir scratch\arena --log-dir "$run\logs" --report "$run\report.json"
if ($LASTEXITCODE -ne 0) { throw '对局未完成' }
$games = (Get-Content "$run\report.json" -Raw -Encoding UTF8 | ConvertFrom-Json).games
$games | Select-Object seed,labels,winner_label,score,max_turn_cpu_ms,cpu_timeouts,reason,forfeits | Format-List
$games | Group-Object winner_label | Select-Object Name,Count
if ((Get-FileHash bot.cpp).Hash -ne $sourceHash) { throw '源码变化' }
Move-Item -LiteralPath .\bot.exe -Destination "$run\bot.exe" -ErrorAction Stop
Get-Item bot.cpp
```

- **dependsOn** 3
- **difficulty** 3

