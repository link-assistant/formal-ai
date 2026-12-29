# CI template comparison

The comparison starts from the complete tracked Git trees for all ten templates at the revisions in [the summary](comparison-summary.tsv) and Formal AI at `14a95dc5`. The two inventories contain 752 template CI candidates and 1,367 Formal AI candidates. They cover workflow files, local actions, CI scripts, recursively referenced scripts, package and build configuration, and dependency locks. Every row includes the SHA-256 of the file, the matching relationship to Formal AI, and the controls found in the file. The pinned source archives and recursive Git tree metadata are retained in the investigation checkout. [Template CI files](template-ci-files.tsv) · [Formal AI CI files (gzip)](formal-ai-ci-files.tsv.gz)

The existing comparison script checks that no tracked regular files are missing from the downloaded template archives. It starts with all paths, inventories automation and build configuration by path, and follows scripts referenced by the initial candidates. The control tags locate candidates for review. Each applicable control was then checked in its relevant Formal AI workflow or script. [Comparison script](../../../../../../../experiments/issue-1689/compare-ci-trees.py)

| Template | CI files | Practices represented in the tree |
| --- | ---: | --- |
| [JavaScript and TypeScript](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/tree/45c1edecd368202ba12969b4592c06ff56133ad4) | 161 | Separate fast checks, lock audits, release automation, workflow linting, and protected artifact paths |
| [Rust](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/tree/7888b64da9b97206da6a932677133bb3efc918f1) | 115 | Scoped native tests, build cache controls, bounded runners, Cargo release checks, and runner recovery |
| [Python](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/tree/e387d20da71be0d11b4d6865a62541e521daa1f8) | 115 | Ruff and pytest, per-package lock and security checks, and publishing permissions |
| [PHP](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/tree/92d88ffdf474aee86f13783b8df8cdd5d9f65daa) | 71 | Composer and PHPUnit checks, PHP static analysis, and package release validation |
| [C#](https://github.com/link-foundation/csharp-ai-driven-development-pipeline-template/tree/615935cb21186fe9c4a418e086f0034474ebbe6a) | 102 | .NET format, test and package jobs with scoped concurrency and runner recovery |
| [C++](https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template/tree/ea8492c7c03496e1aee173b22a756ec48ed0a57a) | 99 | CMake and CTest coverage, shell lint, time budgets, and release artifacts |
| [Java](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/tree/ee25497cdc38c06c03352fced8822c5f7f44416c) | 28 | Maven jobs, package publication checks, and scoped runner recovery |
| [Go](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/tree/5ff2ceba14a3e8ef0b7a1f8b0d05e6b48e845e5b) | 31 | gofmt, tests, package publication, and runner acquisition recovery |
| [Kotlin](https://github.com/link-foundation/kotlin-ai-driven-development-pipeline-template/tree/71ceb3d5a1f3ea3554e0f63b4f11e7f5fabe2b42) | 17 | Gradle and Kotlin checks, checked-in build inputs, and container and artifact controls |
| [Swift](https://github.com/link-foundation/swift-ai-driven-development-pipeline-template/tree/0d91d2c3debe528bf92222411806931f44559f40) | 13 | Language-scoped jobs, native builds, Swift formatting and tests, and packaged evidence |

## Guide controls applied to Formal AI

The numbering follows the pinned guide. Formal AI uses the controls below at its own build and publication boundaries. [Hive Mind CI/CD guide](https://github.com/link-assistant/hive-mind/blob/2ee456554b204c713738bed4286dae404e6d2970/docs/CI-CD-BEST-PRACTICES.md)

| Principle | Formal AI control and current finding |
| --- | --- |
| 1. Run checks on relevant changes | Release admission uses changed paths and separate quick, native and post-merge lanes. Place the new contract regressions in existing fast test files. |
| 2. File size limits | Keep both complete inventories individually under 1,500 lines. Compress the Formal AI inventory to stay within the investigation's evidence line budget. |
| 3. Automated formatting | Existing Rust formatting and shell syntax checks cover the changed tests and scripts. |
| 4. Static analysis and lint | Run the ShellCheck lane and pinned actionlint. Keep hosted Clippy and the language-specific gates. |
| 5. Fast failure | Use the fast JavaScript twins for the marker permissions, ladder exit propagation and exact lock resolutions ahead of native builds. |
| 6. Changeset versioning | Record the change in `changelog.d/1695.fixed.md`. The repository release workflow collects fragments. |
| 7. Validate the merge result | Release lint and native lanes simulate a fresh merge with base. Check the actual branch base before pushing. |
| 8. Pre-commit hooks | Use the repository's existing hook configuration. Run available equivalents in an environment without the pre-commit program. |
| 9. Release automation | Preserve staged-byte qualification, promotion, and the independent public download check. A successful unrelated or skipped job does not prove a tag was published. |
| 10. Concurrency | Existing workflow rules allow only initial synchronize runs to cancel older checks. Verify with the locked YAML parser and apply the one-push-per-round gate. |
| 11. Secret detection | Keep existing restricted artifact capture and credential redaction. Include compact public provenance and line references in Git. |
| 12. Documentation validation | Keep the local documentation and requirements checks. Link evidence to immutable revisions or run/job/artifact IDs. |
| 13. Native container architectures | Keep the existing native architecture image builds, and exercise actual nested limits. The marker replay tests the permission boundary with an unprivileged user. |
| 14. Workflow lint | Use the pinned actionlint plus ShellCheck. The separate concurrency lint qualifies the workflow queue syntax. |
| 15. Audit the dependency tree | Check the canonical registry name and both consumer locks. The npm audit gate confirms the previously affected paths alongside other package locks. |
| 16. Verify publication credentials before building | Keep the release preflight job and its dependency ordering. Distinguish an unavailable public tag from a successful preflight. |
| 17. Distinguish pipeline breakage from external change | Separate assertion drift and marker permissions from an upstream client regression, missing shared Hive producer receipt, repository rule settings, cache behavior, and benchmark variance. Keep the existing proof requirements in every case. |

## Upstream reuse and reports

- Use the published [npm Glob](https://github.com/isaacs/node-glob) implementation and the existing Formal AI callback adapter. The renamed dependency is specific to Formal AI's Electron override. The earlier shared audit defects are already filed for the [Python template](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/192), [Kotlin template](https://github.com/link-foundation/kotlin-ai-driven-development-pipeline-template/issues/7), and [PHP template](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/issues/61).
- Keep [ShellCheck](https://github.com/koalaman/shellcheck) and [actionlint](https://github.com/rhysd/actionlint) for the corresponding checks. Use [the npm audit interface](https://docs.npmjs.com/cli/commands/npm-audit) and the existing dependency gate for transitive defects.
- Formal AI's nested resource-verification marker and Task Ladder assertions have no corresponding implementation in the ten template trees. Their fixes belong in this repository. OpenCode and Hive Mind maintain the components involved in the shared runtime issues. Their existing reports contain the minimal replays and proposed fixes. [OpenCode shell continuation](https://github.com/anomalyco/opencode/issues/68493) · [Hive Mind producer contract](https://github.com/link-assistant/hive-mind/issues/3909) · [Hive Mind image acquisition](https://github.com/link-assistant/hive-mind/issues/4234)
