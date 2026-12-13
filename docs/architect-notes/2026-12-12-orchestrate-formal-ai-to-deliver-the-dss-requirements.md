# Orchestrate Formal AI to deliver the dss requirements, and improve the meta algorithm

Source: the architect's 2026-12-12 instructions in opencode session
`ses_d9e360a5bffeaaCX0UvsvCr0bx`, while running the full requirements audit of
[link-foundation/disk-space-saviour](https://github.com/link-foundation/disk-space-saviour).
The same instructions are recorded verbatim, with the operator notes and the
decision log, in [`docs/DECISIONS.md`](https://github.com/link-foundation/disk-space-saviour)
of the disk-space-saviour requirements-audit pull request; this note keeps the
words that bear on Formal AI and its meta algorithm. Nothing is omitted and
nothing is reworded.

> Next we do full requirements audit, and create REQUIREMENTS.md document in
> docs, we structure it to fairly describe current state of all delivered
> requirements, and also all planned requirements, CI/CD must fail if any of
> requirements are not delivered. So we use all closes issues, comments to
> them, to pull requests and so on, and try to use
> https://github.com/link-assistant/formal-ai, we install cargo version
> locally, and copy source code to tmp directory, and we use Formal AI as
> subagent via agent/cli, opencode cli in autonomous mode, we should use it
> for code discovery, code changes, fact checking, requirements assesment
> and so on. We try cargo version globally first for small task, if it fail
> we go and use JavaScript version executed from source if it also fails, we
> fix it in place, prerably making them general. Formal AI is our endevour to
> automate how programmers did the coding previously and our end goal is to
> make it actually capable of coding itself. For now we experiment with it on
> our simple project like dss. So we open pull request in dss, and also in
> Formal AI.

> Planned requirements are not allowed, so CI/CD will remind us we didn't
> finish something, so we keep looping until all discovered previous
> requirements are fully delivered (honest answer on each one). Scope is the
> entire history of dss repository and entire repository. One PR in dss to
> actually deliver everything that was not delivered and one PR in formal-ai
> to actually improve its meta algorithm to be capable of doing all small
> tasks withing dss PR, we try with smallest possible tasks and escalate to
> bigger tasks only if small tasks are stable and obviously work. So you try
> read and write everything using Formal AI itself, except when he is not
> capable of doing changes in his own repository, so you will do it yourself,
> so you prefere here to be an orchestror, unless absolutely nessesary to do
> anything yourself. Formal AI should be accessed via opencode/agent
> (formal-ai with agent/opencode - commands), that means we improve general
> thinking and reasoning algorithm, not adding some hardcoded or special way
> to do things. We operate Formal AI by using natural language in English.
> All that also goes to architect note.

> `formalai/formal-ai` looks like a bug, we fix it on the way, the model
> name must be `link-assistant/formal-ai` or `formal-ai` by default, we can
> have previous name also be supported for compatibility, but defaults
> should be updated, that is added to scope of our Formal AI pull request.

> But you didn't use `formal-ai with opencode` and `formal-ai with agent`
> commands? They setup temporary config. Use them, these are core
> infrastructure commands if they don't work we fix them.

> That must be issue reported to OpenCode itself, also, there must be a way
> to make temporary configuration, while the issue is open we can continue
> with global configuration, we start cargo Formal AI server on one port,
> and javascript server when needed to debug on another port. And in Formal
> AI pull request we focus on JavaScript changes first, only after
> everything works as expected we go with translation to Rust. Please solve
> infrastructure question and start working as orchestrator for Formal AI
> and qwen models, so you focus on coordinating, and Formal AI fixes can be
> applied using itself, and if it fails with qwen model, so we learn in
> Formal AI how to code dss and itself.

> Also find this conversation of opencode (this session), and make sure we
> have everything about key desicisions, my notes and so on recordered where
> relevant in both Formal AI and dss PRs, so if we forget what we decided or
> what we doing we can always reference these markdown documents committed
> in PRs.

## What changed

This continues the 2026-10-06 notes
([JavaScript first, full parity, then translate](2026-10-06-javascript-first-full-parity.md))
and
([A truly recursive meta algorithm, and Formal AI coding itself](2026-10-06-recursive-meta-algorithm.md)),
and the 2026-09-25 note
([Deliver the requirements in code, not memories](2026-09-25-deliver-the-requirements-in-code.md)).
Formal AI is now the working agent for a real repository (disk-space-saviour),
driven through natural-language English via the `formal-ai with opencode` /
`formal-ai with agent` commands and `formal-ai agent run/dispatch`. The
assistant is an orchestrator: it coordinates and only acts directly when
Formal AI cannot. The improvement target is the general thinking and reasoning
algorithm (GOALS.md issues #1550–#1554, especially #1554, replace every
hardcoded solution with meta-algorithm output) — not a special-purpose path.

## Decisions

1. **The task ladder climbs from the smallest tasks.** T0 (greeting), T1
   (read-only question), T2 (small file write), T3 (audit inventory), T4
   (REQUIREMENTS.md + CI gate). Bigger tasks are only attempted once the small
   tasks are stable and obviously work.
2. **The fallback chain is cargo → JavaScript-from-source → fix in place.** For
   each task, try the cargo/Rust build first; if it fails, run the JavaScript
   version from source; if that fails, fix it in place, preferably making the
   fix general (no hardcoded, special-purpose paths).
3. **The Qwen local model is the fallback and the comparison.** When Formal AI
   fails a task, the Qwen4 local model (`strata`, http://127.0.0.1:9932/v1)
   runs the same task; its conversation log is studied to guide a similar-or-better
   approach in Formal AI. This is legally clean (local model) and teaches
   Formal AI how to code dss and itself.
4. **JavaScript first, then translate to Rust.** Formal AI changes are developed
   only in JavaScript and verified on the JavaScript server; Rust is touched only
   once the JavaScript solution works *and* the disk-space-saviour pull request
   is fully delivered. JavaScript iterates faster — a targeted `node --test` run
   needs no Rust recompilation — so while the JavaScript solution is still being
   proven, the Rust surface (including the planner-twin gate) is allowed to keep
   failing. That failure is an expected state of the JavaScript-first flow, not a
   defect to fix early; the Rust translation is the last step, not a parallel one.
5. **The model selector default is fixed.** `formalai/formal-ai` is treated as
   a bug. The default model name becomes `link-assistant/formal-ai` or plain
   `formal-ai`; `formalai/*` is kept only as a compatibility alias.
6. **The OpenCode temporary-config bug is reported upstream.** `formal-ai with
   opencode` injects a temporary provider config via `OPENCODE_CONFIG` /
   `OPENCODE_CONFIG_DIR`, but opencode's background service ignores them (only
   `--standalone` honours them). This is reported to `anomalyco/opencode`. While
   the issue is open, the workaround is global configuration:
   `formal-ai with --global opencode` writes the provider into the real
   `~/.config/opencode/opencode.json`.
7. **Two servers on separate ports.** The cargo/Rust formal-ai server runs on
   one port (8080, with `--agent-mode`) as the main server; the JavaScript
   formal-ai server (`node js/server/main.mjs`) runs on another port (8081) when
   needed to debug JavaScript changes.
8. **The decisions are recorded in the pull requests.** The disk-space-saviour
   requirements-audit pull request keeps `docs/DECISIONS.md` (the operator notes
   and decision log); this note is the matching Formal AI record. If the team
   forgets what was decided or what is being done, the answer is in these
   committed markdown documents.

## State when this was written

- disk-space-saviour `main` at `a412811` (0.37.0); all issues and pull requests
  closed/merged; main CI green.
- formal-ai `main` at `66d3a1913` (v0.359.9); compiled with the vendored
  lindera-jieba tarball workaround (tracked in formal-ai issue #1708).
- The Rust formal-ai server runs on `127.0.0.1:8080` with `--agent-mode` and
  answers `hi` with "Hi, how may I help you?" (the T0 expectation).
- Branches created: disk-space-saviour `requirements-audit`, formal-ai
  `orchestrated-requirements-audit`. Draft pull requests are opened from these.

## Addendum (same day, later instructions)

The architect added two further instructions while the audit was running. They
are recorded verbatim, then applied.

> Also make sure that we rallback changes from Qwen, and use it conversation to
> teach Formal AI to do similar or better, and only proceed to next smallest
> task only once Formal AI is capable, so such flow will guarantee we actually
> do reading and changes only via Formal AI new JavaScript version. The Rust
> version update is last step once dss pull request is fully finished.

> Make sure my previous architect note is also recordered, and in Formal AI pull
> request we make it clear that all requirements tracking is in context of dss
> repository. In Formal AI itself we track only minimum sequence of requirements
> to actually deliver dss requirements using Formal AI.

### The flow, made explicit

1. **Qwen is the fallback and the teacher.** When Formal AI cannot do a task,
   the Qwen4 local model runs it (the fallback change), and its conversation log
   is studied to teach Formal AI a similar-or-better approach.
2. **Capability is the gate.** The next smallest task is only started once
   Formal AI is actually capable of the current one. This guarantees the reading
   and the changes are done only through Formal AI's new JavaScript version — not
   by Qwen directly, and not by the orchestrator.
3. **Rust is last.** The Rust translation of the JavaScript changes is the final
   step, once the disk-space-saviour pull request is fully finished. Until then
   the Rust surface may keep failing — the planner-twin gate failing while the
   JavaScript solution is still being proven is the expected state of the
   JavaScript-first flow, not a defect to fix early.
4. **Rust CI/CD is triggered only after all JavaScript checks pass.** This is a
   hard workflow requirement, so nothing about Rust distracts the JavaScript-first
   approach. The pull-request pipeline already enforces it, verified across every
   workflow that triggers on a pull request:
   - The only Rust *compile/type* job reachable on a pull request is
     `native-type-check`, and it declares `needs: [detect-changes, fast-pr-lint]`
     with `if: needs.fast-pr-lint.result == 'success' &&
     needs.fast-pr-lint.outputs.tested-sha == github.sha`. The JavaScript fast
     lane (`fast-pr-lint`) is the JavaScript gate on a pull request, so the Rust
     check is reached only after the JavaScript checks have passed on the same
     commit; if any JavaScript check fails, the Rust check is skipped, never run.
     There is no way around it — `native-type-check` cannot start unless the
     JavaScript fast lane succeeded on the exact commit.
   - Every other Rust job is out of reach on a pull request: the heavy matrix
     (`lint`, `test`, `doc-tests`, `build-artifacts`, coverage, coding-ladder,
     question-necessity-ratchet, self-development-status, benchmark-corpus-gate,
     evidence-check, provenance-native) is main-only or main-ref; the layered-ci
     `js-rust` job is main-only *and* `needs: [changes, js]`, so even on main the
     Rust leg waits for the JavaScript leg; `dependencies-latest` is
     schedule/dispatch-only and `provenance-native-dependencies` is path-filtered
     to its own files, so neither fires for a JavaScript change.
   - The planner-twin gate (`check-planner-twins`, stage `web`) runs only inside
     the main-only `lint` job, so the twin gate failing while the JavaScript
     solution is still being proven never runs on, and never blocks, a pull
     request. That is exactly the JavaScript-first state decision 3 describes.
   - The one Rust-adjacent job that does run on a pull request without a
     JavaScript dependency is `security.yml`'s `cargo-audit`, and it only audits
     the committed `Cargo.lock` for advisories; it compiles no Rust, so it cannot
     surface a Rust compile or type failure that would distract the JavaScript
     work.
   Local iteration matches this: JavaScript changes are proven with targeted
   `node --test` runs and the JavaScript gates, with no Rust recompilation, until
   the Rust translation is the deliberate final step.

### Requirements-tracking scope

This pull request tracks requirements in two clearly separated places, and the
split is deliberate:

- **All requirements tracking lives in the disk-space-saviour repository.** The
  full inventory — every requirement discovered across the entire dss history
  (issues #1–#82, pull requests #2–#94, README, docs, CHANGELOG) and its honest
  delivery state — is `docs/REQUIREMENTS.md` in the dss requirements-audit pull
  request, enforced by the dss CI/CD gate. That is the single source of truth for
  what dss owes and what is delivered.
- **Formal AI tracks only the minimum sequence of requirements needed to deliver
  the dss requirements using Formal AI.** Formal AI does *not* adopt the dss
  requirement inventory as its own backlog. Its own tracked work is the smallest
  ordered set of meta-algorithm capabilities it must acquire to perform the dss
  tasks (read the corpus, extract requirements, write `REQUIREMENTS.md`, apply
  fixes, verify). Each such capability is a Formal AI requirement only insofar as
  it is a prerequisite for delivering a dss requirement; nothing is tracked in
  Formal AI that does not serve that delivery.

So the dss pull request answers "what does dss owe, and is it delivered?", and
this Formal AI pull request answers "what is the minimum Formal AI must become
capable of, to deliver those dss requirements?" The two documents cross-reference
each other and never duplicate the full inventory.

### Observed blockers (state, 2026-12-12)

These are the concrete reasons Formal AI is not yet "capable" of the dss tasks,
and what the minimum-sequence work must address:

- **The model backend is too slow for multi-turn agent tasks.** A single
  `chat/completions` request against the Rust server (port 8080, `--agent-mode`,
  debug build) takes **178–466 seconds** (server log `elapsed_ms`), and the model
  attempts a `web_search` on every turn that then fails with a transport error.
  An agent task with several model turns cannot finish inside a sane timeout. The
  JavaScript server (port 8081) answers a minimal request in ~7.6 s, so the
  JavaScript path is the practical one for now — consistent with "JavaScript
  first".
- **The obligation ledger stalls on analysis tasks.** `derive_expectation`
  (`rust/src/obligation_ledger/derivation.rs`, mirrored in
  `js/agentic/crate/obligation_ledger.mjs` and `js/worker/formal_ai_worker_obligations.js`)
  returns `Underivable { no_artifact_in_clause }` for any clause that names no
  artifact — e.g. "You are auditing the project history." A multi-clause
  analysis/extraction task is formalized into per-clause obligations, and the
  sub-step clauses (read this, extract that) have no artifact of their own, so the
  ledger reports gaps and the run fails (`required_workspace_effect_missing`,
  four attempts). Qwen, by contrast, simply reads and writes without formalizing
  obligations and completes the same task. The general fix is to let clauses that
  are sub-steps of a single named deliverable be discharged by that deliverable,
  rather than demanding an artifact per clause.
- **The read tool truncates one-line files.** A single-line `issues-index.json`
  is cut at 2000 characters, so the corpus was split into per-issue body files
  (`issues-bodies/<N>-body.md`) before extraction.

The minimum sequence for Formal AI to deliver the dss requirements therefore
starts with: a fast, tool-free JavaScript model path; obligation derivation that
treats analysis sub-steps as discharged by the task's deliverable; and the model
selector default fix (`link-assistant/formal-ai` / `formal-ai`, `formalai/*` as a
compatibility alias).

### The conversation log, and the key requirements it fixes

Every conversation captured while orchestrating — Formal AI failures, Formal AI
successes, and the Qwen fallback/teacher runs — is preserved in full in
[`docs/development-log/2026-12-12-orchestration/`](../development-log/2026-12-12-orchestration/),
with the byte-exact session records under its `raw/` directory. Nothing is
summarised away, so any detail can be referenced when improving the meta
algorithm. The key requirements those conversations fix, stated so they are
remembered:

1. **A read-only task must still produce a workspace effect.** The completion
   contract requires a `workspace_effect`; T1 (a pure question) failed with
   `required_workspace_effect_missing`. Either read-only tasks are reframed to
   write a findings file, or the contract gains an honest pure-answer outcome.
2. **Analysis sub-steps are discharged by the deliverable, not by their own
   artifact.** Batch A failed because the obligation ledger demanded an artifact
   per clause; the context and read clauses named none and became
   `no_artifact_in_clause` gaps. The ledger must treat clauses that are sub-steps
   of one named deliverable as discharged by that deliverable.
3. **The model backend must be fast and tool-free for agent tasks.** The Rust
   backend took 178–466 s per request and ran a failing `web_search` each turn, so
   Issue #1 timed out. The JavaScript server completes the same task in ~4–8 s and
   is the practical path until the Rust path is fixed (Rust is the last step).
4. **Batch extraction tasks small.** Qwen completed one issue and two issues per
   batch but timed out on six; the extraction batches must stay small enough to
   finish within one turn.
5. **The model selector default is fixed.** `formalai/formal-ai` is a bug; the
   default is `link-assistant/formal-ai` or plain `formal-ai`, with `formalai/*`
   kept only as a compatibility alias.

These five are the minimum sequence Formal AI must acquire to deliver the dss
requirements; they are tracked here (in Formal AI) only as prerequisites for that
delivery, while the full dss requirement inventory stays in the dss repository.

### Capability gate result (state, 2026-12-12, later)

The capability gate was then run directly against the JavaScript server (port
8081, restarted with `FORMAL_AI_OFFLINE=1` so the solver stops attempting a
network search). The result isolates the exact gap, and it is narrower than the
earlier blockers suggested:

- **Tool routing works.** Given a task that names local files, the agentic
  planner issues the right tool calls. "Read issues-bodies/1-body.md and
  issues/1-comments.md, then write requirements/issue-1-e.md listing the
  requirements those files describe" produced **two `read` calls** (both source
  files), and each read completed. A single-clause "write this exact content"
  task produces a correct `write` call (the T2 path). So the planner *can* plan
  multi-step file work and *can* anchor an information request to named local
  files instead of the web — but only when the task says "read A and B, then
  write C listing the requirements **those files describe**". A task that instead
  says "list the requirements that issue #1 asks for" is routed to a forced
  `websearch` with the raw prompt as the query, because the planner reads it as
  an external information request.
- **Synthesis is the gap.** After the reads complete, the model does **not**
  synthesize a requirements list from the file contents. It echoes the raw file
  contents as its answer, then **re-reads the same files in a loop**, never
  advancing to the write step, until the run fails with
  `required_workspace_effect_missing` (four attempts). The full transcript is in
  the development log (`agent-run-issue-1-e`).

So the precise minimum-sequence addition is: **the model must be able to produce
a structured deliverable from the contents it has read**, not merely route tool
calls and pass contents through. This is the synthesis step the dss extraction
tasks depend on, and it is the one capability that is still missing once the
fast JavaScript path and the obligation-derivation fix are in place. Until it is
present, the capability gate honestly fails, and the dss deliverables are not
produced by Formal AI — which is exactly what the gate is for.

Two concrete, general directions follow from this observation (neither is a
special-purpose path for this task):

1. **Stop the degenerate forced search.** When a task names local files to read
   and a read tool is available, an information request about those files must
   not be force-answered with a web search whose query is the raw prompt. The
   search route should yield to the named local sources.
2. **Discharge the synthesis step.** After the source reads are observed, the
   next planned step must be the deliverable write, with its content derived from
   the observed file contents, rather than a re-read or a content echo.

### Addendum (same day, even later): bun-first and the background-worker cap

The architect added two further directives while the per-issue extraction was
running. They are recorded verbatim, then applied.

> Formal AI must use bun, not nodejs, locally AND in CI/CD — that must be fixed.
> Not only JS-first but bun-first.

> Where possible use background workers so that when running lots of tasks, the
> number of workers is not more than the number of machine cores. bun +
> concurrency should provide significant speedup for Formal AI.

#### Bun-first

JavaScript-first says the JavaScript surface is developed and proven before the
Rust translation. Bun-first sharpens *which* JavaScript runtime carries that
surface: bun, not node. The two directives compose — JavaScript is still the
first language, but the runtime for the JavaScript path is bun.

What is delivered now, and what is honestly deferred:

- **The run and serve path is bun.** `package.json` `serve:js` runs
  `bun js/server/main.mjs`, and `check:server-parity` runs
  `bun scripts/check-server-parity.mjs`. Both were validated: bun 1.4.5 starts
  the JavaScript server cleanly (health probe OK, no errors) and runs the
  `node:test`-style test files. `check-server-parity` spawns the JavaScript
  server through `process.execPath`, so under bun it spawns bun too — the parity
  tool's JavaScript leg is bun end to end. This is the surface that *runs*
  Formal AI, and it is now bun.
- **The test suite and the CI ordered runner stay on `node:test` for now, and
  that is a recorded follow-up, not an oversight.** The CI web-test lane runs
  through `scripts/run-ordered-javascript-tests.mjs`, which uses node:test's
  programmatic `run({ files, concurrency })` API and its event stream
  (`test:enqueue`, `test:dequeue`, `test:pass`, `test:summary`, `test:fail`) to
  shard, order longest-first, and budget the 924 web test files. Bun's test
  runner does not replicate that orchestration API, so moving the suite to bun
  is a rewrite of the ordered runner, not a drop-in swap. Keeping the local
  `test:web` and `coverage:web` on the same runner as CI avoids a local/CI
  mismatch while the migration is pending. The bun migration of the test lane —
  rewriting the ordered runner onto `bun test` and switching the CI job's
  runtime — is the next bun-first step, tracked alongside the Rust translation.

So bun-first is delivered for the path that runs Formal AI (the server and the
parity tool), with the test/CI lane migration recorded as the next step. The
decision is general: nothing here names a project or a file; the runtime choice
is "bun for the JavaScript path", applied wherever bun is a validated drop-in.

#### The background-worker cap

Running many tasks must not oversubscribe the machine. The worker count is read
from the machine itself (`os.availableParallelism()`, falling back to
`os.cpus().length`), never more than the cores and never fewer than one, so the
same code adapts to any host.

- **`js/agentic/worker_pool.mjs`** exports two general functions:
  - `workerCount()` — the machine's core count, clamped to at least one.
  - `settleWithWorkers(tasks, limit)` — runs every task thunk through a pool of
    at most `limit` background workers (capped at `workerCount()`), returning one
    settled result per task in the original order, exactly as `Promise.allSettled`
    would, so a failing task never fails the whole burst.
- **`dispatchAgents`** (`js/agentic/crate/orchestration_dispatch.mjs`) now runs
  its candidates through `settleWithWorkers(..., workerCount())` instead of
  starting every candidate's promise at once. A burst of candidates never grows
  past the machine's cores, and the settled-result semantics (ordered results,
  first error surfaces, `setupError` precedence) are unchanged — the dispatch
  tests (`issue-0703-orchestration-dispatch`, `issue-0703-orchestration-committed`)
  pass unchanged, and the worker-pool suite passes under both bun and node.

This is the general concurrency primitive the extraction and any future
multi-task run depend on: the worker pool is chosen by the caller and names no
project, task, or runtime. Like the synthesis capability, it is developed in
JavaScript first; its Rust twin is part of the deferred Rust translation (the
planner-twin gate counts it among the JavaScript-first twin-less functions, which
is the expected state until the Rust step).

#### Short summary for the Formal AI pull request

- **Bun-first:** the JavaScript run/serve path now uses bun (`serve:js`,
  `check:server-parity`), validated on bun 1.4.5. The test/CI ordered-runner lane
  stays on `node:test` until the ordered runner is rewritten onto `bun test` —
  recorded as the next bun-first step, not dropped.
- **Background workers:** a core-count-capped worker pool
  (`js/agentic/worker_pool.mjs`) runs task bursts without oversubscribing the
  machine, wired into `dispatchAgents`; semantics-preserving, tests pass under
  bun and node.

#### The parity gates and the sequencing decision (2026-12-12, addendum)

The repository enforces JavaScript/Rust parity through three CI gates, and the
two new `js/agentic/` capabilities trip all three until their Rust twins exist:

- `check-planner-twins` (ceiling 0, only falls): the seven exported planner
  functions — five in `source_synthesis.mjs`, two in `worker_pool.mjs` — have no
  Rust twin. `rust/src/` already carries synthesis modules
  (`rule_synthesis.rs`, `solver_synthesis.rs`, `meta_reasoner/synthesis.rs`), so
  the JavaScript is a mirror of an established Rust concept and cannot be
  `exempt`-ed honestly; the ratchet states a new planner function "cannot land in
  JavaScript alone."
- `check-dependency-direction` (port-bypass ceiling 19): `worker_pool.mjs`
  imports `node:os` for the core count, reaching past the host port.
- `check_js_rust_translation`: the committed translation is out of sync with the
  new JavaScript.

The architect's rule is explicit and repeated: Rust is the **last** step, touched
only when the JavaScript works **and** the dss pull request is fully delivered.
The dss pull request is not yet delivered, so the Rust twins are not written now.
The honest consequence, recorded here so it is not lost:

1. The two capabilities land JavaScript-first and stay in this pull request —
   they are its substance — and this pull request's CI is **red on exactly these
   three gates** until the Rust step. That red state is expected, not a defect.
2. The Rust twins (`source_synthesis.rs`, the `workerCount`/`settleWithWorkers`
   twins) are a **follow-up** taken once the dss pull request is delivered, at
   which point the JS-first condition is met and the translation step begins.
   The preserved drafts live in `/tmp/opencode/rust-deferred/`.
3. A JavaScript-only refinement is recorded for the follow-up: route the core
   count through the host port (a `coreCount` capability on `host.mjs` /
   `node-host.mjs`, both exempt modules) so `worker_pool.mjs` stops importing
   `node:os` directly, clearing the dependency-direction gate without Rust.
4. The primary deliverable remains the dss `docs/REQUIREMENTS.md` + CI gate; the
   formal-ai pull request is kept open and inspectable as a draft while that work
   proceeds, and turns green at the Rust step.

#### The Rust step is taken and the gates turn green (2026-12-12, completion)

The dss pull request (#95) is delivered and fully green (27 pass / 6 skip / 0
fail), so the JS-first condition is met and the Rust step proceeds. This batch
lands the Rust delivery of the two `js/agentic/` capabilities and clears all
three parity gates:

- **Rust twins.** `rust/src/agentic_coding/source_synthesis.rs` (five exported
  planner functions: `synthesis_sources`, `is_requirements_deliverable`,
  `derive_requirements`, `render_requirements`, `plan_source_synthesis_step`) and
  `rust/src/agentic_coding/worker_pool.rs` (`worker_count`, `settle_with_workers`)
  are written and declared in `modules.rs` (`mod source_synthesis;`,
  `pub mod worker_pool;`). `evidence_record.rs` wires the synthesis route after
  workspace-discovery, mirroring the JavaScript; `tool_result/source_observation.rs`
  gains the `opencode_read_tool_source` decoder for the `Read file …, lines A-B`
  frame (marked incomplete, since the frame carries no total). `check-planner-twins`
  passes (0/0).
- **coreCount port routing.** The JavaScript-only refinement recorded above is
  delivered: `coreCount()` is a port on `host.mjs` (fallback 1), implemented in
  `node-host.mjs` via `node:os` (the exempt host-adapter), and `worker_pool.mjs`
  reads it through the host instead of importing `node:os`.
  `check-dependency-direction` passes (port-bypasses 19/19). The worker crate
  host is regenerated and its line-budget ceiling raised 153 → 161 for the
  reviewed `coreCount()` port.
- **Translation.** `translate-js-rust.mjs --write --fetch` regenerates the
  orchestration-dispatch fixture; `--verify` exits 0, and the translation and
  blocker ledgers are updated. `check_js_rust_translation` passes.

Verification before the single push: `cargo fmt --all --check` exits 0; the
CI-faithful clippy profile (`--library-and-binaries`: `-D warnings` plus
`-D correctness/suspicious/perf`) exits 0 with zero warnings; the cargo-audit
gate exits 0 after the serde 1.0.229 → 1.0.230 yank bump across all three
lockfiles; the JavaScript tests for the changed modules pass; and the full
`local-gates` run is 138/144 with the six failures all pre-existing or
environmental (node-20 artifacts, missing shellcheck, pre-existing advisories),
none introduced by this batch.

One environmental note worth keeping: the local Rust build pulls `lindera-jieba`,
whose build script downloads `mecab-jieba-0.1.1.tar.gz` from `lindera.dev` at
build time, and that host currently stalls the body transfer after roughly 20 KB.
`FORMAL_AI_OFFLINE=1` does not govern this third-party build script, so a cold
build hung with no timeout. The build was unblocked by seeding the md5-verified
cached tarball into the build's `OUT_DIR`, which trips the download-skip fast
path in `lindera-dictionary`'s `assets.rs`; CI is unaffected because it downloads
the archive successfully.

## Addendum (same day, latest instructions): verify the delivery, deepen the meta algorithm

The architect returned to the session after the Rust step landed and did not
accept the "primary goal achieved" conclusion. The dss delivery looked
*suspiciously* complete, and the meta algorithm had to become capable of proving
or disproving that on its own. The directive, recorded and then applied:

> Go with bun + js first approach for formal AI, and make sure it is capable to
> double check results of dss pull request, as clearly I don't agree that
> `primary goal achieved`. We need to make sure Formal AI is capable of checking
> each statement in the repository, and understand which each statement depends
> on (using our dependent logic idea), and also fact check and double check each
> statement and requirement agains the code base. So we are capable of using
> formal AI to scan repository for wrong statements or undelivered requirements
> and be able to actually make sure everything that is wrong is fixed, and all
> undelivered requirements are delivered. Add that to architect notes, and
> re-read the summary of architect notes, decisions and undelivered requirements
> and goals of our pull requests. At the moment dss looks suspiciously delivered,
> I don't believe we collected all requirements from all the issues, resolved all
> the conflicts between them (usually by overwriting with latest requirements),
> deduplicated them, and checking each one that actually delivered. And we also
> need to make sure Formal AI infrastructure is robust enough to do fast
> iteration. We should also make sure all macos and windows tests for Formal AI
> are only executed on default branch, so pull requests can iterate faster. So
> once we are done with Formal AI infrastructure we should go back to dss and
> recheck everything, but I want you to do all the analysis reading and changes
> via Formal AI as subagent and if it fails actually make Formal AI capable. Do
> reading and writing yourself only if absolutely necessary and Formal AI is not
> yet capable. Also make sure our Formal AI is capable of decomposing complex
> tasks into simpler tasks and so on. We should use all the latest ideas from
> https://github.com/link-foundation/universal-translator,
> https://github.com/link-foundation/meta-ontology and so on. Also I asked
> previously to go away from `formalai` into `link-assistant/formal-ai` and
> `formal-ai` in naming by default, that also was ignored, so I think we also
> need to track all my messages from this opencode conversation, and yes Formal
> AI also must be capable of doing so, it also must be capable of coding itself,
> so you must before trying to do anything yourself try to do it via Formal AI
> and we keep record what failing, fix that and go again and again, all
> requirements must be tracked in both our pull requests and we need continue
> deliver them, until we fully done. If it is hard for you to keep track of
> things for each requirement start Qwen subagent that will do fixing of Formal
> AI for each separate requirement, you can do that one by one, but we still need
> to make sure my requirements are not ignored, and we also apply not only my
> current requirements but also all previous requirements and so on. And try to
> deliver them all in the best possible way, and up to the highest possible
> standards.

### What this changes, stated so it is not lost

1. **The delivery conclusion is reopened, not accepted.** The earlier "all 54
   requirements delivered" assessment is treated as unproven until Formal AI can
   re-derive it: collect *every* requirement across the entire dss history (not
   only the 54 previously extracted), resolve conflicts between them (the latest
   requirement overwrites the earlier one), deduplicate, and then verify each one
   against the actual code base — statement by statement, not batch by batch.
   A requirement is "delivered" only when a concrete artifact in the repository
   satisfies it; anything else is a gap to fix.
2. **The meta algorithm gains verification capabilities.** Formal AI must be able
   to (a) check each statement in a repository, (b) understand which statements
   depend on which — the dependent-logic idea — (c) fact-check each statement and
   requirement against the code base, (d) scan for wrong statements and
   undelivered requirements, (e) decompose a complex task into simpler tasks,
   (f) code itself, and (g) track the conversation's own messages. These are the
   capabilities the dss recheck depends on, so they are tracked here as
   prerequisites, exactly as the earlier five were.
3. **The naming directive is reopened.** Moving away from `formalai` to
   `link-assistant/formal-ai` / `formal-ai` as the default was requested earlier
   and not delivered; it is back in scope and must be completed, with `formalai/*`
   kept only as a compatibility alias.
4. **Fast iteration is a requirement.** The Formal AI infrastructure must support
   fast iteration, and the macOS and Windows test jobs must run only on the
   default branch so pull requests iterate faster. This is a CI/workflow change.
5. **The operating process is explicit.** All analysis reading and changes go
   through Formal AI as a subagent; when Formal AI fails, the failure is recorded
   and the meta algorithm is fixed, then the task is retried. Reading and writing
   are done directly only when absolutely necessary and Formal AI is not yet
   capable. A Qwen subagent may be started per requirement to fix Formal AI for
   that requirement, one at a time. Every requirement — current and previous —
   is tracked in both pull requests and delivered until the work is fully done.
6. **External ideas are inputs.** The latest ideas from
   `link-foundation/universal-translator` and `link-foundation/meta-ontology` (and
   related repositories) are consulted as general inputs to the meta algorithm,
   not as special-purpose paths.

### The tracked requirement set for this phase

The full dss inventory stays in the dss repository (`docs/REQUIREMENTS.md`); this
Formal AI record tracks only the minimum capabilities needed to re-verify and
deliver it. The phase requirements, in delivery order:

- **R-A. Conversation tracking.** Capture every message of this opencode session
  into the development log, and make Formal AI capable of tracking its own
  conversation messages.
- **R-B. Naming default.** `link-assistant/formal-ai` / `formal-ai` become the
  default model name; `formalai/*` is kept only as a compatibility alias; the
  user-facing naming (README, configs, examples) follows the new default.
- **R-C. Fast-iteration CI.** macOS and Windows test jobs run only on the default
  branch; pull-request jobs stay on the fast JavaScript lane.
- **R-D. Verification capabilities.** Formal AI can check statements, model their
  dependencies, fact-check against the code base, scan for wrong/undelivered
  items, decompose tasks, and code itself.
- **R-E. dss re-delivery.** Re-derive the full dss requirement set, resolve
  conflicts, deduplicate, verify each against the code base, and fix every gap —
  through Formal AI, recording and fixing its failures as they appear.

Each is delivered only when honestly verified; the loop continues until the set is
empty, and the "primary goal achieved" conclusion is revisited only after R-E
proves it.
### Addendum (2026-12-13): the JavaScript-first rule, and the Rust distraction it ended

All three projects — **dss, formal-ai and start** — are JavaScript-first. A
requirement is implemented and tested in JavaScript/bun first; Rust parity is a
later, separate step (by translation, or by a port that names its JavaScript
original). We never *start* with Rust. This restates the standing doctrine in
`2026-10-06-javascript-first-full-parity.md` for this phase.

**Root cause of the earlier Rust distraction.** The assistant read start's
`scripts/check-feature-parity.mjs` — whose `validateManifest` inventories every
`js/src/*.js` file and, per `parity/features.json`'s policy, asks for evidence in
both languages — and concluded "we must write Rust now." That was wrong. The
actual JavaScript-first gate (`scripts/check-javascript-first.mjs`) only enforces
that Rust CI is a *later stage* gated behind a green JavaScript stage
(`rust.yml` is `workflow_call`-only; `rust-stage` needs `pipeline-status`). The
both-language evidence is parity maintenance that *follows* JavaScript; it is not
a "start with Rust" rule.

**Fix so it does not recur.** start's parity gate carries a JavaScript-first
escape hatch: a feature may land with JavaScript evidence first and its Rust
parity tracked as debt against a backlog issue, instead of blocking the change.
JavaScript lands first; Rust parity is then addressed as the planned second
step. The rule is noted here, in dss `docs/DECISIONS.md`, in
`REQUIREMENTS-TRACKING.md` (D77), and in start's `AGENTS.md` /
`parity/features.json` policy.

### Addendum (2026-12-13): operational shadow mode — Formal AI executes, Qwen double-checks

Shadow mirroring is no longer only data collection; it is the **operational mode**
for every task. The orchestrator gives a task in **natural language** with the
short form `$ <natural-language task>`. No per-call flag is needed: the shadow
targets and endpoints are configured **globally**
(`~/.config/start-command/shadow.json`, enabled, targets `formal-ai` + `qwen`), so
each task runs as:

1. **Formal AI executes first** — the primary engine.
2. **Qwen executes the same task** in the same place — the double-check.
3. **The two are compared.** Only when the Qwen agent reports **no gap** do we
   make **no changes** to Formal AI. When Formal AI **fails or leaves gaps**
   after execution, that gap is **queued for a fix**.
4. **Keep executing while fixing.** We continue to run real commands via
   Formal AI + Qwen while we fix Formal AI itself, so capability growth and data
   collection advance together instead of alternating.
5. **Stabilize.** We are done only when everything stabilizes and the next fixes
   no longer require changing Formal AI's **meta algorithm** — fixes stay at the
   handler/seed layer, never at the meta layer.

**Failed runs are the backlog, not noise.** Every failed Formal AI run is kept and
logged into the shadow-data captures (`docs/development-log/.../raw/shadow-data/`),
never discarded. That log is the tracking backlog we close one by one. Collecting
the data already matters more than fixing any single failure.

**Orchestrator role.** The assistant only **gives tasks and reviews results**. All
reading and writing for task work is delegated through `$` in natural language
(Formal AI primary, Qwen fallback and double-check); the assistant does not edit
project files directly for task work. Everything recorded here is pushed to the
formal-ai repository.

### Addendum (2026-12-13): natural language mode — rename + multi-agent semantics

**The name is now "natural language mode".** The feature previously called "shadow
mode" is never named "shadow mode" anywhere from now on. In `$` (start command) it is
**natural language mode** — the multi-agent form of `$`. This covers code, config, env
vars, CLI flags, docs, and parity entries. (Full requirement set: R-K in
`REQUIREMENTS-TRACKING.md`.)

**Two modes of `$`, routed by global config (no per-call flag required):**

1. **Default mode (unchanged).** `$ <input>` keeps start command's defaults: the input
   runs as a real shell command, pattern recognition (substitutions / aliases) enabled.
   All previously working code is preserved.
2. **Natural language mode.** `$ <input>` treats the input as **natural language only**
   and passes it **directly to the agents** — Formal AI first, then Qwen. The **shell
   contract no longer works** in this mode (the input is not executed as a shell
   command), and pattern recognition is **disabled** (the input is not a command). This
   mode is meant to be comfortable for developing Formal AI.

**Execution order is configurable, sequential by default.** Formal AI answers first,
then Qwen double-checks the same task; parallel is opt-in.

**Request timeout raised to 5 minutes** (300000 ms), configurable via env / config, a
single value for both targets — resolving the 30 s abort that left qwen comparisons
partial.

**Queue.** Tasks can be put in the queue of execution in any place in multi-agent mode.

**Naming scheme.** Files `natural-language-{mode,config,cli}.js`; CLI flag
`--natural-language`; config `~/.config/start-command/natural-language.json`; env
prefix `START_NL_`; JS identifiers `runNaturalLanguageMode` /
`loadNaturalLanguageConfig` / `maybeRunNaturalLanguageMode`.
