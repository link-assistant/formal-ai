//! Reply gating and the owner/admin role store (issue #1677 §4, §5).
//!
//! Public chats (group, supergroup, channel) get a reply only when the message
//! addresses this bot: a mention of its username, a `text_mention` of its id,
//! a reply to one of its messages, a bot command (bare or suffixed with this
//! bot's username), or one of the conversation's configured trigger patterns.
//! The old chat-title heuristic is gone. Private chats are addressed by
//! definition and pass to the access rules instead.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use serde::Deserialize;

/// Who the bot is, as reported by `getMe`. Both fields are optional: without
/// them (the stateless webhook) any mention or bot command counts.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BotIdentity {
    pub id: Option<i64>,
    pub username: Option<String>,
    pub supports_guest_queries: bool,
}

impl BotIdentity {
    /// Parse a `getMe` response body.
    #[must_use]
    pub fn from_get_me(body: &str) -> Option<Self> {
        let value: serde_json::Value = serde_json::from_str(body).ok()?;
        if !value.get("ok")?.as_bool()? {
            return None;
        }
        let result = value.get("result")?;
        Some(Self {
            id: result.get("id").and_then(serde_json::Value::as_i64),
            username: result
                .get("username")
                .and_then(serde_json::Value::as_str)
                .map(str::to_owned),
            supports_guest_queries: result
                .get("supports_guest_queries")
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false),
        })
    }
}

/// Telegram chat kinds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatKind {
    Private,
    Group,
    Supergroup,
    Channel,
    Unknown,
}

impl ChatKind {
    #[must_use]
    pub fn parse(kind: Option<&str>) -> Self {
        match kind {
            Some("private") => Self::Private,
            Some("group") => Self::Group,
            Some("supergroup") => Self::Supergroup,
            Some("channel") => Self::Channel,
            _ => Self::Unknown,
        }
    }

    #[must_use]
    pub const fn is_public(self) -> bool {
        matches!(self, Self::Group | Self::Supergroup | Self::Channel)
    }
}

/// A message entity with the offsets needed to read the mentioned text.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct MessageEntity {
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub offset: usize,
    #[serde(default)]
    pub length: usize,
    #[serde(default)]
    pub user: Option<EntityUser>,
}

/// The user attached to a `text_mention` entity.
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct EntityUser {
    pub id: i64,
}

/// Everything the gate needs to know about one message.
#[derive(Debug, Clone, Copy)]
pub struct GateInput<'a> {
    pub chat: ChatKind,
    pub text: &'a str,
    pub entities: &'a [MessageEntity],
    /// Sender of the replied-to message: `(id, is_bot)`.
    pub reply_to: Option<(Option<i64>, bool)>,
}

/// Why a message is (or is not) addressed to the bot.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Addressed {
    Private,
    Mention,
    Reply,
    Command,
    Trigger,
    No,
}

impl Addressed {
    #[must_use]
    pub const fn is_addressed(self) -> bool {
        !matches!(self, Self::No)
    }
}

/// Slice entity text using Telegram's UTF-16 offsets.
#[must_use]
pub fn entity_text(text: &str, entity: &MessageEntity) -> String {
    let units: Vec<u16> = text.encode_utf16().collect();
    let start = entity.offset.min(units.len());
    let end = entity.offset.saturating_add(entity.length).min(units.len());
    String::from_utf16_lossy(&units[start..end])
}

/// Decide whether a message addresses the bot.
#[must_use]
pub fn addressed(input: &GateInput<'_>, bot: &BotIdentity, triggers: &[String]) -> Addressed {
    if !input.chat.is_public() {
        return Addressed::Private;
    }
    let username = bot.username.as_deref().map(str::to_ascii_lowercase);
    for entity in input.entities {
        match entity.kind.as_str() {
            "mention" => {
                let mentioned = entity_text(input.text, entity);
                let name = mentioned.trim_start_matches('@').to_ascii_lowercase();
                if username.as_deref().is_none_or(|own| own == name) {
                    return Addressed::Mention;
                }
            }
            "text_mention" => {
                let target = entity.user.as_ref().map(|user| user.id);
                if bot.id.is_none() || target == bot.id {
                    return Addressed::Mention;
                }
            }
            "bot_command" => {
                let command = entity_text(input.text, entity);
                match command.split_once('@') {
                    None => return Addressed::Command,
                    Some((_, target)) => {
                        if username
                            .as_deref()
                            .is_none_or(|own| own == target.to_ascii_lowercase())
                        {
                            return Addressed::Command;
                        }
                    }
                }
            }
            _ => {}
        }
    }
    if let Some((reply_id, reply_is_bot)) = input.reply_to {
        let ours = match (bot.id, reply_id) {
            (Some(own), Some(sender)) => own == sender,
            _ => reply_is_bot,
        };
        if ours {
            return Addressed::Reply;
        }
    }
    if triggers.iter().any(|pattern| {
        regex::Regex::new(pattern).is_ok_and(|compiled| compiled.is_match(input.text))
    }) {
        return Addressed::Trigger;
    }
    Addressed::No
}

