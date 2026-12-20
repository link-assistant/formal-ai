# Task queue — undelivered work (2026-12-14)

This is the markdown task queue that must be kept in the Formal AI pull requests.
It lists the work that is currently **not delivered**, smallest-first, so every
iteration can pick up the next item without asking questions. Status markers:
`[ ]` pending, `[~]` in progress, `[x]` delivered, `[!]` blocked/flaky.
Requirement provenance lives in `REQUIREMENTS-TRACKING.md` (addendum R-M records
the queue itself as a standing requirement); verbatim user wording is in
`raw/user-messages-verbatim.md`.

## Queue

- [x] **Summarization chaining** — delivered via the experimental `summarize`
  config option in start-repo; chain summarizer agents to the end of an
  `s`/`start` agent sequence so the final CLI output is a short summary instead
  of the full agentic dump. The full trace must remain in the log files, and the
  link to the full log is always printed. When any summarizer is chained, nothing
  is printed in the CLI until the last summarizer decides the shape of the final
  output. Enable it globally once implemented, so Formal AI is also taught to
  produce good summarizations. *(R-M; user messages seq 71557, 71581)*
- [x] **Empty-folder refusal on file-creation tasks** — delivered in commit
  f55522d21. The fix adds a listing guard in `latest_turn_answer` in both
  `rust/src/agentic_coding/tool_result.rs` and `js/agentic/tool_result.mjs`: an
  empty directory listing no longer terminates a turn as the answer, so a
  file-creation task plans the write instead of answering "This folder is
  empty." A regression test lands in
  `rust/tests/web/pull-request-1188-teach-f.test.mjs` covering a file-creation
  task after a silent `ls`. *(R-L)*
- [x] **Global `formal-ai` command installed** — delivered. The command is
  installed via `npm link`, so `formal-ai` resolves at the nvm node bin directory
  (`/home/konard/.nvm/versions/node/v20.15.1/bin/formal-ai`, symlinked to
  `js/server/main.mjs` through the `bin` field in `package.json`). The fabricated
  exit-127 failure mode is eliminated: the binary exists on `PATH`, so the agent
  no longer composes a statement-audit command that cannot be found. *(R-L)*
- [~] **formal-ai hot reload + global `bin`** — bun `watch serve` script so a
  Formal AI server restart is not needed between iterations, plus a global `bin`
  entry in `package.json` so the repository can be linked into global
  `node_modules` and changes apply on the next `s`/`start`. Tooling is delivered
  (`serve:js:watch` script in place); the server restart under `bun watch` is
  pending. *(R-L)*
- [x] **CI native checkout flake fix** — delivered. formal-ai native type and lint
  jobs failed on a partial-clone checkout flake (curl error 28, bad pack header).
  Workflow hardening landed: checkout retry steps are in place and the aggressive
  `GIT_HTTP_LOW_SPEED_LIMIT` throttle was removed from the native checkout steps.
  The throttle removal is confirmed working: the native type and lint checkout
  succeeded on the first attempt in all 16 jobs of run 49228301933. *(R-L)*
- [x] **CI replay coverage blocker** — delivered. The fix read the
  currency-unavailable answer from the refusal field in
  `rust/tests/web/issue-1396-native.test.mjs`, and CI run 49238198592 on commit
  f98f6eaaa is fully green. PR 1710 is now mergeable with merge state CLEAN and
  46 passing checks and 0 failing. *(R-L)*
- [ ] **start-repo prettier bump + parity fixes** — bump prettier 3.10.2 → 3.10.3
  across `js/package.json`, `package-lock.json` and `bun.lock`, apply the
  `rust/tests/regression_265.rs` parity change, and fix the `execution-control`,
  `execution-resume` and `status` parity errors via `parity/features.json`.
  *(R-L)*
