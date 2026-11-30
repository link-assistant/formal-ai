---
bump: patch
---

### Fixed
- Client brevity prompts such as OpenCode's "fewer than 4 lines ... unless user asks for detail" no longer replace how-to, what-is and search answers with "Cannot satisfy output constraint". Detail cues are now recognised in all five languages (issue #1668).
- Reasoning traces narrate client-instruction checks in the user's language instead of printing raw `request constraint: system[0]:output:...` records (issue #1668).
