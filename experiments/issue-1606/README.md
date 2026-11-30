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

## Preflight replay

With the same client and the JavaScript server at 0.358.0 (`f4a1b2a73b162b95f039a3c043661b3c673fb7b4`), `Read lines 312 to 324 of preflight-credentials.sh.` returned the requested excerpt. A request to author the opt-in independently resolved the registry name to a web preview and left the script unchanged. `Run bash -n preflight-credentials.sh.` requested a terminal call with `-n preflight-credentials.sh` and failed with exit code 2.

The shell parser was consuming the interpreter as part of a tool-introduction prefix. The parser now preserves the interpreter when an option follows it. Run `bash experiments/agent_cli_e2e/run_issue_1606.sh` to replay the original syntax check and a Russian-language Bash version check against the JavaScript server. The test verifies that the actual Agent CLI executes each exact command successfully and leaves the file unchanged. The syntax-check step is verified independently.

The original preflight edit request still stopped after `pwd`. A separate authoring request omitted the registry hostname, reached the unknown-response handler and left the fixture unchanged.

## Workflow token removal replay

Give Agent CLI 0.27.0 the prompt `Delete the line containing 'secrets.CARGO_REGISTRY_TOKEN || secrets.CARGO_TOKEN' from .github/workflows/release.yml.` Start both the Formal AI JavaScript server and the client from the same isolated working directory. Use `git show f4a1b2a73:.github/workflows/release.yml` to populate the fixture. The provider model configuration used `limit.context: 262144` and `limit.output: 32768`.

Formal AI read the workflow, removed just the legacy token line and verified the resulting SHA-256. An independent byte comparison against the original with that one line removed also passed. This verifies the literal removal independently of the rest of the migration.

The initial 0.27.2 Read response stopped at line 829 under the client's 50 KB cap. A 96 KiB cap returned the entire file. With the shared workspace and larger context window, 0.27.2 made the same edit, but its Read output omitted the trailing newline and Formal AI rejected the resulting digest. The shared-workspace trial for the complete migration left the expected files unchanged. It wrote an unrelated `crates.io` file inside the fixture. Autonomous authorship of the preflight opt-in and complete migration remains unverified.
