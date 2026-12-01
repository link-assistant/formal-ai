---
bump: minor
---

### Added
- The Telegram bot is a Docker-first coding assistant (issue #1677). Every conversation gets a persistent playground folder. That folder is the only mount of an ephemeral `docker run --rm` container per command, which runs with an allowlisted image, no network, dropped capabilities and memory, CPU, pids and time limits. Execution is on by default. A refusal names the backend and reports no output.
- After an idle timeout (60 minutes by default, configurable per chat) the playground's containers are removed and the folder is kept. `/reset` empties the folder, `/forget` deletes it, and folders idle for 7 days are cleaned up.
- In groups the bot replies only to a mention, a reply to its own message, its own commands, or optional per-chat trigger patterns. Private chats are denied by default; the owner, admins and users added with `/allow` get answers.
- The owner comes from `FORMAL_AI_TELEGRAM_OWNER_ID` or is the first private-chat user; the owner manages admins with `/admin add|remove`.
- Users must accept the terms and privacy notice with Accept/Decline buttons first. Consent is versioned, so changing the version asks again, and declining refuses processing.
- The bot supports Guest Mode (`guest_message` answered with `answerGuestQuery` and a private-chat handoff) and an optional inline mode.
- Inbound files are saved to the playground with `getFile` and ground the answer. "…and give me the file" sends the produced file with `sendDocument`, or the output as `result.txt`. Files above 50 MB are refused honestly.
- Questions go to a daily log. The log records only users who accepted the terms, uses a pseudonymous chat id, redacts personal data and expires after 30 days. `--silent` or `question_log.enabled false` turns it off.
- Settings live in scoped `.lino` files: a global file, `FORMAL_AI_TELEGRAM_*` environment variables, and per-chat files. Unsafe keys are pinned globally, and per-chat values can only tighten limits. `/set`, `/settings` and `/set global` (owner/admins only) edit them. See `docs/configuration/telegram.md`.
- The bot's replies and settings descriptions are seed data in English, Russian, Hindi, Chinese and Spanish. The bot answers in the language of the message, falling back to the Telegram client language and then English.

### Changed
- The chat-title heuristic that answered unaddressed group messages is removed, also from the webhook path.
- An empty `FORMAL_AI_TELEGRAM_ALLOWED_UPDATES` now polls the bot defaults, which add `callback_query`, `guest_message` and `inline_query`.
