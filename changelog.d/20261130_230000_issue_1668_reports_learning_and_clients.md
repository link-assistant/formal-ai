---
bump: patch
---

### Fixed
- `formal-ai context learn` and `POST /v1/conversations/{id}/learn` queue the reported conversation for dreaming. The idle dreaming thread turns it into a reviewable `reported_conversation` record. The CLI prints one localized sentence instead of a raw `formal-ai-log-v1` record and broken JSON; `--format json` keeps the record for scripts (issues #1666, #1668).
- A report's dialog reproduction tells each turn once. Replayed reasoning, OpenCode's title request and differently shaped harness and server records no longer triple it (issue #1666).
- Codex answers print headings as bold lines, because Codex shows the `##` markers literally. Plain-text answers flatten headings with the same fence-aware rule (issue #1668).
- With `gh` signed out, `formal-ai report create-issue` offers GitHub's prefilled issue form, and the agentic reply says so in the dialog language. CLI errors print as plain text, not as quoted and escaped `Debug` output (issue #1668).
- The report flow says its intro once per user turn instead of before every Codex question round. The question header is localized, and Spanish report prompts are recognised (issue #1668).
- The JS Formal AI sub-agent answers value, show-function, list-functions, count and "which files mention" questions about source files. It runs a test command without the trailing prose, replaces every occurrence of an identifier, reads "above/below" a line, and no longer writes a described function as literal text (issue #1668).

### Changed
- Requests that declare an agentic CLI session are captured into per-session dialog logs by default; `/health` reports `logs.session_capture`. OpenCode's matching `x-session-affinity` and `X-Session-Id` headers count as a session declaration (issue #1668).
