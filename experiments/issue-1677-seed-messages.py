"""Write data/seed/telegram-bot-messages.lino (issue #1677, R379).

Every user-facing sentence of `rust/src/telegram_bot/` lives in that seed file
instead of a Rust literal. This one-shot generator records how the file was
first produced; edit the seed file directly afterwards. The settings
descriptions were read from the `description:` fields `keys.rs` had then;
those fields now live only in the seed.

Usage: python3 experiments/issue-1677-seed-messages.py <help-text-file> <keys.rs>
"""
import re
import sys

MESSAGES = {
    # commands.rs
    "help": open(sys.argv[1]).read(),
    "version": "formal-ai {version}",
    "reset_done": "The playground folder is empty again and its containers were removed.",
    "reset_failed": "The playground could not be reset: {error}",
    "forget_done": "Everything stored for this conversation (playground, settings, activity) was deleted.",
    "forget_failed": "The conversation folder could not be deleted: {error}",
    "get_usage": "Usage: `/get <path>` (see `/files`).",
    "trace_unavailable": "Traces are served by the formal-ai web app; this bot does not keep them.",
    "unknown_command": "Unknown command `/{name}`. Send /help for the list.",
    "guest_welcome": "Welcome! This private chat continues the request you started with a mention: send your follow-up here and I can run code and exchange files.\n\n{help}",
    "set_usage": "Usage: `/set [global] <key> <value>` (an empty value clears a conversation override). Send /settings for the keys.",
    "global_settings_denied": "Only the owner and admins can change global settings.",
    "restart_only_key": "`{key}` can only be changed in the global file or the environment, followed by a restart.",
    "not_changed": "Not changed: {problem}",
    "global_file_unwritable": "Not changed: the global file could not be written: {error}",
    "global_set": "Global `{key}` is now `{value}`.",
    "pinned_globally": "`{key}` is pinned globally. The owner or an admin can use `/set global {key} <value>`.",
    "chat_settings_denied": "Only the chat's administrators, the owner and admins can change this conversation's settings.",
    "settings_file_unwritable": "Not changed: the settings file could not be written: {error}",
    "scoped_set": "`{key}` is now `{value}` in this conversation.",
    "admin_owner_only": "Only the owner can grant or revoke admin rights.",
    "admin_usage": "Usage: `/admin add <user id>` or `/admin remove <user id>`.",
    "admin_added": "`{id}` is now an admin.",
    "admin_removed": "`{id}` is no longer an admin.",
    "admin_from_setting": "`{id}` is an admin through the `admin_ids` setting; change the global configuration to revoke it.",
    "admin_not_found": "`{id}` was not an admin.",
    "role_save_failed": "The role change could not be saved: {error}",
    "roles_denied": "Only the owner and admins can list roles.",
    "roles_list": "Owner: {owner}\nAdmins: {admins}\nAllowed private users: {allowed}",
    "allow_denied": "Only the owner and admins can allow private access.",
    "allow_usage": "Usage: `/allow <user id>` or `/disallow <user id>`.",
    "allowed": "`{id}` may now use the bot in a private chat.",
    "disallowed": "`{id}` may no longer use the bot in a private chat.",
    "change_save_failed": "The change could not be saved: {error}",
    "files_empty": "The playground folder is empty.",
    "files_list": "**Playground files**\n{files}",
    "files_more": "\n…and {count} more",
    "run_disabled": "Code execution was refused by `{backend}`: it is disabled here (`execution.enabled false`). Nothing ran.",
    "run_usage": "Usage: `/run` followed by a fenced code block (python, js or sh) or a shell command.",
    "run_unsupported": "`{tag}` blocks cannot be run directly; use python, js or sh, or give a shell command such as `/run rustc main.rs && ./main`.",
    # flow.rs
    "output_truncated": "\n…(output truncated; the full log is not kept)",
    "no_output": "(no output)",
    "execution_refused": "Code execution was refused by `{backend}`: {reason}\n\nNothing ran, so no output is reported.",
    "timed_out": "timed out after {ms} ms",
    "path_outside": "refusing path `{relative}` outside the playground",
    "no_run_command": "no run command for `{language}` programs",
    "private_denied": "This bot answers private messages only for allowed users. Ask the owner to run /allow {id}.",
    "owner_bootstrapped": "You are now the owner of this bot: you were the first person to message it privately and no owner was configured. Set FORMAL_AI_TELEGRAM_OWNER_ID to pin the owner explicitly.",
    "declined_blocked": "You declined the terms of use, so this bot does not process your messages. Send /terms to review and accept them.",
    "folder_unavailable_message": "The conversation folder could not be created on the bot's host, so this message was not processed.",
    "folder_unavailable_request": "The conversation folder could not be created on the bot's host, so this request was not processed.",
    "inbound_saved": "Saved `{name}` to the playground as `{shown}`.",
    "execution_disabled_note": "\n\nNot executed: code execution is disabled here (`execution.enabled false`). Nothing is reported as verified.",
    "produced_files": "Files in the playground: {files}. Send `/get <path>` to receive one.",
    "produced_more": "{count} more files were produced; use `/files` and `/get <path>`.",
    "not_a_playground_file": "`{relative}` is not a file in this conversation's playground.",
    "send_failed": "`{relative}` could not be sent: {error}",
    "fetch_failed": "`{name}` could not be fetched: {error}",
    "no_file_path": "`{name}` could not be fetched: Telegram returned no file path.",
    "store_failed": "`{name}` could not be stored: {error}",
    "download_failed": "`{name}` could not be downloaded: {error}",
    "terms_updated": "These terms were updated; please review the new version.",
    "terms_accepted": "Thank you. The terms are accepted and I will now answer your messages. Send /terms to review or withdraw consent at any time.",
    "terms_declined": "You declined the terms, so I will not process your messages or log your questions. Send /terms if you change your mind.",
    "guest_consent_needed": "Before I can answer, please open a private chat with me (button below) and accept the terms of use.",
    "guest_files_note": "\n\nFiles were produced in the playground; continue in a private chat and use `/get <path>` to receive them.",
    "inline_consent_needed": "Open a private chat with the bot and accept the terms of use first.",
    # mod.rs
    "guest_mode_off": "telegram-bot: Guest Mode is off for this bot (getMe supports_guest_queries=false); mentions in chats the bot has not joined are not delivered. Enable it in BotFather. Falling back to the membership flow.",
    # api.rs
    "curl_failed": "curl exited with {status}: {stderr}",
    "invalid_response": "invalid Bot API response: {error}",
    # attachments.rs
    "inbound_disabled": "`{name}` was not downloaded: inbound attachments are disabled (`attachments.inbound false`).",
    "type_not_allowed": "`{name}` was not downloaded: type `{mime}` is not in `attachments.allowed_types`.",
    "inbound_too_large": "`{name}` was not downloaded: {size} exceeds the {limit} inbound limit.",
    "outbound_disabled": "`{shown}` was not sent: outbound attachments are disabled (`attachments.outbound false`).",
    "outbound_too_large": "`{shown}` was not sent: {size} exceeds the {limit} limit for documents Telegram bots can send. The file is still in the playground.",
    # sandbox.rs
    "execution_disabled_reason": "code execution is disabled (`execution.enabled false`)",
    "runner_disabled_reason": "the sandbox runner is disabled (`sandbox.runner disabled`)",
    "unsafe_mount_reason": "the playground path cannot be mounted safely",
    "image_not_allowed": "image `{image}` is not in `sandbox.allowed_images`",
    "docker_unreachable": "the Docker daemon is not reachable: {reason}",
    "image_pull_failed": "the image `{image}` could not be pulled: {reason}",
    "snippet_unwritable": "the snippet could not be written to the playground: {error}",
    # settings.rs
    "settings_line_syntax": "line {line}: expected `key \"value\"`",
    "settings_line_unknown_key": "line {line}: unknown key `{key}`",
    "unknown_key": "unknown key `{key}`",
    "pinned_ignored": "`{key}` is pinned globally; the conversation value was ignored",
    "restrict_only_ignored": "`{key}` may only be restricted in a conversation; the value was ignored",
    "invalid_value": "`{key}`: invalid value `{value}`",
    "invalid_trigger": "`triggers`: invalid pattern `{pattern}`: {error}",
}


def quote(text):
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n") + '"'


def node_name(text):
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


keys_source = open(sys.argv[2]).read()
descriptions = re.findall(
    r'key: "([^"]+)",.*?description:\s*"((?:[^"\\]|\\.)*)",', keys_source, re.S
)

lines = [
    "telegram_bot_texts",
    '  record_type "telegram_bot_text_registry"',
    '  issue "1677"',
    '  language "en"',
]
for ident, text in MESSAGES.items():
    lines += [
        f"telegram_bot_text_{ident}",
        '  record_type "telegram_bot_text"',
        f'  id "{ident}"',
        f"  en {quote(text)}",
    ]
for key, description in descriptions:
    description = description.replace('\\"', '"')
    lines += [
        f"telegram_bot_setting_{node_name(key)}",
        '  record_type "telegram_bot_setting_description"',
        f'  id "{key}"',
        f"  en {quote(description)}",
    ]
print("\n".join(lines))
print(f"{len(MESSAGES)} messages, {len(descriptions)} settings", file=sys.stderr)
