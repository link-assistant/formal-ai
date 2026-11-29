---
bump: minor
---

### Added
- Each recorded dialog exchange keeps the server diagnostics its request emitted (for example, which wikiHow lookups failed and why), so `formal-ai context export --source server` and the issue report built from it explain the answer without needing the process-wide log (issue #1654).
