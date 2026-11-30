# Verification receipts for #1664

| Check | Result and evidence |
| --- | --- |
| WASM byte drift | The focused gate fixture failed with the original `git diff` on an executable-bit change. It passed after the fix, and a byte change still triggered the diagnostic. The selected WASM from artifact `15347707640` matches the committed SHA-256. |
| Benchmark concurrency | The new admission test failed on the two original jobs and passed after their run-specific groups were added. It also checks the existing serialized write queue. |
| Work-item linked job | The issue fixture and exact job URL now return different payloads. The JavaScript test asserts a successful job observation and no unresolved requirements. The native mock serves the same captured job. |
| Native arithmetic and rotation | The retained main test binary exercises the revised seed. Its integer prefix-scan and rotation composition regressions passed. The multilingual discovery test and revised examples require the exact-head native lane to compile their current definitions. |
| Native grid inference | The retained original binary reproduced the single-row grid failure. The source change preserves nested lists during type inference. Exact-head verification requires recompilation. |
| Actual Agent CLI | The retained selected release binary from artifact `15349000094` reproduced the database error under the old runner. The patched runner completed in four requests with pinned Agent CLI 0.27.0 and observed both the recording `gh` invocation and retained learning result. |
| Stock Codex publication | Pinned Codex 0.171.0 and the same selected binary passed through app-server with the one-time approved command. The baseline and a `codex exec` configuration override both reproduced the `Never` approval rejection. The recording `gh` fixture captured a nonempty issue body in the approved replay. |
| Stock Qwen publication | A 55-second shared budget terminated the four-process Qwen 0.28.4 replay after publication. Its four result records spent about 11 seconds on their turns combined. The replay now budgets each stock process separately and disables the optional update and network preconnect paths for this loopback fixture. The same pinned client and selected binary completed the four turns in 19, 15, 16 and 16 seconds and recorded the issue body. |
| Formal AI contribution | The maintained in-process driver ran a real read and edit probe. The read yielded an incomplete inventory and the edit returned a fallback without a tracked edit. No authorship credit was counted. |

The working checkout retains baseline and fixed check transcripts alongside the case study. The checked-in index records the inputs needed to reproduce them. Native Clippy and full test builds are assigned to hosted runners under the mixed-change resource policy.
