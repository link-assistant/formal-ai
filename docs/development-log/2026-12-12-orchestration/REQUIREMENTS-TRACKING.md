# Requirements tracking — orchestrated dss audit + Formal AI capability growth

This document records **every requirement** the user has stated across the whole
opencode conversation (session `ses_d9e360a5bffeaaCX0UvsvCr0bx`, 73 user
messages), deduplicated and concisely rephrased for quick refresh, followed by
the verbatim log for reference. The full conversation transcript is committed
alongside as `raw/conversation-transcript.part-*.md` — 15 parts that split the
byte-exact export so each file stays under the 1500-line size limit; concatenating
the part bodies in order reconstructs the original.

Authoritative requirement set and phase addendum (R-A…R-E): see
`docs/architect-notes/2026-12-12-orchestrate-formal-ai-to-deliver-the-dss-requirements.md`.
Requirements delivery is tracked **in the context of the dss repository**
(`link-foundation/disk-space-saviour`, PR #95). Formal AI tracks only the minimal
delivery-sequence capabilities needed to deliver the dss requirements.

---

## Concise summary (deduplicated, rephrased)

### 1. Operating model — Formal AI first, orchestrator role
- **Try Formal AI first for everything.** Before doing anything yourself, attempt
  it via Formal AI (`formal-ai with opencode` / `formal-ai with agent`, or
  `agent run`). Only fall back to manual work when Formal AI fails.
- You are the **orchestrator**: coordinate Formal AI (and Qwen) models; Formal AI
  applies its own fixes using itself. Do reading/writing yourself only when
  absolutely necessary and Formal AI is not yet capable.
- Operate Formal AI in **natural-language English**. Improve its **general
  thinking/reasoning** — never hardcoded or special-purpose paths.
- Escalate the task ladder: start with the **smallest tasks**, escalate to bigger
  ones only once small tasks are stable and obviously working. Each round Formal
  AI must **learn something new**. Use it to read/write its own code so it becomes
  capable of coding itself faster.
- Formal AI is also your **code-verification harness** and the place to
  **accumulate all experience**. dss is the best target to grow and prove Formal
  AI's capabilities actually work.
- **Deliberately fail Formal AI a lot**: run it often (even on Formal AI's own
  code), let it dump logs + failed conversations into a tracked folder/PR,
  accumulate many failures, then **bulk-draft fixes one by one, preferring
  generalization**. Use linting tools + bun-first to detect code duplication so
  duplicated code gets generalized.

### 2. Deliberate failure accumulation & comparison mode
- Make Formal AI fail often; accumulate failures (logs + conversations) into a
  selected PR/git/folder; fix them one by one preferring generalization.
- **Decompose big tasks with Formal AI** into simpler tasks.
- Use sub-agents like **Qwen** (strata :9932, local model) as examples of better
  solutions to the same tasks.
- **Comparison mode** in the Formal AI CLI: run Formal AI **and** Qwen on the same
  task simultaneously; compare the effect of answers and the files read/written.
  Significant differences are improvement signals for Formal AI. Also improve on
  Qwen's answers; even if Qwen subagents fail, help them work better — teaching
  Formal AI by an already-fixed approach (better than the teacher Qwen).
- Roll back changes made by Qwen; use Qwen's conversation to teach Formal AI to do
  similar or better. Proceed to the next smallest task only once Formal AI is
  capable. Guarantee reading/changes happen only via Formal AI's new JS version.
- If it is hard to keep track per requirement, spawn a Qwen subagent that fixes
  Formal AI for each separate requirement, one by one.

### 3. dss requirements audit & delivery (the core goal)
- Run a **full requirements audit** of dss across its **entire history** (issues
  #1–#82, PRs #2–#94, README, docs, CHANGELOG, tags). Collect all requirements
  from all issues, resolve conflicts (latest requirement overrides), deduplicate.
- Create `docs/REQUIREMENTS.md` describing the current state of all delivered and
  planned requirements. **CI/CD must fail if any requirement is not delivered.**
- **No planned/deferred requirements**: CI/CD keeps reminding us what is
  unfinished; loop until every discovered requirement is fully delivered with an
  honest answer on each one.
- **Merged/closed does not mean delivered.** Verify each requirement's real
  implementation in code (Layer 3), not just issue/PR state. dss looks
  *suspiciously* delivered — re-derive and verify against the actual JS codebase.
- Formal AI must learn **in general** how to check requirements against a codebase
  (statement scanning, dependency logic, fact-checking each statement/requirement
  against the code), and how to deliver undelivered requirements.
- **One PR in dss** (#95) delivering everything undelivered; **one PR in formal-ai**
  (#1710) improving its meta-algorithm to do all the small tasks within the dss PR.
- Fact checking / requirements checking must work by collecting general knowledge
  from the internet starting from trusted sources.
- Use latest ideas from `link-foundation/universal-translator` and
  `link-foundation/meta-ontology` as general inputs (not special-purpose paths).

### 4. Fallback chain & build strategy
- Fallback chain: **cargo (Rust) → JavaScript from source → fix in place**
  (preferably general). Try cargo globally first for small tasks; if it fails, use
  the JS version executed from source; if that fails, fix in place.
- **JavaScript-first**: develop changes ONLY in JavaScript; touch Rust only when
  the JS solution works AND the dss PR is fully delivered. It is OK for Rust to
  keep failing until the JS solution is done. JS iterates faster (targeted tests,
  no full recompile). Rust version update is the **last step** once the dss PR is
  fully finished.
- **Rust CI/CD must not run unless JS CI/CD fully passes.** Rust checks triggered
  only after all JS checks pass — no way around. Critical workflow requirement.
- **bun-first**: do not use nodejs locally or in CI/CD. Use bun + concurrency for
  speed. Background workers in JS: worker count never exceeds machine cores.
- Fast iteration: **macOS and Windows tests run only on the default branch** so PRs
  iterate faster. Formal AI infrastructure must be robust enough for fast iteration.

### 5. Naming (req #5 / R-B)
- Move away from `formalai` to `link-assistant/formal-ai` / `formal-ai` as the
  default model name. `formalai/*` kept only as a compatibility alias. Defaults
  updated. (`formalai/formal-ai` looks like a bug; fix on the way.)

### 6. Conversation & decision recording (R-A)
- Record all requirements from all messages of this conversation; **upload the
  conversation itself** to the formal-ai PR.
- Keep a **summarized (deduplicated, concisely rephrased)** version for quick
  refresh.
- Record key decisions, notes, and the conversation where relevant in **both** the
  formal-ai and dss PRs (markdown docs committed in the PRs) so decisions can
  always be referenced.
- Record **all failed and successful Formal AI conversations, and Qwen
  conversations** — log the most critical info for the development process; no
  captured conversation is lost; use every detail/log to improve Formal AI's
  meta-algorithm. All of this also goes to the architect notes.

### 7. Infrastructure
- formal-ai repo lives in `~/Archive` (other drive; disk space is tight); use temp
  directories there.
- Workaround issue for compiling the cargo crate locally (download all
  dependencies offline); request prebuilt binaries for ubuntu/kubuntu and macos;
  consider a long-term replacement for lindera (maybe develop our own) so nothing
  is network-limited long term. (That issue is NOT developed in this scope — the
  goal was just to get Formal AI compiled and continue working.)
- `formal-ai with opencode` / `formal-ai with agent` set up temporary config —
  core infrastructure commands; fix them if they don't work.
- Report the OpenCode temporary-config bug upstream; while it is open, continue
  with global configuration. Run the cargo Formal AI server on one port and the JS
  server on another for debugging.
- PRs in formal-ai and dss must be **open and inspectable** so progress is visible.
- Switch from Plan mode to **Build mode** for tasks.

### 8. dss product requirements (from the feature requests)
- Install dss, verify dry mode, report issues to the repo; umbrella issue marking
  bug/feature/sub-issues/blockers with modern GitHub features.
- Detect obsolete VS Code extensions (keep active); report deleted software in
  moderate. Detect Steam, JetBrains, global Python packages, Rust toolchain, etc.
  for cleanup **with user confirmation**; try official uninstall, fall back to
  manual careful uninstall. Find gaps dss cannot recognize; offer automatic issue
  reporting.
- **Background workers out of the box** using all real cores (4 on this machine).
- Reports in **nested indented Links Notation**; all configuration and CLI options
  via Links Notation. In Links Notation avoid `-:`; use `term:` only when unique
  per file; avoid definite terms unless defined and used in the same file. Check
  how other Links-Notation users on GitHub use it and reapply best practices.
- Open a browser with a GitHub Pages viewer/report that **just works** (no manual
  copy/upload); keep manual modes supported; demo mode when no report is provided.
- Report all errors/warnings/false-positives/false-negatives to the dss repo.
- **Automatic repair of package registries** (e.g. broken apt sources) using
  official sources/mirrors so uninstall/cleaning is correct.
- All preexisting issues fixed; CI/CD green in PRs and on main; issues linked to
  merged PRs.

### 9. Delivery standards
- **All requirements fully delivered with no confirmations** — if asked, expect it
  done. Apply not only current but **all previous** requirements. Deliver to the
  **highest possible standards**. Continue autonomously until everything is fully
  done, in deep detail.

### 10. Operational natural language mode (standing approach, 2026-12-13 — formerly named "shadow mode", renamed per R-K)
- Natural language mode is the **operational mode**, not just data collection. Give a
  task with the short form **`$ <natural-language task>`**; the global shadow
  config (enabled, targets `formal-ai` + `qwen`) routes it — no per-call flag.
- **Formal AI executes first**, then **Qwen executes the same task** (double-check).
- **Qwen reports no gap → no changes to Formal AI.** Formal AI fails/leaves a gap
  → **queue it for a fix**.
- **Keep executing via Formal AI + Qwen while fixing** Formal AI, so capability
  growth and data collection advance together.
- Done only when everything **stabilizes** and next fixes need **no meta-algorithm
  change** (fixes stay at the handler/seed layer).
- Failed Formal AI runs are **kept and logged** (shadow-data) as the fix backlog;
  collecting the data already matters more than fixing any single failure.
- Orchestrator **only gives tasks and reviews**; all task reading/writing is
  delegated through `$` in natural language. Full detail: architect-notes
  `2026-12-12-orchestrate-...md`, addendum "operational shadow mode".

---

## Verbatim log (all 73 user messages, in order)

> Source: opencode session `ses_d9e360a5bffeaaCX0UvsvCr0bx`. Full transcript with
> assistant replies and tool calls: `raw/conversation-transcript.part-*.md` (15 parts).

See `raw/user-messages-verbatim.md` for the complete verbatim text of every user
message.
---

## Addendum (2026-12-13): JS-first rule + new requirements

### D77 — JavaScript-first is the rule for ALL three projects (dss, formal-ai, start)
Do NOT conclude that Rust parity is required to start. The JS-first gate
(`start/scripts/check-javascript-first.mjs`) only enforces that Rust CI is a
later stage gated behind a green JavaScript stage (`rust.yml` is
`workflow_call`-only; `rust-stage` needs `pipeline-status` success). Rule:
**JS/bun first; Rust parity is a separate, later concern.** If a repo is not
yet JS-first, make it JS-first like Formal AI. Root cause of prior Rust
distraction: reading `check-feature-parity.mjs`'s `validateManifest` (full
JS+Rust inventory) and mistaking it for a "start with Rust" requirement. Noted
here and in architect-notes so it does not recur.

### D78 — CRITICAL: bun-first + JavaScript-first + ES-modules-first, all three projects

Every change in **all three** repos (dss, formal-ai, start) uses **bun** as the
runtime and package manager, **JavaScript** as the source of truth, and **ES
modules** (`.mjs`, `import`) as the module format. We never fall back to `.cjs` /
CommonJS (`require`), never reach for `node`/`npm` where `bun` works, and never
start a change in Rust. This is a hard rule, not a preference, and CI/CD must
enforce it so a change can never silently degrade to the old stack:

- **bun-first** — `bun run` / `bun test` locally and in CI/CD; `node`/`npm` only
  as an explicitly documented compatibility fallback (e.g. npm publishing).
  Enforced by dss `scripts/check-package-manager.mjs` and start's package-manager
  checks.
- **JavaScript-first** — develop in JS; Rust is a later parity step gated behind a
  green JavaScript stage. Enforced by `start/scripts/check-javascript-first.mjs`
  (D77) and formal-ai `scripts/check-specification-in-javascript.mjs`.
- **ES-modules-first** — new and changed scripts are `.mjs` ESM (`import`), never
  `.cjs` and never CommonJS `require()` inside an `.mjs`. dss lint already sets
  `sourceType: 'module'`; the CI enforcement to keep is a guard that rejects
  CommonJS `require()` inside `.mjs` and blocks introducing new `.cjs` files.
  Legacy `.cjs` (test fixtures, `experiments/`, Electron examples) are
  grandfathered and migrated later; they are **not** a model for new work.

Root cause this prevents: writing a helper as `.cjs`/CommonJS or starting from the
Rust twin instead of the `.mjs` JS source, which breaks the bun-first lane and the
JS→Rust parity direction. Recorded here and in dss `docs/DECISIONS.md` so it does
not recur.

### R-F — Shadow mode: per-prompt folders (start repo, issue #284)
One collection folder (`START_SHADOW_LOG_DIR`); each task `$ <task>` generates
its own auto-named subfolder (e.g. `list-me-files`). Inside: the command/prompt
as Markdown (`prompt.md`) plus a log subfolder per target (`formal-ai/`,
`qwen/`) with timestamped logs. Folder names are plain kebab-case (`hi` -> `hi`,
`long task` -> `long-task`); `-_-` is used **only** when the name would exceed
the absolute filesystem filename limit (255 bytes), keeping the leading and
trailing words and omitting the middle (`super long task ... must go to` ->
`super-long-task-_-must-go-to`). Data accumulates in a tidy structure usable for
a Formal AI pull-request draft.

### R-G — Teaching dataset (formal-ai repo)
Analyse the whole conversation, extract all previous commands, reformulate them
in natural language, add to a teaching dataset (NL -> command mapping) so
Formal AI learns the universal `$` NL interface. Delegated to a subagent.

### R-H — Install `$` globally and test (start repo)
Install the local start-command globally (`npm link` from `js/`), configure
shadow mode globally, and run tasks so all data needed to improve Formal AI is
collected. DONE: `$` linked at node bin, `$ --version` works.

### R-I — dss issues from real `dss scan` / `dss clean --dry-run` output
- Dry-run safe tier does NOT list the folders/files that would be deleted ->
  not user-friendly; hard to understand what is going on. Must list them.
- "Swap: ... (managed by macOS)" printed on a Linux host -> wrong OS detection.
- Scan reports ERRORS (EACCES on /var/lib/snapd/cache; 30 skipped dirs) and
  210 unreadable processes; surface/handle clearly.
- Everything BLOCKED, reclaimable safe/moderate/aggressive = 0 B.
- Use a subagent to report an issue to dss ONCE all previous dss requirements
  are delivered.

### R-J — Capability growth: Formal AI vs Qwen gap analysis + bulk-fix list

**Method.** `$` mirrors every task to **both** formal-ai and qwen (shadow mode);
we compare their answers on the same task. Where formal-ai bails and qwen answers,
that is a Formal AI capability gap. Data: per-task shadow logs
(`prompt.md` + `formal-ai/` + `qwen/`) plus the comparison rows in
`gap-report.jsonl`. This is the loop that grows Formal AI's meta-algorithm.

**Data committed.** The captures live byte-exact under
`docs/development-log/2026-12-12-orchestration/raw/shadow-data/` (whitelisted in
`.gitignore` like the case-study logs), with the comparison harness
`shadow-compare.mjs` (bun-first, D78) beside them. The folders were normalised
before committing: the buggy `h-_-i` duplicate removed, five 60-char truncations
renamed to full kebab names, dedup suffixes kept — all per the corrected slug
rule in R-F. See the directory README for the layout and normalisation history.

**Observed gaps (2026-12-13 run).**
- formal-ai **bails on general reasoning/QA** ("a function doubles its input,
  f(7)?", "capital of France") → empty `content` + the unknown narrative; qwen
  answers fully (step-by-step). Defect class **#865**.
- formal-ai **falls through on some terminal/file tasks** ("count lines in
  /etc/hostname") even though the `wc -l` intent already exists in vocabulary.
- formal-ai **does answer** tasks it has handlers for (list files, write a file).

**Root cause (#865).** An unrecognized task routes to the *unknown handler*:
seeded boilerplate "I could not determine `{focus}`…" plus the headline "I wasn't
sure how to handle this one yet, so I explained what I can do." The task is never
executed. `isInconclusive` (`js/agentic/crate/engine_answer.mjs:12`) treats
`unknown` as inconclusive, so the agentic planner escalates instead of answering.

**Bulk-fix list (JS-first; Rust parity follows once dss is delivered, per D77).**
1. **Terminal/file tasks** — the `wc -l` intent exists
   (`data/seed/shell-intents.lino:744-753`, cues "count lines"/"number of lines")
   but argument matching in `detectSemanticShellCommand` / `claimRouteAdmits`
   (`js/worker/formal_ai_worker_wikipedia_and_shell_commands.js:595`) fails when a
   path is present. Fix: argument matching so the seeded intent fires. JS + Rust
   mirror (`rust/src/solver.rs`).
2. **General reasoning/QA** — add one deterministic, rule-based handler
   immediately before the unknown fallback (`js/worker/formal_ai_worker_solve.js:846`),
   reusing a conclusive intent (e.g. `calculation`/`agent_suggestion`) so
   `isInconclusive` and `ROUTE_NARRATIVES` need no new keys. Rust mirror before
   `answer_unknown_prompt` (`rust/src/solver.rs` ~582). Must be rule-based
   (deterministic-symbolic), not generative.
3. **Parity + pins** — both engines + shared seed data, with pins in
   `rust/tests/unit` and `rust/tests/web` (the #865 test style:
   `assert shellCommand(prompt) === …` plus negative pins). Any new intent needs
   en/ru/hi/zh/es seeds, else `thinkingNarrative` degrades to generic prose.

**Constraints.** The twin-parity gate compares Rust vs JS stdout/stderr/exit, so a
behavior fix must land in **both** engines; JS-first means JS lands first and Rust
parity follows (dss PR delivered). New code is `.mjs` ESM + bun, never `.cjs` /
CommonJS / Rust-first (D78).

**Infra note.** qwen baseline ≈19 s; the shadow fetch timeout is 30 s
(`js/src/lib/shadow-mode.js:127`), so complex qwen tasks abort and the comparison
is partial until that timeout is raised or qwen speeds up. formal-ai's own gap is
independent of this (its bail is the defect).

---

### R-K — Natural language mode (rename from "shadow mode") + multi-agent semantics (start repo, `$`)

**Naming (hard rule, 2026-12-13).** The feature previously called "shadow mode" is
**never named "shadow mode" anywhere from now on**. In `$` (start command) it is
called **natural language mode** — the multi-agent form of `$`. All code, config,
env vars, CLI flags, docs, and parity entries use the new name. Old captures under
`raw/shadow-data/` keep their historical path (a later pass may rename them); all
new data and all forward references use the new name.

**Mode semantics.** `$` has a mode, routed by **global config** (no per-call flag
required):
- **Default mode (unchanged).** `$ <input>` keeps start command's defaults: the
  input runs as a real shell command and pattern recognition (substitutions /
  aliases) is enabled. **All previously working code is preserved.**
- **Natural language mode.** `$ <input>` treats the input as **natural language
  only** and passes it **directly to the agents** (Formal AI first, then Qwen). The
  **shell contract no longer works** in this mode (the input is not executed as a
  shell command). Pattern recognition is **disabled** (the input is not a command,
  so command-pattern rewriting would corrupt it). Natural language mode is meant to
  be comfortable for developing Formal AI.

**Execution order.** Parallel vs sequential must be **configurable**, and
**sequential is the default**: Formal AI answers first, then Qwen double-checks the
same task. Parallel is opt-in for operators who want both at once.

**Request timeout.** Raised from 30 s to **5 minutes (300000 ms)**, configurable via
env / config file; a single value applies to both targets. The old 30 s bound aborted
qwen (~19 s baseline) on complex tasks, leaving the comparison partial. (Resolves the
R-J infra note above.)

**Queue.** Tasks must be able to be **put in the queue of execution in any place** in
multi-agent mode.

**Naming scheme (decisions, adjustable).**
- Files: `natural-language-mode.js`, `natural-language-config.js`,
  `natural-language-cli.js` (were `shadow-*`); tests renamed to match.
- CLI flag: `--natural-language` (was `--shadow`); the global config is the primary
  router, the flag is an optional override.
- Config file: `~/.config/start-command/natural-language.json` (was `shadow.json`).
- Env prefix: `START_NL_` (NL = natural language): `START_NL_MODE`,
  `START_NL_TARGETS`, `START_NL_LOG_DIR`, `START_NL_TIMEOUT_MS`,
  `START_NL_FORMAL_AI_BASE_URL`, `START_NL_QWEN_BASE_URL`.
- JS identifiers: `runNaturalLanguageMode`, `loadNaturalLanguageConfig`,
  `maybeRunNaturalLanguageMode`.

**Interpretation note (patterns).** The requirement "in natural language mode
[$ command patterns] should be disabled, but by default … enabled" is read as:
patterns are **enabled by default** (default shell mode) and **disabled in natural
language mode**. Recorded here so it does not recur.

### R-L — (2026-12-14) Fast iteration tooling, requirements recording, and the undelivered backlog

This addendum records what is still undelivered as of 2026-12-14, the standing
guidelines that always apply, and the new user requirements stated on
2026-12-14. It follows the same deduplicated, concisely rephrased style as the
addenda above.

#### Undelivered requirements as of 2026-12-14

- [ ] Formal AI server hot reload via a bun `watch serve` script plus a global `bin`
      entry in `package.json` — **in progress this iteration**
- [ ] formal-ai global `bin` entry so the package can be linked into global
      `node_modules` from the repository — **in progress this iteration**
- [ ] formal-ai CI native type and lint jobs failing on a checkout flake (curl
      error 28 and bad pack header during partial clone); needs a workflow retry or
      a throttle fix
- [ ] start-repo prettier bump from 3.10.2 to 3.10.3 across `js/package.json`,
      `package-lock.json` and `bun.lock`, plus the `rust/tests/regression_265.rs`
      parity change
- [ ] start-repo parity errors for the `execution-control`, `execution-resume` and
      `status` features via `parity/features.json`
- [ ] The Formal AI prompt-support backlog, fixed **smallest-first**:
      `program_gap:no_complete_seeded_family`; "expression could not be parsed";
      fabricated statement-audit exit 127; composed shell command suggestions
      instead of executing; `EditToolUnavailable` because natural-language mode
      offers no edit tool; and multi-file-edit refusal
- [ ] The goal: Formal AI **matching or exceeding Qwen with no gap** in the recorded
      log, once the handoff trace carries real completed work

#### Standing guidelines that always apply

- Every action goes through the `s` or `start` command; there are no direct file or
  shell tools for own work. The only exception is manual work after a confirmed `s`
  failure in the conversation log.
- Never use background shell commands: every command stays foreground, and `s` runs
  use a 24-hour shell timeout.
- At most 3 `s` or `start` commands in parallel.
- Task text inline, avoiding shell-hostile characters.
- JS-first, bun-first and ES-modules-first across all three repos (dss, formal-ai,
  start) per D77 and D78.
- One agent pushes, and never push while earlier runs for the same branch are queued
  or in progress.
- Preserve commit history and raw CI logs; no force-push of formal-ai history
  without explicit go-ahead.
- The golden capacity factor stays at 0.32, and frozen fixtures stay frozen.
- Agents edit one file per request, with per-file scoped tasks.
- Formal AI executes first and Qwen double-checks; failed runs are kept as the fix
  backlog, and fixes prefer generalization.
- The operational mode is called **natural language mode** — never "shadow mode"
  (R-K).

#### New user requirements of 2026-12-14

The user asked for:

- **Tooling updates in the `package.json` of both formal-ai and start-command** so
  each is easily globally installed pointing at its repository, with changes
  applying immediately on the next `s` or `start` invocation — including hot
  reloading of the Formal AI server without a manual restart.
- **Recording of all user messages and all new requirements** in all relevant
  places.
- **A markdown summary in the Formal AI pull request** of all requirements not yet
  delivered and all guidelines that always apply.
- **Relax requirements a bit** to be less wrong and less strict, while continuing
  autonomously without asking questions.
- **Fix all CI/CD**, including preexisting failures and Windows flakes,
  autonomously.
- **Pass Formal AI output to Qwen** through the global config handoff trace, which
  is verified wired and enabled.
- **Fix at least one smallest prompt-support issue per iteration**, using smaller
  tasks.
- **Use up to 3 parallel foreground `s` commands** while recording every task and
  working the failure backlog smallest-first.

### R-M — (2026-12-14) Summarization chaining + the task queue as a standing requirement

This addendum records two new requirements from user messages seq 71581 and
71582. It is purely additive: no existing line above is changed.

#### Summarization chaining

- Regular agents keep printing their full agentic output, which already works
  well. When **summarizer agents are chained to the end** of an `s`/`start` agent
  sequence, the **final output of the command is replaced by a summary**.
- The **full trace must still be available in a log file** whenever it is needed;
  summarization replaces only the CLI output, never the recorded trace.
- **The link to the full log is always printed** by the `s`/`start` command, so
  the complete output is one click away even when only the summary is shown.
- When any summarizer is chained, **nothing is printed in the CLI until the last
  summarizer decides the shape of the final output** — no intermediate streaming.
- Motivation: smaller command output means less context consumed and faster
  iteration.
- Once chaining is implemented it is **enabled globally**, so Formal AI is taught
  not only to solve tasks but also to produce good summarizations; if a summarizer
  adds nothing (no statements or arguments changed), the summarization algorithm
  stops improving for that specific task.
- First implementation attempt: chain 2 extra agents into the `s`/`start`
  sequence, summarizing the output of the first 2 agents that executed the
  microtask (Formal AI summarizes first, Qwen summarizes for 3-agent output),
  keeping content that must be read completely intact while commands and similar
  noise are summarized away.

#### Task queue in the pull requests

- **Keep a queue of tasks in markdown documents in the Formal AI pull requests**:
  all undelivered requirements plus the standing guidelines that always apply must
  be recorded in markdown and updated as work lands.
- The queue file is
  `docs/development-log/2026-12-12-orchestration/TASK-QUEUE.md`, maintained
  smallest-first with status markers, and carried in the pull requests together
  with this requirements tracking document.

### R-N — (2026-12-14) Parallel limit raised from 3 to 4 foreground `s`/`start` commands

- The user raised the parallel limit to **up to 4 `s` or `start` commands in the
  foreground** (from 3). Verbatim source, user message seq 71742: "Use up to 4
  s/$/start commands in foreground to continue with updated vision autonomoustly
  (no question asked, I will correct you if I see something wrong)."
- This **updates the standing guideline** that always applies — "At most 3 `s` or
  `start` commands in parallel" — and the 2026-12-14 requirement to use up to 3
  parallel foreground `s` commands. Both earlier 3-command statements are left
  untouched as the record of what was said at the time; **4 is the current ceiling**.
- Nothing else changes: commands stay foreground only (no background shell
  commands, 24-hour timeout), and every command is recorded in the task queue.

### R-O — (2026-12-14) Plain-text default summary, configurable prompts, and prompt recording

- **Plain text by default.** The final summary should be plain text for now, with
  no markdown, and there is no timeline spine — that makes every line **two
  symbols shorter**. Verbatim source, user message seq 71988: "We also can prefer
  summary in plain text for now, with no markdown, make sure we do that by
  default."
- **Configurable summary format.** The plain-text choice is the default but must
  stay configurable for the future, so the summary format can be changed later
  without code edits.
- **Configurable agent system prompts.** The system prompts of both the **executing
  agent** and the **summarizing agent** must be configurable, so that when an agent
  is asked to summarize it summarizes the way the system prompt defines. This
  applies to **both Formal AI and Qwen**.
- **Prompt recording must be verified.** Double check that Formal AI collects data
  correctly: not only the **task prompts** but also the **summarization prompts**
  must be recorded for **both Formal AI and Qwen**.
- **Everything committed and pushed.** All uncommitted changes must be committed and
  pushed in all pull requests, so the record itself is always up to date.

### R-P — (2026-12-14) Recursive map-reduce summarization for large contexts

- **Recursive map-reduce for large content.** When content for summarization is
  large, it must be handled by **recursive map-reduce**: split the content into
  **2, 4, or 8 parts** at **whole message and command boundaries** so no content
  is broken in the middle, summarize each part recursively, and join the
  summaries recursively.
- **Default algorithm for large contexts.** This is the **default algorithm**, so
  the summarization agent should never fail on large contexts.

### R-Q — (2026-12-14) Layered summarization, agent-commander integration, configurable CLI, and correct token estimation

- **Single closing line in the final summary.** The summary ends with exactly one
  line added by our command: the folder where all logs are written, including the
  **full CLI output log** (seq 72279).
- **Summarization is layered, and the full CLI output logs are the source.** Two
  agents' CLI output are written to the log folder; the Formal AI summarization is
  generated from the 2 agents' CLI output, then the Qwen summarization is
  generated from the 2 task agents plus the Formal AI summary (seq 72279). The
  full CLI output logs are the summarization source.
- **Layered fixing with boundary lines.** Summarization is layered so that **each
  next agent can fix the work of previous agents**, with **boundary lines
  marking what each summarizer receives** (seq 72279).
- **Agent-commander integration.** The `s` command controls agents via
  **link-assistant/agent-commander**, using **link-assistant/agent** by default;
  gaps in those repositories must be **reported**, while **workarounds are
  implemented** locally.
- **Configurable agentic CLI tool.** The agentic CLI tool itself must be
  **configurable per target**, such as `claude`, `codex`, `opencode`, or `agent`.
- **Arbitrary agent stacks.** Any number of agents can be stacked in the flow;
  **Formal AI + Qwen is the current local configuration** (seq 72281).
- **Docs examples for all configurations.** Docs must include examples of how to
  use all configurations (task-only agents, task + summary agents, and so on), so
  our experience is recorded in docs (seq 72281).
- **Smallest fixes first.** Formal AI fixes start with the **smallest prompts in
  size** and the **smallest Qwen log examples in size**, so we start with the
  easiest fixes and grow from there (seq 72282).
- **Token and context estimation.** Token sizes and context limitations of the AI
  models in our configuration must be estimated correctly, so we can **correctly
  decide how to split the summarization source** (seq 72284, 72285).

### R-R — (2026-12-14) Log accumulation fix, push blocker diagnosis, and agent-commander routing fix

This addendum records three findings from the orchestration run: where the
development logs actually accumulate, why the pending commits cannot be pushed,
and how agent-commander routing was fixed for the Qwen context overflow. It is
purely additive: no existing line above is changed.

#### Log accumulation fix — `prDir` must point at the formal-ai dataset directory

- The development-log accumulation step resolves its target directory from a
  **`prDir`** value. When `prDir` did not point at the formal-ai dataset
  directory, captured logs (task output, failed runs, agent conversations) were
  written somewhere other than the tracked dataset and were therefore not
  accumulated into the dataset used by the orchestration work.
- **Fix:** `prDir` must point at the **formal-ai dataset directory**, so every
  capture lands inside the dataset that is committed and carried in the pull
  request. This is the same accumulation path required by R-A (record all failed
  and successful Formal AI conversations and Qwen conversations) and R-J
  (`docs/development-log/2026-12-12-orchestration/raw/shadow-data/`).
- Consequence if it regresses: logs look like they are being collected while the
  dataset stays empty, and the gap analysis in R-J silently loses its inputs.

#### Push blocker diagnosis — `gh` credential helper hangs on a missing token + broken D-Bus keyring

- Pushing the pending commits to `origin` fails because the **`gh` credential
  helper hangs** instead of returning credentials. Two causes were diagnosed:
  - **No token available.** There is no usable GitHub token in the environment or
    in the git credential configuration, so the helper has nothing to supply and
    blocks waiting on an interactive login prompt that never gets answered.
  - **Broken D-Bus keyring.** The helper's secret storage path is unusable on this
    host — the **D-Bus session/keyring is broken**, so even a stored token cannot
    be retrieved; the call stalls rather than failing fast.
- Net effect: the push never authenticates. Any attempt with the `gh` helper is
  expected to hang (no fast error), which is why a **credential-free attempt must
  be made and the exact error reported** rather than left hanging.
- Remedy (when a credential becomes available): set an explicit token via
  environment or `git config credential.helper`, or disable the broken keyring
  path so the helper fails fast instead of hanging. Until then the commits stay
  local and are reported as blocked.

#### Agent-commander routing fix — Qwen context overflow

- Routing through **link-assistant/agent-commander** (per R-Q) previously
  forwarded the full accumulated context to the target agent. For **Qwen** this
  exceeded the model's context limit, producing a **context overflow** and a
  failed or truncated answer — which then looked like a Formal AI capability gap
  in the comparison data.
- **Fix:** the agent-commander route now sizes and splits the payload so it stays
  within the target agent's context budget, reusing the recursive map-reduce
  split rule from R-P (split into 2, 4, or 8 parts at whole message and command
  boundaries, summarize each part, join the summaries). This relies on the
  correct token and context estimation recorded in R-Q, which is what decides the
  split.
- Effect: Qwen returns a usable answer instead of overflowing, so the R-J
  comparison reflects real gaps in Formal AI rather than a routing defect. Gaps
  found in agent-commander remain **reported upstream** while the local
  workaround stays in place, as R-Q requires.
