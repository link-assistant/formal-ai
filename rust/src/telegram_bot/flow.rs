//! Message flow of the stateful bot: gating, access, agreement, attachments,
//! execution and answers (issue #1677).

use std::path::{Component, Path};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use super::access::{self, ChatKind, GateInput, MessageEntity, PrivateAccess, Role};
use super::agreement::{self, ConsentState};
use super::attachments::{self, InboundFile};
use super::question_log::{self, QuestionRecord};
use super::sandbox::{self, SandboxJob, SandboxOutcome, SnippetLanguage};
use super::settings::BotSettings;
use super::workspace::Conversation;
use super::{BotApi, TelegramBot};

/// Commands that work before the agreement is accepted.
const CONSENT_EXEMPT: &[&str] = &["start", "help", "terms", "privacy", "version"];
/// Characters of program output quoted in a reply.
const OUTPUT_QUOTE_CHARS: usize = 3_000;
/// Produced files sent automatically in one turn.
const MAX_SENT_FILES: usize = 10;
/// Deep-link payload of the Guest Mode handoff button.
pub const GUEST_HANDOFF_PAYLOAD: &str = "guest";

/// One gated-in turn.
pub(crate) struct Turn {
    pub chat_id: i64,
    pub chat: ChatKind,
    pub message_id: Option<i64>,
    pub user: Option<i64>,
    pub role: Role,
    pub settings: BotSettings,
    pub conversation: Conversation,
    pub language: String,
    pub consent_given: bool,
}

/// Result of solving one turn.
pub(crate) struct Solved {
    pub intent: String,
    pub markdown: String,
    pub trace: Option<String>,
    pub steps: Vec<crate::engine::ThinkingStep>,
    pub outcome: String,
    pub errors: Vec<String>,
    pub produced: Vec<String>,
}

/// A bot command split into its name (lower-case, `@bot` suffix dropped) and
/// arguments.
#[must_use]
pub fn parse_command(text: &str) -> Option<(String, String)> {
    let text = text.trim_start();
    let rest = text.strip_prefix('/')?;
    let end = rest
        .find(|character: char| character.is_whitespace())
        .unwrap_or(rest.len());
    let name = rest[..end]
        .split('@')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if name.is_empty()
        || !name
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '_')
    {
        return None;
    }
    Some((name, rest[end..].trim().to_owned()))
}

/// Whether the user asked to receive the produced file(s).
#[must_use]
pub fn wants_file(prompt: &str) -> bool {
    let lower = prompt.to_lowercase();
    [
        "give me the file",
        "send me the file",
        "send the file",
        "as a file",
        "attach the file",
        "attach it",
        "as an attachment",
        "give me the files",
        "send me the files",
        "download",
        "файл",
        "文件",
        "फ़ाइल",
    ]
    .iter()
    .any(|marker| lower.contains(marker))
}

/// The snippet a natural-language request asks to run: a fenced block with a
/// supported tag, or the `...: print(...)` colon form, behind the localized
/// execution-request markers.
#[must_use]
pub fn requested_snippet(prompt: &str, language: &str) -> Option<SandboxJob> {
    let normalized = prompt.to_lowercase();
    let markers = crate::seed::response_values_for("code_execution_request_markers", language)
        .or_else(|| crate::seed::response_values_for("code_execution_request_markers", "en"))
        .unwrap_or_default();
    if !markers
        .iter()
        .any(|marker| normalized.contains(marker.as_str()))
    {
        return None;
    }
    if let Some((tag, code)) = sandbox::first_fence(prompt) {
        return SnippetLanguage::from_tag(&tag)
            .map(|language| SandboxJob::Snippet { language, code });
    }
    crate::telegram_runtime::requested_python(prompt, language).map(|code| SandboxJob::Snippet {
        language: SnippetLanguage::Python,
        code,
    })
}

fn quote_output(output: &str) -> String {
    let trimmed = output.trim_end();
    let mut quoted: String = trimmed.chars().take(OUTPUT_QUOTE_CHARS).collect();
    if quoted.len() < trimmed.len() {
        quoted.push_str("\n…(output truncated; the full log is not kept)");
    }
    if quoted.is_empty() {
        quoted.push_str("(no output)");
    }
    quoted.replace("```", "`\u{200b}``")
}

