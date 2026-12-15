# Summon 0.9.0-rc.1

Feature freeze began on 2026-12-15. Keep the RC designation while gathering evidence from ordinary use. Fix observed defects with focused regression tests. No scheduled calls or telemetry are required.

## Local acceptance with synthetic inputs

| Scenario | Observed result | Limit |
| --- | --- | --- |
| Isolated change | Claude Opus returned an edit. The lead staged it in a detached Git worktree, checked syntax and independently verified totals of 7 and 5. The source checkout stayed clean. | No merge. |
| Cross-model reuse | AGY Neon received the selected Opus result and returned the matching handoff code, batch, two groups and total of 12. | A lead explicitly chose the reference. |
| Scoped dispatch | Two clients submitted the same child step. One queued and one returned duplicate. One child allowance was consumed. Scope and budget checks rejected ineligible requests. | Lead-issued child step. Native provider subagents are outside the ledger. |
| Recovery and takeover | A new process recovered a committed handoff after abnormal exit. A takeover closed the running local child CLI. After handback all three results stayed stale and none was adopted. | Remote cancellation and power loss were unverified. |

Both providers were requested at medium effort. Provider metadata was incomplete. Two replies completed and one local call was interrupted. Cost is unknown. No live paid generation was attempted.

## Reporting an issue

Share the version, OS, Node version, a minimal synthetic reproduction, expected result and observed state. Omit credentials, private files, raw transcripts and local databases. If a request is unresolved, check the original task before sending it again.

[English](../README.md) · [简体中文](../README.zh-CN.md)

## Windows paths

Staging requires canonical directories. If Windows supplies an 8.3 short name in TEMP or TMP, the directory check can reject it with `linked directory`. Use the full path to a trusted temporary directory for the current process. On Windows, Git drafts also require an existing `worktrees` directory under `CODEX_HOME`. Keep the directory checks enabled.
