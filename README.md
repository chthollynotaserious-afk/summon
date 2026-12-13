# Summon

[简体中文](README.zh-CN.md) · [CLI reference](docs/USER-GUIDE.md) · [MIT](LICENSE)

**Let a Codex agent call Claude Code or AGY as a text worker.** The lead chooses the recipient, model and reasoning effort per job. It can keep working while a second model reviews a patch, checks a claim or drafts a scene. The lead decides whether to use the result.

Summon runs on your machine and uses the CLIs you already have. The text you submit goes to the selected provider. The plugin does not attach your repository or chat history. Only send material you have permission to share.

## Install the Codex plugin

Use Node.js 20+ with npm, Git, a Codex CLI with `codex plugin`, and at least one supported provider CLI signed in with a subscription. Run these commands in a checkout you intend to keep.

```sh
git clone https://github.com/chthollynotaserious-afk/summon.git
cd summon
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
codex plugin list --marketplace summon-cli
```

Preparation creates a local marketplace with absolute paths to Node and the server, and seeds `config/routing.json` only if missing. Keep the checkout in place. After moving it, regenerate the marketplace and refresh the plugin. Open a fresh Codex session.

Try asking your agent:

> Check which AGY models are available. Pick one suitable for a short copy edit and tell me which model and effort you chose. Send only the paragraph below. Keep the line breaks and return the edited text without commentary.

| Tool | What it does |
|---|---|
| `models` | Lists AGY single-worker IDs or Claude aliases. An alias does not prove account access. |
| `check` | Probes the selected CLI without a work request. |
| `spawn` | Starts one worker with an explicit target, model, effort, mode, authorized prompt and unique ID. |
| `status` | Returns the current state or waits up to 25 seconds for a receipt. |
| `stop` | Requests local termination. Check status again. Remote computation may already have happened. |

Choose **engineering** for a structured result, evidence and remaining work. Choose **creative** for free text that retains the supplied spacing and line breaks on input. Models can still change the output. A returned answer is a candidate for review.

## Try the CLI without sending a prompt

The CLI uses Node built-ins. From the checkout, copy `config/routing.example.json` to `config/routing.json` if you skipped plugin preparation. This example simulates routing without calling a provider. Replace both model and effort with values supported by your account for a real job.

```sh
echo '{"task_id":"review-001","intent":"code_review","allowed_paths":[],"require_write":false,"context_payload":"Check whether 8 // 3 equals 2 in Python."}' | node src/summon.cjs agy --model gemini-4-carbon-medium --effort medium --dry-run
```

Use `--check` for preflight, `--creative` for prose and `--help` for usage. Run `npm link` only if you want global commands and have checked for existing links. The lower-level `sigbox` command retains the original routing, [relay](PROTOCOL.md), [custom nodes](docs/CUSTOM-NODES.md) and patch workflows. Existing `SIGNALBOX_*` settings and `~/.signalbox` state remain compatible.

## Operating limits

- The plugin supports explicit single workers only. It does not silently switch providers. The example configuration allows one Claude and one AGY worker at a time. Each slot is shared across processes using the same state directory.
- Use the exact AGY model ID and matching effort suffix. The driver disables Google credit fallback. For Claude, verify that extra usage and auto-reload are off before confirming `credits_off_confirmed` or passing `--credits-off-confirmed`. The flag records your assertion. The CLI cannot check both switches. The optional PTY helper reads the Claude Pro usage panel. Unknown quota blocks explicit Summon inference.
- Use `config/local.example.json` as a template for executable paths and other overrides. CLI versions, account tiers and terminal formats can change. The subscription checks cannot guarantee a particular bill.
- Results live in the MCP process. Retrieve them before disconnecting. The plugin keeps hashed job IDs under `~/.summon/submitted` to guard against resubmission. If an outcome is uncertain, inspect the original trace before proceeding. The standalone CLI does not share the plugin's ID ledger.
- Treat replies as untrusted text. Review any suggested changes before applying them. Local process isolation is not an OS sandbox.

## Development

```sh
npm test
npm test --prefix server
```

The tests use mock workers and temporary directories. No provider account is needed. The design is described in the [collaboration guide](docs/COLLABORATION-GUIDE.example.md).

Summon was previously called SignalBox. Git history and the legacy command are preserved.
