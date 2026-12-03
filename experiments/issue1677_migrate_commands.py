import sys
sys.path.insert(0, sys.argv[1])
from issue1677_migrate_library import apply
HELP = """**formal-ai coding assistant**

Ask a question, or ask me to write and run code. In groups, mention me, reply to my message or use a command.

**Playground**
• Every conversation has its own folder; each command runs in a fresh, resource-limited container with no network that sees only that folder.
• `/run` followed by a fenced code block or a shell command runs it now.
• `/files` lists the folder, `/get <path>` sends a file, `/reset` empties the folder, `/forget` deletes everything stored for this conversation.
• Send a file to put it in `inbox/`; ask for "the file" to get produced files back.

**Settings and access**
• `/settings` shows this conversation's settings, `/set <key> <value>` changes a conversation setting, `/set global <key> <value>` changes a global one (owner/admins).
• `/admin add|remove <id>`, `/admins`, `/allow <id>`, `/disallow <id>` (owner/admins).
• `/terms` shows the terms of use and privacy notice; `/version` shows the version."""
src_help_start = '/// `/help` text (Markdown).\npub const HELP: &str = "'
records = [("help", HELP)]
pairs = []
p = 'rust/src/telegram_bot/commands.rs'
text = open(p).read()
a = text.index(src_help_start); b = text.index('the version.";\n', a) + len('the version.";\n')
pairs.append((text[a:b], '/// `/help` text (Markdown), read from the response seed (R379).\nfn help() -> String {\n    say("help", &[])\n}\n'))
pairs.append(('use super::{BotApi, TelegramBot, sandbox};', 'use super::{BotApi, TelegramBot, sandbox, say};'))
pairs.append(('"help" => self.reply(turn, HELP),', '"help" => self.reply(turn, &help()),'))
pairs.append(('let text = format!("formal-ai {}", env!("CARGO_PKG_VERSION"));', 'let text = say("version", &[("version", env!("CARGO_PKG_VERSION"))]);'))
records.append(("version", "formal-ai {version}"))
pairs.append(('''Ok(()) => String::from(
                        "The playground folder is empty again and its containers were removed.",
                    ),
                    Err(error) => format!("The playground could not be reset: {error}"),''',
'''Ok(()) => say("reset_done", &[]),
                    Err(error) => say("reset_failed", &[("error", &error.to_string())]),'''))
records += [("reset_done", "The playground folder is empty again and its containers were removed."),
            ("reset_failed", "The playground could not be reset: {error}")]
pairs.append(('''Ok(()) => String::from(
                        "Everything stored for this conversation (playground, settings, activity) was deleted.",
                    ),
                    Err(error) => format!("The conversation folder could not be deleted: {error}"),''',
'''Ok(()) => say("forget_done", &[]),
                    Err(error) => say("forget_failed", &[("error", &error.to_string())]),'''))
records += [("forget_done", "Everything stored for this conversation (playground, settings, activity) was deleted."),
            ("forget_failed", "The conversation folder could not be deleted: {error}")]
pairs.append(('self.reply(turn, "Usage: `/get <path>` (see `/files`).");', 'self.reply(turn, &say("get_usage", &[]));'))
records.append(("get_usage", "Usage: `/get <path>` (see `/files`)."))
pairs.append(('''"trace" => self.reply(
                turn,
                "Traces are served by the formal-ai web app; this bot does not keep them.",
            ),''', '''"trace" => self.reply(turn, &say("trace_unavailable", &[])),'''))
records.append(("trace_unavailable", "Traces are served by the formal-ai web app; this bot does not keep them."))
pairs.append(('''&format!("Unknown command `/{name}`. Send /help for the list."),''', '''&say("unknown_command", &[("name", name)]),'''))
records.append(("unknown_command", "Unknown command `/{name}`. Send /help for the list."))
pairs.append(('''        let mut text = String::from(HELP);
        if payload.trim() == GUEST_HANDOFF_PAYLOAD {
            text = format!(
                "Welcome! This private chat continues the request you started with a mention: send your follow-up here and I can run code and exchange files.\\n\\n{text}"
            );
        }''', '''        let mut text = help();
        if payload.trim() == GUEST_HANDOFF_PAYLOAD {
            text = say("guest_handoff_welcome", &[("help", &text)]);
        }'''))
records.append(("guest_handoff_welcome", "Welcome! This private chat continues the request you started with a mention: send your follow-up here and I can run code and exchange files.\n\n{help}"))
pairs.append(('''            self.reply(
                turn,
                "Usage: `/set [global] <key> <value>` (an empty value clears a conversation override). Send /settings for the keys.",
            );''', '''            self.reply(turn, &say("set_usage", &[]));'''))
