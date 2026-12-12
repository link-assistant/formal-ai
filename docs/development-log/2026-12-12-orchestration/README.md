# Orchestration conversation log — 2026-12-12

Every conversation captured while orchestrating Formal AI (and the Qwen fallback)
to deliver the disk-space-saviour requirements. Nothing here is summarised away:
the curated markdown keeps the full reasoning, tool calls and outcomes, and the
`raw/` directory keeps the byte-exact session records. The purpose is that no
detail is lost, and that every failure and success can be referenced when
improving Formal AI's meta algorithm.

These logs are the evidence behind the decisions and the observed blockers in
[`docs/architect-notes/2026-12-12-orchestrate-formal-ai-to-deliver-the-dss-requirements.md`](../architect-notes/2026-12-12-orchestrate-formal-ai-to-deliver-the-dss-requirements.md).

## How to use these logs

- **To improve the meta algorithm**, read a failure end to end: the task, the
  events, the `completion_state`, the `reason`, and the recovery strategies spent.
  The failure reason and the obligation events say exactly which clause the ledger
  could not derive an artifact for.
- **To teach Formal AI a better approach**, read the matching Qwen conversation:
  its reasoning shows the direct read→reason→write path that completes where
  Formal AI stalls.
- **To confirm a working path**, read a success: the `workspace_effect` event and
  the `completion_state: complete` record show what a delivered task looks like.

## Contents

| File | What it is |
| --- | --- |
| [`formal-ai-agent-run.md`](formal-ai-agent-run.md) | Every `formal-ai agent run` record (T1, T2, batch A, issue #1, JS smoke test), with status, task, events, completion state and recovery. |
| [`qwen-conversations.md`](qwen-conversations.md) | The Qwen4 fallback/teacher conversations for the same extraction tasks (issue #1, batch-1, issues #3+#5), with full reasoning and tool calls. |
| [`formal-ai-output-constraint.md`](formal-ai-output-constraint.md) | The `formal-ai with opencode` output-constraint probes that ended in "Cannot satisfy output constraint". |
| `raw/` | Byte-exact session JSON for each conversation above, plus the raw `agent run` records. |

## Conversation index (outcome at a glance)

### Formal AI — failures (the meta-algorithm work list)

| Conversation | Outcome | Root cause | Meta-algorithm lesson |
| --- | --- | --- | --- |
| T1 read-only question | `failed` — `required_workspace_effect_missing` | The completion contract demands a `workspace_effect`; a read-only task never produces one. | Read-only tasks must be reframed to write a findings file, or the contract must allow a pure-answer outcome. |
| Batch A extraction (issues 1,3,5,7,14) | `failed` — `required_workspace_effect_missing` after 4 attempts | The obligation ledger formalized each clause; context/sub-step clauses ("You are auditing…", "Read the body…") name no artifact, so they became `obligation_gap` / `no_artifact_in_clause` and the run never wrote the deliverable. | Clauses that are sub-steps of a single named deliverable must be discharged by that deliverable, not demand an artifact per clause. |
| Issue #1 extraction (single issue) | `timed_out` (150 s) | The Rust model backend took 178–466 s per `chat/completions` request and attempted a failing `web_search` each turn. | The model backend must be fast and tool-free for agent tasks; the JavaScript server (~4–8 s) is the practical path. |
| Issue #1 extraction, source-anchored framing (capability gate, JS server) | `failed` — `required_workspace_effect_missing` after 4 attempts | The planner issued both `read` calls and they completed, but the model echoed the file contents and re-read in a loop instead of synthesizing the deliverable, so no `write` happened. | Tool routing works; **synthesis from read contents is the missing capability**. The next step after observed source reads must be the deliverable write, not a re-read or echo. |

### Formal AI — successes (the working path)

| Conversation | Outcome | Why it worked |
| --- | --- | --- |
| T2 small file write | `succeeded` (15 s) — `workspace_effect: notes.md` | A single imperative clause naming one artifact formalizes cleanly. |
| JS-server smoke test | `succeeded` (4.4 s) — `workspace_effect: requirements/js-test.md` | Same task against the JavaScript server (port 8081) instead of the slow Rust backend. |
| Issue #1 extraction, source-anchored synthesis (capability gate, re-run) | `succeeded` (34.6 s) — `workspace_effect: requirements/issue-1-e.md`, 34 clean bullets | The two JavaScript capabilities that close the gap above: source-anchored synthesis derives the deliverable from observed reads, and the read-envelope framing fix lets the synthesizer see the source lines. Read once → synthesize → write; the echo/re-read loop did not recur. |

### Qwen — fallback / teacher

| Conversation | Outcome | What it teaches |
| --- | --- | --- |
| Issue #1 requirements | `succeeded` | Read body + comments, then write one structured requirements file. No obligation formalization, no stall. |
| Batch-1 six issues | timed out before writing | Six issues × (body + comments) is too many individual reads for one turn; batch smaller. |
| Issues #3 and #5 | `succeeded` | Two issues per batch completes; produces a tagged, paraphrased requirement list. |

## Raw records

The `raw/` directory holds the exact JSON behind each curated file:
`agent-run-*.json` (the `formal-ai agent run` records) and `ses_*.json`
(opencode session exports with `reasoning`, `tool` and `text` parts). They are
the source of truth if a curated line needs re-checking.

> Note: two very large unrelated sessions captured during the same period (the
> disk-space-saviour install walkthrough, ~7 MB, and two trader-bot pull-request
> sessions, ~1–2 MB each) are not part of this orchestration and are not
> committed here; they are listed for completeness but hold no meta-algorithm
> signal for the dss delivery.