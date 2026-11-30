---
bump: minor
---

### Fixed

- How-to procedures that cannot be verified are now searched in the language of the dialog. For example, a Russian request is searched as "как какать" instead of the mixed "how to какать". The Rust solver and the browser worker use the same per-language templates from `data/seed/handler-rules.lino` (#1654).
