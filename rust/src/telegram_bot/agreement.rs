//! Terms-of-use and privacy agreement (issue #1677 §7).
//!
//! Modelled on the Accept/Decline flow of `deep-assistant/telegram-bot`
//! (`bot/agreement/router.py`), with neutral wording: no real person or
//! organisation is named, and every value comes from settings. Consent is
//! recorded for each user in each chat. A new version or a change to the
//! rendered policy requires a new decision.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use super::settings::BotSettings;
use super::{BotApi, TelegramBot, say};

/// Callback data prefix of the agreement buttons.
pub const CALLBACK_PREFIX: &str = "agreement";
const GUEST_CALLBACK_PREFIX: &str = "guest-agreement";
const GUEST_DECISION_WINDOW: u64 = 3_600;
const GUEST_DECISION_LIMIT: usize = 256;

pub(super) struct GuestConsent {
    chat: i64,
    user: i64,
    revision: String,
    expires: u64,
}

/// The neutral default agreement (Markdown, rendered like any reply).
pub const DEFAULT_AGREEMENT: &str = "**Terms of use and privacy notice** (version {version})

Before this bot processes your messages, please read and accept these terms.

**What is processed.** The text, captions and files you send to the bot are processed by {operator} to answer you.

**How data is used.** If the operator enables question logging, questions and outcomes may be recorded and aggregated to improve the software and its answers. The log uses a pseudonymous conversation identifier and may redact parts of the question. Logs are deleted after {log_retention_days} days.

**Isolated execution.** Code you ask the bot to run uses a disposable container and this conversation's playground. By default network access is disabled and the container has resource limits.

**Retention.** Files in a conversation's playground are deleted after {retention_days} days without activity. Use /forget to delete them immediately.

**Opt-out and deletion.** Decline now or use /terms and decline later to stop future processing and logging. Contact the operator to request deletion of data already collected.

**Full terms and privacy policy.** {terms_link} · {privacy_link}

{contact}";

/// One stored consent decision.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Consent {
    pub version: String,
    pub accepted: bool,
    pub at_unix: u64,
}

/// The consent store (`<state_dir>/consent.lino`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ConsentStore {
    path: PathBuf,
    entries: BTreeMap<String, Consent>,
}

/// Consent state of a subject for the current version.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConsentState {
    /// Accepted the current version.
    Accepted,
    /// Declined the current version.
    Declined,
    /// Never answered, or answered an older version.
    Pending,
}

impl ConsentStore {
    #[must_use]
    pub fn load(path: &Path) -> Self {
        let mut store = Self {
            path: path.to_path_buf(),
            entries: BTreeMap::new(),
        };
        let Ok(text) = std::fs::read_to_string(path) else {
            return store;
        };
        for line in text.lines() {
            let fields = quoted_fields(line);
            if line.split_whitespace().next() == Some("consent") && fields.len() == 4 {
                store.entries.insert(
                    fields[0].clone(),
                    Consent {
                        version: fields[1].clone(),
                        accepted: fields[2] == "accepted",
                        at_unix: fields[3].parse().unwrap_or(0),
                    },
                );
            }
        }
        store
    }

    /// Persist the store.
    ///
    /// # Errors
    /// Returns the I/O error when the file cannot be written.
    pub fn save(&self) -> std::io::Result<()> {
        let mut text = String::from("# formal-ai Telegram consent (issue #1677)\n");
        for (subject, consent) in &self.entries {
            text.push_str(&format!(
                "consent \"{subject}\" \"{}\" \"{}\" \"{}\"\n",
                consent.version.replace('"', ""),
                if consent.accepted {
                    "accepted"
                } else {
                    "declined"
                },
                consent.at_unix
            ));
        }
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&self.path, text)
    }

    #[must_use]
    pub fn state(&self, subject: &str, version: &str) -> ConsentState {
        match self.entries.get(subject) {
            Some(consent) if consent.version == version => {
                if consent.accepted {
                    ConsentState::Accepted
                } else {
                    ConsentState::Declined
                }
            }
            _ => ConsentState::Pending,
        }
    }

    pub fn record(&mut self, subject: &str, version: &str, accepted: bool, at_unix: u64) {
        self.entries.insert(
            subject.to_owned(),
            Consent {
                version: version.to_owned(),
                accepted,
                at_unix,
            },
        );
    }

    #[must_use]
    pub fn get(&self, subject: &str) -> Option<&Consent> {
        self.entries.get(subject)
    }
}

fn quoted_fields(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut rest = line;
    while let Some(start) = rest.find('"') {
        let after = &rest[start + 1..];
        let Some(end) = after.find('"') else { break };
        fields.push(after[..end].to_owned());
        rest = &after[end + 1..];
    }
    fields
}

