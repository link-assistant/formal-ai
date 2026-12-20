# Requirements Tracking — 2026-12-20

All requirements from the current conversation, with their status.

| # | Requirement | Status |
|---|-------------|--------|
| 1 | agent-commander issue 97 created so start-agent exposes tool calls and tool output instead of only final text | DONE |
| 2 | dss issue 99 created so disk-space-saviour supports all connected SSD drives instead of only the given path | DONE |
| 3 | Commit and push all uncommitted changes in the three pull requests: start 291, formal-ai 1710, dss 95 | DONE |
| 4 | Split five oversized dataset logs over 100MB into 15 parts under 100MB, verified lossless, pushed | DONE |
| 5 | Collect all requirements via s and start commands and keep track of them | IN PROGRESS |
| 6 | Upload this requirements summary to the Formal AI repository | IN PROGRESS |
| 7 | Fix all errors, warnings, false positives and false negatives seen in start-command | PENDING |
| 8 | Call both Formal AI and Qwen and record their responses and action traces in the formal-ai pull request | IN PROGRESS |
| 9 | Double check recording works as expected: all tools executed, all commands executed, all messages recorded correctly, summary done per global configuration | PENDING |
| 10 | Upload the start-command configuration file and the AGENTS.md example to the formal-ai pull request | PENDING |
| 11 | Record the development principles fully | PENDING |
| 12 | Update agent-commander and every other dependency to the latest version | PENDING |

## Summary

- DONE: 4 (requirements 1–4)
- IN PROGRESS: 3 (requirements 5, 6, 8)
- PENDING: 5 (requirements 7, 9, 10, 11, 12)
