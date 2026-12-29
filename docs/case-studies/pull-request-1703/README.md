# Pull request #1703 CI verification

[Pull request #1703](https://github.com/link-assistant/formal-ai/pull/1703) ·
[Issue audit and reproductions](../issue-1702/README.md)

The draft began at `e5b0da488`. The branch addresses the seven reported
workflow failures, incorporates relevant changes already on main, and adds
focused replays for production-only regressions. Hosted checks exposed
further gaps in the staged release inventory, artifact transport and
fixture freshness.

| Hosted evidence | Decision |
| --- | --- |
| [Native pipeline](https://github.com/link-assistant/formal-ai/actions/runs/47784135072) | Exercise the offline adoption ledger and both npm lifecycle review files in the native PR lane. |
| [Work-item preflight](https://github.com/link-assistant/formal-ai/actions/runs/47792650315/job/146538481102) and [artifact contract](https://github.com/link-assistant/formal-ai/actions/runs/47792650368/job/146544092284) | Retain the successful network-disabled replay for all three clients. Update the artifact inventory to account for the one admission bundle and the remaining verified transfers. |
| [Security failure](https://github.com/link-assistant/formal-ai/actions/runs/47792650407) and [passing audit](https://github.com/link-assistant/formal-ai/actions/runs/47803918066/job/146576772675) | Preserve confirmed audit failures and apply the patched dependency floor. Keep the equivalent lockfile changes from the merged PR #1704. |
| [Layered fixture failure](https://github.com/link-assistant/formal-ai/actions/runs/47803918676/job/146587391365) and [later passing run](https://github.com/link-assistant/formal-ai/actions/runs/47821407162) | Bind the complete specification inventory to the actual engine and lockfile. Compare decoded witnesses before keeping main's independent refresh. |
| [Release credential report](https://github.com/link-assistant/formal-ai/actions/runs/47821407839/job/146636586664) and [main release failure](https://github.com/link-assistant/formal-ai/actions/runs/47819096492/job/146628688662) | Keep the registry probe visible in report mode. Require working credentials in release mode before running expensive builds. |
| [Layered JavaScript replay](https://github.com/link-assistant/formal-ai/actions/runs/47821407162) | Git reported a pathspec error during the untracked-source negative control. An empty index lookup now raises the source owner's explicit refusal. The regression verifies that the file remains untouched. [Git index lookup](https://git-scm.com/docs/git-ls-files) |
| [Fast source checks](https://github.com/link-assistant/formal-ai/actions/runs/47821407839/job/146636585991) | Move pipeline status tests beside the published-source tests and work-item read summaries beside the receipt parser. Both previously warned files now fit their existing preferred limits. |
| [Native checkout](https://github.com/link-assistant/formal-ai/actions/runs/47821407839/job/146642736516) | The first attempt reported a low-speed promisor transfer error. The second exact-source checkout recovered, and the lint and behavior job passed. The annotations retain evidence of the failed transfer. |
| [Scheduled MBPP miss](https://github.com/link-assistant/formal-ai/actions/runs/47855504865/job/146755247762) | Retain the 20-case floor. A bounded replay with the main executable passes with live sources or an exact warmed cache and fails with an empty offline cache. Existing opt-in traces now distinguish source retrieval, cache replay and parse results. |
| [Cancelled OpenCode leg](https://github.com/link-assistant/formal-ai/actions/runs/47712680811/job/146289569662) | A shell reproduction showed a nested client can survive the leg deadline. Forward cancellation to the nested supervisor and leave time for transcript upload with a runner step deadline. The original stall remains unconfirmed because the job log and artifact are unavailable. |
| [JavaScript shard 6 checkout](https://github.com/link-assistant/formal-ai/actions/runs/47862586144/job/146791386112) | Ref fetch succeeded, then sparse materialization lost a promised blob. Retry the same sparse checkout once inside the original five-minute allowance and require success before tests. |
| [JavaScript shard 11 release assertion](https://github.com/link-assistant/formal-ai/actions/runs/47862586144/job/146791385959) | Replace textual permission and guard matching with the shared dispatch policy. Cover report-mode preflight, publication admission, post-publication job permissions and publisher failure. |
| [Native checkout credential assertion](https://github.com/link-assistant/formal-ai/actions/runs/47881951649/job/146856775526) | The Rust policy scans each checkout step for an explicit credential setting. Make both JavaScript attempts declare their inputs directly. The existing parity test checks every input and verifies that both attempts discard credentials. |
| [JavaScript shard 10 annotations](https://github.com/link-assistant/formal-ai/actions/runs/47881951434/job/146855404821) | Two expected checkout failures in the test forwarded their error commands to the hosted runner. Capture the child process's status and stderr in the test. The workflow still emits its error when both attempts fail. |
| [Native benchmark report contract](https://github.com/link-assistant/formal-ai/actions/runs/47881951649/job/146863589186) | Exercise the optional failed-answer trace and verify that the report preserves the rejected score without publishing it. |

Main advanced to `19070a9a0` during the review. The branch incorporated that
merge and collected its new failures before the next push. The latest
development batch includes the planner route budget, Agent session
correlation, Bun installation recovery and exact published-source checks.

The local archive at `dev/log/issues/1702/pulls/1703` retains the raw GitHub
payloads, run manifests with exact head SHAs, diagnostic indices, archived
logs, review snapshots and local replay evidence. GitHub lists the current
checks by name. Production-only observations and their prerequisites are
tracked in the issue audit and the PR description.
[Current checks](https://github.com/link-assistant/formal-ai/pull/1703/checks)
