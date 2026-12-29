# Bounded candidate review study

[中文说明](README.zh-CN.md) · [Protocol](FREEZE.md) · [Evidence](EVIDENCE.md) · [Mechanism map](MECHANISMS.md)

**Keep the existing product workflow.** On 14 held-out task families, a single explicitly authorized attempt finished correct on 4. Fixed-order retries and the preselected combination each finished correct on 7. Revisiting a rejected proposal once helped two families. Early stopping lost two others. Every policy accepted the same two faulty proposals. A verified test run can still miss a boundary case.

This opt-in study changes no runtime defaults. Seven families submit JSON tool assignments to the real offline Summon router and Pi product verification path using synthetic receipts. Seven use an independent shipping tariff. A separate observer rechecks selected values against hidden cases. The proposals are scripted. These results measure selection and stopping on those proposals. They give no estimate of live model quality, autonomous goal generation or long-running reliability.

## Reproduce

From this directory on Linux with Node 24 and Python 3.12, use unused output filenames. No API, client credentials, npm install, GPU or training is needed.

```sh
sha256sum -c INPUTS.sha256
sha256sum -c ENGINE.sha256
node --test lifecycle.test.cjs pi-lifecycle.test.cjs
out=$(mktemp -d)
for split in dev holdout; do
  node run.cjs "$split" "$out/$split.json"
  node audit.cjs "$split.json" "$out/$split.json"
  python3 summary.py "$out/$split.json" > "$out/$split.md"
done
cat "$out/holdout.md"
```

Each trial receives a private temporary home. Only the reviewed harness runs code. Proposals are data. The runner refuses to overwrite a result. Check behavior, trace, stop reason and cost units across replays. Wall time and SQLite sizes are measurements and may vary. An incomplete run must be investigated. Use a new output filename for a fresh run.

No scheduler, production ledger or client is modified. To withdraw the study, leave the branch or revert only this experiment directory on a separate branch. Keep any reports you need outside the checkout.
