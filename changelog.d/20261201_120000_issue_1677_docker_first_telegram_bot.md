---
bump: minor
---

### Added
- The Telegram bot is a Docker-first coding assistant. Each conversation gets a persistent playground folder, and every command runs in a fresh container that mounts only that folder. The container has no network, limited memory, CPU and processes, and must use an allowlisted image. `docker compose up -d` with only `TELEGRAM_BOT_TOKEN` starts it on the DinD image, without the host's `docker.sock` (issue #1677).
- Code execution is on by default. When it is refused, the reply names the backend and reports no invented output (issue #1677).
- Idle reset removes a conversation's containers after 60 minutes and keeps the folder; `/reset` empties the folder. Conversations idle for 7 days are deleted (issue #1677).
- Owner bootstrap or `FORMAL_AI_TELEGRAM_OWNER_ID`, `/admin add|remove`, `/allow`, `/disallow`. Private chats are denied by default (issue #1677).
- A versioned terms-of-use and privacy agreement with Accept and Decline buttons, required before anything is processed (issue #1677).
- Scoped `.lino` settings (`/settings`, `/set`). Unsafe keys are pinned globally, and restrict-only keys can only be tightened. Every key has a `FORMAL_AI_TELEGRAM_*` variable and is documented in `docs/configuration/telegram.md` (issue #1677).
- Inbound attachments are stored in the playground through `getFile`. Produced files are sent back with `sendDocument` on request ("give me the file"), with explained 20 MB and 50 MB refusals (issue #1677).
- Guest Mode answers `guest_message` with `answerGuestQuery` and a private-chat deep link. Optional inline mode is off by default (issue #1677).
- A question log that is pseudonymous, consent-gated, redacted and cleaned up after its retention period, and is turned off by `--silent` (issue #1677).

### Changed
- In groups and channels, the bot replies only when mentioned, replied to, sent a command, or matched by a per-chat trigger. The chat-title heuristic is removed. Long Markdown replies keep code fences balanced across parts and fall back to plain text when Telegram rejects the HTML (issue #1677).
- `compose.yaml` no longer limits allowed updates to messages, so the agreement buttons and Guest Mode work. An empty `FORMAL_AI_TELEGRAM_*` variable counts as unset (issue #1677).
