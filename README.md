# Summon

[简体中文](README.zh-CN.md) · [Lead instructions](plugins/summon/skills/delegate/SKILL.md) · [Summon Cross-Model Communication Protocol](PROTOCOL.md) · [Delegation, handoff and protocol experiments](experiments/relay-studies/)

Summon lets a Codex agent delegate a text task to **Claude Code** or **Antigravity CLI (AGY)** and continue the same conversation for revisions. Each turn starts one local CLI process. The lead chooses the provider, model and reasoning effort for each call.

> **Upgrading from 0.2?** Relay removes the legacy sigbox command, scheduler, quota checks and model discovery. The [previous implementation](https://github.com/chthollynotaserious-afk/summon/tree/1018c2a6889cd0b8f51130255d9aa30de623439a) remains available. Finish old jobs there. Old task IDs and session handles do not migrate.

## Install the Codex plugin

Use Node.js 20.11+ and a signed-in provider CLI. Check the account's billing settings before delegating. Summon does not query quotas, validate model availability, retry or switch providers.

~~~sh
git clone https://github.com/chthollynotaserious-afk/summon.git
cd summon
npm ci --prefix server --ignore-scripts
npm run plugin:prepare
codex plugin marketplace add ./.summon-market
codex plugin add summon@summon-cli
~~~

Start a new Codex session. Keep the checkout in place because the generated plugin uses absolute paths. Windows defaults to executables under `~/.local/bin`. Other platforms use PATH. To customize paths, copy [the example](config/local.example.json) to `config/local.json` and edit it. Never put credentials there.

## Try a revision

Choose an available model and effort. Send only material you have permission to disclose. For example, ask Codex to use your chosen worker for this task.

> Use Summon in engineering mode. Retain this test conversation. The list is A, B, C. B is pending approval and C is read-only. List the writable items. Then tell the same worker that B was approved. Check both replies.

The expected answers are A, then A and B. The second turn needs only the change.

| Tool | Behavior |
| --- | --- |
| `spawn` | Supply a fresh id, target, model, effort, mode, prompt and authorization. Set retain to true for continuation. |
| `followup` | Use the returned checkpoint, a fresh id, explicit selections and the delta. Continue serially. |
| `status` | Read a running job by id in the same server process. |
| `stop` | Terminate the local process. Remote work may already have happened. |

Both dispatch tools wait up to 45 seconds for a direct reply. Set `wait_seconds=0` to return immediately. If the result is unknown, check the original job before sending anything again.

## Messages and billing

- `engineering` uses the short review instructions from the Summon Cross-Model Communication Protocol. `creative` and `raw` allow free-form text. All modes ask the worker to report its identity.
- The receipt separates `requested`, `reported` and `provider`. Missing metadata stays unknown. A returned message still needs review.
- Set `authorized=true` only for approved material. Claude also requires `credits_off_confirmed=true` after checking that Usage credits and auto-reload are off. AGY is launched with Google AI credits disabled. Account settings and billing remain the user's responsibility.
- Summon does not provide an OS sandbox. Retained session references live under `~/.summon/relay`. Providers may keep their own history.

## Terminal and tests

Pipe one UTF-8 JSON object into `node src/summon.cjs`. Use the same fields as spawn, omitting id and wait_seconds. Add checkpoint for a follow-up. This example is deliberately unauthorized and makes no model call.

~~~json
{"target":"agy","model":"MODEL_ID","effort":"EFFORT","mode":"engineering","prompt":"Review the list.","authorized":false}
~~~

Run `npm test` and `npm test --prefix server` for offline tests with simulated provider CLIs.
