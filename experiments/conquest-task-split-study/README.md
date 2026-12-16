# Conquest (攻城略地) Task-Split & Reasoning Study (8 Groups)

Sanitized study materials examining how a single static `gpt-6.3-astra` (medium) task decomposition (`BLUEPRINT.md`) shapes implementation behavior, self-test iteration, fallback decisions, and final strength across 8 model/effort configurations on the *Conquest* (`攻城略地`) C++ two-player strategy benchmark (9,216 official + pairwise games; 0 missing games, 0 CPU timeouts, 0 forfeits).

- **Main analysis report**: [攻城略地-任务拆分对AI决策的影响.md](攻城略地-任务拆分对AI决策的影响.md)
- **8-group scoreboard & pairwise matrix**: [summary8.md](summary8.md) / [summary8.csv](summary8.csv) / [summary8.json](summary8.json)
- **Shared blueprint & prompts**: [BLUEPRINT.md](BLUEPRINT.md), [prompts/step0_lead_blueprint.md](prompts/step0_lead_blueprint.md), [prompts/step1_work_execution.md](prompts/step1_work_execution.md)
- **Submissions**: `submissions/<01..08>/bot.cpp` (plus `submissions/05_qwen4_35b_think/intermediate/` V1–V5)
- **Sanitized execution & reasoning traces**: `cot_traces/` (local Qwen4-35B think/no-think & cloud MiniMax-M3 runs 1–2)

The published Step 0 prompt uses the current project name. See the [original wording](https://github.com/chthollynotaserious-afk/summon/blob/e4d96bf492af53fc67e1ea400ed890a632c9b29a/experiments/conquest-task-split-study/prompts/step0_lead_blueprint.md) for exact reproduction.

Run `python check.py` with Python 3 to verify the arithmetic in `summary8.csv`, the SHA-256 of each submitted `bot.cpp` and the totals in `summary8.json`.

The checksums cover the original bytes, including mixed line endings. Git now preserves these files even with `core.autocrlf=true`. If an older checkout still reports a SHA mismatch, compare it with a fresh checkout of the same revision before changing any local files. Keep the published checksums intact.
