# Session failures — 2026-12-13 unparseable-task false positives

Two sessions from 2026-12-13 hit the same CRITICAL bug: the formal-ai agent
could not parse the task text, admitted it in its answer ("I could not
evaluate `...`: unparseable."), and the session still resolved to a succeeded
verdict with zero useful work — a false positive the harness blessed. Both
capture directories exist under
`/home/konard/Archive/tmp/opencode/natural-language-data` and are recorded in
`gap-report.jsonl` with the `unparseable-verdict` class.

## (a) destructive-command task read as arithmetic

Capture directory
`work-in-home-konard-archive-formal-ai-on-branch-orchestrated-requirements-audit-top-priority-fix-formal-ai-destructive-command-behavior-during-_-tests-commit-once-with-a-clear-message-only-if-complete-and-tests-pass-do-not-push-do-not-restart-any-server`
(timestamp `2026-12-13T21-19-18-073Z`, `formal-ai/` and `qwen/`). The formal-ai
solver routed the operational task to the arithmetic handler, failed to parse
the sentence fragment

`First run git log --oneline -5 and git status --short to see whether a
guardrail change was already committed or left uncommitted by the previous
session`

and answered **"I could not evaluate ...: unparseable."** while its
`formal_ai.status` was still `answered`. No tool call, no file read, no git
inspection happened; the session recorded a succeeded verdict anyway. The
reasoning trace shows the misroute explicitly: "I read this as a calculation
error request and replied."

## (b) CI-status task read as arithmetic

Capture directory
`work-in-home-konard-archive-tmp-opencode-start-repo-on-branch-natural-language-mode-read-only-ci-status-check-report-the-status-of-_-success-or-failure-and-list-any-failing-jobs-with-a-one-line-reason-each-do-not-push-anything-do-not-restart-any-server`
(timestamp `2026-12-13T21-33-17-137Z`, `formal-ai/` and `qwen/`). Same
failure: the solver formalized the task as arithmetic and answered
**"I could not evaluate `Report the status of CI runs for commit 7dcf790 on
branch natural-language-mode, especially the JavaScript CI/CD workflow`:
unparseable."** with `formal_ai.status` `answered`. The verdict was a false
positive over a do-nothing session.

## Fix

An unevaluable task must never certify a succeeded verdict. The verdict
decision (`SymbolicAnswer::is_inconclusive` in `rust/src/engine_answer.rs` and
its JavaScript twin, consumed by `AnswerMetadata::from_symbolic` /
`symbolicAnswerMetadata`) now classifies the `calculation_error` intent an
unparseable task resolves to as inconclusive, so the session is reported
`unanswered` — an honest gap/error disposition instead of `answered`. Covered
by `rust/tests/web/open-reasoning-delivery.test.mjs` and
`rust/tests/unit/specification/calculator_delegation.rs`.