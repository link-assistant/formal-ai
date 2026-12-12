# Formal AI conversations (agent run)

Every `formal-ai agent run` record from the orchestration, in full. These are the
primary evidence for where the meta algorithm succeeds and where it fails.

### Agent run: T1 read-only question
- Status: `failed` | exit: `1` | wall: `151473 ms`
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080`
- Task: Read the file corpus/issues-index.json in this workspace. It is a JSON list of GitHub issues for the disk-space-saviour project. Summarize in plain English: how many issues, and the main categories of requirements they describe. Do not edit any files.
- Changes: (none)

**Events:**
- `permission_granted`: .
- `adapter_selected`: opencode
- `process_started`: opencode
- `process_failed`: opencode

**Transcript tail:**
```
sues-index.json, line 1","time":{"end":1797072006626,"start":1797072006623},"type":"text"},"sessionID":"ses_d9629c771ffeUMKszsdN1XnpS2","timestamp":1797072006626,"type":"text"}
{"part":{"cost":0,"id":"prt_269d6ade6001rutIybNZwRACdZ","messageID":"msg_269d672f5001sEKU1PokeCBYN0","reason":"stop","sessionID":"ses_d9629c771ffeUMKszsdN1XnpS2","tokens":{"cache":{"read":0,"write":0},"input":9492,"output":88,"reasoning":0},"type":"step-finish"},"sessionID":"ses_d9629c771ffeUMKszsdN1XnpS2","timestamp":1797072006630,"type":"step_finish"}
{"attempts":4,"completion_state":"incomplete","observable_postcondition":{"expected":true,"kind":"workspace_effect","observed":false,"paths":[]},"rawMetadata":{"formalai":{"actual_endpoint":null,"endpoint":"http://127.0.0.1:8080/api/openai/v1","input_tokens":9559,"model":"formal-ai","output_tokens":98}},"reason":"required_workspace_effect_missing","recovery":{"ledger":"/home/konard/.local/state/formal-ai/completion-recovery.lino","max_attempts":4,"strategies_available":["restate_postcondition","name_target_artifact","decompose_into_leaf"],"strategies_spent":["restate_postcondition","name_target_artifact","decompose_into_leaf"]},"type":"formal_ai_completion"}

```

### Agent run: T2 small file write
- Status: `succeeded` | exit: `0` | wall: `15488 ms`
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080`
- Task: Create a file notes.md in the workspace containing exactly one line: formal-ai write path verified
- Changes: ['notes.md']

**Events:**
- `permission_granted`: .
- `adapter_selected`: opencode
- `process_started`: opencode
- `process_succeeded`: opencode
- `workspace_effect`: notes.md

**Transcript tail:**
```
e command failed: Read file notes.md, lines 1-1\n1: one line: formal-ai write path verified","time":{"end":1797072251136,"start":1797072251133},"type":"text"},"sessionID":"ses_d9625cc32ffeUVhAqvD5u6i6hD","timestamp":1797072251136,"type":"text"}
{"part":{"cost":0,"id":"prt_269da690300106cY9yGwGs7kut","messageID":"msg_269da559700101U6CRvW3f43c3","reason":"stop","sessionID":"ses_d9625cc32ffeUVhAqvD5u6i6hD","tokens":{"cache":{"read":0,"write":0},"input":7033,"output":92,"reasoning":0},"type":"step-finish"},"sessionID":"ses_d9625cc32ffeUVhAqvD5u6i6hD","timestamp":1797072251139,"type":"step_finish"}
{"attempts":1,"completion_state":"complete","observable_postcondition":{"expected":true,"kind":"workspace_effect","observed":true,"paths":["notes.md"]},"rawMetadata":{"formalai":{"actual_endpoint":null,"endpoint":"http://127.0.0.1:8080/api/openai/v1","input_tokens":7033,"model":"formal-ai","output_tokens":107}},"reason":"workspace_effect_observed","recovery":{"ledger":"/home/konard/.local/state/formal-ai/completion-recovery.lino","max_attempts":4,"strategies_available":["restate_postcondition","name_target_artifact","decompose_into_leaf"],"strategies_spent":[]},"type":"formal_ai_completion"}

```

