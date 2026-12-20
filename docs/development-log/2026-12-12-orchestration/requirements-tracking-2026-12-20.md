# Requirements Tracking — 2026-12-20

All requirements from the current conversation, with their status.

| # | Requirement | Status |
|---|-------------|--------|
| 1 | agent-commander issue 97 created so start-agent exposes tool calls and tool output instead of only final text | DONE |
| 2 | dss issue 99 created so disk-space-saviour supports all connected SSD drives instead of only the given path | DONE |
| 3 | Commit and push all uncommitted changes in the three pull requests: start 291, formal-ai 1710, dss 95 | DONE |
| 4 | Split five oversized dataset logs over 100MB into 15 parts under 100MB, verified lossless, pushed | DONE |
| 5 | Collect all requirements via s and start commands and keep track of them | IN PROGRESS |
| 6 | Upload this requirements summary to the Formal AI repository | IN PROGRESS |
| 7 | Fix all errors, warnings, false positives and false negatives seen in start-command | PENDING |
| 8 | Call both Formal AI and Qwen and record their responses and action traces in the formal-ai pull request | IN PROGRESS |
| 9 | Double check recording works as expected: all tools executed, all commands executed, all messages recorded correctly, summary done per global configuration | PENDING |
| 10 | Upload the start-command configuration file and the AGENTS.md example to the formal-ai pull request | PENDING |
| 11 | Record the development principles fully | PENDING |
| 12 | Update agent-commander and every other dependency to the latest version | PENDING |
| 13 | PRIORITY FIX — s run hangs with no output: synchronous agent dispatch blocks the event loop, output is buffered, and the task folder is only created after the agent call, so a slow/large task looks stuck; 24h timeout gives no early signal | IN PROGRESS |
| 14 | PRIORITY FIX — dataset recording gap: accumulateTaskFolder runs before runSummarizationChain, so the summary artifacts (run-record.txt, summary-convergence.json, formal-ai/qwen summary logs) never reach the dataset folder; the PR holds an incomplete copy of every run | DONE |

## Priority Fixes (infrastructure)

These two bugs block reliable use of the s/$/start pipeline and affect every run.

### 13. s run hangs with no progress feedback

Observed 2026-12-20: an s run produced zero output and was interrupted after ~3 minutes; no task folder was created and no orphaned process survived. Both servers were healthy and fast (formal-ai :8080 and qwen :9932 returned HTTP 200 in milliseconds). Corrected root cause (from the strata runtime log, not a guess): the qwen engine logged `reading the prompt: 6,665 tokens` at 10/20/30 s, then `done: 0 tokens in 44 s (cancel, cancel=True)` — the GPU was idle, not generating. This is a transient engine stall (a request stuck in the prompt-reading phase, producing 0 tokens, then cancelled and recovered), not "slow-but-working at 110% CPU" and not a start-command/agent-commander code defect. opencode runs fine in isolation (6/6 runs, 1–2 s).

Root cause, in the natural-language-mode flow:

1. Synchronous dispatch blocks the event loop. `dispatchViaAgentCommander` (js/src/lib/natural-language-agent-commander.js:304) calls `spawnSync(commander.bin, ...)` with `timeout: timeoutMs` (86400000 = 24h). The whole Node process freezes until start-agent → opencode → the model returns.
2. Output is buffered in memory. The cli-output lines accumulate in `cliOutputLines` and are only written after `claimTaskDir` (js/src/lib/natural-language-mode.js:819), which runs after `await waitForCommand` (line 811) — i.e. after every agent round completes. No log file exists mid-run.
3. The task folder is created only after the agent call, so there is nothing on disk to inspect while a run is in progress.
4. The 24h timeout gives no early signal. A slow or genuinely stuck agent dispatch blocks for up to 24 hours before erroring; there is no heartbeat, progress indicator, or per-round ceiling.
5. The task routes through agent-commander → opencode → qwen (strata engine, `--parallel 1`, max-context 196608). The observed stall was a transient engine state (a request stuck reading the prompt, 0 tokens, then cancelled), not sustained generation on a loaded GPU; with no streaming feedback a stall is indistinguishable from being stuck. Verbose dispatch tracing (`START_NL_VERBOSE`, commit 3be1599) now logs `dispatch:start`/`dispatch:end` and captures child stderr, so any future stall is observable.

Fix direction (trace the cause before changing any timeout, per the repository rules):

- Create the task folder and open the cli-output log BEFORE the agent call so a live artifact exists to inspect.
- Emit a progress/heartbeat indicator (elapsed time, "still running") during the synchronous dispatch so the user can see it is working.
- Consider async dispatch (spawn instead of spawnSync) so output can stream and the run can be monitored and interrupted cleanly.
- Add a liveness check or configurable per-round ceiling so a truly stuck agent is detected early, without masking the underlying cause.

### 14. Dataset recording gap (summary artifacts never accumulate)

`accumulateTaskFolder` is called at js/src/lib/natural-language-mode.js:905, BEFORE `runSummarizationChain` (line 913). The summarization chain writes the summary logs, the run record file, and the summary convergence marker into the local task folder only after that accumulation step, so those artifacts never reach the formal-ai pull request dataset folder. The dataset therefore holds an incomplete copy of every run. The `accumulateTaskFolder` docstring states the dataset should hold a complete copy of the run, so this is a genuine bug. Run #1 confirmed: the local task folder has the full artifact set (run-record.txt, summary-convergence.json, formal-ai-summary.log, qwen-summary.log) while the dataset folder only received the artifacts that existed before summarization.

Fix direction: accumulate the task folder into the dataset again after the summarization block finishes, reusing the same dataset task folder so no suffixed duplicate is created.

Fixed (commit 687e57d): `accumulateTaskFolder` now runs again after `runSummarizationChain`, reusing the same dataset task folder via `resolveTaskDir` so no suffixed duplicate is created. Verified: the same prompt resolves to `reused: true`, and the dataset folder now receives the full post-summarization artifact set.

## Summary

- DONE: 5 (requirements 1–4, 14)
- IN PROGRESS: 4 (requirements 5, 6, 8, 13)
- PENDING: 5 (requirements 7, 9, 10, 11, 12)