/// Consent subject within a chat (including posts without a sender).
#[must_use]
pub fn subject(user: Option<i64>, chat: i64) -> String {
    user.map_or_else(
        || format!("chat:{chat}"),
        |user| format!("chat:{chat}:user:{user}"),
    )
}

pub(super) fn guest_subject(user: i64, chat: i64) -> String {
    format!("guest:{}", subject(Some(user), chat))
}

/// Render the agreement text from the template and settings.
#[must_use]
pub fn agreement_text(settings: &BotSettings) -> String {
    let template = settings
        .agreement_file
        .as_ref()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .unwrap_or_else(|| DEFAULT_AGREEMENT.to_owned());
    let contact = if settings.agreement_contact.trim().is_empty() {
        String::from("**Contact.** [Operator-provided contact]")
    } else {
        format!("**Contact.** {}", settings.agreement_contact.trim())
    };
    let terms = policy_link(
        "Terms of use",
        "Operator-provided terms URL",
        &settings.agreement_terms_url,
    );
    let privacy = policy_link(
        "Privacy policy",
        "Operator-provided privacy policy URL",
        &settings.agreement_privacy_url,
    );
    template
        .replace("{terms_link}", &terms)
        .replace("{privacy_link}", &privacy)
        .replace("{terms_url}", &settings.agreement_terms_url)
        .replace("{privacy_url}", &settings.agreement_privacy_url)
        .replace("{version}", &settings.agreement_version)
        .replace("{operator}", &settings.agreement_operator)
        .replace("{retention_days}", &settings.retention_days.to_string())
        .replace(
            "{log_retention_days}",
            &settings.question_log_retention_days.to_string(),
        )
        .replace("{contact}", &contact)
        .trim()
        .to_owned()
}

fn policy_link(label: &str, placeholder: &str, url: &str) -> String {
    if url.is_empty() {
        format!("[{placeholder}]")
    } else {
        format!("[{label}]({url})")
    }
}

/// Stable revision of the text users see and the operator's version.
#[must_use]
pub fn revision(settings: &BotSettings, text: &str) -> String {
    let mut digest = Sha256::new();
    digest.update(settings.agreement_version.as_bytes());
    digest.update([0]);
    if settings.agreement_reconsent_on_text_change {
        digest.update(text.as_bytes());
    }
    crate::source_fetch::hex_lower(&digest.finalize()[..16])
}

/// The Accept/Decline inline keyboard.
#[must_use]
pub fn keyboard(version: &str) -> serde_json::Value {
    keyboard_for(CALLBACK_PREFIX, version)
}

pub(super) fn keyboard_for(prefix: &str, value: &str) -> serde_json::Value {
    serde_json::json!({
        "inline_keyboard": [[
            {"text": "✅ Accept", "callback_data": callback_value(prefix, value, true)},
            {"text": "❌ Decline", "callback_data": callback_value(prefix, value, false)},
        ]]
    })
}

/// `agreement:<version>:accept|decline` (kept under Telegram's 64-byte limit).
#[must_use]
pub fn callback_data(version: &str, accept: bool) -> String {
    callback_value(CALLBACK_PREFIX, version, accept)
}

fn callback_value(prefix: &str, version: &str, accept: bool) -> String {
    let version = &version[..version.floor_char_boundary(40)];
    format!(
        "{prefix}:{version}:{}",
        if accept { "accept" } else { "decline" }
    )
}

/// Parse agreement callback data into `(version, accepted)`.
#[must_use]
pub fn parse_callback(data: &str) -> Option<(String, bool)> {
    parse_callback_for(CALLBACK_PREFIX, data)
}

pub(super) fn parse_callback_for(prefix: &str, data: &str) -> Option<(String, bool)> {
    let rest = data.strip_prefix(prefix)?.strip_prefix(':')?;
    let (version, choice) = rest.rsplit_once(':')?;
    match choice {
        "accept" => Some((version.to_owned(), true)),
        "decline" => Some((version.to_owned(), false)),
        _ => None,
    }
}

impl<A: BotApi> TelegramBot<A> {
    /// Send the agreement with its Accept/Decline keyboard.
    pub(crate) fn send_agreement(
        &mut self,
        chat_id: i64,
        reply_to: Option<i64>,
        settings: &BotSettings,
    ) {
        let text = agreement_text(settings);
        let markup = keyboard(&revision(settings, &text));
        let parts = crate::telegram::render_bot_reply(&text, None, &[], settings.html);
        for (index, part) in parts.iter().enumerate() {
            self.send_text(
                chat_id,
                part,
                settings.html,
                reply_to,
                (index + 1 == parts.len()).then_some(&markup),
            );
        }
    }

    pub(super) fn consent_state(&self, subject: &str, settings: &BotSettings) -> ConsentState {
        self.consent
            .state(subject, &revision(settings, &agreement_text(settings)))
    }

