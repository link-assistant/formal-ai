# How we do development — the meta-loop

This is the operating process for the requirements-audit work across the three
pull requests: start-command #291, formal-ai #1710, disk-space-saviour #95. It
is the standing statement of how the work is driven; the architect's verbatim
instructions are in
[`docs/architect-notes/2026-12-13-natural-language-mode-executes-and-the-meta-loop.md`](../architect-notes/2026-12-13-natural-language-mode-executes-and-the-meta-loop.md).

## The rules

1. **`$`/`s` first — for everything.** Reading, editing, every shell command,
   every tool call, and the repairs themselves are expressed as natural-language
   tasks and run through `$`/`s` (natural language mode). The orchestrator does
   not call its own read/edit/write/shell tools for the work.
2. **Manual fallback only when `$`/`s` fails.** The failure is logged, not
   hidden. The fallback is temporary: it unblocks the task while the gap that
   caused it is fixed, so the next `$`/`s` attempt succeeds.
3. **Always accumulate the dataset, no exception.** Every `$`/`s` run — success
   or failure — is logged byte-exact into `natural-language-data/` and committed
   into the formal-ai pull request. Failed runs are the backlog, not noise.
4. **Batches.** Finish the current fixing batch, then take the next. Collection
   runs continuously *throughout* each batch; we do not alternate between
   collecting and fixing.
5. **Fix order.** When `$`/`s` fails, fix the start-command interface first, then
   fix Formal AI to be less gapped compared to the Qwen subagent.
6. **JavaScript first.** A requirement is implemented and tested in
   JavaScript/bun first; Rust parity is a later, separate step. We never start
   with Rust.

## The goal

Formal AI fully stabilized and **not worse than Qwen on coding tasks**, across
the three pull requests. We are done with a fix only when the next `$`/`s`
attempt actually succeeds; the dataset keeps growing until then.

## Where the data lives

- Byte-exact `$`/`s` captures:
  [`docs/development-log/2026-12-12-orchestration/raw/natural-language-data/`](../development-log/2026-12-12-orchestration/raw/natural-language-data/).
- The session transcript and decisions: the same `raw/` directory and
  [`docs/DECISIONS.md`](https://github.com/link-foundation/disk-space-saviour)
  in the disk-space-saviour pull request.