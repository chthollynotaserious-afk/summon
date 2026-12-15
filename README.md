# Summon

[简体中文](README.zh-CN.md) · [Lead guide (中文)](plugins/summon/skills/delegate/SKILL.md) · [CLI reference (中文)](docs/usage.zh-CN.md) · [RC checks](docs/rc.md)

**Bring Codex, Claude Code and Antigravity CLI (AGY) into the same task from the background.** Give the lead a goal. The lead does the work it can, asks another model for a specific contribution when useful, and verifies the final result. You can change direction or take over at any time.

**0.9.0-rc.1 is feature-frozen.** During the observation period, maintenance focuses on problems found in real use. Remote and mobile controls stay with your IDE.

## One task, one accountable lead

> Fix the totals in this report. Leave the original files alone.

1. Codex checks the source and looks for reusable work. A suitable existing fix may save a call.
2. If a change is needed, the lead can share selected files with Claude. Claude returns edits. The lead stages them in a separate Git worktree or draft directory.
3. If a second opinion would help, AGY can check the same inputs and Claude’s result. For a blind review, share only the inputs.
4. The lead recomputes the totals and records what it accepted and why. Taking over or revising the task invalidates earlier results.

Calls run through local CLIs. No other IDE window needs to open. The lead can finish alone or consult one model at a time.

## Install the Codex plugin

Use Node.js 22.13+, npm and a signed-in CLI for each provider you plan to call. To try the RC branch, run

~~~sh
git clone --branch release/summon-090-rc1 https://github.com/chthollynotaserious-afk/summon.git
cd summon
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
~~~

Keep the checkout in place. The generated plugin points to absolute paths. Start a new Codex session. To inspect the local task index without calling a model, run `node src/background.cjs list`.

On Windows, Claude and AGY default to executables under `~/.local/bin`. For custom paths, copy [the example](config/local.example.json) to `config/local.json` and use absolute paths. Set `CODEX_CLI` to the executable if you want to dispatch a separate Codex worker on Windows.

## What travels with a task

| Concern | Behavior |
| --- | --- |
| Shared inputs | Select files, multiple images or up to 20 sampled video positions. FFmpeg and FFprobe support automatic sampling, a chosen frame rate or explicit timestamps. Set `FFMPEG` and `FFPROBE` to override executable paths. |
| Evidence | File fingerprints and receipts track what was supplied. Video originals and audio require separate authorization. Delivery alone cannot establish what a model saw or heard. |
| Reuse | Check exact repeats and review matches across models. Similarity is heuristic. The lead decides whether a prior result still fits. |
| Control | Restrict one level of child calls by model, effort, input scope and count. Inspect an interrupted task before retrying. Stopping the local CLI cannot guarantee remote cancellation. |
| Local history | Closing a task removes temporary message bodies and input copies from the room ledger. Decisions, rationale and fingerprints remain in `~/.summon/rooms/room.sqlite` by default. |

Authorized content goes to the selected provider, which may retain its own history. A separate worktree does not provide OS isolation. Check billing before dispatch. Claude requires confirmation that Usage credits and auto-reload are off. AGY runs with extra credits disabled. Call counts do not cap charges. Paid generation needs separate approval and has only mock coverage here.

## Terminal and tests

Use `node src/background.cjs <action>` with one UTF-8 JSON object on stdin except for `list`. The original text relay (`node src/summon.cjs`) and MCP tools remain available.

Run `npm test` and `npm test --prefix server` for offline tests with mock providers. Set `FFMPEG` or supply a local runtime path configuration to include the video tests.

[Communication protocol](PROTOCOL.md) · [Delegation and handoff studies](experiments/relay-studies/) · [Earlier benchmarks](experiments/K17-K18/) · [MIT](LICENSE)
