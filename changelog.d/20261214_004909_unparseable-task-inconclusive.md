---
bump: patch
---

### Fixed
- An unparseable or unevaluable task never certifies a succeeded verdict anymore. The `calculation_error` intent a task text that could not be parsed resolves to is now classified as inconclusive (`SymbolicAnswer::is_inconclusive` in rust/src/engine_answer.rs and its JavaScript twins), so the session verdict is reported `unanswered` — an honest gap/error disposition — instead of `answered` over a do-nothing session. The 2026-12-13 false positives are captured in the natural-language dataset (`session-failures-2026-12-13-unparseable-task.md`, two `unparseable-verdict` gap-report rows) and the path is covered by `open-reasoning-delivery.test.mjs` and `calculator_delegation.rs`.
