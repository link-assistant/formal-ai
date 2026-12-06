# CI/CD templates and guide comparison

The checked baseline was Formal AI `b6e9f625af89f2bdf5b8c75c9523d8d18fbf0fb9`. Each template came from its full recursive tree and source archive at the listed revision. The comparison rejects truncated tree metadata and missing tracked regular files before inventorying `.github` automation, CI scripts, recursively referenced scripts, build configuration and dependency locks. Every candidate has a SHA-256, path correspondence and matching control tags. Use `experiments/issue-1689/compare-ci-trees.py` from the repository root with this investigation directory and `--formal-ai-ref b6e9f625af89f2bdf5b8c75c9523d8d18fbf0fb9`. The source archives and recursive Git tree metadata are retained in the investigation checkout. [Exact revisions and counts](comparison-summary.tsv) · [Template CI file inventory](template-ci-files.tsv) · [Formal AI CI file inventory](formal-ai-ci-files.tsv.gz) · [Workflow controls census](workflow-controls.md)

| Template | All tracked files | CI candidates | Relevant controls in the tree |
| --- | ---: | ---: | --- |
| [JavaScript and TypeScript](https://github.com/link-foundation/js-ai-driven-development-pipeline-template/tree/45c1edecd368202ba12969b4592c06ff56133ad4) | 571 | 161 | Bounded suites and terminal gate coverage checks, lock audits, release steps and read-only workflow validation |
| [Rust](https://github.com/link-foundation/rust-ai-driven-development-pipeline-template/tree/7888b64da9b97206da6a932677133bb3efc918f1) | 384 | 115 | Scoped native tests, build cache controls, runner recovery and Cargo release checks |
| [Python](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/tree/e387d20da71be0d11b4d6865a62541e521daa1f8) | 352 | 115 | Ruff, pytest, package lock and audit gates, and explicit release permissions |
| [PHP](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/tree/92d88ffdf474aee86f13783b8df8cdd5d9f65daa) | 615 | 71 | Composer and PHPUnit, PHP static analysis, publication and terminal jobs |
| [C#](https://github.com/link-foundation/csharp-ai-driven-development-pipeline-template/tree/615935cb21186fe9c4a418e086f0034474ebbe6a) | 373 | 102 | .NET format, test and package checks, scoped cancellation and runner recovery |
| [C and C++](https://github.com/link-foundation/cpp-ai-driven-development-pipeline-template/tree/ea8492c7c03496e1aee173b22a756ec48ed0a57a) | 554 | 99 | CMake, CTest, lint, hard test budgets and release artifacts |
| [Java](https://github.com/link-foundation/java-ai-driven-development-pipeline-template/tree/ee25497cdc38c06c03352fced8822c5f7f44416c) | 212 | 28 | Maven build and publication policy, runner recovery, status per named job |
| [Go](https://github.com/link-foundation/go-ai-driven-development-pipeline-template/tree/5ff2ceba14a3e8ef0b7a1f8b0d05e6b48e845e5b) | 40 | 31 | gofmt, tests, package publication and runner acquisition recovery |
| [Kotlin](https://github.com/link-foundation/kotlin-ai-driven-development-pipeline-template/tree/71ceb3d5a1f3ea3554e0f63b4f11e7f5fabe2b42) | 48 | 17 | Gradle and Kotlin checks, tracked build inputs, container and artifact controls |
| [Swift](https://github.com/link-foundation/swift-ai-driven-development-pipeline-template/tree/0d91d2c3debe528bf92222411806931f44559f40) | 35 | 13 | Language-scoped jobs, native builds, Swift formatting and tests, and packaged evidence |
| Formal AI | 134,191 | 1,367 | Fast PR tests, separate native and publication jobs, evidence-based release admission |

## Hive Mind guide crosswalk

The source guide is pinned at the revision used by the initial investigation. Workflow-pattern counts are leads for source review. Reusable job counts and numbers of credential settings can differ from workflow step counts. [CI/CD Best Practices](https://github.com/link-assistant/hive-mind/blob/a133b6f69de031f897eaedbde5c6f5630b4f54a7/docs/CI-CD-BEST-PRACTICES.md)

| Principle | Control or action in Formal AI |
| --- | --- |
| 1. Check relevant paths | `ci-pull-request-admission.mjs`, the fast JS file inventory and the production green ledger scope checks to changed inputs. Retain the successful baseline and detect missing inputs. Add the published-image verifier to the fast inventory. |
| 2. Bound source size | The Rust and JS file-size gates apply the current ratchet. The evidence inventories are split and individually fit the maintained text limit. |
| 3. Automate formatting | Use the existing language gates and locked workflow parser. The changes here are JavaScript, YAML, Links Notation and documentation. |
| 4. Static analysis and lint | Use ShellCheck, actionlint, the workflow-concurrency parser, and hosted checks for native and other languages. |
| 5. Fail fast | Run the image factory and verifier replays in the fast lane. The JS template checks terminal coverage separately. Bind public verification status to the underlying jobs and test skipped, failed and missing results. Keep hard budget measurements and use opt-in timings to diagnose heavy work. |
| 6. Changeset-driven versions | Formal AI uses `changelog.d` and its own release projection. This PR adds a patch fragment. |
| 7. Check the actual merge | The existing PR lanes bind a base and simulate a fresh merge. The default head is verified against the PR branch before pushing. |
| 8. Pre-commit checks | Use `.pre-commit-config.yaml` and the documented manual fallback for this environment. Apply its checks to the actual changed file types. |
| 9. Automate release | Keep staged-byte qualification, candidate receipts, immutable digest validation and independent public download verification. The issue's blocked active release must still produce those receipts. |
| 10. Scope cancellation | Initial PR synchronize work may supersede old checks. Main publication queues, manual retries and completed workflow inputs retain their own execution context. Verify with the locked workflow concurrency gate. |
| 11. Detect secrets | Use the locked scanner and read-only workflow permissions. The status job consumes only internal enum results. |
| 12. Validate documentation | Use documentation and requirements checks. Link evidence to run, job and artifact IDs and pin guide and template source revisions. |
| 13. Build on native architectures | The existing `container-images.yml` native matrix uses private delegated nested cgroups for the full image. Reuse its settings at staged and manual published-image boundaries. Hosted candidate qualification still needs the actual build, registry and runtime. |
| 14. Lint workflows | Keep the pinned actionlint gate, its ShellCheck negative canary, separate concurrency syntax checking and zizmor permission auditing. |
| 15. Audit lockfiles | Formal AI combines the JS dependency registry and lock audit, Cargo audit, Python dependency graph checks and hosted vulnerability scanning. Its existing toolchain trust allowlist and intentionally scoped dependency sources apply to this change. |
| 16. Verify publication before building | Keep `Release Preflight` and the preflight/authentication dependencies for packages and registries. A successful preflight supplies no published-byte evidence. |
| 17. Distinguish broken checks from external conditions | Document cgroup launch and false green reporting as code defects. Preserve failure for unavailable Hive images, missing branch rules and missing benchmark evidence. Confirm genuine recovered executions using exact receipts. |

No template has the published full/slim image factory or the two-stage authenticated Desktop release follower from this repository. Useful cross-repository components are the status contract, the existing hard budget shell wrapper, ShellCheck, actionlint, Docker cgroup namespaces and the delivery/verification division in the guide. Versioned checkout permissions, retry behavior and lock policies in individual language templates remain relevant where their toolchain is present. The prior confirmed shared dependency issues are already open. [Python template #192](https://github.com/link-foundation/python-ai-driven-development-pipeline-template/issues/192) · [Kotlin template #7](https://github.com/link-foundation/kotlin-ai-driven-development-pipeline-template/issues/7) · [PHP template #61](https://github.com/link-foundation/php-ai-driven-development-pipeline-template/issues/61) · [actionlint](https://github.com/rhysd/actionlint) · [ShellCheck](https://github.com/koalaman/shellcheck)
