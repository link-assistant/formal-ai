# Issue 1720 verification plan

Use one PR. Freeze the reasoning units before evaluating Formal AI.

1. Reconstruct the run history, classify all annotations, check previous fixes and identify shared causes.
2. Trace the yanked dependency through standalone analysis and registry refresh. Verify against the registry.
3. Identify the concurrency policy for publication dispatch and verify all jobs.
4. Resolve the audited npm graph for each managed root. Re-run the production audit.
5. Reproduce the header extraction failure, repair the stream contract and test both archive paths.
6. Protect desktop artifact production from a transient console upload failure while retaining evidence.
7. Verify the selected Hive source layout, draft diagnostics and work-item preflight imports against upstream.
8. Reproduce MBPP/5 using the released runtime and verify the benchmark floor without changing the grader.
9. Check required statuses and human remediation, stale PRs and timing signals.
10. Compare full trees and CI scripts for all ten templates against the Hive guide and report shared defects.
11. Run focused regressions and hooks, check main and branch runs, push as one batch, review PR diff and wait for CI and review apps.
