# CI/CD regression audit for #1702

The audit starts at `5993e37eb4557dde0f515d54ee3070b81f0474be`. The issue listed
40 main runs with 28 successes, seven failures and five skips. It had no linked
sub-issues, blocking issues or comments at collection time. The requested scope
also includes shared defects in ten templates and all 17 applicable Hive Mind
practices. [Issue #1702](https://github.com/link-assistant/formal-ai/issues/1702) ·
[PR #1703](https://github.com/link-assistant/formal-ai/pull/1703)

The local evidence directory is `dev/log/issues/1702/pulls/1703`. Its `github/`
directory contains issue, PR, review and run metadata. `runs/` contains raw
logs, diagnostic indices with line numbers, the original CI/CD Pipeline attempt
ZIP and selected replay artifacts. `templates/` contains pinned full trees,
archives, per-file comparisons, upstream research and reports. `local/`
contains verification logs, and `formal-ai/` contains captured tool attempts.
The checkout excludes raw operational evidence from Git.

## Timeline and requirements

| UTC | Event and requirement | Cause, implementation and verification |
|---|---|---|
| Nov 4, 03:42–03:53 | Work-item qualification failed in its container bootstrap. [Run 41768761745](https://github.com/link-assistant/formal-ai/actions/runs/41768761745) | Lines 617–631 and the attempt's `observations.json` show the initial Docker pull reached its deadline while downloading layers. The prior repair moved acquisition ahead of writes and verified the released binary. The matrix still pulled Hive's full image in each leg. Admission now selects the published slim image and checks the exact Linux amd64 digest, compressed size and executable identity. Successful live qualification requires main and the explicit `real-github-e2e` write grant. [Prior fix](https://github.com/link-assistant/formal-ai/pull/1691) |
| Nov 30, 15:36–16:36 | The external benchmark fell below its MBPP floor. [Run 46452184026](https://github.com/link-assistant/formal-ai/actions/runs/46452184026) | Lines 3087–3090 show a model task with no executable Python and 19/20. Main now isolates suite caches and retains default-off MBPP evidence. The earlier fix recovered 20/20 using the affected executable. The Dec 7 schedule reproduced the miss after the cache change. [Prior fix and replay](https://github.com/link-assistant/formal-ai/pull/1691) |
| Nov 30, 16:09–16:15 | The headroom audit rejected missing required statuses. [Run 46458657095](https://github.com/link-assistant/formal-ai/actions/runs/46458657095) | Lines 941–949 identify the missing JavaScript stage, Rust stage and `Pipeline Status`. The active main ruleset protects deletion and non-fast-forward pushes. A repository administrator must install the status contexts. The existing main audit prints the exact command, and its JavaScript fixture covers that failure before merge. [Main ruleset](https://github.com/link-assistant/formal-ai/rules/21300712) |
| Dec 6, 12:15–14:40 | A native ladder leaf exhausted its deadline. [Run 47648179790](https://github.com/link-assistant/formal-ai/actions/runs/47648179790) | The retained verifier artifact shows the edit, `cargo check` and test build succeeded. It stops at the first adoption case. The captured prompts called the live-enabled solver and could attempt search each time. The ledger now routes those prompts through the production solver in offline mode. The JavaScript twin verifies both replay paths, and the focused Rust contracts exercise the original ledger-byte and route-count assertions. Main already shares the routing pass within the harness and keeps phase timing when `FORMAL_AI_CI_VERBOSE=true`. End-to-end scheduled ladder timing remains open. [Phase capture change](https://github.com/link-assistant/formal-ai/commit/16efc4d93) |
| Dec 7, 02:29–02:48 | Aider failed before the client ran. [Run 47735922385](https://github.com/link-assistant/formal-ai/actions/runs/47735922385) | Lines 445–451 show pipx reusing a runner-wide directory that the job could not write. The installer uses the pinned Aider package with job-owned pipx home, shared libraries and executables. The JavaScript replay supplies an existing pipx executable and a denied global directory. An independent pipx 1.8.0 probe reproduced the failure and passed with isolated storage. |
| Dec 7, 02:29–04:33 | Two CI assertions rejected valid VS Code dependency changes. [Run 47735922491](https://github.com/link-assistant/formal-ai/actions/runs/47735922491) | Lines 3908–3909 and 8085–8086 show stale `keytar` and VSCE diagnostic expectations after the dependency removed both. The assertions now check committed lifecycle reviews against both active locks and retain the current packaging diagnostics. The JavaScript twin checks the same locks and requires the reviewed native SQLite dependency. [Dependency change](https://github.com/link-assistant/formal-ai/commit/575f2f076) |
| Dec 7, 04:33–05:08 | Three independent Desktop producer failures prevented package delivery. [Run 47750109783](https://github.com/link-assistant/formal-ai/actions/runs/47750109783) | The component analysis below records each failure, the selected repair, and its checks. |
| Dec 7, 06:26–06:28 | Issue #1702 captured the run list and PR #1703 was opened. | The baseline investigation, replay inventory and scope start at that snapshot. The audit uses the current default branch and reviews the PR's actual diff and exact-head checks. |
| Dec 7, 07:06–07:10 | The first PR run failed two JavaScript shards. [Run 47768312575](https://github.com/link-assistant/formal-ai/actions/runs/47768312575) | Group 10 lines 2531–2537 show that the retained-job digest still described the old Desktop source steps. The reviewed digest now includes the authorized history export, and the VS Code test asserts the two added installer settings. Group 5 lines 2142–2151 show a Node 24.22.3 module-loader error in the shared repository Q&A setup. The suite now imports its modules statically and still boots the host before exercising them. The old setup passed three local runs with the same Node release and the cause of the one-off Node error remains unconfirmed. |
| Dec 7, 07:34–07:58 | The second PR round passed every workflow and emitted one file-size warning. [Run 47772919950](https://github.com/link-assistant/formal-ai/actions/runs/47772919950) | Lines 563–564 record that the adoption assertion raised the default-branch policy suite from 1,400 to 1,411 lines. Moving it to the ladder test-projection suite restores the original file length. The relocated test checks that the same four source-owned cases are projected into both native targets. |
| Dec 7, 08:45 | The release follow-up exposed a false positive in the native install audit. | The audit inferred Windows ARM source capture from any invocation of `bash`. The attested VS Code install uses Bash with a relative project path in its verified checkout. The audit now identifies the captured Windows installer by its script path, preserves the prefetch binding check, and runs both install audits in the existing hosted PR workflow target. |
| Dec 7, 09:00 | The full local gate caught one source-qualified specification case missing after the native capture edit. | The generated model identity binding covers the exact engine source. Moving the offline replay and its capture call into the adoption ledger preserves the engine bytes and restores the baseline of 224 carried cases and 223 passing in the worker. |
| Dec 7, 16:13–16:36 | The scheduled MBPP benchmark missed case 5, and the headroom audit identified a cancelled OpenCode leg. | The follow-up below documents the exact job evidence, bounded replays and diagnostics for the next run. [Benchmark job](https://github.com/link-assistant/formal-ai/actions/runs/47855504865/job/146755247762) · [Headroom audit](https://github.com/link-assistant/formal-ai/actions/runs/47863967118) |
| Dec 7, 16:52–16:56 | Two PR JavaScript shards failed at different phases. | Shard 6 fetched the merge ref and then timed out acquiring a promised blob. Shard 11 ran 1,060 tests and failed the release dispatch assertion. The fixes and their local replays are below. [Layered CI run](https://github.com/link-assistant/formal-ai/actions/runs/47862586144) |

### Work-item runtime acquisition

The historical attempt's command captures identify a Docker pull running to
its deadline. Hive 2.39.11 had 67 Linux amd64 layers totaling 8,141,529,173
compressed bytes. The newer Hive 2.51.1 manifest describes 82 layers totaling
9,608,575,363 compressed bytes. The released Formal AI 0.359.8
slim image contains the existing Node, Bun and three client toolchains. Its
native manifest describes 21 compressed layers totaling 665,306,466 bytes.
Admission uses the staged release receipt and verifies the registry's exact
manifest bytes, including a 2 GiB ceiling for the selected platform.

Each runner verifies the pinned Hive checkout, image digest, executable
checksum and version, and client startup before any fixture write. The
container loads that Hive checkout with networking disabled and retains the
existing non-root user, capability restrictions and controlled mounts. The
read-only pull request preflight exercises the same acquisition path with a
historical release and exact Hive commit. That combination exposed a second
startup failure. Hive bootstrapped its dependency loader from a CDN after
networking was disabled. Qualification now installs the loader and its pinned
packages from a frozen lock before starting the container. The actual solver
loads the packages from a read-only mount and reaches URL validation offline.
A local replay verified all three client versions, the published executable
hash and this full startup path. The independent grader and original live
matrix still establish work-item correctness.
The Hive report includes the registry-only size reproduction and a suggestion
for an upstream task image. A separate report reproduces the offline startup
failure and proposes a local loader. [Image size](https://github.com/link-assistant/hive-mind/issues/4241) ·
[Offline bootstrap](https://github.com/link-assistant/hive-mind/issues/4242)

### Desktop release

- **Windows native x64 and Arm64.** Lines 3507–3520 and 5880–5893 show
  `unused_mut` promoted to an error. The directory builder only needs mutation
  on Unix to set mode `0700`. The source regression checks both the immutable
  default binding and the Unix specialization. **Windows ARM cache:** line
  17362 shows a save attempt after its producer never ran. The action now
  requires successful prefetch and still preserves work after a later failure.
- **Linux native npm x64 and Arm64.** Lines 10399–10427 and 13946–13974 show
  SQLite missing a prebuilt binary, `node-gyp` reporting HTTP 200 for a header
  download, and the callback failing to complete. Using the matching installed
  Node headers removes that download when compiling on Linux and macOS.
  The shared installer validates version and completeness, respects explicit
  caller targets and keeps Electron ABI handling. Desktop and standalone
  VS Code packaging use the same header selection, including release tags.
  The standalone workflow captures the installer before switching to a tag.
  Its published-tag install keeps the original npm diagnostics and exit code.
  The separate publication job uses the installer from its trusted workflow
  checkout with the attested source lock and the same npm failure contract.
  Four loopback probes with Node 22.23.5 and node-gyp 12.4.0 received HTTP
  200 with empty, invalid or truncated bodies. All returned explicit transfer
  or archive errors. The original missing callback remains unexplained.
  `FORMAL_AI_CI_VERBOSE=true` adds node-gyp phase diagnostics to failed npm
  installs and traces header selection through the shared installer.
  [Header response probes](../../../experiments/issue_1702_node_gyp_response.py)
- **Intel macOS.** Lines 1068–1104 show repeated timeouts looking up the stable
  release after the shared source producer had already authorized it. Desktop,
  bare native, CLI and VS Code consumers now get the producer's authorization
  directly through its job output. They verify the exact tag and default-branch
  ancestry inside the same-run byte-checked history. The real Git fixture
  forces GitHub calls to time out and rejects substituted pins. Pull request
  validation remains read-only. Final publication still reauthenticates live.
- **Downstream evidence.** Missing-artifact diagnostics followed genuine
  producer failures. The final manifest still reports missing targets and
  preserves already completed checksums. The public download verifier skips
  when the Desktop producer fails. Its earlier zero-download false green is
  covered by the existing active-producer verification tests. The three
  scheduled Hive skips and the self-authored PR skip matched their prerequisites.
  [Public download verifier](https://github.com/link-assistant/formal-ai/actions/runs/47754117640)

### Other warning signals

- The two CI/CD Pipeline runs preceding the baseline failure also failed the
  release image's nested Docker check. The inner image pulled successfully,
  then runc rejected the outer cgroup with domain controllers at lines 4,742
  and 4,788 of the captured failed-job logs. The main branch already delegates
  a private cgroup with a 2 GiB limit and uses the existing copy-on-write driver.
  The baseline release-image job subsequently completed all three nested
  runtime checks with status 0. [First failure](https://github.com/link-assistant/formal-ai/actions/runs/47677623342) ·
  [Second failure](https://github.com/link-assistant/formal-ai/actions/runs/47712681103) ·
  [Existing repair](https://github.com/link-assistant/formal-ai/commit/18b92f2206900c7abe5a074a767c3a9bace437a3) ·
  [Hosted recheck](https://github.com/link-assistant/formal-ai/actions/runs/47735922491/job/146379118022) ·
  [Linux cgroup delegation](https://docs.kernel.org/admin-guide/cgroup-v2.html#delegation)
- [Benchmark Corpus Gate](https://github.com/link-assistant/formal-ai/actions/runs/47735922348)
  line 1131 records 62 failed sccache writes out of 63. Write counters cannot
  establish cache misses or distinguish rate limiting from another writer.
  The existing default-off `FORMAL_AI_CI_VERBOSE=true` backend trace captures
  that distinction. A fresh backend trace is still required for this incident.
  The newer corpus build saw zero cache write errors across 71 compilations.
  Main lint lane 4 then recorded one write error across 13 compilations.
  The same job's action notice said “0 errors” because the notice counts
  request errors. Main lint now retains the existing bounded backend trace
  after failed gates when the switch is enabled.
  [Corpus follow-up](https://github.com/link-assistant/formal-ai/actions/runs/47819096114/job/146628680048) ·
  [Lint follow-up](https://github.com/link-assistant/formal-ai/actions/runs/47819096492/job/146638083581) ·
  [Existing sccache-action report #274](https://github.com/Mozilla-Actions/sccache-action/issues/274)
- [Job Headroom](https://github.com/link-assistant/formal-ai/actions/runs/46458657095)
  line 781 points to previously unbalanced full native shards. Main has since
  split the held-out TypeScript case using measured durations. The first main
  pipeline after the split passed both cases on separate shards. The cold shard
  ran for 628 seconds and the reuse shard ran for 739 seconds out of 1,080.
  The longest of all eight shards used 68.4% of its budget, below the 70%
  warning threshold for this sample. The recurring tail still needs more runs.
  [Cold shard](https://github.com/link-assistant/formal-ai/actions/runs/47735922491/job/146363251439) ·
  [Reuse shard](https://github.com/link-assistant/formal-ai/actions/runs/47735922491/job/146363251463)
- Line 815 of the same headroom audit reports
  the real direct-push gap for a generated release commit. GitHub intentionally
  omits new push runs for a repository-token write. After publication succeeds,
  a separate job resolves the version tag against the producer's source SHA
  and dispatches the existing fast and native checks on that immutable source.
  The receiving run checks the tag and commit, and fails if either lane was
  skipped. Publication and the release credential probe are excluded from that
  run. The API fixture verifies dispatch recording and rejection of changed tags.
  A real release must exercise the repository token and both checks. The
  JavaScript template's earlier release incident identified a way to catch
  incomplete metadata before the push. In a real Git fixture, the Formal AI
  guard accepted an unchanged or mismatched Cargo lockfile and an unchanged
  specification witness. The guard now requires the tracked files to change,
  verifies the exact witness projection, and checks that the staged workspace
  package version matches across the manifest and lock. The stale PR notices
  at lines 825–845 are valid age reports. [Prior shard repair](https://github.com/link-assistant/formal-ai/pull/1699) ·
  [Template release incident](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/issues/171) ·
  [GitHub token trigger behavior](https://docs.github.com/en/actions/writing-workflows/choosing-when-workflows-run/triggering-a-workflow) ·
  [Dispatch API](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)
- [External Benchmarks](https://github.com/link-assistant/formal-ai/actions/runs/46452184026)
  lines 7414 and 7416 call perfect 5/5 and 20/20 scores stalled. The run used
  Formal AI 0.358.1. Main now warns only on comparable runs below their slice
  ceiling, separates online and offline series, and excludes invalidated
  scores. The corrected object-counting scorer is also on main.
  [Stagnation fix](https://github.com/link-assistant/formal-ai/commit/dadeb1f53) ·
  [Scorer correction](https://github.com/link-assistant/formal-ai/commit/4192e4552)

### Scheduled benchmark and matrix follow-up

The Dec 7 benchmark retained all ten suite outcomes. In the uploaded log,
MBPP/5 ran from 16:13:36 to 16:13:58 UTC (lines 59–60). The first of 91 source
cache write refusals appeared under MBPP/17 at 16:23:55 (line 84). Cases
17–20 all passed. Lines 182–187 show that case 5 returned no executable
Python and the suite scored 19/20. The configured ratchet correctly rejected
the result. The bounded cache still protects storage, and the source client
returns a successful live capture after a cache capacity refusal.
[Benchmark log and artifact](https://github.com/link-assistant/formal-ai/actions/runs/47855504865/job/146755247762)

The main build at `19070a9a0` passed case 5 with live discovery and with
network access disabled after warming the source cache. The same executable,
seed directory and upstream grader reproduced the failure offline with an
empty cache. The passing trace first found a verified candidate during
sequence discovery, which retrieved OEIS search and public sequence records.
The failed scheduled run retained the grader result without source outcomes.
The existing default-off `mbpp_trace` input now records fetch and parse
outcomes, HTTP status, cache hits, public sequence IDs and the shape of the
failed answer. Benchmark prompts, search queries, response bodies and
answer text stay outside those trace events. A fresh traced failure can
determine why discovery had no executable result. A successfully replayed
case alone does not establish a passing scheduled 20-case slice.
[Main native build](https://github.com/link-assistant/formal-ai/actions/runs/47819096492) ·
[OEIS sequence record](https://oeis.org/A001835)

Repeat the slice with `mbpp_trace=true` before changing retrieval behavior.
If the search or sequence fetch is refused, replay the exact response and
compare bounded retries with a verified cached capture. If retrieval and
parsing succeed, replay the returned records through candidate selection and
the upstream assertions. Measure the later cache write refusals independently
before changing the suite's cache lifetime or its storage budget.

The Dec 7 headroom audit reported one older OpenCode job observed at 30
minutes against its declared 25-minute cap. The terminal job metadata says
installation finished at 23:37:58 UTC and the leg started immediately.
Actions still listed the leg as in progress after cancellation, returned
HTTP 404 for the job log and had no OpenCode transcript artifact. The latest
main OpenCode leg finished in 175 seconds with its transcript. The missing
historical log leaves the original stall unconfirmed.
[Cancelled job](https://github.com/link-assistant/formal-ai/actions/runs/47712680811/job/146289569662) ·
[Passing job](https://github.com/link-assistant/formal-ai/actions/runs/47819096296/job/146636769598)

A finite reproduction shows why the outer command budget can lose contact
with a nested client. GNU `timeout` creates a process group, and the
outer wrapper terminates only its own group. The Linux matrix attaches a
parent-death signal to all six client deadlines, preserving their own grace
and process-group cleanup. A 17-minute runner step deadline protects the
transcript upload if the shell deadline cannot complete. The opt-in CI
verbose mode retains progress before and after case cleanup alongside the
existing transcripts. The bounded shell and PTY probes exercise real
`timeout` and `script`. The next main matrix run must verify the hosted path.
[GNU timeout process groups](https://github.com/coreutils/coreutils/blob/v9.4/src/timeout.c) ·
[util-linux setpriv](https://github.com/util-linux/util-linux/blob/v2.39.3/sys-utils/setpriv.1.adoc) ·
[GitHub step deadlines](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepstimeout-minutes)

## Full template comparison

The comparison enumerated every path in both trees, streamed each pinned
archive, recomputed Git blob hashes and examined workflows, actions, CI
scripts, build and package manifests, automation configuration, hooks and
release files. It compared 855 template CI candidates with 1,413 Formal AI
candidates. The local table `templates/files.tsv` records path and
content matches independently. Language-specific commands were evaluated
against the corresponding Formal AI boundary.

| Template | All files | CI candidates | Reusable control and outcome |
|---|---:|---:|---|
| [JavaScript](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/tree/45c1edecd368202ba12969b4592c06ff56133ad4) | 571 | 142 | Frozen installation, lifecycle review and pinned workflow lint. [Shared pipx report #351](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/issues/351) |
| [Rust](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/tree/7888b64da9b97206da6a932677133bb3efc918f1) | 384 | 110 | Strict lint, target-specific compilation and publishing receipts. [Shared pipx report #311](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/311) |
| [Python](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/tree/e387d20da71be0d11b4d6865a62541e521daa1f8) | 352 | 119 | Pinned tooling and separate audit persona. [Shared pipx report #197](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/197) |
| [PHP](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/tree/92d88ffdf474aee86f13783b8df8cdd5d9f65daa) | 615 | 95 | Lock-driven static checks and workflow audit. [Shared pipx report #66](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/issues/66) |
| [C#](https://github.com/link-foundation/csharp-ai-driven-development-pipeline-template/tree/615935cb21186fe9c4a418e086f0034474ebbe6a) | 373 | 129 | Multi-platform test matrix and checksummed package outputs. |
| [C++](https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template/tree/ea8492c7c03496e1aee173b22a756ec48ed0a57a) | 554 | 163 | Native toolchain preflight and independent package legs. |
| [Java](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/tree/ee25497cdc38c06c03352fced8822c5f7f44416c) | 212 | 33 | Locked tooling and separately verified publishing. |
| [Go](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/tree/5ff2ceba14a3e8ef0b7a1f8b0d05e6b48e845e5b) | 40 | 32 | Fast platform-independent checks before release. |
| [Kotlin](https://github.com/link-foundation/kotlin-ai-driven-development-pipeline-template/tree/71ceb3d5a1f3ea3554e0f63b4f11e7f5fabe2b42) | 48 | 20 | Pinned wrapper and test/release separation. |
| [Swift](https://github.com/link-foundation/swift-ai-driven-development-pipeline-template/tree/0d91d2c3debe528bf92222411806931f44559f40) | 35 | 12 | Hosted native validation and package artifact checks. |

## Hive Mind practices and implementation choices

| Practices | Formal AI application |
|---|---|
| 1–2. Scope by changed files and cap file size | Retain path-scoped checks and exact source-test projection. Keep Desktop YAML below the 1,400-line warning threshold by emitting a single authorization output and reusing the source script's package metadata check. |
| 3–5. Format, lint and fail early | Check Rust formatting on changed files. Put lock, workflow and platform regressions in existing fast JavaScript suites. Keep native warning-as-error and job clocks. |
| 6–7. Version with a changeset and test the actual merge | Add a patch fragment and keep staged versioning. Desktop preserves the selected source and tree, and the pipeline tests the PR merge. |
| 8–10. Run hooks, automate release and control concurrency | Preserve checked-in hooks and emulate their inexpensive checks locally. Use the existing staged release and per-workflow concurrency. Scheduled main jobs remain distinct from PR checks. |
| 11–12. Protect secrets and validate docs | Preserve minimum workflow permissions and existing secret scans. The optional logs report endpoints, time and header selection without credentials. Raw evidence stays in the ignored local archive. |
| 13–14. Use native runners and lint workflows | Keep all native architecture legs, actionlint, ShellCheck and zizmor. The Windows change preserves strict compilation. |
| 15–16. Audit dependency trees and prove publishability early | Base lifecycle checks on locked packages. Reuse scoped node-gyp configuration and the existing same-run trust chain. The producer authorizes before compiling, and the final publisher reconfirms live. |
| 17. Distinguish pipeline defects from external or baseline changes | Replay concrete failures locally, retain genuine main warnings and verify checks for the exact PR head. Administrator action and main-only runs are reported explicitly. |

The installer keeps the runner's pipx executable and assigns writable storage
to each client. The Node path reuses the existing scoped `node-gyp` option.
The release transport uses Git bundle refs and an independent workflow output
to let consumers verify the producer's authorization offline. The scheduled
ladder replay uses the same engine with offline mode enabled and preserves
the existing opt-in native response capture for both replay paths.
[Hive Mind guide](https://github.com/link-assistant/hive-mind/blob/main/docs/CI-CD-BEST-PRACTICES.md) ·
[pipx configuration](https://pipx.pypa.io/stable/docs/) ·
[node-gyp configuration](https://github.com/nodejs/node-gyp#configuration) ·
[Git bundle documentation](https://git-scm.com/docs/git-bundle)

## Local reproduction

Run the test files listed below one at a time with `node --test
--test-concurrency=1 <file>`. All paths are under `rust/tests/web/`.

| File | Replayed condition |
|---|---|
| `recorded-session-checkout.test.mjs` | A preinstalled pipx cannot write its global home. The pinned install must use the matrix client's own directory. |
| `installed-node-headers.test.mjs` | Host headers match the installed Node runtime. Current and tagged VS Code installs and the attested publisher use them and retain the expected diagnostics. Explicit target headers and separate Electron ABI work stay supported. The opt-in trace adds native lifecycle diagnostics. Changes to either npm manifest or lock select the native workflow audit. |
| `native-release-artifact.test.mjs` | GitHub API calls time out during import. The consumer must accept the exact authorized release and reject substituted pins. |
| `native-release-source-transport.test.mjs` | The trusted job output reaches all offline consumers, and the Windows ARM cache saves only after prefetch succeeds. |
| `fast-pull-request-production-profile.test.mjs` | The reviewed production source job still matches its whole-step fingerprint and the PR production guards remain in effect. |
| `native-release-trust.test.mjs` and `native-release-trust-shallow.test.mjs` | Publication still makes live metadata requests, verifies tag ancestry and handles shallow history. |
| `ladder-registered-tests.test.mjs` | Both ledger replay paths use offline mode. Changing the native test or either replay record selects the focused native reasoning contracts, which check the recorded bytes and counts. |
| `work-item-hosted-effects.test.mjs` | Admission rejects oversized images and mismatched producers or executable bytes. Runtime acquisition checks the committed Hive checkout, Docker restrictions and real-client invocation before any repository write. The repository's checks dispatcher can start the read-only preflight on an automated pull request. |
| `issue-1180-repository-qa.test.mjs` | The same six repository Q&A behaviors run after static module loading. If the loader fails again, add `NODE_DEBUG=esm` to the focused Node invocation to capture module instantiation. |
| `security-codeql-results.test.mjs` | The Windows binding requires no mutation and Unix still applies the private directory mode. |
| `release-preflight-checkout.test.mjs` | Docker Hub rejects the credential at its token endpoint. The PR reports the failure and the release gate exits with steps to restore access. Neither path logs the token or the response body. |
| `issue-1569-ladder-leaf-infrastructure.test.mjs` | Every Bun installation can retry once with its original checkout and cache settings. The authoring action exercises the floating-version retry in an empty checkout. A finite nested command survives the original outer timeout and stops within the fixed boundary, preserving time to retain evidence. |
| `release-source-freshness.test.mjs` | A release version commit must update the Cargo lock and specification witness. The staged Cargo lock version must match the new manifest version. |
| `default-branch-build-policy/published-source-checks.test.mjs` | Dispatch the version tag only when it resolves to the published SHA. The receiving pipeline rejects a changed tag or an incomplete check. |
| `issue-1187-release-dispatch.test.mjs` | The report-mode credential probe stays available for ordinary checks. Publication jobs require the authorized default-branch dispatch and post-publication jobs require a successful publisher. Mutating a job guard or permission must fail the same policy the native audit uses. |
| `main-only-planner-twins.test.mjs` | Count both native planner entry points against the maintained route budget before merge. |
| `sccache-outage-fallback.test.mjs` | Main lint collects cache observations after a failed gate when verbose tracing is enabled. |
| `agent-cli-ladder-failure-evidence.test.mjs` | Each reporting replay uses an Agent release that can share its session ID, opts in only for the loopback provider, and checks the actual native session against the recorded server dialog. |
| `external-benchmark-admission.test.mjs` | Preserve the benchmark score floor and the opt-in trace in both scheduled execution paths. The native cached-answer test also verifies when failed-grade metadata is emitted. |

The archive retains failing baseline runs for the pipx, release transport,
workflow authorization and offline ladder checks. It also retains the Formal AI
agent session that used its `read` tool on the installer, along with earlier
startup failures. The fixes were edited manually. The session earned no
autonomous authorship credit.

## Additional failures found on the pull request

The eighth PR run's JavaScript shard 6 fetched the merge ref successfully
at 16:52:19 UTC (lines 148–151). During `git checkout` the HTTP transfer
stalled for 20 seconds (lines 159–164), and Git returned exit 128 (line 193)
before setup or tests. The pinned checkout action retries its initial ref
fetch. Later sparse blob materialization has its own Git command. A local
partial clone with a temporarily unavailable promisor remote reproduced
the second failure phase. Restoring the remote and repeating checkout
materialized the missing blob at the same commit.
[Shard log](https://github.com/link-assistant/formal-ai/actions/runs/47862586144/job/146791386112) ·
[Offline reproduction](../../../experiments/issue_1702_sparse_checkout_retry.sh)

Every JavaScript shard now gives the same checkout one retry when its first
attempt fails. The two attempts share inputs and the existing five-minute
allowance. A terminal step requires success before tests. The existing
native and workflow lanes use the same outcome gate. Keeping the sparse
rules avoids transferring unused archives on all twelve shards. The test
fixture also verifies that all native duration inputs survive both attempts.
Retrying materialization in the checkout action would cover other users of
the same filtered fetch. The existing upstream report now includes this
exact failure and the finite reproduction. The pinned workflow and action
files in all ten templates contain no sparse checkout declarations.
[Workflow anchors](https://github.blog/changelog/2025-09-18-actions-yaml-anchors-and-non-public-workflow-templates/) ·
[Upstream reproduction](https://github.com/actions/checkout/issues/2597#issuecomment-7489782756)

Shard 11 passed 1,059 tests. The remaining assertion (lines 2538–2543)
matched `workflow_dispatch` inside the credential preflight's negated
condition. The report-mode probe opens a temporary registry upload session.
The existing condition excludes exact published-source dispatches, and the
probe's mode separately gates release. The old substring check treated the
probe like a publisher and also missed the flow-style Actions permission.
The shared JavaScript and native policy parses the workflow and evaluates
four ref shapes, three release modes, and the presence or absence of the
published SHA. It verifies downstream job admission after a failed publisher
and rejects guarded workflow mutations. This preserves report-only preflight,
the 52 original operations, and 104 deployed staged-release bindings.
[Shard log](https://github.com/link-assistant/formal-ai/actions/runs/47862586144/job/146791385959) ·
[Local policy regression](../../../rust/tests/web/issue-1187-release-dispatch.test.mjs)

The read-only work-item qualification job started Hive and all three clients
in the release-attested slim runtime with networking disabled. The artifact
contract now checks that work-item qualification downloads exactly its
admission bundle. It accounts for the retired binary transfer and checks
adapter checkout and extraction for all 100 remaining consumers.
[Hosted preflight](https://github.com/link-assistant/formal-ai/actions/runs/47792650315/job/146538481102) ·
[Artifact contract failure](https://github.com/link-assistant/formal-ai/actions/runs/47792650368/job/146544092284)

Documentation policy found five missing exclusions on the new PR trigger.
The policy generator added them, and all 37 policy tests passed with the
corrected trigger. [Documentation policy failure](https://github.com/link-assistant/formal-ai/actions/runs/47792650276)

Docker Hub opened an upload session in one PR run and returned HTTP 401
at the token endpoint in the next. Both the probe and the publisher use
the same configured username, image and token. A maintainer can verify that
the configured username matches the token owner and replace expired or
revoked credentials with an active token that can push to the target.
[Accepted probe](https://github.com/link-assistant/formal-ai/actions/runs/47792650423) ·
[Rejected probe](https://github.com/link-assistant/formal-ai/actions/runs/47803919352/job/146576779434) ·
[Registry authentication](https://docs.docker.com/reference/api/registry/auth/)

After #1704 merged, the Grok client job failed before its own install. The
pinned Bun 1.4.2 release download from GitHub answered HTTP 403. The same setup
passed in the Claude, Cursor and T3 Code jobs. Bun's release metadata still
listed the same asset. The response log gives no reason for the rejection.
Every version-file install uses the existing verified Bun installer. A
cache-enabled runner can enter the same download path when its cache is cold.
The installer preserves cache settings and retries an incomplete install once.
End-to-end, packaging, coverage and Hive jobs check the resulting executable
against the version in the checkout they already use. The original timing
parser counts the composite as installation when GitHub reports its unnamed
step. Both generated staged-release paths keep their independently selected
protocol checkout, and the release generator still validates all 52 original
operations and 104 bindings.
[Grok setup failure](https://github.com/link-assistant/formal-ai/actions/runs/47819096296/job/146636769562) ·
[Pinned Bun release](https://github.com/oven-sh/bun/releases/tag/bun-v1.4.2)

The published authoring action also uses the release download for `latest`.
It keeps both attempts within the action because external callers may lack a
Formal AI checkout. It preserves `latest`, with caching disabled, and runs the
reported executable before installing the Agent CLI.

The upstream action itself makes one request when a loopback asset returns
HTTP 403. A second invocation reaches the same fixture, downloads its ZIP
and installs the pinned test executable. The reproduction uses the exact
action revision recorded in the failed job. The upstream report includes
the fixture, the bounded workaround and an opt-in retry proposal.
[Loopback reproduction](../../../experiments/issue_1702_setup_bun_retry.py) ·
[setup-bun issue #197](https://github.com/oven-sh/setup-bun/issues/197)

Five of the ten reviewed templates call the same v2.2.0 action at 28 setup
steps without a second attempt. The reports identify the affected workflows
and include the loopback reproduction and suggested retry with the existing
version and cache settings. [C# #133](https://github.com/link-foundation/csharp-ai-driven-development-pipeline-template/issues/133) ·
[Go #32](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/issues/32) ·
[Java #46](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/issues/46) ·
[JavaScript #353](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/issues/353) ·
[PHP #68](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/issues/68)

After #1704 merged, the main capability-routing check still measured 420
passing prompts, zero misroutes and zero silent unknowns. It failed because
the new attachment continuation increased the settled planner's conditional
route count from 50 to 51 across both entry points. The existing attachment
tests checked behavior, and the fast PR lane did not compare the count to the
committed ledger. Attachment continuation and the latest tool answer now
share the settled tool-result route in Rust, JavaScript and TypeScript.
Attachment intake keeps priority. The fast replay counts both native planner
entry points using the production checker's rule. Both it and the standalone
Rust checker reproduced the mismatch and then measured 50 on the fix.
[Main lint failure](https://github.com/link-assistant/formal-ai/actions/runs/47819096492/job/146638083581) ·
[Fast planner regression test](../../../rust/tests/web/main-only-planner-twins.test.mjs)

After #1704 merged, the Agent CLI reporting replay filed the mock issue and
reported that its server context had no logs. The report asked for the
native `ses_…` session, while the archived exchanges used a content-derived
`dialog_…` ID. The pinned Agent 0.27.0 sent its session ID only to the
built-in OpenCode provider. Agent 0.28.0 added `sendSessionId`, an opt-in
setting for individual providers. All four direct reporting replays enable
it on their loopback providers and use a private native session store.
They now compare the exact native session with the recorded server dialog.
The two cases that capture both context gists also verify that their
filenames refer to the same session. With the new assertion, the prior
release and the new release with the setting disabled reproduce the
mismatch. The four opt-in replays pass with the main runner's Bun and Node
versions and the native executable built on that commit. The managed
`formal-ai with agent` launcher correlates the two stores using its own
dialog ID.
[Hosted reporting failure](https://github.com/link-assistant/formal-ai/actions/runs/47819096492/job/146662828996) ·
[Agent opt-in implementation](https://github.com/link-assistant/agent/pull/345)

Seven templates use a repository token to push the generated version. Six
had runs on the release parent and no pipeline run for the generated release
commit in the sampled Actions data. The older Java tag and its parent had no
remaining Actions records. The Java report includes a fresh reproduction
procedure for a disposable repository. Each report identifies the push and
validation steps and proposes dispatching checks against the exact release
SHA with separate authorization.
[C++ #57](https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template/issues/57) ·
[C# #134](https://github.com/link-foundation/csharp-ai-driven-development-pipeline-template/issues/134) ·
[Go #33](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/issues/33) ·
[Java #47](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/issues/47) ·
[Kotlin #9](https://github.com/link-foundation/kotlin-ai-driven-development-pipeline-template/issues/9) ·
[PHP #69](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/issues/69) ·
[Swift #6](https://github.com/link-foundation/swift-ai-driven-development-pipeline-template/issues/6)

The Cargo audit found RUSTSEC-2026-0649 and RUSTSEC-2026-0650 in all three
tracked Cargo locks. They resolved serde_json to 1.0.151 or 1.0.154. Version
1.0.157 fixes both advisories. All three locks and the maintained manifest
requirements now select at least that version. The historical meta-language
reproducer keeps its original direct dependency pin. The audit wrapper
preserves the original report and nonzero status for completed vulnerability
and denied-warning findings. Regression tests reproduce the misleading
incomplete-observation message and verify that a separate registry error
still triggers it.
[Hosted audit failure](https://github.com/link-assistant/formal-ai/actions/runs/47792650407) ·
[serde_json 1.0.157](https://github.com/serde-rs/json/releases/tag/v1.0.157)

The same audit reproduced both findings on the Rust template's current
Cargo.lock. Its existing report includes the affected commit, the audit
command and the proposed manifest and lock updates.
[Rust template issue #312](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/312).
