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
