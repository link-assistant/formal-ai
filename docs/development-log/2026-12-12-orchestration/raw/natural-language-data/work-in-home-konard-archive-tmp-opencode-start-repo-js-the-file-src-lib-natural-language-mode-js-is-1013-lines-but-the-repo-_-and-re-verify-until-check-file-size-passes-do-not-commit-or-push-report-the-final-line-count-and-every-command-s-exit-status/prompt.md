# Work in /home/konard/Archive/tmp/opencode/start-repo/js. The file src/lib/natural-language-mode.js is 1013 lines but the repo enforces a 1000-line maximum (scripts/check-file-size.mjs, run via 'bun run check:file-size'). Compress COMMENTS ONLY — do not change any code logic, identifiers, string literals, or behavior — so the file ends up at 1000 lines or fewer. Apply these exact comment replacements (use python3 string replace, matching exactly):

REPLACEMENT 1 — replace this 4-line block:
  // Settled means the target produced a final answer: an ok receipt with no
  // tool calls. A failed receipt or an exhausted time budget leaves the run
  // unsettled — the task did not actually complete.
  let settled = false;
with this 2-line block:
  // Settled: ok receipt with no tool calls; else unsettled.
  let settled = false;

REPLACEMENT 2 — replace this 16-line block:
  // Corrector semantics: targets run in configured order (Formal AI first,
  // then Qwen), and the last target that ran as an agent is the final
  // authority — it sees the workspace the earlier targets left and corrects or
  // completes the work. The command succeeds when the final authority settled:
  // its receipt is ok, it produced a final answer instead of exhausting its
  // time budget, and its work is sound — either it ran no tool calls at all
  // (a plain answer) or at least one of them succeeded. Exploratory tool
  // failures inside the authority's run are dataset backlog, not command
  // failures, because the corrector recovers from them; only an unsettled run
  // or an authority whose every tool call failed fails the command. Earlier
  // targets' failures are logged receipts — the dataset backlog — not command
  // failures, because the corrector exists precisely for them. When no agent
  // target ran (endpoints unconfigured, or plain targets only), the
  // established contract holds: target-level errors are logged receipts, and
  // only rejected targets or failed tool calls fail the command.
with this 6-line block:
  // Corrector semantics: targets run in configured order and the last agent
  // target is the final authority. It succeeds when settled: an ok receipt
  // with a final answer (not an exhausted budget), and either no tool calls
  // or at least one successful one. Exploratory and earlier-target failures
  // are dataset backlog, not command failures. With no agent target, the
  // established contract holds: only rejected targets or failed tool calls
  // fail the command.

REPLACEMENT 3 — replace this 3-line block:
  // The loop always runs at least once and assigns receipt before it is read,
  // so no initializer is needed.
  let receipt;
with this 2-line block:
  // The loop always runs at least once and assigns receipt before it is read.
  let receipt;

After the replacements, verify ALL of these and report each exit status:
1. 'wc -l src/lib/natural-language-mode.js' — must be 1000 or fewer.
2. 'bun run check:file-size' — must exit 0.
3. 'bun run lint' — must exit 0.
4. 'bun run format:check' — must exit 0.
5. 'bun test ./test/natural-language-mode.js' — must exit 0 with all tests passing (report pass/fail counts).
If the file is still over 1000 lines after the replacements, compress other comments further (never code, never string literals) and re-verify until check:file-size passes. Do not commit or push. Report the final line count and every command's exit status.

```text
Work in /home/konard/Archive/tmp/opencode/start-repo/js. The file src/lib/natural-language-mode.js is 1013 lines but the repo enforces a 1000-line maximum (scripts/check-file-size.mjs, run via 'bun run check:file-size'). Compress COMMENTS ONLY — do not change any code logic, identifiers, string literals, or behavior — so the file ends up at 1000 lines or fewer. Apply these exact comment replacements (use python3 string replace, matching exactly):

REPLACEMENT 1 — replace this 4-line block:
  // Settled means the target produced a final answer: an ok receipt with no
  // tool calls. A failed receipt or an exhausted time budget leaves the run
  // unsettled — the task did not actually complete.
  let settled = false;
with this 2-line block:
  // Settled: ok receipt with no tool calls; else unsettled.
  let settled = false;

REPLACEMENT 2 — replace this 16-line block:
  // Corrector semantics: targets run in configured order (Formal AI first,
  // then Qwen), and the last target that ran as an agent is the final
  // authority — it sees the workspace the earlier targets left and corrects or
  // completes the work. The command succeeds when the final authority settled:
  // its receipt is ok, it produced a final answer instead of exhausting its
  // time budget, and its work is sound — either it ran no tool calls at all
  // (a plain answer) or at least one of them succeeded. Exploratory tool
  // failures inside the authority's run are dataset backlog, not command
  // failures, because the corrector recovers from them; only an unsettled run
  // or an authority whose every tool call failed fails the command. Earlier
  // targets' failures are logged receipts — the dataset backlog — not command
  // failures, because the corrector exists precisely for them. When no agent
  // target ran (endpoints unconfigured, or plain targets only), the
  // established contract holds: target-level errors are logged receipts, and
  // only rejected targets or failed tool calls fail the command.
with this 6-line block:
  // Corrector semantics: targets run in configured order and the last agent
  // target is the final authority. It succeeds when settled: an ok receipt
  // with a final answer (not an exhausted budget), and either no tool calls
  // or at least one successful one. Exploratory and earlier-target failures
  // are dataset backlog, not command failures. With no agent target, the
  // established contract holds: only rejected targets or failed tool calls
  // fail the command.

REPLACEMENT 3 — replace this 3-line block:
  // The loop always runs at least once and assigns receipt before it is read,
  // so no initializer is needed.
  let receipt;
with this 2-line block:
  // The loop always runs at least once and assigns receipt before it is read.
  let receipt;

After the replacements, verify ALL of these and report each exit status:
1. 'wc -l src/lib/natural-language-mode.js' — must be 1000 or fewer.
2. 'bun run check:file-size' — must exit 0.
3. 'bun run lint' — must exit 0.
4. 'bun run format:check' — must exit 0.
5. 'bun test ./test/natural-language-mode.js' — must exit 0 with all tests passing (report pass/fail counts).
If the file is still over 1000 lines after the replacements, compress other comments further (never code, never string literals) and re-verify until check:file-size passes. Do not commit or push. Report the final line count and every command's exit status.
```
