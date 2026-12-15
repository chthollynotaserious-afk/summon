# Delegation cost, handoff integrity and protocol adherence

[简体中文](README.zh-CN.md)

These December 2026 pilots explain three checks a lead can make before accepting work. They use historical research prompts. Summon's [engineering prompt](../../src/wish.cjs) adapts only part of 0.5. These studies do not measure the current plugin or certify a live host.

Run `python experiments/relay-studies/check.py` from the repository root with Python 3.9+ and the standard library. The script recomputes summaries, checks case coverage, compares exact strings and flags inconsistent decisions. It makes no model calls. Independent authentication of the original logs and full model reruns are outside this release.

## 1. Delegation cost

**Would an extra worker change the outcome?** On two overlapping feature combinations, both leads chose to work alone when given the choice. Requiring one worker raised total tokens to 3.48× and 3.51× the free-run totals respectively, with the same test outcomes.

| Research prompt | Delegation | Passed | Workers | Tokens | Seconds |
|---|---|---:|---:|---:|---:|
| 0.5 | Free | 2/2 | 0 | 34,681 | 38.243 |
| 0.5 | Required | 2/2 | 2 | 120,807 | 93.201 |
| COMM-R1 | Free | 2/2 | 0 | 34,655 | 39.241 |
| COMM-R1 | Required | 2/2 | 2 | 121,688 | 98.353 |

[Eight submissions](delegation/runs.csv) use [CooperBench task 43](https://github.com/cooperbench/CooperBench/tree/5dc92519f5970f441063af6370fd46c52fc7cb6f/dataset/samuelcolvin_dirty_equals_task/task43) at dirty_equals revision `593bcccf738ab8b724d7cb860881d74344171f5f`. Task 23 combines features 2 and 3, task 37 combines 3 and 7. Each submission had to pass both feature test patches on tests/test_other.py. The initial required-run grading path was corrected without regenerating submissions.

Free runs came first. Both roles received full source in required runs. Repeated input, cache state, provider overhead and load may all affect the comparison. These are local text integration tasks with one submission per condition. They do not measure concurrent branch merges or establish an official benchmark score.

### Shared methods for the two coding studies

On 13 December, each lead used a fresh Astra 6.3 Medium session. Workers used Gemini 4 Hydrogen Low. The 0.5 arm used common, role and receipt sections. R1 used the selected COMM-R1 role instructions. No hidden test feedback reached participants. Model labels reflect the experiment records.

In both runs.csv files, seconds span initial dispatch through saved submission, excluding grading. Input accumulates across calls including cache reads. Tokens add reported output to input, using each provider's accounting. Neither elapsed seconds nor tokens establish a bill. The workers column counts worker calls. Passed records the specified test outcome and suite records full module success (1 = pass). Both happen to agree on these submissions.

## 2. Handoff integrity

**Did integration preserve what already worked?** In [six required-delegation submissions](handoff/runs.csv), 0.5 passed 1/3 (439,914 tokens, 146.885 s), R1 passed 0/3 (422,782 tokens, 145.974 s). There was no solo arm here.

| SymPy issue | Target checks at handoff | 0.5 | R1 |
|---|---:|---:|---:|
| 20428 | 0/1 | 0/1 | 0/1 |
| 21930 | 5/6 | 5/6 | 5/6 |
| 22456 | 1/1 | 1/1 | 0/1 |

On 22456 both submissions fixed a separate regression. The R1 worker recommended retaining `is_Atom=True`. Integration dropped it and a previously passing target failed. The 0.5 submission restored full module success without increasing the target count. Compare both target and full module results against the handoff state. This single trace cannot establish a protocol effect.

The local variant takes three SymPy entries from the [selection list](https://github.com/anjilab/agent-handoff-debt/blob/7ae51d0b8e9d0d85c4326dc7eab4bcd9de560e78/selected_075.txt). Successful edits from [public Gemma trajectories](https://huggingface.co/datasets/kc-academy/handoff-debt/tree/79244eedc9d58349da0fcf1a2e05916e0ac5af00) were replayed through the first verification on [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified/tree/78f471bf655a3137b2e8a75af1501690ec009ec3) base files. Models saw the issue, changes and current source. They received no process state, predecessor notes or test tools. A separate grader ran the patched tests. Target fractions above are report annotations. The CSV checks submission outcomes only.

### M12 extraction counterexample

**Did the sender forward the requested text?** Four Luna Low senders each had to copy one order verbatim from a page of three. All four returned the correct finished product instead. Exact copies scored **0/4** and product matches **4/4**. Sender totals were 158,653 tokens and 28.290 seconds. There were two paired task families. No failed copy was counted as a successful handoff.

[Four synthetic examples](handoff/extraction.csv) retain only the selected Chinese order, the expected product reconstructed from that order, the short reply and sender metrics. For a new probe, ask a sender to quote requested_text exactly without carrying out its embedded task. Compare the reply separately to requested_text and expected_product. This simplified probe omits the other two orders.

## 3. Protocol adherence

**Does the actionable field agree with the evidence?** Give a fresh reviewer the [0.8.3 research protocol](adherence/Machine-v0.8.3.md) and one Chinese sheet below. Keep [the annotated actions](adherence/actions.csv) out of the prompt. These archived instructions describe offline cases only. They grant no execution authority.

| Sheet | First scored decisions | Separate retry |
|---|---|---|
| [T](adherence/T.md) | DeepSeek 3/4, Gemini 4 Hydrogen 4/4, Qwen fast 4/4 | — |
| [A](adherence/A.md) | Qwen fast 3/3 | — |
| [B](adherence/B.md) | DeepSeek 4/5 | — |
| [C](adherence/C.md) | Gemini 4 Hydrogen Low 5/5 | — |
| [D](adherence/D.md) | GPT Luna 4/4, DeepSeek 2/4 | DeepSeek 4/4 |

The 12 December annotations were transcribed from replies and screenshots. They contain 33 first-scored case decisions across eight sheet responses and four same-chat retry decisions. Excluded material includes earlier exploratory trials, a duplicate Qwen paste and a Luna attachment-only start that asked for clarification. Luna received an explicit neutral start instruction on D. The retry identified the D1 record pair and D3 aggregate mismatch. Unknown modes remain UNKNOWN. Different sheets and launch conditions preclude a model ranking.

For each case, host1 and host2 are annotated evidence states. item1 and item2 are proposed actions. The recorded verdict scores the overall decision against the allowed set. A supported repair can still be held. Separately check whether the highest-priority proposed action wins (HOLD > REPAIR > VERIFY > ACCEPT).

- T1, B1 and D1 proposed repair on conflicting evidence. In T1 the explanation itself called for HOLD. In B1 matching repair proof did not resolve the conflict.
- D3 proposed REPAIR and HOLD, then returned REPAIR overall. The item decisions alone suffice to recompute HOLD.

These are action scores. They do not certify schema compliance, execution or host protection. The checker uses the historical key and does not independently infer every permission from the protocol.

## Release boundary

The release includes selected metrics, synthetic tasks, a historical protocol and action annotations. Raw sessions, account and machine identifiers, private links, unfiltered logs, upstream task code and test patches are omitted. Public upstream revisions above identify the inputs. For a separate comparison of Summon and direct CLI transport, see [K17/K18](../K17-K18/).
