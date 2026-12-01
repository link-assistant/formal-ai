//! Bot commands (issue #1677).

use serde_json::{Value, json};

use super::flow::{GUEST_HANDOFF_PAYLOAD, Turn, execution_report};
use super::settings::{KEYS, KeyScope, RawSettings, key_spec};
use super::{BotApi, TelegramBot, sandbox};

/// `/help` text (Markdown).
pub const HELP: &str = "**formal-ai coding assistant**

Ask a question, or ask me to write and run code. In groups, mention me, reply to my message or use a command.

**Playground**
• Every conversation has its own folder; each command runs in a fresh, resource-limited container with no network that sees only that folder.
• `/run` followed by a fenced code block or a shell command runs it now.
• `/files` lists the folder, `/get <path>` sends a file, `/reset` empties the folder, `/forget` deletes everything stored for this conversation.
• Send a file to put it in `inbox/`; ask for \"the file\" to get produced files back.

**Settings and access**
• `/settings` shows this conversation's settings, `/set <key> <value>` changes a conversation setting, `/set global <key> <value>` changes a global one (owner/admins).
• `/admin add|remove <id>`, `/admins`, `/allow <id>`, `/disallow <id>` (owner/admins).
• `/terms` shows the terms of use and privacy notice; `/version` shows the version.";

fn is_chat_admin_status(status: &str) -> bool {
    matches!(status, "creator" | "administrator")
}

impl<A: BotApi> TelegramBot<A> {
    fn reply(&mut self, turn: &Turn, markdown: &str) {
        self.send_markdown(
            turn.chat_id,
            markdown,
            &turn.settings,
            turn.message_id,
            None,
        );
    }

    /// Whether the sender may change this conversation's scoped settings:
    /// anyone in a private chat, owner/admins anywhere, and the chat's own
    /// Telegram administrators in groups.
    fn may_configure_chat(&mut self, turn: &Turn) -> bool {
        if !turn.chat.is_public() || turn.role.is_privileged() {
            return true;
        }
        let Some(user) = turn.user else { return false };
        self.api
            .call(
                "getChatMember",
                &json!({"chat_id": turn.chat_id, "user_id": user}),
            )
            .ok()
            .and_then(|member| {
                member
                    .get("status")
                    .and_then(Value::as_str)
                    .map(is_chat_admin_status)
            })
            .unwrap_or(false)
    }

    /// Dispatch one command.
    pub(crate) fn handle_command(&mut self, turn: &Turn, name: &str, arguments: &str) {
        match name {
            "start" => self.command_start(turn, arguments),
            "help" => self.reply(turn, HELP),
            "version" => {
                let text = format!("formal-ai {}", env!("CARGO_PKG_VERSION"));
                self.reply(turn, &text);
            }
            "terms" | "privacy" => {
                self.send_agreement(turn.chat_id, turn.message_id, &turn.settings)
            }
            "settings" => self.command_settings(turn),
            "set" => self.command_set(turn, arguments),
            "admin" => self.command_admin(turn, arguments),
            "admins" => self.command_admins(turn),
            "allow" | "disallow" => self.command_allow(turn, name == "allow", arguments),
            "reset" => {
                sandbox::remove_scope_containers(&turn.settings, &turn.conversation.scope);
                let text = match turn.conversation.reset_workspace() {
                    Ok(()) => String::from(
                        "The playground folder is empty again and its containers were removed.",
                    ),
                    Err(error) => format!("The playground could not be reset: {error}"),
                };
                self.reply(turn, &text);
            }
            "forget" => {
                sandbox::remove_scope_containers(&turn.settings, &turn.conversation.scope);
                let text = match turn.conversation.forget() {
                    Ok(()) => String::from(
                        "Everything stored for this conversation (playground, settings, activity) was deleted.",
                    ),
                    Err(error) => format!("The conversation folder could not be deleted: {error}"),
                };
                self.reply(turn, &text);
            }
            "files" => self.command_files(turn),
            "get" => {
                let path = arguments.trim();
                if path.is_empty() {
                    self.reply(turn, "Usage: `/get <path>` (see `/files`).");
                } else if let Some(note) = self.send_workspace_file(turn, path) {
                    self.reply(turn, &note);
                }
            }
            "run" => self.command_run(turn, arguments),
            "trace" => self.reply(
                turn,
                "Traces are served by the formal-ai web app; this bot does not keep them.",
            ),
            _ => {
                if turn.chat.is_public() {
                    // Another bot's command in a shared chat: stay quiet unless
                    // it was explicitly suffixed with our name (the gate let it
                    // through), in which case point to /help.
                }
                self.reply(
                    turn,
                    &format!("Unknown command `/{name}`. Send /help for the list."),
                );
            }
        }
    }