/// Markdown report for one sandbox outcome. Never claims success that was not
/// observed: refusals name the backend and the reason, failures quote the log.
#[must_use]
pub fn execution_report(outcome: &SandboxOutcome, language: &str) -> String {
    match outcome {
        SandboxOutcome::Refused { backend, reason } => format!(
            "Code execution was refused by `{backend}`: {reason}\n\nNothing ran, so no output is reported."
        ),
        SandboxOutcome::Finished {
            backend,
            command,
            exit_code,
            timed_out,
            output,
            elapsed,
            deadline,
            ..
        } => {
            let exit = exit_code.map_or_else(|| String::from("none"), |code| code.to_string());
            if *exit_code == Some(0) && !timed_out {
                let digest =
                    Sha256::digest(format!("{backend}\n{command}\n{exit}\n{output}").as_bytes());
                let evidence = format!("sha256:{}", crate::source_fetch::hex_lower(&digest));
                crate::telegram_runtime::render(
                    "code_execution_observed",
                    language,
                    &[
                        ("backend", backend),
                        ("exit", &exit),
                        ("elapsed_ms", &elapsed.as_millis().to_string()),
                        ("deadline_ms", &deadline.as_millis().to_string()),
                        ("output", &quote_output(output)),
                        ("evidence", &evidence),
                    ],
                )
            } else {
                let status = if *timed_out {
                    format!("timed out after {} ms", deadline.as_millis())
                } else {
                    format!("exit {exit}")
                };
                let log = format!("{status}\n{}", quote_output(output));
                crate::telegram_runtime::render(
                    "code_execution_failed",
                    language,
                    &[("backend", backend), ("log", &log)],
                )
            }
        }
    }
}

/// Write a relative file inside the playground, refusing escapes.
fn write_inside(workspace: &Path, relative: &str, source: &str) -> std::io::Result<()> {
    let candidate = Path::new(relative);
    if relative.trim().is_empty()
        || candidate.is_absolute()
        || candidate
            .components()
            .any(|component| !matches!(component, Component::Normal(_) | Component::CurDir))
    {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            format!("refusing path `{relative}` outside the playground"),
        ));
    }
    let target = workspace.join(candidate);
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(target, source)
}

/// Turn a solver execution recipe into a sandbox job, writing its files.
///
/// # Errors
/// Returns the reason the recipe cannot be prepared.
pub fn prepare_recipe(
    conversation: &Conversation,
    recipe: &crate::engine::ExecutionRecipe,
) -> Result<SandboxJob, String> {
    write_inside(&conversation.workspace, &recipe.path, &recipe.source)
        .map_err(|error| error.to_string())?;
    for file in &recipe.supporting_files {
        write_inside(&conversation.workspace, &file.path, &file.source)
            .map_err(|error| error.to_string())?;
    }
    if recipe.commands.is_empty() {
        let language = SnippetLanguage::from_tag(&recipe.language)
            .ok_or_else(|| format!("no run command for `{}` programs", recipe.language))?;
        return Ok(SandboxJob::Command(format!(
            "{} {}",
            language.interpreter(),
            recipe.path
        )));
    }
    Ok(SandboxJob::Command(recipe.commands.join(" && ")))
}

fn entities_of(message: &Value) -> Vec<MessageEntity> {
    message
        .get("entities")
        .or_else(|| message.get("caption_entities"))
        .and_then(|entities| serde_json::from_value(entities.clone()).ok())
        .unwrap_or_default()
}

