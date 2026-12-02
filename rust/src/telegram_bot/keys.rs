//! The documented settings keys of the Telegram bot (issue #1677 §6, §12).
//!
//! Split from `settings.rs` to keep both files under the size limit.

/// Who may change a key and where.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyScope {
    /// Pinned globally: only the built-in default, the global file and the
    /// environment may set it. Scoped `.lino` files are ignored for it.
    Global,
    /// A scoped file may override it freely within its conversation.
    Scoped,
    /// A scoped file may only make it stricter (disable a switch, lower a
    /// limit), never relax the global value.
    RestrictOnly,
}

/// One documented settings key.
#[derive(Debug, Clone, Copy)]
pub struct KeySpec {
    pub key: &'static str,
    pub scope: KeyScope,
    pub default: &'static str,
}

impl KeySpec {
    /// The seed intent that carries this key's description
    /// (`data/seed/multilingual-responses-telegram-bot.lino`, R379).
    ///
    /// The key's words are joined with `-` and its short words are spelled out
    /// (`owner.id` -> `telegram-setting-owner-identifier`), as the notation
    /// style asks of seed names.
    #[must_use]
    pub fn description_intent(&self) -> String {
        let words: Vec<&str> = self
            .key
            .split(['.', '_'])
            .map(|word| match word {
                "id" => "identifier",
                "ids" => "identifiers",
                "dir" => "directory",
                "max" => "maximum",
                other => other,
            })
            .collect();
        format!("telegram-setting-{}", words.join("-"))
    }

    /// The description of the key in the current reply language, read from
    /// the response seed.
    #[must_use]
    pub fn description(&self) -> String {
        super::localized(&self.description_intent(), &[])
    }
}

/// The default per-command sandbox image. A Box language image keeps the pull
/// smaller than the full `konard/box` while still shipping Python, Node.js and
/// bash (the Box build chain is `box-js` → `box-essentials` → `box-python`).
pub const DEFAULT_SANDBOX_IMAGE: &str = "konard/box-python:2.10.2";

