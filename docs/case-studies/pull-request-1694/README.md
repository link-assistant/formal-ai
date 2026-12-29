# PR #1694 CI qualification

PR #1694 was opened as a draft on `aeb2574`. Its first commits repair server parity and dependency resolution. The qualification work adds focused pre-merge replays, retains useful diagnostics on failure, and addresses the released-client and nested Docker regressions through their existing verification entry points.

The [verification record](../../../dev/log/issues/1692/pulls/1694/README.md#verification-boundaries) distinguishes focused local checks from hosted checks and historical results. OpenCode must complete the receipt against the current binary, Docker must prove that the inner resource limits applied, and Hive must return a useful implementation with complete provenance before those requirements are accepted.

[Review conversation and current checks](https://github.com/link-assistant/formal-ai/pull/1694)
