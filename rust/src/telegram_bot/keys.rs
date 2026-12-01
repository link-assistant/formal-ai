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
    pub description: &'static str,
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
        description: "Root folder for roles, consent, conversation folders and logs.",
    },
    KeySpec {
        key: "owner_id",
        scope: KeyScope::Global,
        default: "",
        description: "Telegram user id of the owner. Empty: the first private-chat user becomes the owner when `owner.bootstrap` is on.",
    },
    KeySpec {
        key: "owner.bootstrap",
        scope: KeyScope::Global,
        default: "true",
        description: "Let the first private-chat user claim ownership when no owner is configured.",
    },
    KeySpec {
        key: "admin_ids",
        scope: KeyScope::Global,
        default: "",
        description: "Comma-separated admin user ids added to those granted with `/admin add`.",
    },
    KeySpec {
        key: "access.private",
        scope: KeyScope::Global,
        default: "deny",
        description: "`deny`: only the owner, admins and `/allow`-ed users get private replies; `allow`: everyone.",
    },
    KeySpec {
        key: "access.deny_notice",
        scope: KeyScope::Global,
        default: "false",
        description: "Answer a denied private message with a one-line notice carrying the sender's id (for `/allow`); off: stay silent.",
    },
    KeySpec {
        key: "access.public",
        scope: KeyScope::Global,
        default: "allow",
        description: "`allow` or `deny` replies in groups, supergroups and channels.",
    },
    KeySpec {
        key: "triggers",
        scope: KeyScope::Scoped,
        default: "",
        description: "Extra regular expressions that address the bot in a public chat (repeatable; empty by default).",
    },
    KeySpec {
        key: "guest.enabled",
        scope: KeyScope::Global,
        default: "true",
        description: "Answer `guest_message` updates with `answerGuestQuery`.",
    },
    KeySpec {
        key: "inline.enabled",
        scope: KeyScope::Global,
        default: "false",
        description: "Answer `inline_query` updates with one article result.",
    },
    KeySpec {
        key: "agreement.enabled",
        scope: KeyScope::Global,
        default: "true",
        description: "Ask for terms/privacy consent before processing anything.",
    },
    KeySpec {
        key: "agreement.version",
        scope: KeyScope::Global,
        default: "1",
        description: "Consent version; changing it asks everybody again.",
    },
    KeySpec {
        key: "agreement.file",
        scope: KeyScope::Global,
        default: "",
        description: "Optional file with a custom agreement text (`{operator}`, `{contact}`, `{retention_days}`, `{log_retention_days}` placeholders).",
    },
    KeySpec {
        key: "agreement.operator",
        scope: KeyScope::Global,
        default: "the operator of this bot",
        description: "Neutral operator name used in the agreement template.",
    },
    KeySpec {
        key: "agreement.contact",
        scope: KeyScope::Global,
        default: "",
        description: "Optional contact line used in the agreement template.",
    },
    KeySpec {
        key: "execution.enabled",
        scope: KeyScope::RestrictOnly,
        default: "true",
        description: "Run code in the per-conversation sandbox.",
    },
    KeySpec {
        key: "execution.auto_run",
        scope: KeyScope::RestrictOnly,
        default: "true",
        description: "Run generated programs (and fenced snippets the user asks to run) in the sandbox and attach the observed output; `/run` works either way.",
    },
    KeySpec {
        key: "sandbox.runner",
        scope: KeyScope::Global,
        default: "docker",
        description: "`docker` (resource-limited `docker run`), `start` (link-foundation/start `$ --isolated docker`) or `disabled`.",
    },
    KeySpec {
        key: "sandbox.image",
        scope: KeyScope::Global,
        default: DEFAULT_SANDBOX_IMAGE,
        description: "Image for every per-command container; must be in `sandbox.allowed_images`.",
    },
    KeySpec {
        key: "sandbox.allowed_images",
        scope: KeyScope::Global,
        default: "konard/box-python:2.10.2,konard/box-js:2.10.2,konard/box:2.10.2",
        description: "Comma-separated image allowlist.",
    },
    KeySpec {
        key: "sandbox.network",
        scope: KeyScope::Global,
        default: "none",
        description: "`none` (no network) or `bridge`.",
    },
    KeySpec {
        key: "sandbox.memory",
        scope: KeyScope::Global,
        default: "512m",
        description: "`docker run --memory`.",
    },
    KeySpec {
        key: "sandbox.cpus",
        scope: KeyScope::Global,
        default: "1",
        description: "`docker run --cpus`.",
    },
    KeySpec {
        key: "sandbox.pids",
        scope: KeyScope::Global,
        default: "256",
        description: "`docker run --pids-limit`.",
    },
    KeySpec {
        key: "sandbox.timeout_seconds",
        scope: KeyScope::RestrictOnly,
        default: "60",
        description: "Wall-clock limit per command.",
    },
    KeySpec {
        key: "sandbox.pull_timeout_seconds",
        scope: KeyScope::Global,
        default: "900",
        description: "Limit for the first pull of the sandbox image.",
    },
    KeySpec {
        key: "sandbox.docker",
        scope: KeyScope::Global,
        default: "docker",
        description: "Docker CLI program.",
    },
    KeySpec {
        key: "sandbox.start",
        scope: KeyScope::Global,
        default: "$",
        description: "link-foundation/start CLI program.",
    },
    KeySpec {
        key: "workspace.idle_reset",
        scope: KeyScope::Scoped,
        default: "true",
        description: "After `workspace.idle_reset_minutes` of inactivity remove the conversation's execution containers; the playground folder stays and the next turn resumes in it (`/reset` empties it).",
    },
    KeySpec {
        key: "workspace.idle_reset_minutes",
        scope: KeyScope::Scoped,
        default: "60",
        description: "Idle time before the playground is reset.",
    },
    KeySpec {
        key: "workspace.retention_days",
        scope: KeyScope::Global,
        default: "7",
        description: "Delete a conversation folder after this many days without activity (0 keeps forever).",
    },
    KeySpec {
        key: "attachments.inbound",
        scope: KeyScope::RestrictOnly,
        default: "true",
        description: "Download incoming files into the playground.",
    },
    KeySpec {
        key: "attachments.max_inbound_bytes",
        scope: KeyScope::RestrictOnly,
        default: "20971520",
        description: "Largest accepted incoming file (Telegram `getFile` allows 20 MB).",
    },
    KeySpec {
        key: "attachments.allowed_types",
        scope: KeyScope::Global,
        default: "text/*,application/json,application/xml,application/pdf,application/zip,application/gzip,application/x-tar,application/x-yaml,application/toml,application/octet-stream,image/*",
        description: "Comma-separated MIME allowlist (`*` suffix wildcards).",
    },
    KeySpec {
        key: "attachments.outbound",
        scope: KeyScope::RestrictOnly,
        default: "true",
        description: "Allow `/get <path>` to send playground files with `sendDocument`.",
    },
    KeySpec {
        key: "attachments.max_outbound_bytes",
        scope: KeyScope::RestrictOnly,
        default: "52428800",
        description: "Largest file sent back (Telegram `sendDocument` allows 50 MB).",
    },
    KeySpec {
        key: "attachments.auto_send_produced",
        scope: KeyScope::Scoped,
        default: "false",
        description: "Send files a run created or changed without waiting for `/get`.",
    },
    KeySpec {
        key: "question_log.enabled",
        scope: KeyScope::RestrictOnly,
        default: "true",
        description: "Record question log entries (also off under `--silent`).",
    },
    KeySpec {
        key: "question_log.format",
        scope: KeyScope::Global,
        default: "jsonl",
        description: "`jsonl` or `lino`.",
    },
    KeySpec {
        key: "question_log.dir",
        scope: KeyScope::Global,
        default: "<state_dir>/logs",
        description: "Question log folder.",
    },
    KeySpec {
        key: "question_log.retention_days",
        scope: KeyScope::Global,
        default: "30",
        description: "Delete daily log files older than this (0 keeps forever).",
    },
    KeySpec {
        key: "question_log.redact",
        scope: KeyScope::Global,
        default: "true",
        description: "Mask e-mail addresses, phone numbers, URLs with credentials and token-like strings.",
    },
    KeySpec {
        key: "render.parse_mode",
        scope: KeyScope::Scoped,
        default: "HTML",
        description: "`HTML` (rendered Markdown) or `plain`.",
    },
    KeySpec {
        key: "thinking.animation",
        scope: KeyScope::Scoped,
        default: "true",
        description: "Stream progressive thinking edits before the answer.",
    },
    KeySpec {
        key: "thinking.max_edits",
        scope: KeyScope::Scoped,
        default: "4",
        description: "Cap on intermediate thinking edits.",
    },
];

/// Look up a key's specification.
#[must_use]
pub fn key_spec(key: &str) -> Option<&'static KeySpec> {
    KEYS.iter().find(|spec| spec.key == key)
}

/// Environment variable name for a key: `sandbox.image` → `FORMAL_AI_TELEGRAM_SANDBOX_IMAGE`.
#[must_use]
pub fn env_name(key: &str) -> String {
    format!(
        "FORMAL_AI_TELEGRAM_{}",
        key.replace('.', "_").to_ascii_uppercase()
    )
}