### Agent run: Batch A extraction (issues 1,3,5,7,14)
- Status: `failed` | exit: `1` | wall: `144846 ms`
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080`
- Task: You are auditing the disk-space-saviour project history. In this workspace, issues-bodies/<N>-body.md is the body of issue #N and issues/<N>-comments.md holds its comments (the comments file may not exist). Read the body and any comments for issues #1, #3, #5, #7 and #14. For each issue, extract every concrete requirement or capability it asks for (what the issue wants built, fixed, or verified). Write requirements/batch-A.md with one section per issue titled '## Issue #N - <title>', followed by a bullet list of the requirements that issue states. Each bullet should closely paraphrase the requirement and tag it as [bug], [enhancement], or [verification]. Do not judge whether requirements are delivered; only extract what is asked.
- Changes: (none)

**Events:**
- `permission_granted`: .
- `adapter_selected`: opencode
- `process_started`: opencode
- `process_failed`: opencode

**Transcript tail:**
```
_artifact_in_clause\"","time":{"end":1797072740642,"start":1797072740638},"type":"text"},"sessionID":"ses_d961eeafdffepD9B1Z4sSEl70w","timestamp":1797072740642,"type":"text"}
{"part":{"cost":0,"id":"prt_269e1e126001vcZdTA6M2275ua","messageID":"msg_269e11714001P1aoi4Stx7e6UE","reason":"stop","sessionID":"ses_d961eeafdffepD9B1Z4sSEl70w","tokens":{"cache":{"read":0,"write":0},"input":7813,"output":192,"reasoning":0},"type":"step-finish"},"sessionID":"ses_d961eeafdffepD9B1Z4sSEl70w","timestamp":1797072740646,"type":"step_finish"}
{"attempts":4,"completion_state":"incomplete","observable_postcondition":{"expected":true,"kind":"workspace_effect","observed":false,"paths":[]},"rawMetadata":{"formalai":{"actual_endpoint":null,"endpoint":"http://127.0.0.1:8080/api/openai/v1","input_tokens":7880,"model":"formal-ai","output_tokens":192}},"reason":"required_workspace_effect_missing","recovery":{"ledger":"/home/konard/.local/state/formal-ai/completion-recovery.lino","max_attempts":4,"strategies_available":["restate_postcondition","name_target_artifact","decompose_into_leaf"],"strategies_spent":["restate_postcondition","name_target_artifact","decompose_into_leaf"]},"type":"formal_ai_completion"}

```

### Agent run: Issue #1 extraction (single issue)
- Status: `timed_out` | exit: `137` | wall: `150007 ms`
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080`
- Task: Write requirements/issue-1.md. List the requirements that issue #1 asks for, as bullets. Read the issue body in issues-bodies/1-body.md and the comments in issues/1-comments.md.
- Changes: (none)

**Events:**
- `permission_granted`: .
- `adapter_selected`: opencode
- `process_started`: opencode
- `process_timed_out`: opencode

### Agent run: JS-server smoke test (write file)
- Status: `succeeded` | exit: `0` | wall: `4394 ms`
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8081`
- Task: Write requirements/js-test.md containing the single line: js-server-ok
- Changes: ['requirements/js-test.md']

**Events:**
- `permission_granted`: .
- `adapter_selected`: opencode
- `process_started`: opencode
- `process_succeeded`: opencode
- `workspace_effect`: requirements/js-test.md

**Transcript tail:**
```
ad file requirements/js-test.md, lines 1-1\n1: the single line: js-server-ok","time":{"end":1797073798702,"start":1797073798699},"type":"text"},"sessionID":"ses_d960e0410ffe9gZRxgrMVAJrKO","timestamp":1797073798702,"type":"text"}
{"part":{"cost":0,"id":"prt_269f20631001tQvsDgXbOFCKuV","messageID":"msg_269f2046f001HlG7u3XTP0Fh3x","reason":"stop","sessionID":"ses_d960e0410ffe9gZRxgrMVAJrKO","tokens":{"cache":{"read":0,"write":0},"input":7061,"output":97,"reasoning":0},"type":"step-finish"},"sessionID":"ses_d960e0410ffe9gZRxgrMVAJrKO","timestamp":1797073798705,"type":"step_finish"}
{"attempts":1,"completion_state":"complete","observable_postcondition":{"expected":true,"kind":"workspace_effect","observed":true,"paths":["requirements/js-test.md"]},"rawMetadata":{"formalai":{"actual_endpoint":null,"endpoint":"http://127.0.0.1:8081/api/openai/v1","input_tokens":7061,"model":"formal-ai","output_tokens":127}},"reason":"workspace_effect_observed","recovery":{"ledger":"/home/konard/.local/state/formal-ai/completion-recovery.lino","max_attempts":4,"strategies_available":["restate_postcondition","name_target_artifact","decompose_into_leaf"],"strategies_spent":[]},"type":"formal_ai_completion"}