impl<A: BotApi> TelegramBot<A> {
    /// Handle a message, edited message or channel post.
    pub(crate) fn handle_message(&mut self, message: &Value) {
        let Some(chat_id) = message.pointer("/chat/id").and_then(Value::as_i64) else {
            return;
        };
        let from = message.get("from");
        if from
            .and_then(|from| from.get("is_bot"))
            .and_then(Value::as_bool)
            .unwrap_or(false)
        {
            return;
        }
        let user = from.and_then(|from| from.get("id")).and_then(Value::as_i64);
        let chat = ChatKind::parse(message.pointer("/chat/type").and_then(Value::as_str));
        let text = message
            .get("text")
            .or_else(|| message.get("caption"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        let entities = entities_of(message);
        let reply_to = message.get("reply_to_message").map(|replied| {
            let sender = replied.get("from");
            (
                sender
                    .and_then(|from| from.get("id"))
                    .and_then(Value::as_i64),
                sender
                    .and_then(|from| from.get("is_bot"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false),
            )
        });
        let settings = self.settings_for_chat(chat_id);
        let gate = access::addressed(
            &GateInput {
                chat,
                text: &text,
                entities: &entities,
                reply_to,
            },
            &self.identity,
            &settings.triggers,
        );
        if !gate.is_addressed() {
            return;
        }
        let message_id = message.get("message_id").and_then(Value::as_i64);
        let mut role = self
            .roles
            .role(user, settings.owner_id, &settings.admin_ids);
        if chat.is_public() {
            if !settings.public_allowed && !role.is_privileged() {
                return;
            }
        } else {
            match access::private_access(&mut self.roles, user, &settings) {
                PrivateAccess::Denied => {
                    if settings.deny_notice {
                        let id = user.map_or_else(|| String::from("unknown"), |id| id.to_string());
                        self.send_text(
                            chat_id,
                            &format!("This bot answers private messages only for allowed users. Ask the owner to run /allow {id}."),
                            false,
                            message_id,
                            None,
                        );
                    }
                    return;
                }
                PrivateAccess::BecameOwner => {
                    role = Role::Owner;
                    self.send_text(
                        chat_id,
                        "You are now the owner of this bot: you were the first person to message it privately and no owner was configured. Set FORMAL_AI_TELEGRAM_OWNER_ID to pin the owner explicitly.",
                        false,
                        message_id,
                        None,
                    );
                }
                PrivateAccess::Allowed(allowed) => role = allowed,
            }
        }
        let command = parse_command(&text);
        let consent_given = if settings.agreement_enabled {
            let subject = agreement::subject(user, chat_id);
            let state = self.consent.state(&subject, &settings.agreement_version);
            let exempt = command
                .as_ref()
                .is_some_and(|(name, _)| CONSENT_EXEMPT.contains(&name.as_str()));
            match state {
                ConsentState::Accepted => true,
                _ if exempt => false,
                ConsentState::Declined => {
                    self.send_text(
                        chat_id,
                        "You declined the terms of use, so this bot does not process your messages. Send /terms to review and accept them.",
                        false,
                        message_id,
                        None,
                    );
                    return;
                }
                ConsentState::Pending => {
                    self.send_agreement(chat_id, message_id, &settings);
                    return;
                }
            }
        } else {
            true
        };
        let conversation = match Conversation::open(&settings.state_dir, chat_id) {
            Ok(conversation) => conversation,
            Err(error) => {
                crate::diagnostic!("error"; "telegram-bot: cannot open conversation folder: {error}");
                self.send_text(
                    chat_id,
                    "The conversation folder could not be created on the bot's host, so this message was not processed.",
                    false,
                    message_id,
                    None,
                );
                return;
            }
        };
        let now = self.now();
        if settings.idle_reset && conversation.idle_reset_pending(now, settings.idle_reset_minutes)
        {
            sandbox::remove_scope_containers(&settings, &conversation.scope);
            conversation.mark_idle_reset(now);
        }
        conversation.touch(now);
        let prompt = access::strip_leading_mention(&text, &self.identity);
        let turn = Turn {
            chat_id,
            chat,
            message_id,
            user,
            role,
            language: crate::language::detect(&prompt).slug().to_owned(),
            settings,
            conversation,
            consent_given,
        };
        if let Some((name, arguments)) = command {
            self.handle_command(&turn, &name, &arguments);
        } else {
            self.answer(&turn, &prompt, message);
        }
    }

    /// Send the agreement with its Accept/Decline keyboard.
    pub(crate) fn send_agreement(
        &mut self,
        chat_id: i64,
        reply_to: Option<i64>,
        settings: &BotSettings,
    ) {
        let text = agreement::agreement_text(settings);
        let markup = agreement::keyboard(&settings.agreement_version);
        let rendered = if settings.html {
            crate::telegram::telegram_html_from_markdown(&text)
        } else {
            text
        };
        self.send_text(chat_id, &rendered, settings.html, reply_to, Some(&markup));
    }

    /// Answer a free-text turn (with optional attachments).
    pub(crate) fn answer(&mut self, turn: &Turn, prompt: &str, message: &Value) {
        let mut notes = Vec::new();
        let mut grounded = Vec::new();
        for file in InboundFile::from_message(message) {
            match self.receive_file(turn, &file) {
                Ok((attachment, shown)) => {
                    notes.push(format!(
                        "Saved `{}` to the playground as `{shown}`.",
                        file.name
                    ));
                    grounded.push(attachment);
                }
                Err(reason) => notes.push(reason),
            }
        }
        let full_prompt =
            crate::attachment_context::compose_prompt_with_attachments(Some(prompt), &grounded)
                .unwrap_or_default();
        let solved = self.solve_turn(turn, prompt, &full_prompt);
        let settings = &turn.settings;
        let mut markdown = solved.markdown;
        if !notes.is_empty() {
            markdown = format!("{}\n\n{markdown}", notes.join("\n"));
        }
        let bubble = self.animate_thinking(turn.chat_id, turn.message_id, settings, &solved.steps);
        let file_notes = self.deliver_files(
            turn,
            &solved.produced,
            wants_file(prompt) || settings.auto_send_produced,
        );
        if !file_notes.is_empty() {
            markdown.push_str("\n\n");
            markdown.push_str(&file_notes.join("\n"));
        }
        let parts = crate::telegram::render_bot_reply(
            &markdown,
            solved.trace.as_deref(),
            &solved.steps,
            settings.html,
        );
        self.send_parts(turn.chat_id, &parts, settings.html, turn.message_id, bubble);
        self.log_question(
            turn,
            prompt,
            &solved.intent,
            &solved.outcome,
            &solved.errors,
        );
    }

    /// Solve one prompt for a turn: run a requested snippet, or ask the
    /// solver and run its generated program in the sandbox.
    pub(crate) fn solve_turn(&mut self, turn: &Turn, prompt: &str, full_prompt: &str) -> Solved {
        let settings = &turn.settings;
        let execution_on = settings.execution_enabled && settings.execution_auto_run;
        let mut errors = Vec::new();
        let mut produced = Vec::new();
        if let Some(job) = execution_on
            .then(|| requested_snippet(prompt, &turn.language))
            .flatten()
        {
            let outcome = sandbox::run(settings, &turn.conversation, &job);
            let label = outcome_label(&outcome, &mut errors, &mut produced);
            output_as_file(turn, prompt, &outcome, &mut produced);
            return Solved {
                intent: String::from("code_execution"),
                markdown: execution_report(&outcome, &turn.language),
                trace: None,
                steps: Vec::new(),
                outcome: label,
                errors,
                produced,
            };
        }
        let answer = crate::telegram::solve_for_bot(full_prompt, Some(prompt));
        let mut markdown = answer.markdown;
        let mut label = String::from("answered");
        if let Some(recipe) = &answer.recipe {
            if execution_on {
                let outcome = match prepare_recipe(&turn.conversation, recipe) {
                    Ok(job) => sandbox::run(settings, &turn.conversation, &job),
                    Err(reason) => SandboxOutcome::Refused {
                        backend: sandbox::backend_label(settings),
                        reason,
                    },
                };
                label = outcome_label(&outcome, &mut errors, &mut produced);
                output_as_file(turn, prompt, &outcome, &mut produced);
                markdown.push_str("\n\n");
                markdown.push_str(&execution_report(&outcome, &turn.language));
            } else if !settings.execution_enabled {
                markdown.push_str(
                    "\n\nNot executed: code execution is disabled here (`execution.enabled false`). Nothing is reported as verified.",
                );
            }
        }
        Solved {
            intent: answer.intent,
            markdown,
            trace: answer.trace,
            steps: answer.steps,
            outcome: label,
            errors,
            produced,
        }
    }

    /// Send produced files (when asked) or list them with a `/get` hint.
    pub(crate) fn deliver_files(
        &mut self,
        turn: &Turn,
        produced: &[String],
        send: bool,
    ) -> Vec<String> {
        let mut notes = Vec::new();
        if produced.is_empty() {
            return notes;
        }
        if !send {
            let listed: Vec<String> = produced
                .iter()
                .take(MAX_SENT_FILES)
                .map(|path| format!("`{path}`"))
                .collect();
            notes.push(format!(
                "Files in the playground: {}. Send `/get <path>` to receive one.",
                listed.join(", ")
            ));
            return notes;
        }
        for relative in produced.iter().take(MAX_SENT_FILES) {
            if let Some(note) = self.send_workspace_file(turn, relative) {
                notes.push(note);
            }
        }
        if produced.len() > MAX_SENT_FILES {
            notes.push(format!(
                "{} more files were produced; use `/files` and `/get <path>`.",
                produced.len() - MAX_SENT_FILES
            ));
        }
        notes
    }

    /// Send one playground file; returns a note when it could not be sent.
    pub(crate) fn send_workspace_file(&mut self, turn: &Turn, relative: &str) -> Option<String> {
        let Some(path) = turn.conversation.resolve(relative) else {
            return Some(format!(
                "`{relative}` is not a file in this conversation's playground."
            ));
        };
        if let Some(refusal) = attachments::outbound_refusal(&turn.settings, &path, relative) {
            return Some(refusal);
        }
        let name = path.file_name().map_or_else(
            || String::from("file"),
            |name| name.to_string_lossy().into_owned(),
        );
        match self
            .api
            .send_document(turn.chat_id, &path, &name, relative, turn.message_id)
        {
            Ok(()) => None,
            Err(error) => Some(format!("`{relative}` could not be sent: {error}")),
        }
    }

    /// Download one inbound file into the playground inbox.
    fn receive_file(
        &mut self,
        turn: &Turn,
        file: &InboundFile,
    ) -> Result<(crate::attachment_context::Attachment, String), String> {
        if let Some(refusal) = attachments::inbound_refusal(&turn.settings, file) {
            return Err(refusal);
        }
        let result = self
            .api
            .call("getFile", &json!({"file_id": file.file_id}))
            .map_err(|error| format!("`{}` could not be fetched: {error}", file.name))?;
        let file_path = result
            .get("file_path")
            .and_then(Value::as_str)
            .ok_or_else(|| {
                format!(
                    "`{}` could not be fetched: Telegram returned no file path.",
                    file.name
                )
            })?;
        let target = attachments::inbox_path(&turn.conversation, &file.name);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|error| format!("`{}` could not be stored: {error}", file.name))?;
        }
        let limit = turn
            .settings
            .max_inbound_bytes
            .min(super::settings::TELEGRAM_MAX_INBOUND_BYTES);
        self.api
            .download(file_path, &target, limit)
            .map_err(|error| format!("`{}` could not be downloaded: {error}", file.name))?;
        let shown = target
            .strip_prefix(&turn.conversation.workspace)
            .map_or_else(
                |_| file.name.clone(),
                |relative| relative.to_string_lossy().replace('\\', "/"),
            );
        Ok((attachments::grounded_attachment(file, &target), shown))
    }

    /// Append the pseudonymous question record (consent-gated).
    pub(crate) fn log_question(
        &self,
        turn: &Turn,
        question: &str,
        intent: &str,
        outcome: &str,
        errors: &[String],
    ) {
        if !turn.consent_given {
            return;
        }
        let _ = question_log::append(
            &turn.settings,
            &QuestionRecord {
                timestamp: self.now(),
                scope: &turn.conversation.scope,
                role: turn.role.as_str(),
                question,
                intent,
                outcome,
                errors,
            },
        );
    }

    /// Accept/Decline buttons.
    pub(crate) fn handle_callback(&mut self, query: &Value) {
        let id = query
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        let data = query
            .get("data")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let user = query.pointer("/from/id").and_then(Value::as_i64);
        let chat_id = query.pointer("/message/chat/id").and_then(Value::as_i64);
        let Some((version, accepted)) = agreement::parse_callback(data) else {
            self.call_logged("answerCallbackQuery", &json!({"callback_query_id": id}));
            return;
        };
        let Some(chat_id) = chat_id.or(user) else {
            self.call_logged("answerCallbackQuery", &json!({"callback_query_id": id}));
            return;
        };
        let settings = self.settings_for_chat(chat_id);
        if version != settings.agreement_version {
            self.call_logged(
                "answerCallbackQuery",
                &json!({"callback_query_id": id, "text": "These terms were updated; please review the new version.", "show_alert": true}),
            );
            self.send_agreement(chat_id, None, &settings);
            return;
        }
        let subject = agreement::subject(user, chat_id);
        let now = self.now();
        self.consent.record(&subject, &version, accepted, now);
        if let Err(error) = self.consent.save() {
            crate::diagnostic!("error"; "telegram-bot: cannot persist consent: {error}");
        }
        let (toast, text) = if accepted {
            (
                "Accepted",
                "Thank you. The terms are accepted and I will now answer your messages. Send /terms to review or withdraw consent at any time.",
            )
        } else {
            (
                "Declined",
                "You declined the terms, so I will not process your messages or log your questions. Send /terms if you change your mind.",
            )
        };
        self.call_logged(
            "answerCallbackQuery",
            &json!({"callback_query_id": id, "text": toast}),
        );
        if let Some(message_id) = query.pointer("/message/message_id").and_then(Value::as_i64) {
            self.call_logged(
                "editMessageReplyMarkup",
                &json!({"chat_id": chat_id, "message_id": message_id, "reply_markup": {"inline_keyboard": []}}),
            );
        }
        self.send_text(chat_id, text, false, None, None);
    }

    fn handoff_markup(&self) -> Option<Value> {
        self.identity.username.as_ref().map(|name| {
            json!({"inline_keyboard": [[{
                "text": "Continue in private chat",
                "url": format!("https://t.me/{name}?start={GUEST_HANDOFF_PAYLOAD}"),
            }]]})
        })
    }

    /// One-shot answer for a Guest Mode mention (`guest_message`).
    ///
    /// The same rules as a public mention apply: scoped settings of the chat,
    /// `access.public`, owner/admin roles, the agreement, and a scoped
    /// conversation folder. Guest answers carry no attachments; a deep-link
    /// button hands follow-ups over to a private chat.
    pub(crate) fn handle_guest_message(&mut self, message: &Value) {
        let Some(query_id) = message
            .get("guest_query_id")
            .and_then(Value::as_str)
            .map(str::to_owned)
        else {
            return;
        };
        let user = message.pointer("/from/id").and_then(Value::as_i64);
        let Some(chat_id) = message.pointer("/chat/id").and_then(Value::as_i64).or(user) else {
            return;
        };
        let settings = self.settings_for_chat(chat_id);
        if !settings.guest_enabled {
            return;
        }
        let role = self
            .roles
            .role(user, settings.owner_id, &settings.admin_ids);
        if !settings.public_allowed && !role.is_privileged() {
            return;
        }
        let text = message
            .get("text")
            .or_else(|| message.get("caption"))
            .and_then(Value::as_str)
            .unwrap_or_default();
        let prompt = access::strip_leading_mention(text, &self.identity);
        let consented = !settings.agreement_enabled
            || self.consent.state(
                &agreement::subject(user, chat_id),
                &settings.agreement_version,
            ) == ConsentState::Accepted;
        let markdown = if !consented {
            String::from(
                "Before I can answer, please open a private chat with me (button below) and accept the terms of use.",
            )
        } else {
            match Conversation::open(&settings.state_dir, chat_id) {
                Ok(conversation) => {
                    let now = self.now();
                    conversation.touch(now);
                    let turn = Turn {
                        chat_id,
                        chat: ChatKind::parse(
                            message.pointer("/chat/type").and_then(Value::as_str),
                        ),
                        message_id: None,
                        user,
                        role,
                        language: crate::language::detect(&prompt).slug().to_owned(),
                        settings,
                        conversation,
                        consent_given: true,
                    };
                    let solved = self.solve_turn(&turn, &prompt, &prompt);
                    self.log_question(
                        &turn,
                        &prompt,
                        &solved.intent,
                        &solved.outcome,
                        &solved.errors,
                    );
                    let mut markdown = solved.markdown;
                    if !solved.produced.is_empty() {
                        markdown.push_str("\n\nFiles were produced in the playground; continue in a private chat and use `/get <path>` to receive them.");
                    }
                    markdown
                }
                Err(error) => {
                    crate::diagnostic!("error"; "telegram-bot: cannot open guest conversation folder: {error}");
                    String::from(
                        "The conversation folder could not be created on the bot's host, so this request was not processed.",
                    )
                }
            }
        };
        let message_text = crate::telegram::render_bot_reply(&markdown, None, &[], true)
            .into_iter()
            .next()
            .unwrap_or_default();
        let mut result = json!({
            "type": "article",
            "id": "answer",
            "title": "formal-ai",
            "input_message_content": {"message_text": message_text, "parse_mode": "HTML", "link_preview_options": {"is_disabled": true}},
        });
        if let Some(markup) = self.handoff_markup() {
            result["reply_markup"] = markup;
        }
        if let Err(error) = self.api.call(
            "answerGuestQuery",
            &json!({"guest_query_id": query_id, "result": result}),
        ) {
            if !error.from_telegram {
                crate::diagnostic!("error"; "telegram-bot: answerGuestQuery failed: {error}");
                return;
            }
            // Plain-text retry: Telegram rejected the formatting.
            let plain = crate::telegram::telegram_plain_from_html(&message_text);
            result["input_message_content"] = json!({"message_text": plain});
            self.call_logged(
                "answerGuestQuery",
                &json!({"guest_query_id": query_id, "result": result}),
            );
        }
    }

    /// Optional inline mode: one article result.
    pub(crate) fn handle_inline_query(&mut self, query: &Value) {
        if !self.settings.inline_enabled {
            return;
        }
        let Some(id) = query.get("id").and_then(Value::as_str).map(str::to_owned) else {
            return;
        };
        let text = query
            .get("query")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .trim()
            .to_owned();
        if text.is_empty() {
            self.call_logged(
                "answerInlineQuery",
                &json!({"inline_query_id": id, "results": [], "cache_time": 0}),
            );
            return;
        }
        let user = query.pointer("/from/id").and_then(Value::as_i64);
        // Inline queries have no chat; consent is the private-chat one.
        let consented = !self.settings.agreement_enabled
            || user.is_some_and(|user| {
                self.consent.state(
                    &agreement::subject(Some(user), user),
                    &self.settings.agreement_version,
                ) == ConsentState::Accepted
            });
        let markdown = if consented {
            crate::telegram::solve_for_bot(&text, Some(&text)).markdown
        } else {
            String::from("Open a private chat with the bot and accept the terms of use first.")
        };
        let message_text = crate::telegram::render_bot_reply(&markdown, None, &[], true)
            .into_iter()
            .next()
            .unwrap_or_default();
        let description: String = markdown.chars().take(120).collect();
        let mut result = json!({
            "type": "article",
            "id": "answer",
            "title": "formal-ai answer",
            "description": description,
            "input_message_content": {"message_text": message_text, "parse_mode": "HTML"},
        });
        if let Some(markup) = self.handoff_markup() {
            result["reply_markup"] = markup;
        }
        self.call_logged(
            "answerInlineQuery",
            &json!({"inline_query_id": id, "results": [result], "cache_time": 0, "is_personal": true}),
        );
    }
}

/// Outcome label for the question log, collecting errors and produced files.
/// Name of the file holding a run's output when the user asked for "the
/// file" and the program printed its result instead of writing one.
pub const RESULT_FILE: &str = "result.txt";

/// Save a successful run's output as `result.txt` when the user asked for a
/// file and the run produced none, so "compute X and give me the file"
/// returns a file holding exactly what was computed.
fn output_as_file(turn: &Turn, prompt: &str, outcome: &SandboxOutcome, produced: &mut Vec<String>) {
    let SandboxOutcome::Finished {
        exit_code: Some(0),
        timed_out: false,
        output,
        ..
    } = outcome
    else {
        return;
    };
    if !produced.is_empty() || !wants_file(prompt) || output.trim().is_empty() {
        return;
    }
    match std::fs::write(turn.conversation.workspace.join(RESULT_FILE), output) {
        Ok(()) => produced.push(String::from(RESULT_FILE)),
        Err(error) => {
            crate::diagnostic!("error"; "telegram-bot: cannot save the run output: {error}");
        }
    }
}

fn outcome_label(
    outcome: &SandboxOutcome,
    errors: &mut Vec<String>,
    produced: &mut Vec<String>,
) -> String {
    match outcome {
        SandboxOutcome::Refused { reason, .. } => {
            errors.push(reason.clone());
            String::from("execution_refused")
        }
        SandboxOutcome::Finished {
            exit_code,
            timed_out,
            changed_files,
            ..
        } => {
            produced.extend(changed_files.iter().cloned());
            if *timed_out {
                errors.push(String::from("timeout"));
                String::from("execution_timeout")
            } else if *exit_code == Some(0) {
                String::from("executed")
            } else {
                errors.push(format!(
                    "exit {}",
                    exit_code.map_or_else(|| String::from("none"), |code| code.to_string())
                ));
                String::from("execution_failed")
            }
        }
    }
}
