---
bump: minor
---

### Added
- The JavaScript agentic planner gains a source-anchored synthesis capability: when a request names local sources to read and a deliverable whose content is derived from them, the planner now derives the deliverable from the observed source contents instead of echoing or re-reading them. The derivation is chosen by the deliverable's nature, seeded from the request's meaning, so the same route serves any source-anchored authoring task without naming a project or a file.

### Fixed
- The read-tool result envelope (`Read file <path>, lines A-B` with contiguous `N:` rows) is now decoded into clean source bytes, so the synthesizer sees the actual source lines instead of the raw framed text. Ranged reads are marked incomplete, which is safe because the synthesis path does not gate on completeness.
