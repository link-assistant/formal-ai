# Telegram setup

## Docker-first coding assistant (issue #1677)

### Quick start

Create a bot with `@BotFather` and start it with its token. Keep the token out
of Git.

```bash
docker run -d --name formal-ai-telegram --restart unless-stopped --privileged \
  -e TELEGRAM_BOT_TOKEN=123:abc \
  -v formal-ai-telegram-state:/home/box/.formal-ai \
  -v formal-ai-telegram-docker:/var/lib/docker \
  ghcr.io/link-assistant/formal-ai:latest
```

The prepared image is based on `konard/box-dind`, which has its own Docker
daemon inside. The two volumes persist the bot state and inner Docker data.
Docker initializes the state volume from the image's writable
`/home/box/.formal-ai` directory. The daemon uses its own socket.
The first private chat makes that user the owner unless
`FORMAL_AI_TELEGRAM_OWNER_ID` is set. Send `/start`, accept the agreement and
send a short prompt to verify polling.

To share the host memory store with the other Compose services, run
`TELEGRAM_BOT_TOKEN=123:abc docker compose up -d` from the directory containing
`compose.yaml`. The host's `~/.formal-ai` must exist and be writable by the
image's `box` user. On Linux, Docker creates a missing bind source as root.
The default bot state directory is `telegram/` inside the mounted directory.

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
2. **Agreement.** The bot shows the terms and privacy notice with **Accept**
   and **Decline** buttons. Decisions are stored per user and per chat in
   `agreement.store` (defaults to `state_dir/consent.lino`). Upgrading from a
   release that stored one decision per user asks for fresh consent in each chat.
   - Declining refuses processing. Use `/terms` to change your decision.
   - A Telegram channel administrator or bot administrator can accept for
     an anonymous channel. Regular chat decisions apply to the individual.
   - Changing the version or rendered text asks again. Set
     `agreement.reconsent_on_text_change false` to use the version alone.
   - A stale button prompts the user to read the current agreement.
   - The template uses placeholders until the operator supplies contact details
     and policy URLs. The operator is responsible for the final terms.

   `/start`, `/help`, `/terms`, `/privacy` and `/version` work before acceptance.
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

   Set `sandbox.runner start` to use link-foundation/start with the same mount,
   network policy, and resource limits. The Docker image includes a compatible
   Start CLI. For a host installation use `start-command` 0.46.0 or a compatible
   release. Formal AI disables Start's tracking and automatic reports and
   removes its temporary run logs after the command finishes.
4. **Idle reset.** After `workspace.idle_reset_minutes` (60 by default) without
   activity, the conversation's containers are removed. This happens on the
   next turn, or from the periodic maintenance between polls. The folder is
   kept, so the next turn resumes in it. `/reset` empties the folder.
   `/forget` deletes it together with the conversation's settings.
5. **Retention.** Conversation folders idle for `workspace.retention_days` (7)
   days are deleted with their execution containers. A conversation may set a
   shorter retention period. Global settings, consent decisions and roles
   survive workspace cleanup. Question logs expire separately after
   `question_log.retention_days` (30 days).

### Attachments