- [ ] **Formal AI prompt-support backlog** — fixed smallest-first:
  `program_gap:no_complete_seeded_family`; "expression could not be parsed";
  fabricated statement-audit exit 127; composed shell command suggestions instead
  of executing; `EditToolUnavailable` because natural-language mode offers no edit
  tool; multi-file-edit refusal. *(R-J, R-L)*

## Rules for keeping this queue

- One item per undelivered requirement; a delivered item is marked `[x]` and kept
  in the document rather than deleted, so history stays visible.
- Every pull request carries this file (or a pointer to it) so the undelivered
  backlog and the standing guidelines are always in markdown documents.
- Pick the smallest ready item; work up to 3 parallel foreground `s` commands and
  record every task and failure.

## Incidents and new failure modes 2026-12-14

- The global natural-language config file was truncated to zero bytes by a read
  tool call and restored manually with the full key set plus `summarize true`.
- When the enabled key is missing, the `s` command degrades to direct shell mode
  and executes task text as bash — a safety gap worth fixing.
- The formal-ai agent repeatedly fabricates a formal-ai statement-audit command
  that exits 127 instead of using its tools. *(Delivered: the global `formal-ai`
  command is installed via `npm link` and resolves at the nvm node bin directory,
  so the fabricated exit-127 failure mode is eliminated.)*
- The formal-ai agent answered a file-writing task with "This folder is empty"
  and performed no work. *(Delivered in commit f55522d21: a listing guard in
  `latest_turn_answer` in `rust/src/agentic_coding/tool_result.rs` and
  `js/agentic/tool_result.mjs` makes file-creation tasks plan the write.)*
- The formal-ai agent produced hallucinated unit-incompatibility answers
  unrelated to the task.
- The formal-ai server restart under `bun watch` is pending because no systemd
  unit exists and background processes are not allowed by the standing rules, so
  the `serve:js:watch` script is delivered but not yet active.
- The formal-ai write tool destructively overwrote
  `docs/development-log/2026-12-12-orchestration/raw/user-messages-verbatim.md`
  with a composed `wc -l` snippet, deleting 760 lines of recorded messages;
  qwen restored the file from HEAD before appending. This is the clearest
  evidence of the destructive-write failure mode and must be fixed.
- Investigation findings for the prompt-support backlog: `EditToolUnavailable`
  fires when the request advertises no edit-capable tool, and the fix is
  client-side tool advertising; the fabricated formal-ai statement-audit exit
  127 comes from `statement_audit.mjs` building the command unconditionally with
  no registered binary.- Write-tool root cause and fix plan: the `wrote N byte(s)` handler is the Rust
  `rust/src/agentic_coding/driver.rs` lines 353 to 358 `write_file` branch calling
  `workspace.create_file`, and the JS write is `js/server/mcp.mjs` `fs.write` with
  a byte-equality postcondition that forces a full overwrite. The smallest
  safe-write fix is to route agent writes through the existing
  `atomic-record-append/v1` append contract in `js/agentic/append_contract.mjs` or
  the pre-image-verified `replaceBytes` helper in
  `js/server/tracked-source-transaction-backend.mjs`.
- Capability to record: natural-language mode should support running with
  formal-ai only or qwen only, selected via the `targets` config array.

## Queue additions 2026-12-14 (R-O)

- [ ] **Configurable summary format** — make the final summary plain text by
  default (no markdown, no timeline spine, so each line is two symbols shorter)
  while keeping the format configurable for the future. *(R-O, seq 71988)*
- [ ] **Configurable agent system prompts** — the system prompts of the executing
  agent and the summarizing agent must be configurable for both formal-ai and
  qwen, so a summarization runs the way the configured prompt defines it. *(R-O)*
- [ ] **Data recording verification** — double check Formal AI records not only
  task prompts but also summarization prompts for both formal-ai and qwen, and
  commit and push all uncommitted changes in every pull request. *(R-O)*

## Queue additions 2026-12-14 (R-P)

