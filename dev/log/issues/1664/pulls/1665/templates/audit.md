# CI/CD template comparison for #1664

The [pinned commits](current-refs.tsv) and [comparison totals](comparison-summary.json) cover Formal AI at `f4a1b2a73b162b95f039a3c043661b3c673fb7b4` and all ten complete template trees. The local evidence includes each Git tree, archive, workflow-and-script inventory, and blob comparison. It uses the full 133,984-path Formal AI tree, including the archived CI evidence. The 18,690-path CI classification includes those historical files. The workflow changes below refer to live inputs. The comparison can be regenerated with `python3 experiments/issue-1656/compare_ci.py dev/log/issues/1664/pulls/1665` and the saved tree snapshots.

| Template | CI paths | Same path, differing content | Relevant pattern and repository decision |
| --- | ---: | ---: | --- |
| JavaScript | 131 | 15 | Fast source lane, relevant-path admission, and bounded recovery. Extend exact fast inventory coverage for CI policy and scope native replays by source. |
| Rust | 91 | 45 | Independent compilation, qualification and publication, bounded jobs, architecture-specific artifacts. Preserve the selected binary through verification and retain its client logs. The existing raw-artifact extraction defect still applies to the audited Rust template pin. |
| Python | 117 | 16 | Independent documentation/lint checks and predictable named artifact paths. The raw extraction template preserves the directory for a pattern match when merging is off. |
| PHP | 156 | 10 | Templates and documentation validated independently from package release. Formal AI's PHP surface here is the executable fixture and seed catalog. |
| C# | 111 | 15 | Layout-based path filters and per-platform artifact builds. The observed raw security artifact is selected by exact name, where flat extraction is the contract. |
| C/C++ | 92 | 13 | Independent syntax, code quality, documentation and infrastructure recovery. Preserve pinned runner images and rate-limit attribution. |
| Java | 33 | 6 | Bounded compile and static-analysis steps. Formal AI covers Java through catalog and executable output fixtures. |
| Go | 29 | 4 | Small workflow-lint and release entry points and relevant-path selectors. Formal AI shares its admission planner across languages. |
| Kotlin | 13 | 1 | Separate dependency maintenance and language quality gates. Keep Kotlin executable output fixture coverage. |
| Swift | 21 | 1 | Separate embedded check entry point, native image legs and release jobs. The desktop lanes already provide the relevant native target boundary. |

Runtime and fixture languages use the maintained language-specific contracts. The templates' package publishers apply to the owned deliverables and registries. The reproduced Rust extraction mismatch is already open with an exact fixture, root cause, and code suggestion. The pin remains unchanged since the prior audit. [Rust template report](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/issues/274#issuecomment-7256681827) · [Formal AI comparison from #1661](https://github.com/link-assistant/formal-ai/blob/f4a1b2a73b162b95f039a3c043661b3c673fb7b4/dev/log/issues/1656/pulls/1661/templates/audit.md)

## Seventeen Hive Mind practices

| Practice | Verification and application |
| --- | --- |
| 1. Run relevant checks | The PR admission classifier reads the actual merge tree on uncertainty. It now selects work-item fixtures and affected native modules on later edits as well as source changes. |
| 2. File size limits | The JS line-limit ratchet and pre-commit size check apply to checked-in evidence. Raw logs and third-party archives have a local hash index so they can be retrieved without committing bulky copies. |
| 3. Formatting | The repo's Rust formatter and hygiene hooks apply. Run rustfmt on each changed Rust file. |
| 4. Static analysis | The narrow native and JS check groups exercise changed source. Existing Clippy and workflow lints retain their responsibilities. |
| 5. Fast fail | Byte drift and benchmark concurrency have focused tests. Native families compile the existing focused binaries. Per-client and enclosing budgets give the release verification step time to return diagnostics. |
| 6. Changeset versioning | A patch fragment feeds the existing release automation. |
| 7. Verify merge result | The current main commit is an ancestor of the branch. Effective main rules still omit three statuses. The repository's main-only admin diagnostic already prints the required configuration. |
| 8. Pre-commit | The environment lacks pre-commit. Manual checks cover changed files and hosted native CI owns compilation under the mixed-change resource policy. |
| 9. Release automation | The existing selected-source and candidate-binary provenance gates remain in effect. The Codex report publication smoke exercises actual shell approval and a recording publication boundary. |
| 10. Concurrency | Check attempts have unique groups where results count independently. Released-ledger publication retains its serialized write queue. |
| 11. Secret detection | Security and dependency workflows already enforce the tracked surface. Share immutable run references and concise result receipts. |
| 12. Documentation validation | Existing documentation policy and link checks cover tracked docs. Evidence links use immutable run, job, or commit identifiers. |
| 13. Native architecture | Release, desktop and container coverage use the existing native runner/architecture policy. The reported regressions already reproduce on Linux. |
| 14. Workflow lint | The repository and templates use actionlint, ShellCheck, and repository-specific schema rules. The External Benchmarks jobs now meet both native fixture and JS policy expectations. |
| 15. Dependency audit | Existing dependency and security lanes remain independent. Replay the approved CLI fixture against the release's pinned Codex client. |
| 16. Prove publishing access early | Existing release preflight tests credentials ahead of builds. The stock-client fixtures use only the recording GitHub command. |
| 17. Pipeline defects versus changed world | Treat WASM mode as a false positive, missed native checks as false negatives, outstanding cache pressure as a measured risk, and supplier changes as real capability results. Keep missing Hive runtime identity at zero credit. |

[Hive Mind CI/CD Best Practices](https://github.com/link-assistant/hive-mind/blob/main/docs/CI-CD-BEST-PRACTICES.md)

## Existing components evaluated

- GitHub's Actions REST endpoints provide exact run, job and artifact identity. The repository's selection and timeout collectors retain source SHA, event, and attempt. General-purpose path filters could reduce classifier code if they retain the exact merge-ref and retry semantics. [GitHub workflow runs API](https://docs.github.com/en/rest/actions/workflow-runs) · [dorny/paths-filter](https://github.com/dorny/paths-filter)
- The Codex app server provides a stock JSON-RPC transport and one-time command approval. Switching only the publication fixture exercises the approval that interactive clients use. Changing global client approval policy or dropping the planner's request would lose the behavior required by #1654. [Codex app-server protocol](https://developers.openai.com/codex/app-server/) · [Codex v0.171.0 source](https://github.com/openai/codex/tree/rust-v0.171.0/codex-rs/app-server-protocol)
- Git already supports byte comparisons that ignore executable-bit changes. Turning off file mode for the one comparison retains path and content checks without introducing a new hash implementation. [Git core.fileMode](https://git-scm.com/docs/git-config#Documentation/git-config.txt-corefileMode)
- The existing process-group budget wrapper already produces real failed-job annotations and reaps descendants. It supports optional heartbeats and bounded sccache logging. An unrestricted CI timeout is only a backstop. [Existing wrapper](https://github.com/link-assistant/formal-ai/blob/f4a1b2a73b162b95f039a3c043661b3c673fb7b4/scripts/run-with-budget-warning.sh)
- Actionlint and ShellCheck catch schema and shell issues. Neither can establish publishing credentials, runtime identity, benchmark accuracy or a reproduced product result. [Actionlint](https://github.com/rhysd/actionlint) · [ShellCheck](https://github.com/koalaman/shellcheck)
