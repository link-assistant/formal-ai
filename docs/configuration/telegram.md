# Telegram setup

Create a bot with `@BotFather`, then install and run polling mode:

```bash
curl -fsSL https://raw.githubusercontent.com/link-assistant/formal-ai/main/scripts/install.sh | sh -s -- telegram
TELEGRAM_BOT_TOKEN=123:abc formal-ai telegram
```

Polling is the default. For a public HTTPS reverse proxy or test harness, use
webhook mode:

```bash
TELEGRAM_BOT_TOKEN=123:abc formal-ai telegram \
  --mode webhook --host 127.0.0.1 --port 8080
```

On Windows PowerShell set `$env:TELEGRAM_BOT_TOKEN='123:abc'` before the same
command. Never commit the token.

The native bot resolves the shared memory file, so a bot started alongside the
Desktop/API with the same environment sees the same append-only history at
`~/.formal-ai/memory.lino` or `%APPDATA%\formal-ai\memory.lino`. Docker must
mount that directory as described on the [Docker page](docker.md).

Send `/start` and a short prompt to verify polling. For webhook debugging, POST
a fixture update to `/telegram/webhook` and inspect the HTTP status and bot log.


## Docker-first coding assistant (issue #1677)

The bot is a coding assistant that runs code for real. It refuses honestly when
it cannot run something, and it never reports success it did not observe.

### Quick start

```bash
TELEGRAM_BOT_TOKEN=123:abc docker compose up -d
```

The prepared image is based on `konard/box-dind`, which has its own Docker
daemon inside (Docker-in-Docker, kept in the `formal-ai-telegram-docker`
volume). The host's `docker.sock` is never mounted. Bot state lives in
`~/.formal-ai/telegram` on the host, which is mounted at
`/home/box/.formal-ai`. The first private chat with the bot makes that user the
owner unless `FORMAL_AI_TELEGRAM_OWNER_ID` is set.

### How a turn runs

1. **Gating.** In groups, supergroups and channels the bot answers only:
   - a message that mentions it (`@bot_username` or a `text_mention`);
   - a reply to one of its messages;
   - one of its commands (`/cmd` or `/cmd@bot_username`);
   - a match for a per-chat `triggers` regular expression.

   `triggers` is empty by default. Other bots are never answered.

   Private chats are denied by default. The owner, admins and users allowed
   with `/allow` get answers; `access.private allow` opens private chats to
   everyone.
2. **Agreement.** Before anything is processed, the bot sends the terms and
   privacy notice with **Accept** and **Decline** buttons. Consent is stored per
   user and per `agreement.version` in `state_dir/consent.lino`.
   - Declining refuses processing.
   - Changing the version asks everyone again.
   - A button from an old version is rejected with an alert, and the current
     agreement is sent again.

   `/start`, `/help`, `/terms`, `/privacy` and `/version` work without consent.
3. **Playground.** Each conversation gets the folder
   `state_dir/conversations/<scope>/workspace`, where `<scope>` is a SHA-256
   pseudonym of the chat id. Every command runs in a fresh, ephemeral container:

   ```
   docker run --rm --init --network none --security-opt no-new-privileges \
     --cap-drop ALL --memory 512m --memory-swap 512m --cpus 1 --pids-limit 256 \
     --volume <playground>:/workspace --workdir /workspace <allowlisted image> ...
   ```

   The playground is the **only** mount. Only images listed in
   `sandbox.allowed_images` can run. Network access is off unless
   `sandbox.network bridge` is set globally. If Docker is unreachable or the
   image is not allowed, the reply says "Code execution was refused by `docker:<image>`: <reason>" and reports no output.
4. **Idle reset.** After `workspace.idle_reset_minutes` (60 by default) without
   activity, the conversation's containers are removed. This happens on the
   next turn, or from the periodic maintenance between polls. The folder is
   kept, so the next turn resumes in it. `/reset` empties the folder.
   `/forget` deletes it together with the conversation's settings.
5. **Retention.** Conversation folders idle for `workspace.retention_days` (7)
   days are deleted. Question logs older than `question_log.retention_days`
   (30) days are deleted.

### Attachments

