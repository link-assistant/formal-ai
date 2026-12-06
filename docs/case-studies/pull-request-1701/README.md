# Pull request #1701 — installer verification and diagnostics

[Pull request #1701](https://github.com/link-assistant/formal-ai/pull/1701) ·
[Issue evidence, investigation and verification](../issue-1700/README.md)

The draft opened on 2026-12-06 from `b079b3418`. Its initial diff changed
the PR creation marker. [Opening PR payload](raw-data/opening-pull-request.json) ·
[Opening workflow runs](raw-data/opening-runs.json)

The opening pull request had no [conversation comments](raw-data/conversation-comments.json),
[inline comments](raw-data/inline-comments.json) or [reviews](raw-data/reviews.json).
The implementation reuses the release archive and Cargo paths and places the
diagnostic command before release lookup so it remains usable when the
published release is unavailable. The PR links the demonstrated Cargo
behavior to upstream issue [rust-lang/cargo#17870](https://github.com/rust-lang/cargo/issues/17870).

The [opening workflow inventory](raw-data/opening-runs.json) belongs to the
placeholder SHA. Follow [PR #1701 checks](https://github.com/link-assistant/formal-ai/pull/1701/checks)
for the committed implementation. The local before-and-after regression
evidence lives with the issue case study.
