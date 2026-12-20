# Shadow-mode mirror data — `$` orchestration runs

Byte-exact captures of every task driven through the `$` start-command with
shadow mode enabled: the task is mirrored to **both** configured targets
(`formal-ai` and `qwen`) and the real command still runs, so each task folder
holds the prompt plus one timestamped log per target.

This is the raw comparison data behind the capability-gap analysis
([R-J](../../REQUIREMENTS-TRACKING.md)) and the teaching dataset
([R-G](../../TEACHING-DATASET.md)). Nothing here is summarised away.

## Layout

```
shadow-data/
  <task-slug>/
    prompt.md                  # the task text (first line: "# <task>")
    formal-ai/<timestamp>.log  # formal-ai response (header, Status, JSON body)
    qwen/<timestamp>.log       # qwen response (same format)
  gap-report.jsonl             # one row per task: outcome per target + gap class
  shadow-compare.mjs           # the harness that produced the above (bun, D78)
```

## Folder naming rule (corrected 2026-12-13)

Task folder names are plain kebab-case: `hi` → `hi`, `long task` →
`long-task`. Marker-style names are **not** used for short names. The `-_-` marker
(`LONG_NAME_MARKER`) appears **only** when the kebab name would exceed
the filesystem's absolute per-component filename limit (255 bytes, `NAME_MAX`):
then the leading and trailing words are kept, the middle omitted, and the gap
marked — `super long task ... must go to` → `super-long-task-_-must-go-to`.
Implemented by `slugifyRequest`/`collapseOverLongName` in the start repo
(`js/src/lib/shadow-mode.js`).

## Normalisation history

The first harness runs used a buggy rule that inserted `-_` into short names
and truncated names at 60 characters. On 2026-12-13 the folders were
re-derived from each `prompt.md` with the corrected `slugifyRequest` and
normalised before committing here:

- `h-_-i` removed (buggy duplicate of the correct `hi` folder, same task).
- Five 60-character truncations renamed to their full kebab names
  (`explain-…-key-d` → `explain-…-key-design-property`, etc.).
- Legitimate dedup suffixes (`echo-hi-2`) left untouched.

No folder now exceeds 134 characters; none carries the `-_-` marker (all
names are far below the 255-byte limit).

## Using this data

- **To find a Formal AI gap**, read the task's two logs end to end: what the
  prompt asked, what formal-ai returned (`completion_state`, events, reason),
  and what qwen returned. Where formal-ai bails and qwen answers, that row in
  `gap-report.jsonl` is a defect class to fix (see R-J's bulk-fix list).
- **To re-run the comparison**, `bun shadow-compare.mjs [tasks-file]` (set
  `SHADOW_DATA`/`GAP_OUT` to redirect output). The shadow fetch timeout is 30 s
  and qwen's baseline is ≈19 s, so complex qwen tasks may abort — a harness
  limitation, not a formal-ai defect.