    fn command_start(&mut self, turn: &Turn, payload: &str) {
        if turn.settings.agreement_enabled && !turn.consent_given {
            self.send_agreement(turn.chat_id, turn.message_id, &turn.settings);
            return;
        }
        let mut text = String::from(HELP);
        if payload.trim() == GUEST_HANDOFF_PAYLOAD {
            text = format!(
                "Welcome! This private chat continues the request you started with a mention: send your follow-up here and I can run code and exchange files.\n\n{text}"
            );
        }
        self.reply(turn, &text);
    }

    fn command_settings(&mut self, turn: &Turn) {
        let (raw, _) = RawSettings::load(&turn.conversation.settings_file());
        let mut lines = vec![
            String::from("**Settings for this conversation**"),
            String::new(),
        ];
        for spec in KEYS {
            let overridden = raw.get(spec.key).is_some();
            let scope = match spec.scope {
                KeyScope::Global => "global",
                KeyScope::Scoped => "conversation",
                KeyScope::RestrictOnly => "conversation (restrict only)",
            };
            let value = turn.settings.display(spec.key);
            lines.push(format!(
                "• `{}` = `{}` ({scope}{})",
                spec.key,
                if value.is_empty() {
                    "—"
                } else {
                    value.as_str()
                },
                if overridden { ", set here" } else { "" }
            ));
        }
        if !turn.settings.problems.is_empty() {
            lines.push(String::new());
            lines.push(String::from("**Problems**"));
            lines.extend(
                turn.settings
                    .problems
                    .iter()
                    .map(|problem| format!("• {problem}")),
            );
        }
        self.reply(turn, &lines.join("\n"));
    }

    fn command_set(&mut self, turn: &Turn, arguments: &str) {
        let mut words = arguments.trim();
        let global = words.starts_with("global ");
        if global {
            words = words["global ".len()..].trim_start();
        }
        let (key, value) = words
            .split_once(char::is_whitespace)
            .map_or((words, ""), |(key, value)| (key, value.trim()));
        let value = value.trim_matches('"');
        let Some(spec) = key_spec(key) else {
            self.reply(
                turn,
                "Usage: `/set [global] <key> <value>` (an empty value clears a conversation override). Send /settings for the keys.",
            );
            return;
        };
        if global {
            if !turn.role.is_privileged() {
                self.reply(
                    turn,
                    "Only the owner and admins can change global settings.",
                );
                return;
            }
            if key == "state_dir" || key == "owner_id" {
                self.reply(
                    turn,
                    &format!("`{key}` can only be changed in the global file or the environment, followed by a restart."),
                );
                return;
            }
            let mut candidate = self.settings.clone();
            if let Err(problem) = candidate.apply(key, &[value.to_owned()]) {
                self.reply(turn, &format!("Not changed: {problem}"));
                return;
            }
            let path = self.settings.global_file();
            let (mut raw, _) = RawSettings::load(&path);
            raw.set(key, value);
            if let Err(error) = raw.save(&path) {
                self.reply(
                    turn,
                    &format!("Not changed: the global file could not be written: {error}"),
                );
                return;
            }
            self.settings = candidate;
            self.reply(
                turn,
                &format!("Global `{key}` is now `{}`.", self.settings.display(key)),
            );
            return;
        }
        if spec.scope == KeyScope::Global {
            self.reply(
                turn,
                &format!("`{key}` is pinned globally. The owner or an admin can use `/set global {key} <value>`."),
            );
            return;
        }
        if !self.may_configure_chat(turn) {
            self.reply(
                turn,
                "Only the chat's administrators, the owner and admins can change this conversation's settings.",
            );
            return;
        }
        let path = turn.conversation.settings_file();
        let (mut raw, _) = RawSettings::load(&path);
        raw.set(key, value);
        let applied = self.settings.scoped(&raw);
        let rejected: Vec<&String> = applied
            .problems
            .iter()
            .filter(|problem| problem.contains(&format!("`{key}`")))
            .collect();
        if let Some(problem) = rejected.first() {
            self.reply(turn, &format!("Not changed: {problem}"));
            return;
        }
        if let Err(error) = raw.save(&path) {
            self.reply(
                turn,
                &format!("Not changed: the settings file could not be written: {error}"),
            );
            return;
        }
        self.reply(
            turn,
            &format!(
                "`{key}` is now `{}` in this conversation.",
                applied.display(key)
            ),
        );
    }

    fn parse_id(arguments: &str) -> Option<i64> {
        arguments.split_whitespace().next()?.parse().ok()
    }

    fn command_admin(&mut self, turn: &Turn, arguments: &str) {
        if turn.role != super::access::Role::Owner {
            self.reply(turn, "Only the owner can grant or revoke admin rights.");
            return;
        }
        let mut words = arguments.split_whitespace();
        let action = words.next().unwrap_or_default();
        let id = words.next().and_then(|id| id.parse::<i64>().ok());
        let Some(id) = id else {
            self.reply(
                turn,
                "Usage: `/admin add <user id>` or `/admin remove <user id>`.",
            );
            return;
        };
        let text = match action {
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
        };
        if let Err(error) = self.roles.save() {
            self.reply(
                turn,
                &format!("The role change could not be saved: {error}"),
            );
            return;
        }
        self.reply(turn, &text);
    }

