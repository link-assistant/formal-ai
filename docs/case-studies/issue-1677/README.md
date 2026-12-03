# Issue #1677 · Docker-first Telegram coding assistant

[Issue #1677](https://github.com/link-assistant/formal-ai/issues/1677) requested a
persistent playground per conversation, Docker execution enabled by default,
and operator control over access, agreements, attachments and question logs.
[PR #1686](https://github.com/link-assistant/formal-ai/pull/1686) landed the
initial implementation on December 1, 2026, and the repository recorded it in
v0.359.0. [PR #1685](https://github.com/link-assistant/formal-ai/pull/1685)
reconciles the parallel implementation drafts with that release. The issue's
GitHub sub-issue list was empty at review time.

The original runtime required an explicit execution backend, and the Telegram
handler lacked a workspace and consent flow. The released runtime keeps those
features under the Rust polling bot. Review of the released code found four
remaining problems. Consent keyed only by user ID carried across chats. A guest
update shared a namespace with a member update and relied on private consent.
The bot opened user-writable workspace paths directly when publishing or
uploading a file. Retention applied only the global value and could leave
execution containers behind when idle reset was disabled.

| Requirement | Implementation and verification |
| --- | --- |
| Docker with DinD and token-only startup | The quick-start command uses named state and Docker volumes initialized by the image. A regression checks that the command needs only the bot token. The Compose profile selects `telegram-bot` and shares host state when its directory is writable by the image's `box` user. Live Telegram startup and reply still require a test bot token. |
| Real code execution by default | `/run` and recognized coding prompts invoke resource-limited Docker in the polling bot. The operational tests execute the mounted program via a fake Docker CLI and check observed results. Real execution with the default Box image through a live bot remains unverified. |
| Workspace isolation and idle reset | The Docker plan mounts one workspace and uses an allowlisted image, no network by default and resource limits. The unit tests assert the invocation and idle cleanup, file reuse, reset and forget. Bot writes use anchored paths on Unix. Uploads read the anchored file and stage a size-limited copy before using Telegram. |
| Public, private and guest gating | Tests cover mentions, replies, commands, address triggers, private default-deny and guest capability fallback. Guest acceptance is bound to the requester and guest scope. The real no-invite client interaction and guest callbacks remain unverified. |
| Owner, admins and access | The flow tests cover first-private-user bootstrap, owner privilege, grant/revoke and private allowlisting. Channel administrators can give consent on behalf of an anonymous channel. |
| Scoped Links Notation settings | Tests exercise per-chat overrides, global changes by privileged users, blocked unsafe overrides and restricted limits. Guest and membership settings use separate scope folders. |
| Terms and privacy | First contact sends the neutral agreement. Decisions are per user and chat, and re-consent tracks policy text and version. Tests exercise stale buttons, decline, independent scopes and persisted decisions. Operators can supply URLs, templates and the decision store path. |
| Formatting and progress | HTML remains the default. Tests cover code splits and plain fallback for member and guest replies. Parse mode and thinking edits have scoped settings. |
| Attachments | Tests cover text file grounding, the inbound limit, refusal of unsupported binary inputs, attachment consent and the outbound file round trip. A guest article can report the result in place. The private-chat link supports a follow-up with separately supplied files. |
| Default question log | Tests check pseudonymous scope, redaction, consent and log cleanup. The log location, rotation period, format and opt-out are documented. |
| Temporary workspaces | The retention test covers the seven-day default, a shorter scoped limit, removal of scope containers with idle reset disabled, and global state surviving. Failed Docker cleanup is retried on maintenance instead of dropping the folder. |
| Configuration and automated checks | The JavaScript test verifies the settings table against declared keys, scopes and five-language seed descriptions. The existing operational native CI suite replays the Telegram regressions. |

The released direct Docker runner implements per-command ephemeral execution.
It preserves the sandbox controls used in the test plan. The optional
`link-foundation/start` runner is available for operator-managed deployments.
The JavaScript and TypeScript stateless webhook routes have separate deployment
and execution contracts. The stateful controls here apply to the polling bot.

A local Docker smoke test with a small Alpine image stopped before executing
the program. The daemon could pull the image, but its runtime reported an
invalid cgroup v2 domain when it tried to start the resource-limited container.
[Docker runtime output](raw-data/docker-smoke.log)

The Compose service binds a host directory owned by the operator. Docker
creates a missing bind source with the daemon's ownership, and Box hands off
the bot process to the `box` user. The standalone command uses the image's
owned state directory to initialize a named volume on a fresh machine.
[Docker bind mount behavior](https://docs.docker.com/engine/storage/bind-mounts/#syntax)
[Pinned Box entrypoint](https://github.com/link-foundation/box/blob/v2.10.2/ubuntu/24.04/dind/dind-entrypoint.sh)
The Docker image check on `main` built that directory with `box` ownership
and ran a nested container that printed `formal-ai-dind-ok`.
[Default-branch Docker runtime check](https://github.com/link-assistant/formal-ai/actions/runs/46730432658/job/142953914259)

The [reference agreement and Telegram Markdown flow](https://github.com/deep-assistant/telegram-bot)
informed the interaction. The polling bot uses Telegram HTML with fallback
because its HTML renderer already supports balanced reply parts, code fences
and the progressive editing flow. Telegram documents the one-reply guest
model and BotFather setup in its [Guest Bots guide](https://core.telegram.org/bots/features#guest-bots)
and the article content in [answerGuestQuery](https://core.telegram.org/bots/api#answerguestquery).

A bounded Formal AI JavaScript session read `compose.yaml` and identified
`telegram-bot` as the default service. A separate edit probe asking it to
shorten the workspace retention policy per scope returned an unknown-task
answer. The edit was made directly and carries no self-hosting credit.
[Captured edit response](raw-data/formal-ai-edit-attempt.log)

## PR #1683 integration

The conflict resolution in [PR #1683](https://github.com/link-assistant/formal-ai/pull/1683)
keeps the implementations from #1686 and #1685. The recovered single-language
message seeds, debt ceiling, and older consent, file, and command handling had
been superseded on the default branch. The previous draft's failure at the
literal-predicate debt ceiling and its stale source inventory and witness
were measured against the old head `ec0bbf2d8`.
[Previous draft checks](https://github.com/link-assistant/formal-ai/actions/runs/46562394932)
[Previous source checks](https://github.com/link-assistant/formal-ai/actions/runs/46562394490)

One remaining webhook regression was reproducible with a public document
message whose caption was `@formal_ai_bot:/version` and whose first caption
entity described the mention. The webhook accepted the update and passed the
addressing prefix to the solver, which echoed it instead of handling `/version`.
The JavaScript, TypeScript, and Rust webhooks now use the same text and entity
pair for gating and prompt preparation. The regression expects the package
version. A separate case preserves an unrelated leading mention when a later
mention addresses the bot.

The bundled Start CLI now takes the same resource and confinement arguments
as the direct Docker runner. An explicit shell avoids auxiliary containers
for shell detection. The DinD smoke test supplies those flags to Start and
checks a marker that the command writes to its sole bind mount. A local probe
captured the installed Start 0.46.0 CLI's arguments and checked the resulting
Docker `HostConfig` with `docker inspect`. The single bind, network, capability,
memory, CPU, and process settings matched. The container could be created, but
the local cgroup configuration refused to start it. The direct
Docker runner remains the default. Start's attached output includes wrapper
diagnostics, and host installations may only have Docker available.
[Start CLI runtime options](https://github.com/link-foundation/start/blob/main/js/src/lib/usage.js)

The v0.359.1 package verification failed when the release's recording GitHub
CLI rejected `gh auth token --hostname github.com`. The report command then
returned a prefilled issue URL, which left the client verifiers without a
publication receipt. The fixtures now model successful authentication without
recording it as a publication. The release fixture regression fails against
the previous recorder. The Agent CLI and Codex publication replays passed
against the staged v0.359.1 binary and the updated fixtures. The separate
OpenCode replay also passed against that binary using its existing fixture.
[Default-branch package verification](https://github.com/link-assistant/formal-ai/actions/runs/47064598212/job/144122010649)
[Agent CLI replay failure](https://github.com/link-assistant/formal-ai/actions/runs/47064598212/job/144117502122)

A bounded Formal AI JavaScript edit probe on a temporary copy returned its
unknown-task response and produced zero changed bytes. The follow-up edits
carry zero autonomous authorship credit.
