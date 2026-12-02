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
pipeline.

The [issue case study](../issue-1677/README.md) records the requirement-by-requirement
verification, including live Telegram steps that require a test bot and account.
The [conversation snapshot](raw-data/conversation.json) captures the prior
automation updates and maintainer feedback. The inline-comment and review
snapshots were empty when the integration work started.
