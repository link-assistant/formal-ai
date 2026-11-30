# Formal AI trials for the crates.io publishing migration

The [original Hive Mind attempt](https://github.com/link-assistant/formal-ai/actions/runs/44887093662/artifacts/14701211144) selected PR #1607 with zero implementation files. Its serving receipt says the selected Hive Mind checkout did not emit `attempt-identity.json`, as tracked in [Hive Mind #3909](https://github.com/link-assistant/hive-mind/issues/3909).

## Local trials

The trials served the JavaScript build from commit `4910b07d82348fa9cc7f28a923d3a7cf5fcb3fa2` with a loopback endpoint and Agent CLI 0.27.2. The server reported Formal AI 0.357.7. The client worked from an isolated copy of the two workflows, the canonical release source packet, the release generator and its direct source inputs, the preflight script, and the Rust publish script. `FORMAL_AI_SOURCE_USAGE_RUST_GRAMMAR=false` selected the JavaScript grammar. The server used its offline network policy, and the three trials below disabled the client `codesearch`, `websearch`, and `webfetch` tools after an initial preflight investigation repeated `codesearch` without opening the file.

| Trial | Requested result | Observed result |
| --- | --- | --- |
| Workflow ownership | Read the two release workflows and identify both caller job IDs and both staged crate-publish job IDs. | The client issued Read calls and returned an excerpt of `release.yml`. It did not identify the four jobs. |
| Standalone preflight | Add a caller opt-in to check crates.io authentication in the publisher. Preserve the standalone default and image probes, and run `bash -n`. | The client called `pwd` and returned its output. The preflight script was unchanged. |
| Whole migration | Implement both workflows through the release generator, prioritize OIDC with optional legacy fallback, and preserve preflight and publication gates. | The client searched, attempted a write to an unrelated file named `crates.io`, and reported a workspace effect verification failure. The expected source files were unchanged. |

All three client processes exited zero. Comparing the task files with their original Git blobs yielded no qualifying changes. These trials provide zero autonomous authorship credit for the migration.
