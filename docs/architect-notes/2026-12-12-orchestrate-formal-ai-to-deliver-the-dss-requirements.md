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
4. **JavaScript first, then translate to Rust.** Formal AI pull-request changes
   are made in JavaScript first, verified on the JavaScript server, and only
   translated to Rust once everything works as expected.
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