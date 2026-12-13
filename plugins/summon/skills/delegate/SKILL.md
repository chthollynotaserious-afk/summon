---
name: delegate
description: Send an authorized text task to a local Claude or AGY CLI and collect or continue the reply.
---

Lead decides. Work locally for short or tightly coupled tasks. Delegate a separable part when parallel work saves time, another model adds a specific skill, or an independent check is worth the handoff. Choose provider, model and effort per turn using the task, user constraints and observed performance. There is no default or catalog query.

Use spawn with a fresh id, target (claude or agy), model, effort, mode, prompt and authorized=true. Only send authorized material. Use subscription accounts only. For Claude confirm Usage credits and auto-reload are off before setting credits_off_confirmed=true. Set retain=true only when continuity is wanted and permitted.

Engineering uses mode engineering with goal, scope, essential originals, exceptions and acceptance criteria. Review the returned evidence against the actual artifact. For creative work use creative and keep the original wording, tone and pauses. raw requests identity only. All three ask Work for its model and effort.

Read the direct result first. Only if running, use status(id, wait_seconds). Both spawn and followup wait 45 seconds by default. Set wait_seconds=0 to work in parallel. To revise, use followup with a fresh id, checkpoint, explicit selection and only the delta. stop terminates the local CLI. If interrupted, inspect the original job before considering another call. Never infer success from delivery. Separate requested, reported and provider metadata. Unknown stays unknown.
