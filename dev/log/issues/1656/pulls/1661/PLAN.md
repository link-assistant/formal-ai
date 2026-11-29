# Issue 1656 work plan

- Capture the complete issue and PR record, the referenced run logs and artifact, and the latest main and branch snapshots with commit identities.
- Reconstruct the sequence of events. Classify each failure, misleading result and actionable warning by its first causal signal, then trace the shared producers and consumers.
- Compare the full CI/CD file trees and script contents across the ten templates and the Hive Mind guidance. Report reproduced shared defects upstream and record applicability of each practice.
- Fix the supported causes across the repository, add focused replay tests, and record verification by requirement.
- Review the complete PR diff, synchronize main, update the PR, and monitor the pushed head and review feedback.

## Acceptance checklist

| Requirement | Evidence or remaining verification |
| --- | --- |
| Read the issue, its linked runs and the three PR review surfaces | GitHub snapshots, job logs and artifact receipts are indexed in the [investigation](README.md). The sub-issue endpoint returned an empty list. |
| Compare all ten trees and CI scripts and apply the Hive guidance | The [audit](templates/audit.md) records the ten pinned trees, all seventeen practices, applicability, changes, and the shared Rust template report. |
| Repair each observed first-party CI failure and protect against recurrence | The [failure table](README.md#failure-analysis-and-replay) maps causes, changes and focused tests. The sixth pipeline passes its 26 executed jobs, including all selected native contract families, and its read-only cleanup audit succeeds. All three Layered failure groups reproduce locally and pass after correcting the affected test contracts. The replacement head still needs hosted checks. |
| Re-establish the full binary ladder and ensure adequate headroom | All 66 jobs passed on main. The worst step reached 94.3% of its budget. The ladder compiles test changes and its admission remains main-only. The replay checks stable staging on the candidate. A full timed run on the candidate requires main admission. |
| Enforce required status contexts and document administrator remediation | Main's headroom audit identifies the three missing contexts and gives the exact administrator action. The weekly benchmark ledger now uses a reviewed pull request and an exact-base check. The fixtures verify read-only measurement, publication scope and exact-head dispatch. Scheduled publication, remaining direct release writers and active-rule enforcement still need hosted or administrator verification. |
| Meet the unchanged external floors | The exact fourth batch scores 20/20 HumanEval, 17/20 MBPP and 2/20 GSM8K online. Isolated ranking probes pass two of the three remaining MBPP cases against the original grader. The hosted native checks pass on the production routing and ranking changes. The exact executable still needs full-slice verification. See the [per-case evidence](analysis/external-benchmarks.md). |
| Demonstrate a verified implementation-bearing Hive result and hosted work-item effects | The original Hive attempt has zero capability credit. The full archived planner replay collects 53 page receipts and eight current workflow files. It reports 66 requirement rows and zero edits or checks. Clause-to-source binding, implementation, and independent acceptance remain open alongside the upstream launch receipt. The latest hosted effects attempt failed during Docker preflight, which now has a scoped replay and longer shared budget. |
| Finalize PR #1661 | Review the full diff, verify the pushed head, address review feedback, and mark ready once the outstanding requirements are verified. |