    fn command_admins(&mut self, turn: &Turn) {
        if !turn.role.is_privileged() {
            self.reply(turn, "Only the owner and admins can list roles.");
            return;
        }
        let owner = self
            .roles
            .effective_owner(self.settings.owner_id)
            .map_or_else(|| String::from("not set"), |id| format!("`{id}`"));
        let list = |ids: Vec<i64>| {
            if ids.is_empty() {
                String::from("none")
            } else {
                ids.iter()
                    .map(|id| format!("`{id}`"))
                    .collect::<Vec<_>>()
                    .join(", ")
            }
        };
        let mut admins: Vec<i64> = self.roles.admins.iter().copied().collect();
        admins.extend(self.settings.admin_ids.iter().copied());
        admins.sort_unstable();
        admins.dedup();
        let allowed: Vec<i64> = self.roles.allowed.iter().copied().collect();
        let text = format!(
            "Owner: {owner}\nAdmins: {}\nAllowed private users: {}",
            list(admins),
            list(allowed)
        );
        self.reply(turn, &text);
    }

    fn command_allow(&mut self, turn: &Turn, allow: bool, arguments: &str) {
        if !turn.role.is_privileged() {
            self.reply(turn, "Only the owner and admins can allow private access.");
            return;
        }
        let Some(id) = Self::parse_id(arguments) else {
            self.reply(turn, "Usage: `/allow <user id>` or `/disallow <user id>`.");
            return;
        };
        if allow {
            self.roles.allowed.insert(id);
        } else {
            self.roles.allowed.remove(&id);
        }
        let text = match self.roles.save() {
            Ok(()) if allow => format!("`{id}` may now use the bot in a private chat."),
            Ok(()) => format!("`{id}` may no longer use the bot in a private chat."),
            Err(error) => format!("The change could not be saved: {error}"),
        };
        self.reply(turn, &text);
    }

    fn command_files(&mut self, turn: &Turn) {
        let snapshot = turn.conversation.snapshot();
        let files: Vec<String> = snapshot
            .iter()
            .filter(|(path, _)| !path.starts_with(&format!("{}/", super::workspace::SNIPPET_DIR)))
            .map(|(path, (size, _))| {
                format!(
                    "• `{path}` ({})",
                    crate::attachment_context::human_readable_size(*size)
                )
            })
            .collect();
        let text = if files.is_empty() {
            String::from("The playground folder is empty.")
        } else {
            let shown = files.len().min(50);
            let mut text = format!("**Playground files**\n{}", files[..shown].join("\n"));
            if files.len() > shown {
                text.push_str(&format!("\n…and {} more", files.len() - shown));
            }
            text
        };
        self.reply(turn, &text);
    }

    fn command_run(&mut self, turn: &Turn, arguments: &str) {
        if !turn.settings.execution_enabled {
            let text = format!(
                "Code execution was refused by `{}`: it is disabled here (`execution.enabled false`). Nothing ran.",
                sandbox::backend_label(&turn.settings)
            );
            self.reply(turn, &text);
            return;
        }
        let job = match sandbox::job_from_run_arguments(arguments) {
            Ok(Some(job)) => job,
            Ok(None) => {
                self.reply(
                    turn,
                    "Usage: `/run` followed by a fenced code block (python, js or sh) or a shell command.",
                );
                return;
            }
            Err(tag) => {
                self.reply(
                    turn,
                    &format!("`{tag}` blocks cannot be run directly; use python, js or sh, or give a shell command such as `/run rustc main.rs && ./main`."),
                );
                return;
            }
        };
        let outcome = sandbox::run(&turn.settings, &turn.conversation, &job);
        let mut markdown = execution_report(&outcome, &turn.language);
        let produced = match &outcome {
            sandbox::SandboxOutcome::Finished { changed_files, .. } => changed_files.clone(),
            sandbox::SandboxOutcome::Refused { .. } => Vec::new(),
        };
        let notes = self.deliver_files(
            turn,
            &produced,
            super::flow::wants_file(arguments) || turn.settings.auto_send_produced,
        );
        if !notes.is_empty() {
            markdown.push_str("\n\n");
            markdown.push_str(&notes.join("\n"));
        }
        self.reply(turn, &markdown);
        let label = match &outcome {
            sandbox::SandboxOutcome::Refused { .. } => "execution_refused",
            sandbox::SandboxOutcome::Finished {
                exit_code: Some(0),
                timed_out: false,
                ..
            } => "executed",
            sandbox::SandboxOutcome::Finished { .. } => "execution_failed",
        };
        self.log_question(
            turn,
            &format!("/run {arguments}"),
            "run_command",
            label,
            &[],
        );
    }
}
