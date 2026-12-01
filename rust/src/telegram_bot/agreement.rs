//! Terms-of-use and privacy agreement (issue #1677 §7).
//!
//! Modelled on the Accept/Decline flow of `deep-assistant/telegram-bot`
//! (`bot/agreement/router.py`), with neutral wording: no real person or
//! organisation is named, and every value comes from settings. Consent is
//! versioned and stored per user (or per chat for anonymous channel posts);
//! bumping `agreement.version` asks everybody again. Declining refuses all
//! processing until the user accepts.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use super::settings::BotSettings;

/// Callback data prefix of the agreement buttons.
pub const CALLBACK_PREFIX: &str = "agreement";

/// The neutral default agreement (Markdown, rendered like any reply).
pub const DEFAULT_AGREEMENT: &str = "**Terms of use and privacy notice** (version {version})

Before this bot processes your messages, please read and accept these terms.

**What is processed.** The text, captions and files you send to the bot are processed by {operator} to answer you.

**How data is used.** Questions may be recorded in a pseudonymous log (no Telegram ids, user names or chat titles; e-mail addresses, phone numbers and token-like strings are masked) and used only to improve the bot anonymously. Logs are deleted after {log_retention_days} days.

**Isolated execution.** Code you ask the bot to run executes in a disposable container with no network access and resource limits. Only this conversation's playground folder is mounted into it.

**Retention.** Files in a conversation's playground are deleted after {retention_days} days without activity. Use /forget to delete them immediately.

**Opt-out.** You can decline now, or later with /terms, and the bot will stop processing your messages. Declining also stops question logging for you.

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

/// Consent subject: the user id, or the chat id when there is no sender.
#[must_use]
pub fn subject(user: Option<i64>, chat: i64) -> String {
    user.map_or_else(|| format!("chat:{chat}"), |user| format!("user:{user}"))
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
        String::new()
    } else {
        format!("**Contact.** {}", settings.agreement_contact.trim())
    };
    template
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

/// The Accept/Decline inline keyboard.
#[must_use]
pub fn keyboard(version: &str) -> serde_json::Value {
    serde_json::json!({
        "inline_keyboard": [[
            {"text": "✅ Accept", "callback_data": callback_data(version, true)},
            {"text": "❌ Decline", "callback_data": callback_data(version, false)},
        ]]
    })
}

/// `agreement:<version>:accept|decline` (kept under Telegram's 64-byte limit).
#[must_use]
pub fn callback_data(version: &str, accept: bool) -> String {
    let version: String = version.chars().take(40).collect();
    format!(
        "{CALLBACK_PREFIX}:{version}:{}",
        if accept { "accept" } else { "decline" }
    )
}

/// Parse agreement callback data into `(version, accepted)`.
#[must_use]
pub fn parse_callback(data: &str) -> Option<(String, bool)> {
    let rest = data.strip_prefix(CALLBACK_PREFIX)?.strip_prefix(':')?;
    let (version, choice) = rest.rsplit_once(':')?;
    match choice {
        "accept" => Some((version.to_owned(), true)),
        "decline" => Some((version.to_owned(), false)),
        _ => None,
    }
}