```
### Agent run: Issue #1 extraction, source-anchored framing (capability gate)
- Status: `failed` | exit: `1` | wall: `103319 ms`
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8081`
- Task: Read issues-bodies/1-body.md and issues/1-comments.md, then write requirements/issue-1-e.md listing the requirements those files describe as bullets.
- Changes: (none)

This is the capability-gate run. The planner issued two `read` calls (both source
files) and both completed, but the model then echoed the file contents and re-read
them in a loop instead of synthesizing the deliverable, so no `write` happened and
the run failed with `required_workspace_effect_missing`. The transcript below shows
the read→echo→re-read loop.

**Loop summary:** 8 `read` tool calls, 4 content-echo text blocks, 0 `write` calls.

**Transcript tail:**
```
n34: \n35:\n```","time":{"end":1797075153256,"start":1797075153253},"type":"text"},"sessionID":"ses_d96131f2bffeGjv0PTcz6jFuD2","timestamp":1797075153256,"type":"text"}
{"part":{"cost":0,"id":"prt_26a06b16e0011R1F3x65HfGE3K","messageID":"msg_26a06977c001mGiTTcyM7kgRG5","reason":"stop","sessionID":"ses_d96131f2bffeGjv0PTcz6jFuD2","tokens":{"cache":{"read":0,"write":0},"input":88191,"output":16021,"reasoning":0},"type":"step-finish"},"sessionID":"ses_d96131f2bffeGjv0PTcz6jFuD2","timestamp":1797075153262,"type":"step_finish"}
{"attempts":4,"completion_state":"incomplete","observable_postcondition":{"expected":true,"kind":"workspace_effect","observed":false,"paths":[]},"rawMetadata":{"formalai":{"actual_endpoint":null,"endpoint":"http://127.0.0.1:8081/api/openai/v1","input_tokens":88191,"model":"formal-ai","output_tokens":16021}},"reason":"required_workspace_effect_missing","recovery":{"ledger":"/home/konard/.local/state/formal-ai/completion-recovery.lino","max_attempts":4,"strategies_available":["restate_postcondition","name_target_artifact","decompose_into_leaf"],"strategies_spent":["restate_postcondition","name_target_artifact","decompose_into_leaf"]},"type":"formal_ai_completion"}

```

### Agent run: Issue #1 extraction, source-anchored synthesis (capability gate, PASSED)
- Status: `succeeded` | exit: `0` | wall: `34609 ms`
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8081`
- Session: `ses_d954d85d6ffeyj2GiWClBpFsGR`
- Task: Read issues-bodies/1-body.md and issues/1-comments.md, then write requirements/issue-1-e.md listing the requirements those files describe as bullets.
- Changes: `requirements/issue-1-e.md` written — 34 requirement bullets.
- Completion: `completion_state: complete`, `reason: workspace_effect_observed`.

This is the same capability-gate task as the failed run above, re-run after the two
JavaScript capabilities landed. It is the success that closes the meta-algorithm
gap the failed run exposed.

**What fixed it (both in JavaScript, per the JavaScript-first rule):**
1. **Source-anchored synthesis** (`js/agentic/source_synthesis.mjs`, wired into
   `js/agentic/evidence_record.mjs`): when the request names local sources to read
   and a deliverable whose content is described as derived from them, the planner
   derives the deliverable from the observed source contents instead of echoing or
   re-reading. The derivation is chosen by the deliverable's nature (the request
   describes it as requirements), seeded from meaning — nothing names a project or
   a file. The route claims the task before the echo-prone arms.
