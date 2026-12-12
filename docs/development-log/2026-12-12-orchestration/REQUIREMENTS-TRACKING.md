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

### R-F — Shadow mode: per-prompt folders (start repo, issue #284)
One collection folder (`START_SHADOW_LOG_DIR`); each task `$ <task>` generates
its own auto-named subfolder (e.g. `list-me-files`). Inside: the command/prompt
as Markdown (`prompt.md`) plus a log subfolder per target (`formal-ai/`,
`qwen/`) with timestamped logs. Short names get `-_-` inserted in the middle.
Data accumulates in a tidy structure usable for a Formal AI pull-request draft.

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
