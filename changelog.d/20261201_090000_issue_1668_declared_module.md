---
bump: patch
---

### Fixed
- `Create a JavaScript file sum.mjs that exports a function sum(a, b) returning a + b.` now writes the declared function to `sum.mjs` and checks it with `node --check`, instead of ending with "Coding research remains unresolved". A program saved under any seeded suffix of the requested language (`.mjs` for JavaScript) now counts as that language's program file in the task acceptance check (issue #1668).