    pub(super) fn guest_agreement_markup(
        &mut self,
        query: &str,
        user: i64,
        chat: i64,
        revision: String,
    ) -> Value {
        let now = self.now();
        self.guest_consent.retain(|_, entry| entry.expires > now);
        if self.guest_consent.len() >= GUEST_DECISION_LIMIT
            && let Some(oldest) = self
                .guest_consent
                .iter()
                .min_by_key(|(_, entry)| entry.expires)
                .map(|(key, _)| key.clone())
        {
            self.guest_consent.remove(&oldest);
        }
        let digest = Sha256::digest(query);
        let key = crate::source_fetch::hex_lower(&digest[..12]);
        let markup = keyboard_for(GUEST_CALLBACK_PREFIX, &key);
        self.guest_consent.insert(
            key,
            GuestConsent {
                chat,
                user,
                revision,
                expires: now.saturating_add(GUEST_DECISION_WINDOW),
            },
        );
        markup
    }

    /// Accept/Decline buttons.
    pub(crate) fn handle_callback(&mut self, query: &Value) {
        let query_identifier = query
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        let data = query
            .get("data")
            .and_then(Value::as_str)
            .unwrap_or_default();
        let user = query.pointer("/from/id").and_then(Value::as_i64);
        let chat = query.pointer("/message/chat/id").and_then(Value::as_i64);
        if let Some((key, accepted)) = parse_callback_for(GUEST_CALLBACK_PREFIX, data) {
            self.handle_guest_decision(&query_identifier, user, &key, accepted);
            return;
        }
        let Some((version, accepted)) = parse_callback(data) else {
            self.call_logged(
                "answerCallbackQuery",
                &json!({"callback_query_id": query_identifier}),
            );
            return;
        };
        let (Some(chat), Some(user)) = (chat, user) else {
            self.call_logged(
                "answerCallbackQuery",
                &json!({"callback_query_id": query_identifier}),
            );
            return;
        };
        let settings = self.settings_for_chat(chat);
        let channel =
            query.pointer("/message/chat/type").and_then(Value::as_str) == Some("channel");
        if channel
            && !self
                .roles
                .role(Some(user), settings.owner_id, &settings.admin_ids)
                .is_privileged()
            && !self.is_chat_admin(chat, user)
        {
            self.call_logged(
                "answerCallbackQuery",
                &json!({"callback_query_id": query_identifier}),
            );
            return;
        }
        if version != revision(&settings, &agreement_text(&settings)) {
            self.call_logged(
                "answerCallbackQuery",
                &json!({"callback_query_id": query_identifier, "text": say("terms_updated", &[]), "show_alert": true}),
            );
            self.send_agreement(chat, None, &settings);
            return;
        }
        self.record_decision(
            &query_identifier,
            &subject((!channel).then_some(user), chat),
            &version,
            accepted,
        );
        if chat == user
            && let Some(message_id) = query.pointer("/message/message_id").and_then(Value::as_i64)
        {
            self.call_logged(
                "editMessageReplyMarkup",
                &json!({"chat_id": chat, "message_id": message_id, "reply_markup": {"inline_keyboard": []}}),
            );
        }
        let notice = if accepted {
            "accepted_notice"
        } else {
            "declined_reply"
        };
        self.send_text(chat, &say(notice, &[]), false, None, None);
    }

    fn handle_guest_decision(&mut self, query: &str, user: Option<i64>, key: &str, accepted: bool) {
        let now = self.now();
        let Some(entry) = self
            .guest_consent
            .get(key)
            .filter(|entry| Some(entry.user) == user && entry.expires > now)
        else {
            self.call_logged("answerCallbackQuery", &json!({"callback_query_id": query}));
            return;
        };
        let settings = self.settings_for_guest(entry.chat);
        let revision = revision(&settings, &agreement_text(&settings));
        if entry.revision != revision {
            self.call_logged(
                "answerCallbackQuery",
                &json!({"callback_query_id": query, "text": say("terms_updated", &[]), "show_alert": true}),
            );
            return;
        }
        let subject = guest_subject(entry.user, entry.chat);
        self.record_decision(query, &subject, &revision, accepted);
    }

    fn record_decision(&mut self, query: &str, subject: &str, revision: &str, accepted: bool) {
        let now = self.now();
        self.consent.record(subject, revision, accepted, now);
        if let Err(error) = self.consent.save() {
            crate::diagnostic!("error"; "telegram-bot: cannot persist consent: {error}");
        }
        let toast = if accepted {
            "accepted_toast"
        } else {
            "declined_toast"
        };
        self.call_logged(
            "answerCallbackQuery",
            &json!({"callback_query_id": query, "text": say(toast, &[])}),
        );
    }
}