- **Inbound.** Files you send, with or without a caption, are downloaded with
  `getFile` into `workspace/inbox/<name>`. Text files are also quoted into the
  question, up to 16 KiB, so the answer can use their content. Supported
  photo files are stored for commands. Files above
  `attachments.max_inbound_bytes` (Telegram's 20 MB `getFile` limit) or outside
  `attachments.allowed_types` are refused before download. Binary data
  presented as text is rejected during download validation. With
  `attachments.require_agreement false`, the bot can store incoming files in
  an addressed membership chat before consent. Solving and logging still
  require acceptance while the agreement is enabled. A decline blocks uploads.
- **Outbound.** Asking for a file ("…and give me the file", "send me the
  file") sends the files a run created with `sendDocument`. If the program only
  printed its result, that output is sent as `result.txt`. Without such a
  request, the reply lists the produced files and you can fetch one with
  `/get <path>`. Files above 50 MB (`attachments.max_outbound_bytes`) are
  refused with an explanation.

### Rendering

Answers are rendered from Markdown to Telegram HTML, including bold, italic,
strikethrough, underline, spoilers, links, lists, headings, quotes, expandable
quotes, inline code and language-tagged fences. Tables use fixed-width text. Long
answers are split at 4096 characters without breaking code fences; every part
is a balanced HTML fragment. If Telegram rejects the HTML, the same part is
sent again as plain text. `render.parse_mode plain` always sends plain text.
`thinking.animation` and `thinking.max_edits` control the progressive
"thinking" edits.

### Guest Mode and inline mode

- **Guest Mode.** Enable **Guest Mode** in the [BotFather MiniApp](https://t.me/Botfather?startapp).
  Telegram reports `supports_guest_queries` in `getMe`. In a chat the bot
  has never joined, mention its username with a request or reply directly to one
  of its guest answers. The bot receives that message and its direct reply
  context. It has access to only those messages. It answers once per summons
  through `answerGuestQuery` and follows the public-chat access and addressing
  rules. Guest chats use a separate workspace and consent record because
  guest chat IDs can overlap with membership chat IDs.
- The first guest answer shows the agreement with **Accept** and **Decline**
  buttons for the requester. After accepting, mention the bot again with the
  request. Mention it with `/terms` to review or change a decision. A policy
  that exceeds one guest message needs a shorter guest-compatible template
  or a private chat. A guest turn can run code and read supported uploads.
  The one-shot article carries text, and **Continue in private chat** opens
  a private conversation when the user has private access. Resend the request
  and any files there. Private and guest workspaces stay separate.
- **Inline mode.** Optional and off by default (`inline.enabled true` turns it
  on, together with `/setinline` in `@BotFather`). It answers one article
  result.

When `FORMAL_AI_TELEGRAM_ALLOWED_UPDATES` is empty, the bot polls `message`,
`edited_message`, `channel_post`, `edited_channel_post`, `callback_query`,
and `inline_query`. It includes `guest_message` when Guest Mode is enabled
and Telegram reports support. Set `guest.enabled false` to use the membership
flow only. Guest scopes can also opt out in their scoped settings file.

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
| `guest.enabled` | `FORMAL_AI_TELEGRAM_GUEST_ENABLED` | RestrictOnly | `true` | Answer `guest_message` updates with `answerGuestQuery`. |
| `inline.enabled` | `FORMAL_AI_TELEGRAM_INLINE_ENABLED` | Global | `false` | Answer `inline_query` updates with one article result. |
| `agreement.enabled` | `FORMAL_AI_TELEGRAM_AGREEMENT_ENABLED` | Global | `true` | Ask for terms/privacy consent before processing anything. |
| `agreement.version` | `FORMAL_AI_TELEGRAM_AGREEMENT_VERSION` | Global | `1` | Consent version; changing it asks everybody again. |
| `agreement.file` | `FORMAL_AI_TELEGRAM_AGREEMENT_FILE` | Global | (empty) | Optional file with a custom agreement text (`{version}`, `{operator}`, `{contact}`, `{retention_days}`, `{log_retention_days}`, `{terms_link}`, `{privacy_link}`, `{terms_url}`, and `{privacy_url}` placeholders). |
| `agreement.operator` | `FORMAL_AI_TELEGRAM_AGREEMENT_OPERATOR` | Global | `the operator of this bot` | Neutral operator name used in the agreement template. |
| `agreement.contact` | `FORMAL_AI_TELEGRAM_AGREEMENT_CONTACT` | Global | (empty) | Optional contact line used in the agreement template. |
| `agreement.terms_url` | `FORMAL_AI_TELEGRAM_AGREEMENT_TERMS_URL` | Global | (empty) | HTTPS URL for the full terms of use. |
| `agreement.privacy_url` | `FORMAL_AI_TELEGRAM_AGREEMENT_PRIVACY_URL` | Global | (empty) | HTTPS URL for the full privacy policy. |
| `agreement.reconsent_on_text_change` | `FORMAL_AI_TELEGRAM_AGREEMENT_RECONSENT_ON_TEXT_CHANGE` | Global | `true` | Require re-consent when the rendered text changes. A version change always requires a fresh decision. |
| `agreement.store` | `FORMAL_AI_TELEGRAM_AGREEMENT_STORE` | Global | `<state_dir>/consent.lino` | File for consent decisions. Change in the global file or environment and restart the bot. |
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
| `workspace.retention_days` | `FORMAL_AI_TELEGRAM_WORKSPACE_RETENTION_DAYS` | RestrictOnly | `7` | Delete a conversation after this many days without activity. A scope can shorten the global limit. A global value of 0 keeps workspaces indefinitely. |
| `attachments.inbound` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_INBOUND` | RestrictOnly | `true` | Download incoming files into the playground. |
| `attachments.require_agreement` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_REQUIRE_AGREEMENT` | RestrictOnly | `true` | Require agreement acceptance before downloading attachments while the agreement is enabled. |
| `attachments.max_inbound_bytes` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_MAX_INBOUND_BYTES` | RestrictOnly | `20971520` | Largest accepted incoming file (Telegram `getFile` allows 20 MB). |
| `attachments.allowed_types` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_ALLOWED_TYPES` | Global | `text/*,application/json,application/xml,application/x-yaml,application/toml,image/jpeg,image/png,image/webp,image/gif` | Comma-separated MIME allowlist (`*` suffix wildcards). |
| `attachments.outbound` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_OUTBOUND` | RestrictOnly | `true` | Allow `/get <path>` to send playground files with `sendDocument`. |
| `attachments.max_outbound_bytes` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_MAX_OUTBOUND_BYTES` | RestrictOnly | `52428800` | Largest file sent back (Telegram `sendDocument` allows 50 MB). |
| `attachments.auto_send_produced` | `FORMAL_AI_TELEGRAM_ATTACHMENTS_AUTO_SEND_PRODUCED` | Scoped | `false` | Send files a run created or changed without waiting for `/get`. |
| `question_log.enabled` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_ENABLED` | RestrictOnly | `true` | Record question log entries (also off under `--silent`). |
| `question_log.format` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_FORMAT` | Global | `jsonl` | `jsonl` or `lino`. |
| `question_log.dir` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_DIR` | Global | `<state_dir>/logs` | Question log folder. |
| `question_log.rotation` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_ROTATION` | Global | `daily` | Rotate files each UTC day, or each UTC hour with `hourly`. |
| `question_log.retention_days` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_RETENTION_DAYS` | Global | `30` | Delete daily log files older than this (0 keeps forever). |
| `question_log.redact` | `FORMAL_AI_TELEGRAM_QUESTION_LOG_REDACT` | Global | `true` | Mask e-mail addresses, phone numbers, URLs with credentials and token-like strings. |
| `render.parse_mode` | `FORMAL_AI_TELEGRAM_RENDER_PARSE_MODE` | Scoped | `HTML` | `HTML` (rendered Markdown) or `plain`. |
| `thinking.animation` | `FORMAL_AI_TELEGRAM_THINKING_ANIMATION` | Scoped | `true` | Stream progressive thinking edits before the answer. |
| `thinking.max_edits` | `FORMAL_AI_TELEGRAM_THINKING_MAX_EDITS` | Scoped | `4` | Cap on intermediate thinking edits. |


### Question log

The question log is on by default. Records go to
`question_log.dir/questions-YYYY-MM-DD.jsonl`, or `.lino`. Hourly rotation
adds the UTC hour to the filename. Each record holds:

- `timestamp`;
- the pseudonymous conversation `scope` (never the chat or user id);
- the sender's role;
- the redacted question;
- the detected intent, the outcome and any errors.

Only users who accepted the agreement are logged. Run with `--silent`
(`FORMAL_AI_SILENT=1`) or `question_log.enabled false` to turn the log off.
Bulk counts can use just the structured intent and outcome fields, for example
`jq -s 'group_by([.intent, .outcome]) | map({intent: .[0].intent, outcome: .[0].outcome, count: length})' questions-*.jsonl`
from the configured log directory.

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
7. **Guest Mode.** One article per summons, with a private-chat link for
   follow-ups and document exchange.
8. **Inline mode.** Off by default, one article result.
9. **Agreement template.** Neutral. The operator (`agreement.operator`) is the
   data controller, and a custom text can be supplied with `agreement.file`.
10. **Logging privacy.** Consent-gated, redacted and pseudonymous (SHA-256
    scope), with retention and a `--silent` opt-out.
11. **Markdown engine.** The existing Telegram HTML renderer is extended, and
    plain text is the fallback.
12. **Attachments.** Consent is required by default. Telegram supports
    20 MB inbound through `getFile` and 50 MB outbound through `sendDocument`.

## Host installation and webhook mode

Install the CLI to run the bot directly on a host with Docker available.

```bash
curl -fsSL https://raw.githubusercontent.com/link-assistant/formal-ai/main/scripts/install.sh | sh -s -- telegram
TELEGRAM_BOT_TOKEN=123:abc formal-ai telegram
```

On Windows PowerShell, set `$env:TELEGRAM_BOT_TOKEN='123:abc'` before running
`formal-ai telegram`. The native bot shares the append-only memory history
with the Desktop app and HTTP API when they use the same path. The default is
`~/.formal-ai/memory.lino` or `%APPDATA%\formal-ai\memory.lino`.

For a public HTTPS reverse proxy or a test harness, select webhook mode.

```bash
TELEGRAM_BOT_TOKEN=123:abc formal-ai telegram \
  --mode webhook --host 127.0.0.1 --port 8080
```

To debug a webhook, POST a fixture update to `/telegram/webhook` and inspect
the HTTP status and bot log. Set `FORMAL_AI_TELEGRAM_BOT_USERNAME` to the
bot's BotFather username to match mentions and `/command@username` to this
bot in public chats. A leading mention is removed before processing the
message or attachment caption.