/// Strip a leading `@botname` mention so the solver sees the question only.
#[must_use]
pub fn strip_leading_mention(text: &str, bot: &BotIdentity) -> String {
    let trimmed = text.trim_start();
    if let Some(name) = &bot.username {
        let mention = format!("@{name}");
        if trimmed.len() >= mention.len()
            && trimmed.is_char_boundary(mention.len())
            && trimmed[..mention.len()].eq_ignore_ascii_case(&mention)
            && !trimmed[mention.len()..].starts_with(|character: char| {
                character.is_ascii_alphanumeric() || character == '_'
            })
        {
            return trimmed[mention.len()..]
                .trim_start_matches([',', ':'])
                .trim()
                .to_owned();
        }
    }
    text.trim().to_owned()
}

/// The sender's role.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Role {
    User,
    Allowed,
    Admin,
    Owner,
}

impl Role {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Admin => "admin",
            Self::Allowed => "allowed",
            Self::User => "user",
        }
    }

    #[must_use]
    pub const fn is_privileged(self) -> bool {
        matches!(self, Self::Owner | Self::Admin)
    }
}

/// Persistent owner/admin/allowed-user store (`<state_dir>/roles.lino`).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RoleStore {
    path: PathBuf,
    /// The bootstrapped owner (the configured `owner_id` takes precedence).
    pub owner: Option<i64>,
    pub admins: BTreeSet<i64>,
    pub allowed: BTreeSet<i64>,
}

impl RoleStore {
    /// Load the store; a missing file is empty.
    #[must_use]
    pub fn load(path: &Path) -> Self {
        let mut store = Self {
            path: path.to_path_buf(),
            ..Self::default()
        };
        let Ok(text) = std::fs::read_to_string(path) else {
            return store;
        };
        for line in text.lines() {
            let mut parts = line.split_whitespace();
            let (Some(kind), Some(id)) = (parts.next(), parts.next()) else {
                continue;
            };
            let Ok(id) = id.trim_matches('"').parse::<i64>() else {
                continue;
            };
            match kind {
                "owner" => store.owner = Some(id),
                "admin" => {
                    store.admins.insert(id);
                }
                "allowed" => {
                    store.allowed.insert(id);
                }
                _ => {}
            }
        }
        store
    }

    /// Persist the store.
    ///
    /// # Errors
    /// Returns the I/O error when the file cannot be written.
    pub fn save(&self) -> std::io::Result<()> {
        let mut text = String::from("# formal-ai Telegram roles (issue #1677)\n");
        if let Some(owner) = self.owner {
            text.push_str(&format!("owner \"{owner}\"\n"));
        }
        for admin in &self.admins {
            text.push_str(&format!("admin \"{admin}\"\n"));
        }
        for allowed in &self.allowed {
            text.push_str(&format!("allowed \"{allowed}\"\n"));
        }
        if let Some(parent) = self.path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&self.path, text)
    }

    /// The effective owner: the configured id wins over the bootstrapped one.
    #[must_use]
    pub fn effective_owner(&self, configured: Option<i64>) -> Option<i64> {
        configured.or(self.owner)
    }

    /// Role of `user` given the configured owner and admin ids.
    #[must_use]
    pub fn role(
        &self,
        user: Option<i64>,
        configured_owner: Option<i64>,
        configured_admins: &[i64],
    ) -> Role {
        let Some(user) = user else { return Role::User };
        if self.effective_owner(configured_owner) == Some(user) {
            Role::Owner
        } else if self.admins.contains(&user) || configured_admins.contains(&user) {
            Role::Admin
        } else if self.allowed.contains(&user) {
            Role::Allowed
        } else {
            Role::User
        }
    }
}

/// Outcome of the private-chat access check.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrivateAccess {
    Allowed(Role),
    /// The sender just became the owner (bootstrap).
    BecameOwner,
    Denied,
}

/// Apply the private-chat access rules, claiming ownership on bootstrap.
pub fn private_access(
    store: &mut RoleStore,
    user: Option<i64>,
    settings: &super::settings::BotSettings,
) -> PrivateAccess {
    let role = store.role(user, settings.owner_id, &settings.admin_ids);
    if role >= Role::Allowed {
        return PrivateAccess::Allowed(role);
    }
    if store.effective_owner(settings.owner_id).is_none()
        && settings.owner_bootstrap
        && let Some(user) = user
    {
        store.owner = Some(user);
        if let Err(error) = store.save() {
            crate::diagnostic!("error"; "telegram-bot: could not persist bootstrapped owner: {error}");
        }
        return PrivateAccess::BecameOwner;
    }
    if settings.private_allowed {
        PrivateAccess::Allowed(Role::User)
    } else {
        PrivateAccess::Denied
    }
}
