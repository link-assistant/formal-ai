# Telegram setup

The Telegram bot is a Docker-first coding assistant (issue #1677): every
conversation gets its own persistent playground folder, and each command runs
in a fresh, resource-limited container that sees only that folder.

## Quick start (Docker, recommended)

Create a bot with `@BotFather`, then start the prepared image. Only the token
is required:

```bash
TELEGRAM_BOT_TOKEN=123:abc docker compose up -d
```

The image is built on `konard/box-dind`: it runs its own Docker daemon inside
the container (`privileged: true` plus the `formal-ai-telegram-docker` volume
for `/var/lib/docker`). The host's `docker.sock` is **never** mounted. The
first code execution pulls the sandbox image (`konard/box-python:2.10.2` by
default) into that inner daemon.

State (roles, consent, conversation folders, the question log) lives under
`~/.formal-ai/telegram` on the host through the `~/.formal-ai` bind mount.

## Native install

```bash
curl -fsSL https://raw.githubusercontent.com/link-assistant/formal-ai/main/scripts/install.sh | sh -s -- telegram
TELEGRAM_BOT_TOKEN=123:abc formal-ai telegram
```

A native bot needs a reachable `docker` CLI for code execution. Without one,
every execution request is answered with a refusal that names the backend
(for example ``Code execution was refused by `docker:konard/box-python:2.10.2` ``)
and no output is ever invented. Set `FORMAL_AI_TELEGRAM_SANDBOX_RUNNER=disabled`
to turn execution off explicitly.

Polling is the default. For a public HTTPS reverse proxy or test harness, use
webhook mode:

```bash
TELEGRAM_BOT_TOKEN=123:abc formal-ai telegram \
  --mode webhook --host 127.0.0.1 --port 8080
```

Webhook mode is the stateless surface: it answers only addressed messages in
public chats (set `FORMAL_AI_TELEGRAM_BOT_USERNAME` so it recognises
`@mentions` of the bot), and does not run code or keep playgrounds.

On Windows PowerShell set `$env:TELEGRAM_BOT_TOKEN='123:abc'` before the same
command. Never commit the token.

Send `/start` and a short prompt to verify polling. For webhook debugging, POST
a fixture update to `/telegram/webhook` and inspect the HTTP status and bot log.

## When the bot replies

| Chat | Reply when |
| --- | --- |
| Group, supergroup, channel | The message mentions the bot (`@name` or a text mention), replies to one of the bot's messages, is a command (`/cmd` or `/cmd@name`), or matches a per-chat `triggers` regex. Nothing else — the chat title no longer matters. |
| Private | The sender is the owner, an admin or `/allow`-ed (`access.private=deny`, the default), or anyone (`access.private=allow`). Denied users get silence unless `access.deny_notice=true`. |

Messages from other bots are ignored. `triggers` is empty by default.

## Owner, admins and access

* The owner is `FORMAL_AI_TELEGRAM_OWNER_ID` when set. Otherwise the first user
  who writes in a private chat becomes the owner (`owner.bootstrap=true`) and is
  told so; the choice is stored in `<state_dir>/roles.lino`.
* `/admin add <id>`, `/admin remove <id>` (owner only), `/admins`.
* `/allow <id>`, `/disallow <id>` (owner and admins) grant private access.

## Terms of use and privacy

Before anything is processed, every user is shown a versioned agreement with
**Accept** / **Decline** buttons (`/terms` shows it again). Declining stops all
processing and logging for that user. Changing `agreement.version` asks
everybody again; buttons from an older version are rejected. The default text
is a neutral template: the operator of the bot is the data controller
(`agreement.operator`, `agreement.contact`, or a custom `agreement.file`).
Consent is stored in `<state_dir>/consent.lino`.

## Playground and execution

* Folder: `<state_dir>/conversations/<scope>/workspace`, where `<scope>` is a
  pseudonymous hash of the chat id.
* Each command runs as `docker run --rm --init --network none --cap-drop ALL
  --security-opt no-new-privileges --memory … --cpus … --pids-limit …
  --volume <folder>:/workspace` — the folder is the only mount.
* Only images listed in `sandbox.allowed_images` may run.
* Ask "run this" with a fenced block, or use `/run`, to execute code; answers
  report the exact backend and the observed output.
* `/files` lists the folder, `/get <path>` sends a file, `/reset` empties the
  folder, `/forget` deletes everything stored for the conversation.
* **Idle reset** (`workspace.idle_reset`, on, 60 minutes): the conversation's
  containers are removed, the folder is kept, and the next turn resumes in it.
* **Retention** (`workspace.retention_days`, 7): a conversation folder unused
  for that long is deleted.

## Attachments

* Incoming documents, photos, audio, voice and video are downloaded with
  `getFile` into `inbox/` in the playground (20 MB Telegram limit, MIME
  allowlist). Larger files are refused before download.
* "… give me the file", "send me the file", "as a file" or "download" sends the
  files a run produced with `sendDocument`; otherwise they are listed with a
  `/get` hint. Files above Telegram's 50 MB bot upload limit are refused with an
  explanation.

## Guest Mode and inline mode

Enable **Guest Mode** for the bot in `@BotFather` (Bot Settings → Guest Mode).
Then the bot can be mentioned in chats it is not a member of: it answers the
`guest_message` once with `answerGuestQuery` and adds a **Continue in private
chat** button (`https://t.me/<bot>?start=guest`). Guest answers never attach
files: files a run produced stay in that chat's playground and are fetched with
`/get` from a regular chat. Users who have not accepted the terms are asked to do so in
the private chat first. Disable with `guest.enabled=false`.

Inline mode is optional and off by default (`inline.enabled=true` and
`/setinline` in `@BotFather` to enable).

## Rendering

Replies use full Markdown rendered to Telegram HTML; long replies are split
with code fences kept balanced in every part. If Telegram rejects the HTML the
same message is resent as plain text. `render.parse_mode=plain` disables HTML;
`thinking.animation` controls the progressive thinking edits.

## Question log

Each answered question is appended to
`<state_dir>/logs/questions-YYYY-MM-DD.jsonl` with a timestamp, the
pseudonymous scope, the role, the redacted question, the intent, the outcome
and errors. It is on by default, only written for users who accepted the
terms, redacts e-mail addresses, phone numbers and tokens, and is deleted after
`question_log.retention_days` (30). `--silent` (or `question_log.enabled=false`)
turns it off.

## Settings

Settings are layered: built-in defaults, then the global Links Notation file
`<state_dir>/settings.lino` (or `FORMAL_AI_TELEGRAM_CONFIG`), then environment
variables (empty variables count as unset), then the per-conversation file
`<state_dir>/conversations/<scope>/settings.lino`. Each line is
`key "value"`. In a conversation, `/settings` shows the effective values and
`/set <key> <value>` changes a scoped one (anyone in a private chat; owner,
admins and the group's own administrators in groups); `/set global <key>
<value>` changes the global file (owner and admins).

Scopes:

* **Global** keys are pinned: a per-conversation file cannot change them
  (owner, sandbox image and limits, Docker program, log location, …).
* **Scoped** keys may be changed per conversation.
* **RestrictOnly** keys may only be made stricter per conversation (disable a
  switch, lower a limit), never relaxed.

| Key | Environment variable | Scope | Default | Meaning |
| --- | --- | --- | --- | --- |
| `state_dir` | `FORMAL_AI_TELEGRAM_STATE_DIR` | Global | `~/.formal-ai/telegram` | Root folder for roles, consent, conversation folders and logs. |
| `owner_id` | `FORMAL_AI_TELEGRAM_OWNER_ID` | Global | (empty) | Telegram user id of the owner. Empty: the first private-chat user becomes the owner when `owner.bootstrap` is on. |
| `owner.bootstrap` | `FORMAL_AI_TELEGRAM_OWNER_BOOTSTRAP` | Global | `true` | Let the first private-chat user claim ownership when no owner is configured. |
| `admin_ids` | `FORMAL_AI_TELEGRAM_ADMIN_IDS` | Global | (empty) | Comma-separated admin user ids added to those granted with `/admin add`. |
| `access.private` | `FORMAL_AI_TELEGRAM_ACCESS_PRIVATE` | Global | `deny` | `deny`: only the owner, admins and `/allow`-ed users get private replies; `allow`: everyone. |
| `access.deny_notice` | `FORMAL_AI_TELEGRAM_ACCESS_DENY_NOTICE` | Global | `false` | Answer a denied private message with a one-line notice carrying the sender's id (for `/allow`); off: stay silent. |
| `access.public` | `FORMAL_AI_TELEGRAM_ACCESS_PUBLIC` | Global | `allow` | `allow` or `deny` replies in groups, supergroups and channels. |
| `triggers` | `FORMAL_AI_TELEGRAM_TRIGGERS` | Scoped | (empty) | Extra regular expressions that address the bot in a public chat (repeatable; empty by default). |
| `guest.enabled` | `FORMAL_AI_TELEGRAM_GUEST_ENABLED` | Global | `true` | Answer `guest_message` updates with `answerGuestQuery`. |
| `inline.enabled` | `FORMAL_AI_TELEGRAM_INLINE_ENABLED` | Global | `false` | Answer `inline_query` updates with one article result. |
| `agreement.enabled` | `FORMAL_AI_TELEGRAM_AGREEMENT_ENABLED` | Global | `true` | Ask for terms/privacy consent before processing anything. |
| `agreement.version` | `FORMAL_AI_TELEGRAM_AGREEMENT_VERSION` | Global | `1` | Consent version; changing it asks everybody again. |
| `agreement.file` | `FORMAL_AI_TELEGRAM_AGREEMENT_FILE` | Global | (empty) | Optional file with a custom agreement text (`{operator}`, `{contact}`, `{retention_days}`, `{log_retention_days}` placeholders). |
| `agreement.operator` | `FORMAL_AI_TELEGRAM_AGREEMENT_OPERATOR` | Global | `the operator of this bot` | Neutral operator name used in the agreement template. |
| `agreement.contact` | `FORMAL_AI_TELEGRAM_AGREEMENT_CONTACT` | Global | (empty) | Optional contact line used in the agreement template. |
| `execution.enabled` | `FORMAL_AI_TELEGRAM_EXECUTION_ENABLED` | RestrictOnly | `true` | Run code in the per-conversation sandbox. |
| `execution.auto_run` | `FORMAL_AI_TELEGRAM_EXECUTION_AUTO_RUN` | RestrictOnly | `true` | Run generated programs (and fenced snippets the user asks to run) in the sandbox and attach the observed output; `/run` works either way. |
| `sandbox.runner` | `FORMAL_AI_TELEGRAM_SANDBOX_RUNNER` | Global | `docker` | `docker` (resource-limited `docker run`), `start` (link-foundation/start `$ --isolated docker`) or `disabled`. |
| `sandbox.image` | `FORMAL_AI_TELEGRAM_SANDBOX_IMAGE` | Global | `konard/box-python:2.10.2` | Image for every per-command container; must be in `sandbox.allowed_images`. |
| `sandbox.allowed_images` | `FORMAL_AI_TELEGRAM_SANDBOX_ALLOWED_IMAGES` | Global | `konard/box-python:2.10.2,konard/box-js:2.10.2,konard/box:2.10.2` | Comma-separated image allowlist. |
| `sandbox.network` | `FORMAL_AI_TELEGRAM_SANDBOX_NETWORK` | Global | `none` | `none` (no network) or `bridge`. |
| `sandbox.memory` | `FORMAL_AI_TELEGRAM_SANDBOX_MEMORY` | Global | `512m` | `docker run --memory`. |
| `sandbox.cpus` | `FORMAL_AI_TELEGRAM_SANDBOX_CPUS` | Global | `1` | `docker run --cpus`. |
| `sandbox.pids` | `FORMAL_AI_TELEGRAM_SANDBOX_PIDS` | Global | `256` | `docker run --pids-limit`. |
| `sandbox.timeout_seconds` | `FORMAL_AI_TELEGRAM_SANDBOX_TIMEOUT_SECONDS` | RestrictOnly | `60` | Wall-clock limit per command. |
| `sandbox.pull_timeout_seconds` | `FORMAL_AI_TELEGRAM_SANDBOX_PULL_TIMEOUT_SECONDS` | Global | `900` | Limit for the first pull of the sandbox image. |
| `sandbox.docker` | `FORMAL_AI_TELEGRAM_SANDBOX_DOCKER` | Global | `docker` | Docker CLI program. |
| `sandbox.start` | `FORMAL_AI_TELEGRAM_SANDBOX_START` | Global | `$` | link-foundation/start CLI program. |
| `workspace.idle_reset` | `FORMAL_AI_TELEGRAM_WORKSPACE_IDLE_RESET` | Scoped | `true` | After `workspace.idle_reset_minutes` of inactivity remove the conversation's execution containers; the playground folder stays and the next turn resumes in it (`/reset` empties it). |
| `workspace.idle_reset_minutes` | `FORMAL_AI_TELEGRAM_WORKSPACE_IDLE_RESET_MINUTES` | Scoped | `60` | Idle time before the playground is reset. |
| `workspace.retention_days` | `FORMAL_AI_TELEGRAM_WORKSPACE_RETENTION_DAYS` | Global | `7` | Delete a conversation folder after this many days without activity (0 keeps forever). |
| `attachments.inbound` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_INBOUND` | RestrictOnly | `true` | Download incoming files into the playground. |
| `attachments.max_inbound_bytes` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_MAX_INBOUND_BYTES` | RestrictOnly | `20971520` | Largest accepted incoming file (Telegram `getFile` allows 20 MB). |
| `attachments.allowed_types` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_ALLOWED_TYPES` | Global | `text/*,application/json,application/xml,application/pdf,application/zip,application/gzip,application/x-tar,application/x-yaml,application/toml,application/octet-stream,image/*` | Comma-separated MIME allowlist (`*` suffix wildcards). |
| `attachments.outbound` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_OUTBOUND` | RestrictOnly | `true` | Allow `/get <path>` to send playground files with `sendDocument`. |
| `attachments.max_outbound_bytes` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_MAX_OUTBOUND_BYTES` | RestrictOnly | `52428800` | Largest file sent back (Telegram `sendDocument` allows 50 MB). |
| `attachments.auto_send_produced` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_AUTO_SEND_PRODUCED` | Scoped | `false` | Send files a run created or changed without waiting for `/get`. |
| `question_log.enabled` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_ENABLED` | RestrictOnly | `true` | Record question log entries (also off under `--silent`). |
| `question_log.format` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_FORMAT` | Global | `jsonl` | `jsonl` or `lino`. |
| `question_log.dir` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_DIR` | Global | `<state_dir>/logs` | Question log folder. |
| `question_log.retention_days` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_RETENTION_DAYS` | Global | `30` | Delete daily log files older than this (0 keeps forever). |
| `question_log.redact` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_REDACT` | Global | `true` | Mask e-mail addresses, phone numbers, URLs with credentials and token-like strings. |
| `render.parse_mode` | `FORMAL_AI_TELEGRAM_RENDER_PARSE_MODE` | Scoped | `HTML` | `HTML` (rendered Markdown) or `plain`. |
| `thinking.animation` | `FORMAL_AI_TELEGRAM_THINKING_ANIMATION` | Scoped | `true` | Stream progressive thinking edits before the answer. |
| `thinking.max_edits` | `FORMAL_AI_TELEGRAM_THINKING_MAX_EDITS` | Scoped | `4` | Cap on intermediate thinking edits. |

## Decisions (issue #1677 open questions)

1. **Owner:** the configured `owner_id` wins; otherwise the first private-chat
   user is bootstrapped as owner and stored in `roles.lino`.
2. **Private deny:** the owner and admins always bypass `access.private=deny`;
   denied users get silence unless `access.deny_notice=true`.
3. **Idle reset vs. retention:** idle reset removes containers and keeps the
   folder; `/reset` empties the folder; retention deletes it after 7 idle days.
4. **Scoped settings location:** `settings.lino` next to each conversation's
   `workspace/`; every key is Global, Scoped or RestrictOnly.
5. **Triggers:** per-chat regular expressions, empty by default.
6. **Channels:** channel posts are gated like other public messages (mention,
   reply, command or trigger) and never get privileged commands.
7. **Guest Mode:** a single answer plus a private-chat deep link
   (`start=guest`); no attachments are sent through a guest answer.
8. **Inline mode:** off by default; when on it returns one article.
9. **Agreement:** a neutral template naming the operator as the controller;
   operators can supply their own text.
10. **Question log:** consent-gated, pseudonymous (scope hash, no user ids),
    redacted, with retention.
11. **Markdown:** extend the existing HTML renderer with fence-aware splitting
    and a plain-text fallback, rather than switching to MarkdownV2.
12. **Attachments:** require consent; 20 MB in (Telegram `getFile`) and 50 MB
    out (Telegram `sendDocument`).

## Memory

The native bot resolves the shared memory file, so a bot started alongside the
Desktop/API with the same environment sees the same append-only history at
`~/.formal-ai/memory.lino` or `%APPDATA%\formal-ai\memory.lino`. Docker must
mount that directory as described on the [Docker page](docker.md).
