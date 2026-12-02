//! Message flow of the stateful bot: gating, access, agreement, attachments,
//! execution and answers (issue #1677).

use std::io::{self, Read};
use std::path::Path;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use super::access::{self, ChatKind, GateInput, MessageEntity, PrivateAccess, Role};
use super::agreement::{self, ConsentState};
use super::attachments::{self, InboundFile};
use super::question_log::{self, QuestionRecord};
use super::sandbox::{self, SandboxJob, SandboxOutcome, SnippetLanguage};
use super::settings::BotSettings;
use super::workspace::{Conversation, guest_scope_identifier};
use super::{BotApi, TelegramBot, say};

/// Commands that work before the agreement is accepted.
const CONSENT_EXEMPT: &[&str] = &["start", "help", "terms", "privacy", "version"];
/// Characters of program output quoted in a reply.
const OUTPUT_QUOTE_CHARS: usize = 3_000;
/// Produced files sent automatically in one turn.
const SENT_FILES_LIMIT: usize = 10;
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
    pub log_consent: bool,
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
        quoted.push_str(&say("output_truncated", &[]));
    }
    if quoted.is_empty() {
        quoted.push_str(&say("no_output", &[]));
    }
    quoted.replace("```", "`\u{200b}``")
}

/// Markdown report for one sandbox outcome. Never claims success that was not
/// observed: refusals name the backend and the reason, failures quote the log.
#[must_use]
pub fn execution_report(outcome: &SandboxOutcome, language: &str) -> String {
    match outcome {
        SandboxOutcome::Refused { backend, reason } => say(
            "execution_refused",
            &[("backend", backend), ("reason", reason)],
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
                    let deadline_ms = deadline.as_millis().to_string();
                    say("timed_out", &[("deadline_ms", &deadline_ms)])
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

/// Turn a solver execution recipe into a sandbox job, writing its files.
///
/// # Errors
/// Returns the reason the recipe cannot be prepared.
pub fn prepare_recipe(
    conversation: &Conversation,
    recipe: &crate::engine::ExecutionRecipe,
) -> Result<SandboxJob, String> {
    conversation
        .write_file(Path::new(&recipe.path), &recipe.source)
        .map_err(|error| error.to_string())?;
    for file in &recipe.supporting_files {
        conversation
            .write_file(Path::new(&file.path), &file.source)
            .map_err(|error| error.to_string())?;
    }
    if recipe.commands.is_empty() {
        let language = SnippetLanguage::from_tag(&recipe.language)
            .ok_or_else(|| say("no_run_command", &[("language", &recipe.language)]))?;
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

fn replied_sender(message: &Value) -> Option<(Option<i64>, bool)> {
    let sender = message.pointer("/reply_to_message/from")?;
    Some((
        sender.get("id").and_then(Value::as_i64),
        sender
            .get("is_bot")
            .and_then(Value::as_bool)
            .unwrap_or(false),
    ))
}

impl<A: BotApi> TelegramBot<A> {
    /// Handle a message, edited message or channel post.
    pub(crate) fn handle_message(&mut self, message: &Value) {
        let Some(chat_id) = message.pointer("/chat/id").and_then(Value::as_i64) else {
            return;
        };
        let chat = ChatKind::parse(message.pointer("/chat/type").and_then(Value::as_str));
        let user = if chat == ChatKind::Channel {
            None
        } else {
            if message.pointer("/from/is_bot").and_then(Value::as_bool) == Some(true) {
                return;
            }
            message.pointer("/from/id").and_then(Value::as_i64)
        };
        let text = message
            .get("text")
            .or_else(|| message.get("caption"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        let entities = entities_of(message);
        let settings = self.settings_for_chat(chat_id);
        let gate = access::addressed(
            &GateInput {
                chat,
                text: &text,
                entities: &entities,
                reply_to: replied_sender(message),
            },
            &self.identity,
            &settings.triggers,
        );
        if !gate.is_addressed() {
            return;
        }
        let reply_target = message.get("message_id").and_then(Value::as_i64);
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
                        let sender = user
                            .map_or_else(|| String::from("unknown"), |sender| sender.to_string());
                        self.send_text(
                            chat_id,
                            &say("private_denied", &[("id", &sender)]),
                            false,
                            reply_target,
                            None,
                        );
                    }
                    return;
                }
                PrivateAccess::BecameOwner => {
                    role = Role::Owner;
                    self.send_text(
                        chat_id,
                        &say("became_owner", &[]),
                        false,
                        reply_target,
                        None,
                    );
                }
                PrivateAccess::Allowed(allowed) => role = allowed,
            }
        }
        let command = parse_command(&text);
        let subject = agreement::subject(user, chat_id);
        let state = self.consent_state(&subject, &settings);
        let consent_given = if settings.agreement_enabled {
            let exempt = command
                .as_ref()
                .is_some_and(|(name, _)| CONSENT_EXEMPT.contains(&name.as_str()));
            match state {
                ConsentState::Accepted => true,
                _ if exempt => false,
                ConsentState::Pending
                    if !settings.attachments_require_agreement
                        && !InboundFile::from_message(message).is_empty() =>
                {
                    false
                }
                ConsentState::Declined => {
                    self.send_text(
                        chat_id,
                        &say("declined_notice", &[]),
                        false,
                        reply_target,
                        None,
                    );
                    return;
                }
                ConsentState::Pending => {
                    self.send_agreement(chat_id, reply_target, &settings);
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
                    &say("conversation_unavailable", &[]),
                    false,
                    reply_target,
                    None,
                );
                return;
            }
        };
        self.touch_conversation(&settings, &conversation);
        let prompt = access::strip_leading_mention(&text, &self.identity);
        let turn = Turn {
            chat_id,
            chat,
            message_id: reply_target,
            user,
            role,
            language: crate::language::detect(&prompt).slug().to_owned(),
            settings,
            conversation,
            consent_given,
            log_consent: state == ConsentState::Accepted,
        };
        if let Some((name, arguments)) = command {
            self.handle_command(&turn, &name, &arguments);
        } else if consent_given {
            self.answer(&turn, &prompt, message);
        } else {
            let (notes, _) = self.receive_attachments(&turn, message);
            self.send_markdown(
                chat_id,
                &notes.join("\n"),
                &turn.settings,
                reply_target,
                None,
            );
            self.send_agreement(chat_id, reply_target, &turn.settings);
        }
    }

    fn receive_attachments(
        &mut self,
        turn: &Turn,
        message: &Value,
    ) -> (Vec<String>, Vec<crate::attachment_context::Attachment>) {
        let mut notes = Vec::new();
        let mut grounded = Vec::new();
        for file in InboundFile::from_message(message) {
            match self.receive_file(turn, &file) {
                Ok((attachment, shown)) => {
                    let notice = if attachments::textual_type(&file.mime_type) {
                        "inbound_saved"
                    } else {
                        "inbound_binary_saved"
                    };
                    notes.push(say(notice, &[("name", &file.name), ("path", &shown)]));
                    grounded.push(attachment);
                }
                Err(reason) => notes.push(reason),
            }
        }
        (notes, grounded)
    }

    /// Answer a free-text turn (with optional attachments).
    pub(crate) fn answer(&mut self, turn: &Turn, prompt: &str, message: &Value) {
        let (notes, grounded) = self.receive_attachments(turn, message);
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
                markdown.push_str(&say("execution_disabled_note", &[]));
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
                .take(SENT_FILES_LIMIT)
                .map(|path| format!("`{path}`"))
                .collect();
            notes.push(say("files_listed", &[("files", &listed.join(", "))]));
            return notes;
        }
        for relative in produced.iter().take(SENT_FILES_LIMIT) {
            if let Some(note) = self.send_workspace_file(turn, relative) {
                notes.push(note);
            }
        }
        if produced.len() > SENT_FILES_LIMIT {
            let more = (produced.len() - SENT_FILES_LIMIT).to_string();
            notes.push(say("files_more_produced", &[("count", &more)]));
        }
        notes
    }

    /// Send one playground file; returns a note when it could not be sent.
    pub(crate) fn send_workspace_file(&mut self, turn: &Turn, relative: &str) -> Option<String> {
        let Some(path) = turn.conversation.resolve(relative) else {
            return Some(say("not_a_playground_file", &[("path", relative)]));
        };
        let Ok(file) = turn.conversation.open_resolved_file(&path) else {
            return Some(say("not_a_playground_file", &[("path", relative)]));
        };
        let Ok(metadata) = file.metadata() else {
            return Some(say("not_a_playground_file", &[("path", relative)]));
        };
        if let Some(refusal) =
            attachments::outbound_refusal(&turn.settings, metadata.len(), relative)
        {
            return Some(refusal);
        }
        let name = path.file_name().map_or_else(
            || String::from("file"),
            |name| name.to_string_lossy().into_owned(),
        );
        let limit = turn
            .settings
            .max_outbound_bytes
            .min(super::settings::TELEGRAM_OUTBOUND_LIMIT_BYTES);
        let result = turn.conversation.with_staged_file(|staged| {
            let mut destination = std::fs::File::create(staged)?;
            let bytes = io::copy(&mut file.take(limit.saturating_add(1)), &mut destination)?;
            if let Some(refusal) = attachments::outbound_refusal(&turn.settings, bytes, relative) {
                return Ok(Some(refusal));
            }
            self.api
                .send_document(turn.chat_id, staged, &name, relative, turn.message_id)
                .map_err(io::Error::other)?;
            Ok(None)
        });
        result.unwrap_or_else(|error| {
            Some(say(
                "send_failed",
                &[("path", relative), ("error", &error.to_string())],
            ))
        })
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
            .map_err(|error| {
                say(
                    "fetch_failed",
                    &[("name", &file.name), ("error", &error.to_string())],
                )
            })?;
        let file_path = result
            .get("file_path")
            .and_then(Value::as_str)
            .ok_or_else(|| say("fetch_no_path", &[("name", &file.name)]))?;
        let target = attachments::inbox_path(&turn.conversation, &file.name);
        let relative = target
            .strip_prefix(&turn.conversation.workspace)
            .map_err(|error| error.to_string())?;
        let limit = turn
            .settings
            .max_inbound_bytes
            .min(super::settings::TELEGRAM_INBOUND_LIMIT_BYTES);
        let attachment = turn
            .conversation
            .store_file(relative, |staged| {
                self.api
                    .download(file_path, staged, limit)
                    .map_err(std::io::Error::other)?;
                attachments::grounded_attachment(file, staged)
            })
            .map_err(|error| {
                say(
                    "download_failed",
                    &[("name", &file.name), ("error", &error.to_string())],
                )
            })?;
        let shown = relative.to_string_lossy().replace('\\', "/");
        Ok((attachment, shown))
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
        if !turn.log_consent {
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

    fn handoff_markup(&self) -> Option<Value> {
        self.identity.username.as_ref().map(|name| {
            json!({"inline_keyboard": [[{
                "text": say("handoff_button", &[]),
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
        let Some(query_id) = message.get("guest_query_id").and_then(Value::as_str) else {
            return;
        };
        let Some(user) = message.pointer("/from/id").and_then(Value::as_i64) else {
            return;
        };
        let Some(chat_id) = message.pointer("/chat/id").and_then(Value::as_i64) else {
            return;
        };
        if message.pointer("/from/is_bot").and_then(Value::as_bool) == Some(true) {
            return;
        }
        let settings = self.settings_for_guest(chat_id);
        let role = self
            .roles
            .role(Some(user), settings.owner_id, &settings.admin_ids);
        if !settings.guest_enabled || (!settings.public_allowed && !role.is_privileged()) {
            return;
        }
        let text = message
            .get("text")
            .or_else(|| message.get("caption"))
            .and_then(Value::as_str)
            .unwrap_or_default();
        let entities = entities_of(message);
        let gate = access::addressed(
            &GateInput {
                chat: ChatKind::Group,
                text,
                entities: &entities,
                reply_to: replied_sender(message),
            },
            &self.identity,
            &settings.triggers,
        );
        if !gate.is_addressed() {
            return;
        }
        let html = settings.html;
        let handoff = self.handoff_markup();
        let mut markup = handoff;
        let subject = agreement::guest_subject(user, chat_id);
        let consent = self.consent_state(&subject, &settings);
        let accepted = consent == ConsentState::Accepted;
        let consented = !settings.agreement_enabled || accepted;
        let prompt = access::strip_leading_mention(text, &self.identity);
        let requests_policy = parse_command(&prompt)
            .is_some_and(|(name, _)| matches!(name.as_str(), "terms" | "privacy"));
        let markdown = if settings.agreement_enabled
            && consent == ConsentState::Declined
            && !requests_policy
        {
            say("declined_notice", &[])
        } else if settings.agreement_enabled && (!consented || requests_policy) {
            let policy = agreement::agreement_text(&settings);
            let revision = agreement::revision(&settings, &policy);
            if crate::telegram::render_bot_reply(&policy, None, &[], html).len() == 1 {
                let mut keyboard = self.guest_agreement_markup(query_id, user, chat_id, revision);
                if let Some(handoff) = markup.take()
                    && let Some(rows) = keyboard["inline_keyboard"].as_array_mut()
                {
                    rows.extend(
                        handoff["inline_keyboard"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .cloned(),
                    );
                }
                markup = Some(keyboard);
                policy
            } else {
                say("guest_needs_consent", &[])
            }
        } else {
            let scope = guest_scope_identifier(chat_id);
            match Conversation::open_scope(&settings.state_dir, scope) {
                Ok(conversation) => {
                    self.touch_conversation(&settings, &conversation);
                    let turn = Turn {
                        chat_id,
                        chat: ChatKind::parse(
                            message.pointer("/chat/type").and_then(Value::as_str),
                        ),
                        message_id: None,
                        user: Some(user),
                        role,
                        language: crate::language::detect(&prompt).slug().to_owned(),
                        settings,
                        conversation,
                        consent_given: true,
                        log_consent: accepted,
                    };
                    let (notes, grounded) = self.receive_attachments(&turn, message);
                    let full_prompt = crate::attachment_context::compose_prompt_with_attachments(
                        Some(&prompt),
                        &grounded,
                    )
                    .unwrap_or_default();
                    let solved = self.solve_turn(&turn, &prompt, &full_prompt);
                    self.log_question(
                        &turn,
                        &prompt,
                        &solved.intent,
                        &solved.outcome,
                        &solved.errors,
                    );
                    let mut markdown = if notes.is_empty() {
                        solved.markdown
                    } else {
                        format!("{}\n\n{}", notes.join("\n"), solved.markdown)
                    };
                    if !solved.produced.is_empty() {
                        markdown.push_str(&say("guest_files_note", &[]));
                    }
                    markdown
                }
                Err(error) => {
                    crate::diagnostic!("error"; "telegram-bot: cannot open guest conversation folder: {error}");
                    say("guest_conversation_unavailable", &[])
                }
            }
        };
        let message_text = crate::telegram::render_bot_reply(&markdown, None, &[], html)
            .into_iter()
            .next()
            .unwrap_or_default();
        let mut result = json!({
            "type": "article",
            "id": "answer",
            "title": "formal-ai",
            "input_message_content": {
                "message_text": message_text,
                "link_preview_options": {"is_disabled": true},
            },
        });
        if html {
            result["input_message_content"]["parse_mode"] = json!("HTML");
        }
        if let Some(markup) = markup {
            result["reply_markup"] = markup;
        }
        if let Err(error) = self.api.call(
            "answerGuestQuery",
            &json!({"guest_query_id": query_id, "result": result}),
        ) {
            if !html || !error.is_formatting_error() {
                crate::diagnostic!("error"; "telegram-bot: answerGuestQuery failed: {error}");
                return;
            }
            result["input_message_content"] = json!({
                "message_text": crate::telegram::telegram_plain_from_html(&message_text),
                "link_preview_options": {"is_disabled": true},
            });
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
        let settings = user.map_or_else(|| self.settings.clone(), |id| self.settings_for_chat(id));
        let consented = !settings.agreement_enabled
            || user.is_some_and(|user| {
                self.consent_state(&agreement::subject(Some(user), user), &settings)
                    == ConsentState::Accepted
            });
        let markdown = if consented {
            crate::telegram::solve_for_bot(&text, Some(&text)).markdown
        } else {
            say("inline_needs_consent", &[])
        };
        let message_text = crate::telegram::render_bot_reply(&markdown, None, &[], settings.html)
            .into_iter()
            .next()
            .unwrap_or_default();
        let description: String = markdown.chars().take(120).collect();
        let mut result = json!({
            "type": "article",
            "id": "answer",
            "title": "formal-ai answer",
            "description": description,
            "input_message_content": {"message_text": message_text},
        });
        if settings.html {
            result["input_message_content"]["parse_mode"] = json!("HTML");
        }
        if let Some(markup) = self.handoff_markup() {
            result["reply_markup"] = markup;
        }
        let mut body = json!({"inline_query_id": id, "results": [result], "cache_time": 0, "is_personal": true});
        if let Err(error) = self.api.call("answerInlineQuery", &body) {
            if settings.html && error.is_formatting_error() {
                body["results"][0]["input_message_content"] = json!({
                    "message_text": crate::telegram::telegram_plain_from_html(&message_text)
                });
                self.call_logged("answerInlineQuery", &body);
            } else {
                crate::diagnostic!("error"; "telegram-bot: answerInlineQuery failed: {error}");
            }
        }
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
    match turn.conversation.write_file(Path::new(RESULT_FILE), output) {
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