records.append(("set_usage", "Usage: `/set [global] <key> <value>` (an empty value clears a conversation override). Send /settings for the keys."))
pairs.append(('''                self.reply(
                    turn,
                    "Only the owner and admins can change global settings.",
                );''', '''                self.reply(turn, &say("set_global_forbidden", &[]));'''))
records.append(("set_global_forbidden", "Only the owner and admins can change global settings."))
pairs.append(('''                    &format!("`{key}` can only be changed in the global file or the environment, followed by a restart."),''',
'''                    &say("set_restart_only", &[("key", key)]),'''))
records.append(("set_restart_only", "`{key}` can only be changed in the global file or the environment, followed by a restart."))
pairs.append(('''            if let Err(problem) = candidate.apply(key, &[value.to_owned()]) {
                self.reply(turn, &format!("Not changed: {problem}"));''', '''            if let Err(problem) = candidate.apply(key, &[value.to_owned()]) {
                self.reply(turn, &say("not_changed", &[("problem", &problem)]));'''))
records.append(("not_changed", "Not changed: {problem}"))
pairs.append(('''                    &format!("Not changed: the global file could not be written: {error}"),''', '''                    &say("set_global_write_failed", &[("error", &error.to_string())]),'''))
records.append(("set_global_write_failed", "Not changed: the global file could not be written: {error}"))
pairs.append(('''                &format!("Global `{key}` is now `{}`.", self.settings.display(key)),''', '''                &say(
                    "set_global_done",
                    &[("key", key), ("value", &self.settings.display(key))],
                ),'''))
records.append(("set_global_done", "Global `{key}` is now `{value}`."))
pairs.append(('''                &format!("`{key}` is pinned globally. The owner or an admin can use `/set global {key} <value>`."),''', '''                &say("set_pinned_globally", &[("key", key)]),'''))
records.append(("set_pinned_globally", "`{key}` is pinned globally. The owner or an admin can use `/set global {key} <value>`."))
pairs.append(('''            self.reply(
                turn,
                "Only the chat's administrators, the owner and admins can change this conversation's settings.",
            );''', '''            self.reply(turn, &say("set_chat_forbidden", &[]));'''))
records.append(("set_chat_forbidden", "Only the chat's administrators, the owner and admins can change this conversation's settings."))
pairs.append(('''        if let Some(problem) = rejected.first() {
            self.reply(turn, &format!("Not changed: {problem}"));''', '''        if let Some(problem) = rejected.first() {
            self.reply(turn, &say("not_changed", &[("problem", problem.as_str())]));'''))
pairs.append(('''                &format!("Not changed: the settings file could not be written: {error}"),''', '''                &say("set_write_failed", &[("error", &error.to_string())]),'''))
records.append(("set_write_failed", "Not changed: the settings file could not be written: {error}"))
pairs.append(('''            &format!(
                "`{key}` is now `{}` in this conversation.",
                applied.display(key)
            ),''', '''            &say(
                "set_done",
                &[("key", key), ("value", &applied.display(key))],
            ),'''))
records.append(("set_done", "`{key}` is now `{value}` in this conversation."))
pairs.append(('''self.reply(turn, "Only the owner can grant or revoke admin rights.");''', '''self.reply(turn, &say("admin_forbidden", &[]));'''))
records.append(("admin_forbidden", "Only the owner can grant or revoke admin rights."))
pairs.append(('''            self.reply(
                turn,
                "Usage: `/admin add <user id>` or `/admin remove <user id>`.",
            );''', '''            self.reply(turn, &say("admin_usage", &[]));'''))
records.append(("admin_usage", "Usage: `/admin add <user id>` or `/admin remove <user id>`."))
pairs.append(('''        let text = match action {
            "add" | "grant" => {
                self.roles.admins.insert(id);
                format!("`{id}` is now an admin.")
            }
            "remove" | "revoke" => {
                if self.roles.admins.remove(&id) {
                    format!("`{id}` is no longer an admin.")
                } else if self.settings.admin_ids.contains(&id) {
                    format!(
                        "`{id}` is an admin through the `admin_ids` setting; change the global configuration to revoke it."
                    )
                } else {
                    format!("`{id}` was not an admin.")
                }
            }
            _ => String::from("Usage: `/admin add <user id>` or `/admin remove <user id>`."),
        };''', '''        let shown = id.to_string();
        let slots = [("id", shown.as_str())];
        let text = match action {
            "add" | "grant" => {
                self.roles.admins.insert(id);
                say("admin_added", &slots)
            }
            "remove" | "revoke" => {
                if self.roles.admins.remove(&id) {
                    say("admin_removed", &slots)
                } else if self.settings.admin_ids.contains(&id) {
                    say("admin_from_settings", &slots)
                } else {
                    say("admin_not_admin", &slots)
                }
            }
            _ => say("admin_usage", &[]),
        };'''))