2. **Read-envelope framing fix** (`js/agentic/tool_result.mjs`,
   `openCodeReadToolSource` decoded inside `sourceReadObservation`): the opencode
   read tool returns `Read file <path>, lines 1-N\n1: <line>`, which the old
   observation did not decode, so the synthesizer saw no usable source lines. The
   new decoder is path-bound, accepts contiguous `N:` rows, and marks
   `complete: false` for a ranged read — safe because the synthesis path never
   gates on `observation.complete`.

**Result:** the run read both sources once, synthesized the requirements from the
observed contents, and wrote the deliverable. 34 clean bullets, zero framing
artifacts (no `lines A-B` / `N:` residue), and the first requirement present. The
read→echo→re-read loop of the failed run did not recur.

**JavaScript-first correction (recorded here and in the architect note):**
the Rust twins for this capability were written first and then **reverted**, so the
working state is JavaScript-only. The Rust surface is preserved at
`/tmp/opencode/rust-deferred/` (`rust-changes.patch`, `source_synthesis.rs`) and is
restored only as the deliberate final step, once the disk-space-saviour pull
request is fully delivered. The planner-twin gate (`check-planner-twins`) now fails
as expected — 5 exported `js/agentic/` functions without a Rust twin against a
ceiling of 0 — and that failure is the intended JavaScript-first state, not a
defect. It runs only in the main-only `lint` job, so it never blocks the pull
request. Rust CI/CD is triggered only after the JavaScript checks pass, so nothing
about Rust distracts the JavaScript-first approach.

### Agent run: bun-first smoke test (reopened delivery, websearch robustness gap)
- Status: `failed` | exit: `1` | wall: `14052 ms`
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080` (bun-served JS server, `FORMAL_AI_OFFLINE=1`)
- Task: Create a file named findings.txt inside the workspace. Its entire content must be the single line: formal-ai smoke test passed
- Changes: (none)
- Server: first run against the **bun** JS server on 8080 (the node debug server on 8081 was replaced to honour the bun-first directive).

**Events:**
- `permission_granted`: .
- `adapter_selected`: opencode
- `process_started`: opencode
- `process_failed`: opencode

**Diagnosis (recorded so the fix is traceable):**
The formal-ai symbolic engine — the model behind `/api/openai/v1` — answered the
one-line file-write task with a **`websearch` tool call** ("Let me search the web
for Its entire content must be the single line: formal-ai smoke test passed.")
instead of a file-write tool call. Headless opencode cannot answer the web-search
permission prompt, so it cancelled the request ("Cancelled a request for input
this run cannot answer: Web Search"), opencode exited 1, and the completion
recorded `required_workspace_effect_missing` with `observable_postcondition
{kind: workspace_effect, observed: false}`. The dialog capture is
`~/.formal-ai/dialog-logs/ses_d93fd4433ffePYr1vYaEIwK3pM.conversation.lino`.

This is the same task shape that **succeeded** earlier (T2 `notes.md`, the JS-server
smoke `requirements/js-test.md`), so the planner's tool selection is not
deterministically wrong — it intermittently routes a write task to `websearch`.
Two distinct capability gaps are therefore on the record:

1. **Headless robustness.** An orchestration run must never fail because the model
   emitted an interactive tool (web search, input requests) that a headless CLI
   cannot answer. Either the planner must not offer interactive tools in
   orchestration mode, or the run must auto-resolve/deny them without aborting.
2. **Planner tool selection.** A "write this file" task should select a write
   tool, not a search tool. The `restate_postcondition` / `name_target_artifact`
   / `decompose_into_leaf` recovery strategies did not repair it within 4 attempts.

The delivery conclusion for disk-space-saviour is reopened by the architect and is
not treated as achieved until these gaps are closed and the re-derivation is run.

### Agent run: delegation write task (pipeline-check) — process_failed
- Status: `failed` | exit: `1`
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080` (bun, `FORMAL_AI_OFFLINE=1`)
- Task: "Write exactly this text into a new file called pipeline-check.txt in the workspace: formal-ai delegation pipeline check passed."
- Changes: (none) — no `pipeline-check.txt` produced.

