# Summon

**More minds. Less overhead.**

[简体中文](README.zh-CN.md) · [Lead guide (中文)](plugins/summon/skills/delegate/SKILL.md) · [CLI reference (中文)](docs/usage.zh-CN.md) · [RC checks](docs/rc.md)

**Bring Codex, Claude Code and Antigravity CLI (AGY) into the same task from the background.** Give the lead a goal. The lead does the work it can, asks another model for a specific contribution when useful, and verifies the final result. You can change direction or take over at any time.

**Development branch based on 0.9.0-rc.1.** Cloud routing and the dashboard are unreleased. The numbers below describe the earlier RC.

## How light is Summon?

Summon checks for reusable work before starting a new worker. When idle, the MCP server can stay connected without calling a model.

| Measured on Windows · 0.9.0-rc.1 | Result |
| --- | ---: |
| One idle MCP server | 72.69 MiB working set · 40.88 MiB private bytes |
| 20 seconds idle | 0 ms recorded CPU time · 0 MiB working set change · 0 model calls |
| Plain text (`raw`) | 137 input tokens **(+119)** |
| Engineering review (`engineering`) | 360 input tokens **(+342)** |

The token counts compare one 18-token message with the same message prepared for a Codex worker. We counted locally with `o200k_base`. Actual provider usage varies.

<details>
<summary>Measurement method and limits</summary>

We started one MCP process with Node.js 26.13.0, connected a client, listed the tools and waited three seconds. We sampled the process five times at five-second intervals. The two memory counters overlap and should not be added. This short observation excludes the IDE and model workers and cannot establish long-term memory stability.

The test message was “请核对 7 加 5 是否等于 12，只给结论。” Both modes included the shared revision and reporting instructions, with no files or prior feedback. The counts exclude provider prompts, replies and host context. Separately, the serialized names, descriptions and input schemas of all 10 MCP tools totaled 2,596 tokens. Host loading and caching determine how much of that enters a given turn. No provider was called.

</details>

## One task, one accountable lead

> Fix the totals in this report. Leave the original files alone.

1. Codex checks the source and looks for reusable work. A suitable existing fix may save a call.
2. If a change is needed, the lead can share selected files with Claude. Claude returns edits. The lead stages them in a separate Git worktree or draft directory.
3. If a second opinion would help, AGY can check the same inputs and Claude’s result. For a blind review, share only the inputs.
4. The lead recomputes the totals and records what it accepted and why. Taking over or revising the task invalidates earlier results.

Calls run through local CLIs. No other IDE window needs to open. The lead can finish alone or consult one model at a time.

## Install the Codex plugin

Use Node.js 22.13+, npm and a signed-in CLI for each provider you plan to call. Then run

~~~sh
git clone --branch codex/cloud-monitor-handoff https://github.com/chthollynotaserious-afk/summon.git
cd summon
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
~~~

Keep the checkout in place. The generated plugin points to absolute paths. Start a new Codex session. To inspect the local task index without calling a model, run `node src/background.cjs list`.

On Windows, Claude and AGY default to executables under `~/.local/bin`. For custom paths, copy [the example](config/local.example.json) to `config/local.json` and use absolute paths (a leading `~/` is expanded). Use `SUMMON_LOCAL_CONFIG` to point to a different local JSON file. Set `CODEX_CLI` to the executable if you want to dispatch a separate Codex worker on Windows.

## Cloud dispatch and local monitoring

After installing the server dependencies, preview a route without starting a worker. Pass this JSON on stdin to `node src/background.cjs dispatch` or use the MCP tool `dispatch`.

```json
{"action":"plan","id":"review-01","target":"claude"}
```

Expect `blocked_by: "verify_cloud_destination"`. A plan checks the supplied fields and local capacity. It cannot verify the account or predict charges. Always specify the action. Omitting it can send work when all requirements are met.

- For a remote job, verify the destination, permission and billing settings first. Use an existing Claude session, an AGY remote project, a Codex environment and branch, or an already running GitHub Codespace pinned to a repository and commit. A blocked route has no automatic fallback.
- Local work, including room sends and follow-ups, requires `local_reason` and `no_extra_cost_confirmed: true`. Claude also requires `credits_off_confirmed: true`. [Request fields and migration guide (中文)](docs/usage.zh-CN.md#云端派单与本机迁移).
- Start `node server/monitor.mjs` and open [the loopback dashboard](http://127.0.0.1:47631/). The three columns show tracked Codex, Claude and AGY work. Quota data needs a separate collector. The optional [CloudWatch extension](CloudWatch/) reads supported page indicators. It cannot establish completion on its own.
- Use `claude_cloud` to track an existing session, record verified observations and collect a pinned artifact. Check the original job before retrying an unknown delivery. A queued job still needs a receipt.

## What travels with a task

| Concern | Behavior |
| --- | --- |
| Shared inputs | Select files, multiple images or up to 20 sampled video positions. FFmpeg and FFprobe support automatic sampling, a chosen frame rate or explicit timestamps. Set `FFMPEG` and `FFPROBE` to override executable paths. |
| Evidence | File fingerprints and receipts track what was supplied. Video originals and audio require separate authorization. Delivery alone cannot establish what a model saw or heard. |
| Reuse | Check exact repeats and review matches across models. Similarity is heuristic. The lead decides whether a prior result still fits. |
| Control | Restrict one level of child calls by model, effort, input scope and count. Inspect an interrupted task before retrying. Stopping the local CLI cannot guarantee remote cancellation. |
| Local history | Closing a task removes temporary message bodies and input copies from the room ledger. Decisions, rationale and fingerprints remain in `~/.summon/rooms/room.sqlite` by default. |

Authorized content goes to the selected provider, which may retain its own history. A separate worktree does not provide OS isolation. Check billing before dispatch. Claude requires confirmation that Usage credits and auto-reload are off. AGY runs with extra credits disabled. Call counts do not cap charges. This build has no paid generation.

## Terminal and tests

Use `node src/background.cjs <action>` with one UTF-8 JSON object on stdin except for `list`. The original text relay (`node src/summon.cjs`) and MCP tools remain available.

**Upgrading from an earlier build.** Recheck existing jobs by ID before sending new turns with the updated fields. Generation records left by an earlier build are read-only in `status` and `trace` and can only be revoked; see the [CLI reference](docs/usage.zh-CN.md). Restart running MCP hosts to load new code.

Run `npm test` and `npm test --prefix server` for offline tests with mock providers. To include the video tests, set `FFMPEG` and `FFPROBE`, or create a gitignored `runtime-paths.json` in the repository root, such as `{"ffmpeg":"C:/tools/ffmpeg.exe","ffprobe":"C:/tools/ffprobe.exe"}`. Relative paths resolve from the repository root.

[Communication protocol (中文)](PROTOCOL.md) · [Delegation and handoff studies](experiments/relay-studies/) · [Task-split study](experiments/conquest-task-split-study/) · [Earlier benchmarks](experiments/K17-K18/) · [MIT](LICENSE)