- **Inbound.** Files you send, with or without a caption, are downloaded with
  `getFile` into `workspace/inbox/<name>`. Text files are also quoted into the
  question, so the answer is grounded in their content. Files above
  `attachments.max_inbound_bytes` (Telegram's 20 MB `getFile` limit) or outside
  `attachments.allowed_types` are refused before anything is downloaded.
- **Outbound.** Asking for a file ("…and give me the file", "send me the
  file") sends the files a run created with `sendDocument`. If the program only
  printed its result, that output is sent as `result.txt`. Without such a
  request, the reply lists the produced files and you can fetch one with
  `/get <path>`. Files above 50 MB (`attachments.max_outbound_bytes`) are
  refused with an explanation.

### Rendering

Answers are rendered from Markdown to Telegram HTML: bold, italic, links,
lists, quotes, and fenced code as `<pre><code class="language-…">`. Long
answers are split at 4096 characters without breaking code fences; every part
is a balanced HTML fragment. If Telegram rejects the HTML, the same part is
sent again as plain text. `render.parse_mode plain` always sends plain text.
`thinking.animation` and `thinking.max_edits` control the progressive
"thinking" edits.

### Guest Mode and inline mode

- **Guest Mode.** Enable it for your bot in `@BotFather` (Bot Settings → Guest
  Mode), then the bot can be mentioned in chats it is not a member of. It
  receives a `guest_message` update and answers once with `answerGuestQuery`.
  The answer is an article result with a "Continue in private chat" button
  that deep-links to `https://t.me/<bot>?start=guest`. Guests who have not
  accepted the agreement get that button and a note instead of an answer.
  Attachments and execution are not available in guest answers. Turn it off
  with `guest.enabled false`.
- **Inline mode.** Optional and off by default (`inline.enabled true` turns it
  on, together with `/setinline` in `@BotFather`). It answers one article
  result.

When `FORMAL_AI_TELEGRAM_ALLOWED_UPDATES` is empty, the bot polls `message`,
`edited_message`, `channel_post`, `edited_channel_post`, `callback_query`,
`guest_message` and `inline_query`.

### Owner, admins and commands

| Command | Who | Effect |
| --- | --- | --- |
| `/start`, `/help`, `/version` | everyone | Greeting, command list, version. |
| `/terms`, `/privacy` | everyone | Show the agreement again. |
| `/run <command>` or `/run` + fenced code | allowed users | Run in the playground container. |
| `/files`, `/get <path>` | allowed users | List playground files, send one. |
| `/reset`, `/forget` | allowed users | Empty the playground, delete the conversation folder. |
| `/trace` | allowed users | Show the reasoning trace of the last answer. |
| `/settings` | allowed users | Show effective settings and problems for this chat. |
| `/set <key> <value>` | private chat user, chat admins, owner/admins | Change a conversation setting (scoped keys only, restrict-only keys only tighter). |
| `/set global <key> <value>` | owner, admins | Change a global setting, saved in `state_dir/settings.lino`. |
| `/allow <id>`, `/disallow <id>` | owner, admins | Grant or revoke private access. |
| `/admin add <id>`, `/admin remove <id>`, `/admins` | owner | Manage admins. |

### Settings

Settings come from four layers. Later layers win:

1. built-in defaults;
2. the global file, `state_dir/settings.lino` or `FORMAL_AI_TELEGRAM_CONFIG`;
3. environment variables, `FORMAL_AI_TELEGRAM_<KEY>` with dots replaced by
   `_`;
4. the conversation file, `state_dir/conversations/<scope>/settings.lino`.

Each key has a scope that limits what the conversation file can do:

- **Global** keys are pinned, so the conversation value is ignored and listed
  as a problem in `/settings`.
- **RestrictOnly** keys can only be tightened per conversation: turned off, or
  given a lower limit.
- **Scoped** keys can be changed freely per conversation.

Settings files use Links Notation, one `key value` per line:

```
sandbox.timeout_seconds 30
triggers "^bot:"
```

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


### Question log

The question log is on by default. Records go to
`question_log.dir/questions-YYYY-MM-DD.jsonl`, or `.lino`. Each record holds:

- `timestamp`;
- the pseudonymous conversation `scope` (never the chat or user id);
- the sender's role;
- the redacted question;
- the detected intent, the outcome and any errors.

Only users who accepted the agreement are logged. Run with `--silent`
(`FORMAL_AI_SILENT=1`) or `question_log.enabled false` to turn the log off.

### Design decisions

These answer the open questions of issue #1677:

1. **Owner.** `owner_id` wins. Without it, the first private-chat user becomes
   the owner (`owner.bootstrap`), stored in `state_dir/roles.lino`.
2. **Owner bypass.** The owner and admins always pass the private-chat deny
   and the `access.public deny` switch.
3. **Reset semantics.** Idle reset removes containers and keeps the folder.
   `/reset` empties the folder. Retention deletes it.
4. **Scoped settings.** One `settings.lino` beside each conversation's
   `workspace/`, which programs cannot reach. The `Global`, `RestrictOnly` and
   `Scoped` key scopes decide what a chat can change.
5. **Triggers.** Regular expressions, set per chat, empty by default. They
   replace the old chat-title heuristic, which is removed.
6. **Channel posts.** They are gated like any public message. Posts have no
   sender, so privileged commands are impossible there.
7. **Guest Mode.** A one-shot answer plus a deep-link handoff to the private
   chat. No attachments and no execution.
8. **Inline mode.** Off by default, one article result.
9. **Agreement template.** Neutral. The operator (`agreement.operator`) is the
   data controller, and a custom text can be supplied with `agreement.file`.
10. **Logging privacy.** Consent-gated, redacted and pseudonymous (SHA-256
    scope), with retention and a `--silent` opt-out.
11. **Markdown engine.** The existing Telegram HTML renderer is extended, and
    plain text is the fallback.
12. **Attachments.** They require consent. The limits follow Telegram: 20 MB
    inbound through `getFile`, 50 MB outbound through `sendDocument`.