**Events:** `adapter_selected` → `process_started` → `process_failed` (opencode).

**Diagnosis:** an authoritative-literal-write task still ends in `process_failed`
with no workspace effect. This is the same class as the websearch mis-route above:
the write route is not reliably reached/executed headlessly. Recorded as a
reproducible failure for the bulk-fix pass.

### Agent run: complex transcript-export task — "unparseable", no workspace effect
- Status: process `succeeded` | exit: `0` | but **no workspace effect** (no `transcript.md`).
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080` (bun, `FORMAL_AI_OFFLINE=1`)
- Task: "Export the opencode conversation transcript for session … from the sqlite
  database … into a markdown file called transcript.md in the workspace."
- Dialog capture: `~/.formal-ai/dialog-logs/ses_d93d612b9ffeYvoKlB9Mi2iabB.conversation.lino`

**Diagnosis:** the model answered *"I could not evaluate `<task>`: unparseable."*
A multi-step task that requires querying a sqlite database and writing a derived
file is not parseable/evaluatable by the current formal-ai symbolic engine, so it
produces no action and no workspace effect. This is a **complex-task decomposition**
gap: Formal AI must be able to decompose such a task into simpler steps (read the
DB, format, write the file) rather than treating the whole request as one
unparseable unit. Recorded as a failure for the bulk-fix pass; the manual fallback
was used to produce the transcript in the meantime.

### Agent run: shadow-mode design task — hollow workspace effect (degenerate content)
- Status: process `succeeded` | exit: `0` | `workspace_effect` observed (`shadow-design.md`).
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080` (bun, `FORMAL_AI_OFFLINE=1`)
- Task: "Write a short design note into shadow-design.md describing how a shadow-mode option could route a task to formal-ai and qwen with saved logs."

**Diagnosis:** Formal AI produced a workspace effect, but the file content is
degenerate — just `saved logs.` — not a real design note. So a *successful* run can
still be a **quality failure**: the effect is observed but the deliverable is
trivial. This is a distinct gap from the earlier `process_failed` / `unparseable`
failures: the planner reaches a write route, but the generated content is not
meaningful. Recorded for the bulk-fix pass (content-quality / grounding gap).
Manual fallback used for the design in the meantime.

### Agent run: shadow-mode issue-body draft — agent_run_failed
- Status: `failed` | exit: `1` | no workspace effect (no `issue-body.md`).
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080` (bun, `FORMAL_AI_OFFLINE=1`)
- Task: "Write a GitHub issue body into issue-body.md … global shadow-mode configuration … formal-ai + qwen with saved logs … configurable PR folder … formal-ai only / qwen only."

**Diagnosis:** a multi-paragraph content-generation task ends in `agent_run_failed`
with no workspace effect. Consistent with the earlier `unparseable` and hollow
failures: long-form generation is not reliably reachable headlessly. Recorded for
the bulk-fix pass; manual fallback used to draft the issue.

### Agent run: shadow-folder slugify (small task) — process_failed / agent_run_failed
- Status: `failed` | exit: `1` | no workspace effect (no `shadow-folder.js`).
- CLI: `opencode` | model: `formal-ai` | base_url: `http://127.0.0.1:8080` (bun, `FORMAL_AI_OFFLINE=1`)
- Task (decomposed small): "Create shadow-folder.js exporting slugifyRequest(request) → kebab-case
  'list-me-files'; insert '-_-' in the middle when slug < 3 chars; promptFolderName(base, takenSet)
  appending '-2','-3'; add bun:test."

**Diagnosis:** even a small, well-scoped code-generation task ends in `process_failed` with no
workspace effect. Confirms headless code-gen is not reliably reachable. Per the improve-by-
delegation rule, the same task is sent to qwen (:9932) as the comparison/teacher signal; the
difference between qwen's answer and the manual fallback is the improvement input for Formal AI.
