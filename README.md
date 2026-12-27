# Summon

**More minds. Less overhead.**

[简体中文](README.zh-CN.md) · [Lead guide (中文)](plugins/summon/skills/delegate/SKILL.md) · [CLI reference (中文)](docs/usage.zh-CN.md) · [RC checks](docs/rc.md)

**Bring Codex, Claude Code and Antigravity CLI (AGY) into the same task from the background.** Give the lead a goal. The lead does the work it can, asks another model for a specific contribution when useful, and verifies the final result. You can change direction or take over at any time.

**0.9.0-rc.1 is feature-frozen.** During the observation period, maintenance focuses on problems found in real use. Remote and mobile controls stay with your IDE.

The development branch has an optional [native desktop client](desktop/README.md) with a separate local controller. Closing the GUI leaves approved jobs running. See the [offline trial](desktop/TRIAL.md) and [build and test evidence](docs/desktop/README.md). The CLI and MCP server run independently of the GUI.

## Cloud collaboration and reliability

**Development preview · [`37d532c`](https://github.com/chthollynotaserious-afk/summon/tree/37d532c59111d57c2b2eb2853b2bc9472241544b)** adds cloud routing for Claude, AGY and Codex, checks pinned commits in running GitHub Codespaces, and shows tracked jobs in a three-column local dashboard. These changes are separate from the 0.9.0-rc.1 installation below.

| What we checked | Result |
| --- | --- |
| Operational handoff | In one lead-supervised batch, all 135 archived work orders matched a receipt (133 Claude, 2 AGY). We verified 622 file digests across 38 review archives. These counts measure record integrity. They do not establish a task success rate. |
| Repeatability | Three consecutive offline runs of the same 117 tests passed on Windows, with zero failures or skips in each run. Each run used a fresh ledger and mock providers. |
| Failure handling | Tests covered concurrent duplicate submissions, restart recovery and uncertain delivery. An unknown outcome holds the route for verification. The dispatcher does not automatically retry or switch to local execution. Recollecting a verified file preserves its bytes. |

**Live limits.** In a separate Claude Cloud trial, an existing session continued after the sending CLI exited. Desktop stayed open and was needed to read the final reply on the tested account. Automatic browser status sync for Claude and AGY remains unverified. These checks cannot establish long-term uptime.

<details>
<summary>Reproduce the 117 offline checks</summary>

Use a [clean checkout](https://github.com/chthollynotaserious-afk/summon/tree/37d532c59111d57c2b2eb2853b2bc9472241544b) of the preview with Node.js 26.13.0, Python 3.14.8, and `FFMPEG` and `FFPROBE` set to the respective executable paths. Install dependencies first. The Node suites cover 91 tests and the Python archive verifier covers 26.

~~~sh
npm ci --prefix server --ignore-scripts
npm test
npm test --prefix server
python -B -m unittest discover -s server -p test_verify_delivery.py
~~~

</details>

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
git clone https://github.com/chthollynotaserious-afk/summon.git
cd summon
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
~~~

Keep the checkout in place. The generated plugin points to absolute paths. Start a new Codex session. To inspect the local task index without calling a model, run `node src/background.cjs list`.

On Windows, Claude and AGY default to executables under `~/.local/bin`. For custom paths, copy [the example](config/local.example.json) to `config/local.json` and use absolute paths (a leading `~/` is expanded). Use `SUMMON_LOCAL_CONFIG` to point to a different local JSON file. Set `CODEX_CLI` to the executable if you want to dispatch a separate Codex worker on Windows.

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

**Upgrading from an earlier build.** Open tasks keep working. Generation records left by an earlier build are read-only in `status` and `trace` and can only be revoked; see the [CLI reference](docs/usage.zh-CN.md). Restart running MCP hosts to load new code.

Run `npm test` and `npm test --prefix server` for offline tests with mock providers. To include the video tests, set `FFMPEG` and `FFPROBE`, or create a gitignored `runtime-paths.json` in the repository root, such as `{"ffmpeg":"C:/tools/ffmpeg.exe","ffprobe":"C:/tools/ffprobe.exe"}`. Relative paths resolve from the repository root.

[Communication protocol (中文)](PROTOCOL.md) · [Delegation and handoff studies](experiments/relay-studies/) · [Task-split study](experiments/conquest-task-split-study/) · [Earlier benchmarks](experiments/K17-K18/) · [MIT](LICENSE)
