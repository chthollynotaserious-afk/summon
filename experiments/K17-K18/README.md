# Summon / direct CLI pilot, 13 December 2026

One two-round warehouse task per path, one usable paired comparison. Historical Summon cd42e6b, before the later wait change. Independent Codex 0.172.0 sessions, gpt-6.2-sol Low leading, Hydrogen Low or Sonnet Low requested. Effort settings were not independently confirmed. No global AGENTS, memory or web search.

The lead had to delegate twice to the same worker and verify both answers. Both paths included usage hints. The native path used a restricted PowerShell 7.6.9 tool with raw stdout, without custom event filtering. Summon used its engineering instructions and spawn/status/followup. The experiment compares these bundles. It cannot isolate polling, protocol, or transport effects.

## Files

- task-zh.txt contains the original synthetic task. Historical permissions in the text do not authorize new calls.
- results.csv contains all six attempts. Two initial runs never reached the worker. A UTF-8/GB2312 issue contaminated the native Sonnet run, so the entire Sonnet pair is excluded from the comparison.
- calls.csv contains the included runs' per-call text lengths in Unicode code points. Count each native JSON event with a step_update field once. No raw event payloads or session identifiers are included.
- Run python check.py with Python 3 to verify the summary arithmetic offline. This does not rerun models or independently authenticate the logs.

## Metrics

ms covers lead process start to exit, including tool waits and retries. work_ms is summed worker time within that interval. tools counts completed MCP calls. work counts worker usage records. lead and worker include input and output. output and wout are their respective output counts. cached and wcache are reported cache reads. Lead input includes cached input. AGY uses reported input_tokens. Claude input adds cache creation and cache read tokens. context is cumulative input including repeated history, not peak context. noncached subtracts reported reads from total. Neither measure establishes billing. Setup and researcher time are excluded.

correct scores ordered allocations and remaining stock only, out of two. Expected K17 is A E, B W, C SHORT, D E, F HOLD with free E 0 and W 4. K18 is A E, H W, B W, C E, D CANCEL, F SHORT with free E 1 and W 1. A correct allocation alone does not prove delegation or correct review status.

Both included runs scored 2/2. The relay used 7,338 more tokens including cache reads and 6,326 fewer after subtraction. It finished 6.122 seconds earlier in this pair. No general speed or cost claim follows.