- [x] **Recursive map-reduce summarization** — delivered in the start repository
  commit ac84dfe with 89 tests passing. Handle large summarization content
  by recursive map-reduce: split into 2, 4, or 8 parts at whole message and
  command boundaries (no content broken in the middle), summarize each part
  recursively, and join the summaries recursively; make this the default
  algorithm so the summarization agent never fails on large contexts. *(R-P)*

## Queue additions 2026-12-14 (R-Q)

- [x] **Run-record gap fully closed** — delivered. The gap between what Formal AI
  records and what was asked of it is fully closed and verified end-to-end: the
  latest run record contains the task prompt, both summarization prompts
  (formal-ai and qwen), and the qwen summarization response text, as added in
  start repository commit 97e356c. Data recording verification (the R-O data
  recording item) is therefore satisfied for prompt and response capture, with
  the full trace still retained in the log files. *(R-Q, closes R-O data
  recording verification)*
- [x] **Executing-agent request context bounded** — delivered in start repository
  commit bd4bb6e. The executing-agent request context is bounded by a
  three-phase pruning algorithm, with the bound configurable through the new
  `agentContextBudget` option, so an over-long agent context is pruned rather
  than sent whole. *(R-Q)*
- [x] **Global `formal-ai` command installed (npm link)** — delivered. The global
  `formal-ai` command is installed via `npm link` and resolves on `PATH`, which
  eliminates the fabricated exit-127 failure mode: the agent no longer
  composes a statement-audit command that cannot be found. Residual gap, still
  open: the agent still composes plans instead of executing on simple tasks, so
  that item remains an open backlog entry in the Formal AI prompt-support
  backlog. *(R-L, R-Q; the composition-instead-of-execution behaviour stays
  `[ ]`)*

## Queue additions 2026-12-14 (R-Q vision)

- [ ] **Layered summarization output** — the final summary ends with exactly one
  line added by our command pointing to the folder where all logs are written,
  including the full CLI output log; summarization is layered so each next agent
  can fix the work of previous agents, with boundary lines marking what each
  summarizer receives, and the full CLI output logs are the summarization source.
  *(R-Q, seq 72279)*
- [ ] **Agent-commander integration** — the `s` command controls agents via
  link-assistant/agent-commander using link-assistant/agent by default; report
  gaps in those repositories while implementing workarounds. *(R-Q)*
- [ ] **Configurable agentic CLI tool** — the agentic CLI tool itself must be
  configurable per target, such as claude, codex, opencode, or agent. *(R-Q)*
- [ ] **Token and context estimation** — estimate token sizes and context
  limitations of the AI models in our configuration correctly, so the
  summarization source can be split correctly. *(R-Q, seq 72284, 72285)*
- [ ] **Docs examples for all agent stack configurations** — docs must include
  examples of all configurations (task-only agents, task + summary agents, and so
  on); any number of agents can be stacked in the flow, with Formal AI + Qwen as
  the current local configuration. *(R-Q, seq 72281)*

## Queue additions 2026-12-14 (delivered)

- [x] **Full-log footer rendering** — delivered in start repository commit
  cdee73c. The full-log footer now renders as an empty line followed by
  `Full log: <path>` with no spine. *(closes part of R-Q vision layered
  summarization output footer requirement)*
- [x] **Log accumulation config fix** — delivered. `prDir` now points at the
  formal-ai dataset directory, so task folders accumulate into the pull request
  and the run records land in the dataset where they are expected.

## Queue additions 2026-12-15 (delivered)

- [x] **Run records and summary artifacts accumulate into the dataset** —
  delivered in commit ab8dac5. Run records and summary artifacts now accumulate
  into the dataset instead of being scattered outside it.
- [x] **Per-summarizer prompt and response logs** — delivered in commit 3f8e76a.
  Each summarizer agent writes its own prompt and response log, so every
  summarization step keeps a verbatim record of what it was asked and what it
  answered.
- [x] **Agent-commander dispatch via bun wrapper** — delivered in commit 4e33d8f.
  Agent-commander dispatch works via a bun wrapper, closing the dispatch gap for
  agent-commander integration.