records += [("admin_added", "`{id}` is now an admin."), ("admin_removed", "`{id}` is no longer an admin."),
            ("admin_from_settings", "`{id}` is an admin through the `admin_ids` setting; change the global configuration to revoke it."),
            ("admin_not_admin", "`{id}` was not an admin.")]
pairs.append(('''                &format!("The role change could not be saved: {error}"),''', '''                &say("role_save_failed", &[("error", &error.to_string())]),'''))
records.append(("role_save_failed", "The role change could not be saved: {error}"))
pairs.append(('''self.reply(turn, "Only the owner and admins can list roles.");''', '''self.reply(turn, &say("admins_forbidden", &[]));'''))
records.append(("admins_forbidden", "Only the owner and admins can list roles."))
pairs.append(('''        let text = format!(
            "Owner: {owner}\\nAdmins: {}\\nAllowed private users: {}",
            list(admins),
            list(allowed)
        );''', '''        let text = say(
            "roles_summary",
            &[
                ("owner", &owner),
                ("admins", &list(admins)),
                ("allowed", &list(allowed)),
            ],
        );'''))
records.append(("roles_summary", "Owner: {owner}\nAdmins: {admins}\nAllowed private users: {allowed}"))
pairs.append(('''self.reply(turn, "Only the owner and admins can allow private access.");''', '''self.reply(turn, &say("allow_forbidden", &[]));'''))
records.append(("allow_forbidden", "Only the owner and admins can allow private access."))
pairs.append(('''self.reply(turn, "Usage: `/allow <user id>` or `/disallow <user id>`.");''', '''self.reply(turn, &say("allow_usage", &[]));'''))
records.append(("allow_usage", "Usage: `/allow <user id>` or `/disallow <user id>`."))
pairs.append(('''        let text = match self.roles.save() {
            Ok(()) if allow => format!("`{id}` may now use the bot in a private chat."),
            Ok(()) => format!("`{id}` may no longer use the bot in a private chat."),
            Err(error) => format!("The change could not be saved: {error}"),
        };''', '''        let shown = id.to_string();
        let text = match self.roles.save() {
            Ok(()) if allow => say("allow_done", &[("id", &shown)]),
            Ok(()) => say("disallow_done", &[("id", &shown)]),
            Err(error) => say("change_save_failed", &[("error", &error.to_string())]),
        };'''))
records += [("allow_done", "`{id}` may now use the bot in a private chat."), ("disallow_done", "`{id}` may no longer use the bot in a private chat."),
            ("change_save_failed", "The change could not be saved: {error}")]
pairs.append(('''            String::from("The playground folder is empty.")
        } else {
            let shown = files.len().min(50);
            let mut text = format!("**Playground files**\\n{}", files[..shown].join("\\n"));
            if files.len() > shown {
                text.push_str(&format!("\\n…and {} more", files.len() - shown));
            }''', '''            say("files_empty", &[])
        } else {
            let shown = files.len().min(50);
            let mut text = say("files_list", &[("files", &files[..shown].join("\\n"))]);
            if files.len() > shown {
                let more = (files.len() - shown).to_string();
                text.push_str(&say("files_more", &[("count", &more)]));
            }'''))
records += [("files_empty", "The playground folder is empty."), ("files_list", "**Playground files**\n{files}"), ("files_more", "\n…and {count} more")]
pairs.append(('''            let text = format!(
                "Code execution was refused by `{}`: it is disabled here (`execution.enabled false`). Nothing ran.",
                sandbox::backend_label(&turn.settings)
            );''', '''            let text = say(
                "run_disabled",
                &[("backend", &sandbox::backend_label(&turn.settings))],
            );'''))
records.append(("run_disabled", "Code execution was refused by `{backend}`: it is disabled here (`execution.enabled false`). Nothing ran."))
pairs.append(('''                self.reply(
                    turn,
                    "Usage: `/run` followed by a fenced code block (python, js or sh) or a shell command.",
                );''', '''                self.reply(turn, &say("run_usage", &[]));'''))
records.append(("run_usage", "Usage: `/run` followed by a fenced code block (python, js or sh) or a shell command."))
pairs.append(('''                    &format!("`{tag}` blocks cannot be run directly; use python, js or sh, or give a shell command such as `/run rustc main.rs && ./main`."),''', '''                    &say("run_unsupported_language", &[("tag", &tag)]),'''))
records.append(("run_unsupported_language", "`{tag}` blocks cannot be run directly; use python, js or sh, or give a shell command such as `/run rustc main.rs && ./main`."))
apply(p, pairs, records, '/tmp/botrecords.txt')
