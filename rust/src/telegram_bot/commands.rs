//! Bot commands (issue #1677).

use serde_json::{Value, json};

use super::flow::{GUEST_HANDOFF_PAYLOAD, Turn, execution_report};
use super::settings::{KEYS, KeyScope, RawSettings, key_specification};
use super::{BotApi, TelegramBot, sandbox, say};

/// `/help` text (Markdown), read from the response seed (R379).
fn help() -> String {
    say("help", &[])
}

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
        turn.user
            .is_some_and(|user| self.is_chat_admin(turn.chat_id, user))
    }

    pub(super) fn is_chat_admin(&mut self, chat: i64, user: i64) -> bool {
        self.api
            .call("getChatMember", &json!({"chat_id": chat, "user_id": user}))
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
            "help" => self.reply(turn, &help()),
            "version" => {
                let text = say("version", &[("version", env!("CARGO_PKG_VERSION"))]);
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
                let result =
                    sandbox::remove_scope_containers(&turn.settings, &turn.conversation.scope)
                        .and_then(|()| {
                            turn.conversation
                                .reset_workspace()
                                .map_err(|error| error.to_string())
                        });
                let text = match result {
                    Ok(()) => say("reset_done", &[]),
                    Err(error) => say("reset_failed", &[("error", &error)]),
                };
                self.reply(turn, &text);
            }
            "forget" => {
                let result =
                    sandbox::remove_scope_containers(&turn.settings, &turn.conversation.scope)
                        .and_then(|()| {
                            turn.conversation
                                .forget()
                                .map_err(|error| error.to_string())
                        });
                let text = match result {
                    Ok(()) => say("forget_done", &[]),
                    Err(error) => say("forget_failed", &[("error", &error)]),
                };
                self.reply(turn, &text);
            }
            "files" => self.command_files(turn),
            "get" => {
                let path = arguments.trim();
                if path.is_empty() {
                    self.reply(turn, &say("get_usage", &[]));
                } else if let Some(note) = self.send_workspace_file(turn, path) {
                    self.reply(turn, &note);
                }
            }
            "run" => self.command_run(turn, arguments),
            "trace" => self.reply(turn, &say("trace_unavailable", &[])),
            _ => {
                if turn.chat.is_public() {
                    // Another bot's command in a shared chat: stay quiet unless
                    // it was explicitly suffixed with our name (the gate let it
                    // through), in which case point to /help.
                }
                self.reply(turn, &say("unknown_command", &[("name", name)]));
            }
        }
    }

    fn command_start(&mut self, turn: &Turn, payload: &str) {
        if turn.settings.agreement_enabled && !turn.consent_given {
            self.send_agreement(turn.chat_id, turn.message_id, &turn.settings);
            return;
        }
        let mut text = help();
        if payload.trim() == GUEST_HANDOFF_PAYLOAD {
            text = say("guest_handoff_welcome", &[("help", &text)]);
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
        let words = arguments.trim();
        let (global, words) = match words.strip_prefix("global ") {
            Some(rest) => (true, rest.trim_start()),
            None => (false, words),
        };
        let (key, value) = words
            .split_once(char::is_whitespace)
            .map_or((words, ""), |(key, value)| (key, value.trim()));
        let value = value.trim_matches('"');
        let Some(spec) = key_specification(key) else {
            self.reply(turn, &say("set_usage", &[]));
            return;
        };
        if global {
            if !turn.role.is_privileged() {
                self.reply(turn, &say("set_global_forbidden", &[]));
                return;
            }
            if matches!(key, "state_dir" | "owner_id" | "agreement.store") {
                self.reply(turn, &say("set_restart_only", &[("key", key)]));
                return;
            }
            let mut candidate = self.settings.clone();
            if let Err(problem) = candidate.apply(key, &[value.to_owned()]) {
                self.reply(turn, &say("not_changed", &[("problem", &problem)]));
                return;
            }
            let path = self.settings.global_file();
            let (mut raw, _) = RawSettings::load(&path);
            raw.set(key, value);
            if let Err(error) = raw.save(&path) {
                self.reply(
                    turn,
                    &say("set_global_write_failed", &[("error", &error.to_string())]),
                );
                return;
            }
            self.settings = candidate;
            self.reply(
                turn,
                &say(
                    "set_global_done",
                    &[("key", key), ("value", &self.settings.display(key))],
                ),
            );
            return;
        }
        if spec.scope == KeyScope::Global {
            self.reply(turn, &say("set_pinned_globally", &[("key", key)]));
            return;
        }
        if !self.may_configure_chat(turn) {
            self.reply(turn, &say("set_chat_forbidden", &[]));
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
            self.reply(turn, &say("not_changed", &[("problem", problem.as_str())]));
            return;
        }
        if let Err(error) = raw.save(&path) {
            self.reply(
                turn,
                &say("set_write_failed", &[("error", &error.to_string())]),
            );
            return;
        }
        self.reply(
            turn,
            &say(
                "set_done",
                &[("key", key), ("value", &applied.display(key))],
            ),
        );
    }

    fn parse_identifier(arguments: &str) -> Option<i64> {
        arguments.split_whitespace().next()?.parse().ok()
    }

    fn command_admin(&mut self, turn: &Turn, arguments: &str) {
        if turn.role != super::access::Role::Owner {
            self.reply(turn, &say("admin_forbidden", &[]));
            return;
        }
        let mut words = arguments.split_whitespace();
        let action = words.next().unwrap_or_default();
        let identifier = words
            .next()
            .and_then(|identifier| identifier.parse::<i64>().ok());
        let Some(identifier) = identifier else {
            self.reply(turn, &say("admin_usage", &[]));
            return;
        };
        let shown = identifier.to_string();
        let slots = [("id", shown.as_str())];
        let text = match action {
            "add" | "grant" => {
                self.roles.admins.insert(identifier);
                say("admin_added", &slots)
            }
            "remove" | "revoke" => {
                if self.roles.admins.remove(&identifier) {
                    say("admin_removed", &slots)
                } else if self.settings.admin_ids.contains(&identifier) {
                    say("admin_from_settings", &slots)
                } else {
                    say("admin_not_admin", &slots)
                }
            }
            _ => say("admin_usage", &[]),
        };
        if let Err(error) = self.roles.save() {
            self.reply(
                turn,
                &say("role_save_failed", &[("error", &error.to_string())]),
            );
            return;
        }
        self.reply(turn, &text);
    }

    fn command_admins(&mut self, turn: &Turn) {
        if !turn.role.is_privileged() {
            self.reply(turn, &say("admins_forbidden", &[]));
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
        let text = say(
            "roles_summary",
            &[
                ("owner", &owner),
                ("admins", &list(admins)),
                ("allowed", &list(allowed)),
            ],
        );
        self.reply(turn, &text);
    }

    fn command_allow(&mut self, turn: &Turn, allow: bool, arguments: &str) {
        if !turn.role.is_privileged() {
            self.reply(turn, &say("allow_forbidden", &[]));
            return;
        }
        let Some(id) = Self::parse_identifier(arguments) else {
            self.reply(turn, &say("allow_usage", &[]));
            return;
        };
        if allow {
            self.roles.allowed.insert(id);
        } else {
            self.roles.allowed.remove(&id);
        }
        let shown = id.to_string();
        let text = match self.roles.save() {
            Ok(()) if allow => say("allow_done", &[("id", &shown)]),
            Ok(()) => say("disallow_done", &[("id", &shown)]),
            Err(error) => say("change_save_failed", &[("error", &error.to_string())]),
        };
        self.reply(turn, &text);
    }

    fn command_files(&mut self, turn: &Turn) {
        let snapshot = turn.conversation.snapshot();
        let files: Vec<String> = snapshot
            .iter()
            .filter(|(path, _)| {
                !path.starts_with(&format!("{}/", super::workspace::SNIPPET_FOLDER))
            })
            .map(|(path, (size, _))| {
                format!(
                    "• `{path}` ({})",
                    crate::attachment_context::human_readable_size(*size)
                )
            })
            .collect();
        let text = if files.is_empty() {
            say("files_empty", &[])
        } else {
            let shown = files.len().min(50);
            let mut text = say("files_list", &[("files", &files[..shown].join("\n"))]);
            if files.len() > shown {
                let more = (files.len() - shown).to_string();
                text.push_str(&say("files_more", &[("count", &more)]));
            }
            text
        };
        self.reply(turn, &text);
    }

    fn command_run(&mut self, turn: &Turn, arguments: &str) {
        if !turn.settings.execution_enabled {
            let text = say(
                "run_disabled",
                &[("backend", &sandbox::backend_label(&turn.settings))],
            );
            self.reply(turn, &text);
            return;
        }
        let job = match sandbox::job_from_run_arguments(arguments) {
            Ok(Some(job)) => job,
            Ok(None) => {
                self.reply(turn, &say("run_usage", &[]));
                return;
            }
            Err(tag) => {
                self.reply(turn, &say("run_unsupported_language", &[("tag", &tag)]));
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
