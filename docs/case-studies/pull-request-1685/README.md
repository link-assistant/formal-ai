# PR #1685 · Integrating the Telegram rollout drafts

[PR #1685](https://github.com/link-assistant/formal-ai/pull/1685) originally
implemented [issue #1677](https://github.com/link-assistant/formal-ai/issues/1677)
on a branch parallel to the default branch. The December 1 checks ran against
`26808dd1f`. On December 2 the maintainer asked for integration with
[#1683](https://github.com/link-assistant/formal-ai/pull/1683) and
[#1684](https://github.com/link-assistant/formal-ai/pull/1684) and resolution of
the default-branch merge conflicts.
[Maintainer comment](https://github.com/link-assistant/formal-ai/pull/1685#issuecomment-7356346643)

The #1684 head `1730563bf` was already an ancestor of the PR branch.
The merge against `40752e93d` preserved the implementation shipped by
[#1686](https://github.com/link-assistant/formal-ai/pull/1686), including the
localized Links Notation seeds, package mirror and regenerated specification
witness. After the conflicts were resolved, the merge tree matched `main`.
The follow-up commits add behavioral changes to that released tree.

The parallel #1683 draft had an explicit regression for the settings guide and
seed coverage. Its equivalent here also checks that the documented scoping
matches the implementation and that each setting has a seed in every supported
reply language. #1685's stronger scoped-setting restriction assertion was
preserved. The tests now enter the branch's existing operational contract
pipeline. All 50 Telegram tests in the three operational shards passed on
`f5233531b`.
[Integration CI run](https://github.com/link-assistant/formal-ai/actions/runs/46970757059)

After the integration push, Cargo Audit reported that the `pin-project-lite`
versions in the three tracked Rust lockfiles had been yanked. A targeted
update to `0.2.19` passed the same audit locally.
[Pull request Security run](https://github.com/link-assistant/formal-ai/actions/runs/46970755698)

The default-branch JavaScript audit also reported vulnerable versions of
`cross-spawn`, `minimatch`, `glob`, `tar` and `ws`. The updated lockfiles keep
the callable CommonJS matcher facade and the existing `command-stream` pin.
The desktop archive adapter keeps `node-gyp`'s streamed header extraction
working with the patched `tar` release. The archive test covers both the
downloaded stream and the local-file call. All tracked JavaScript lockfiles
pass the audit.
[Default-branch JavaScript audit](https://github.com/link-assistant/formal-ai/actions/runs/46730432658/job/142940901841)
[Node Gyp's upstream Tar upgrade](https://github.com/nodejs/node-gyp/pull/3396)

Three JavaScript shards rejected the desktop manifest embedded in the
governed specification witness. The normal reviewed generator refreshed the
exact manifest bytes and SHA-256 in three desktop cases. A complete comparison
accounted for those six fields across 224 cases, 968 unsupported entries and
141 native source records. Both governed fixture suites exercise the refreshed
witness.
[Layered CI run](https://github.com/link-assistant/formal-ai/actions/runs/46976230946)

The fresh-install instructions now use a named volume for Telegram state,
so Docker initializes it from the image's writable directory. The Compose
instructions preserve the shared host path and describe its permissions.
The quick-start regression failed with the earlier Compose-only instructions
and passed after the standalone command was added.
The Telegram landing page now shows the same command in four languages and
in its HTML fallback. The browser check exercises the copy button and checks
that setup controls fit at mobile and desktop widths.
[Before](../issue-1677/raw-data/telegram-setup-before.png)
[After](../issue-1677/raw-data/telegram-setup-after.png)

The production CodeQL run reported four hard-coded nonce warnings in Telegram
tests. The scanner treated the Docker run naming parameter `nonce` as a
cryptographic input. Renaming it to `run_identifier` keeps the container name
format and removes the heuristic match. The fast pull-request test failed on
the previous parameter and passed after the rename.
[Production Security run](https://github.com/link-assistant/formal-ai/actions/runs/46730431834)
The read-only replay found zero unresolved findings in Rust and Actions.
GitHub returned “The server is busy” during the Rust report upload.
[Read-only Security run](https://github.com/link-assistant/formal-ai/actions/runs/46976265776)

The [issue case study](../issue-1677/README.md) records the requirement-by-requirement
verification, including live Telegram steps that require a test bot and account.
The [conversation snapshot](raw-data/conversation.json) captures the prior
automation updates and maintainer feedback. The inline-comment and review
snapshots were empty when the integration work started.
