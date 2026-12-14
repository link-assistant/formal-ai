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
- [~] **formal-ai hot reload + global `bin`** — bun `watch serve` script so a
  Formal AI server restart is not needed between iterations, plus a global `bin`
  entry in `package.json` so the repository can be linked into global
  `node_modules` and changes apply on the next `s`/`start`. *(R-L)*
- [~] **CI native checkout flake fix** — formal-ai native type and lint jobs fail
  on a partial-clone checkout flake (curl error 28, bad pack header). Workflow
  hardening landed: checkout retry steps are in place and the aggressive
  `GIT_HTTP_LOW_SPEED_LIMIT` throttle was removed from the native checkout steps;
  awaiting a clean CI run to close. *(R-L)*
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