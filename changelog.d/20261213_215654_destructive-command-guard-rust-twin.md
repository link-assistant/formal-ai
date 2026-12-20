---
bump: patch
---

### Fixed
- The planner twin ratchet (R1188-U16) is back at its ceiling of zero: the destructive-command guardrail a065bfd4d added in JavaScript alone now has its Rust twin, `guard_destructive_command`, `is_destructive_command` and `destructive_command_granted` in `rust/src/agentic_coding/destructive_command_guard.rs`, covering the same classification and grant cases as the JavaScript guard (tested in `rust/tests/unit/agentic-coding/destructive_command_guard.rs`). This clears the Layered CI `js tier` failure on b1acab1db, where three planner functions counted without a Rust twin.