/// Every key the bot understands, in documentation order.
pub const KEYS: &[KeySpec] = &[
    KeySpec {
        key: "state_dir",
        scope: KeyScope::Global,
        default: "~/.formal-ai/telegram",
    },
    KeySpec {
        key: "owner_id",
        scope: KeyScope::Global,
        default: "",
    },
    KeySpec {
        key: "owner.bootstrap",
        scope: KeyScope::Global,
        default: "true",
    },
    KeySpec {
        key: "admin_ids",
        scope: KeyScope::Global,
        default: "",
    },
    KeySpec {
        key: "access.private",
        scope: KeyScope::Global,
        default: "deny",
    },
    KeySpec {
        key: "access.deny_notice",
        scope: KeyScope::Global,
        default: "false",
    },
    KeySpec {
        key: "access.public",
        scope: KeyScope::Global,
        default: "allow",
    },
    KeySpec {
        key: "triggers",
        scope: KeyScope::Scoped,
        default: "",
    },
    KeySpec {
        key: "guest.enabled",
        scope: KeyScope::RestrictOnly,
        default: "true",
    },
    KeySpec {
        key: "inline.enabled",
        scope: KeyScope::Global,
        default: "false",
    },
    KeySpec {
        key: "agreement.enabled",
        scope: KeyScope::Global,
        default: "true",
    },
    KeySpec {
        key: "agreement.version",
        scope: KeyScope::Global,
        default: "1",
    },
    KeySpec {
        key: "agreement.file",
        scope: KeyScope::Global,
        default: "",
    },
    KeySpec {
        key: "agreement.operator",
        scope: KeyScope::Global,
        default: "the operator of this bot",
    },
    KeySpec {
        key: "agreement.contact",
        scope: KeyScope::Global,
        default: "",
    },
    KeySpec {
        key: "agreement.terms_url",
        scope: KeyScope::Global,
        default: "",
    },
    KeySpec {
        key: "agreement.privacy_url",
        scope: KeyScope::Global,
        default: "",
    },
    KeySpec {
        key: "agreement.reconsent_on_text_change",
        scope: KeyScope::Global,
        default: "true",
    },
    KeySpec {
        key: "agreement.store",
        scope: KeyScope::Global,
        default: "<state_dir>/consent.lino",
    },
    KeySpec {
        key: "execution.enabled",
        scope: KeyScope::RestrictOnly,
        default: "true",
    },
    KeySpec {
        key: "execution.auto_run",
        scope: KeyScope::RestrictOnly,
        default: "true",
    },
    KeySpec {
        key: "sandbox.runner",
        scope: KeyScope::Global,
        default: "docker",
    },
    KeySpec {
        key: "sandbox.image",
        scope: KeyScope::Global,
        default: DEFAULT_SANDBOX_IMAGE,
    },
    KeySpec {
        key: "sandbox.allowed_images",
        scope: KeyScope::Global,
        default: "konard/box-python:2.10.2,konard/box-js:2.10.2,konard/box:2.10.2",
    },
    KeySpec {
        key: "sandbox.network",
        scope: KeyScope::Global,
        default: "none",
    },
    KeySpec {
        key: "sandbox.memory",
        scope: KeyScope::Global,
        default: "512m",
    },
    KeySpec {
        key: "sandbox.cpus",
        scope: KeyScope::Global,
        default: "1",
    },
    KeySpec {
        key: "sandbox.pids",
        scope: KeyScope::Global,
        default: "256",
    },
    KeySpec {
        key: "sandbox.timeout_seconds",
        scope: KeyScope::RestrictOnly,
        default: "60",
    },
    KeySpec {
        key: "sandbox.pull_timeout_seconds",
        scope: KeyScope::Global,
        default: "900",
    },
    KeySpec {
        key: "sandbox.docker",
        scope: KeyScope::Global,
        default: "docker",
    },
    KeySpec {
        key: "sandbox.start",
        scope: KeyScope::Global,
        default: "$",
    },
    KeySpec {
        key: "workspace.idle_reset",
        scope: KeyScope::Scoped,
        default: "true",
    },
    KeySpec {
        key: "workspace.idle_reset_minutes",
        scope: KeyScope::Scoped,
        default: "60",
    },
    KeySpec {
        key: "workspace.retention_days",
        scope: KeyScope::RestrictOnly,
        default: "7",
    },
    KeySpec {
        key: "attachments.inbound",
        scope: KeyScope::RestrictOnly,
        default: "true",
    },
    KeySpec {
        key: "attachments.require_agreement",
        scope: KeyScope::RestrictOnly,
        default: "true",
    },
    KeySpec {
        key: "attachments.max_inbound_bytes",
        scope: KeyScope::RestrictOnly,
        default: "20971520",
    },
    KeySpec {
        key: "attachments.allowed_types",
        scope: KeyScope::Global,
        default: "text/*,application/json,application/xml,application/x-yaml,application/toml,image/jpeg,image/png,image/webp,image/gif",
    },
    KeySpec {
        key: "attachments.outbound",
        scope: KeyScope::RestrictOnly,
        default: "true",
    },
    KeySpec {
        key: "attachments.max_outbound_bytes",
        scope: KeyScope::RestrictOnly,
        default: "52428800",
    },
    KeySpec {
        key: "attachments.auto_send_produced",
        scope: KeyScope::Scoped,
        default: "false",
    },
    KeySpec {
        key: "question_log.enabled",
        scope: KeyScope::RestrictOnly,
        default: "true",
    },
    KeySpec {
        key: "question_log.format",
        scope: KeyScope::Global,
        default: "jsonl",
    },
    KeySpec {
        key: "question_log.dir",
        scope: KeyScope::Global,
        default: "<state_dir>/logs",
    },
    KeySpec {
        key: "question_log.rotation",
        scope: KeyScope::Global,
        default: "daily",
    },
    KeySpec {
        key: "question_log.retention_days",
        scope: KeyScope::Global,
        default: "30",
    },
    KeySpec {
        key: "question_log.redact",
        scope: KeyScope::Global,
        default: "true",
    },
    KeySpec {
        key: "render.parse_mode",
        scope: KeyScope::Scoped,
        default: "HTML",
    },
    KeySpec {
        key: "thinking.animation",
        scope: KeyScope::Scoped,
        default: "true",
    },
    KeySpec {
        key: "thinking.max_edits",
        scope: KeyScope::Scoped,
        default: "4",
    },
];

/// Look up a key's specification.
#[must_use]
pub fn key_specification(key: &str) -> Option<&'static KeySpec> {
    KEYS.iter().find(|spec| spec.key == key)
}

/// Environment variable name for a key: `sandbox.image` → `FORMAL_AI_TELEGRAM_SANDBOX_IMAGE`.
#[must_use]
pub fn environment_name(key: &str) -> String {
    format!(
        "FORMAL_AI_TELEGRAM_{}",
        key.replace('.', "_").to_ascii_uppercase()
    )
}
