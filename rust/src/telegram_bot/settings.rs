//! Telegram bot settings (issue #1677 §6, §12).
//!
//! Every behaviour of the Docker-first Telegram bot is a documented key. A key
//! is resolved in this order, later sources winning:
//!
//! 1. the safe built-in default;
//! 2. the global Links Notation file (`<state_dir>/settings.lino`, or
//!    `FORMAL_AI_TELEGRAM_CONFIG`), which the owner and admins may also edit
//!    through `/set global <key> <value>`;
//! 3. the environment variable `FORMAL_AI_TELEGRAM_<KEY>` (dots become
//!    underscores, letters upper-cased), so an operator pin always wins over
//!    the editable file;
//! 4. the conversation-scoped `settings.lino` that lives in the conversation
//!    folder — but **only** for keys whose [`KeyScope`] allows a scoped
//!    override. Unsafe keys (images, mounts, resource limits, network policy,
//!    owner and admin ids) are pinned globally and a scoped file can never
//!    change them; risk-gating switches may only be *restricted* in a scope.
//!
//! The file format is one Links Notation doublet per line, `key "value"`,
//! with `#` comment lines. A list key (for example `triggers`) repeats.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

pub use super::keys::{
    DEFAULT_SANDBOX_IMAGE, KEYS, KeyScope, KeySpec, environment_name, key_specification,
};

/// Raw resolved values keyed by settings key; list keys hold every repeat.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RawSettings {
    values: BTreeMap<String, Vec<String>>,
}

impl RawSettings {
    /// Parse the `key "value"` Links Notation subset. Unknown keys and
    /// malformed lines are reported, never silently applied.
    #[must_use]
    pub fn parse(text: &str) -> (Self, Vec<String>) {
        let mut raw = Self::default();
        let mut problems = Vec::new();
        let mut list_reset = std::collections::BTreeSet::new();
        for (index, line) in text.lines().enumerate() {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            let Some((key, value)) = parse_doublet(trimmed) else {
                let line = (index + 1).to_string();
                problems.push(super::say("settings_line_malformed", &[("line", &line)]));
                continue;
            };
            if key_specification(&key).is_none() {
                let line = (index + 1).to_string();
                problems.push(super::say(
                    "settings_line_unknown_key",
                    &[("line", &line), ("key", &key)],
                ));
                continue;
            }
            if key == "triggers" {
                let entry = raw.values.entry(key.clone()).or_default();
                if list_reset.insert(key) {
                    entry.clear();
                }
                if !value.is_empty() {
                    entry.push(value);
                }
            } else {
                raw.values.insert(key, vec![value]);
            }
        }
        (raw, problems)
    }

    /// Read a settings file; a missing file is an empty layer.
    #[must_use]
    pub fn load(path: &Path) -> (Self, Vec<String>) {
        std::fs::read_to_string(path)
            .map_or_else(|_| (Self::default(), Vec::new()), |text| Self::parse(&text))
    }

    /// Serialize back to the `key "value"` form.
    #[must_use]
    pub fn render(&self) -> String {
        let mut out = String::new();
        for (key, values) in &self.values {
            if values.is_empty() {
                let _ = writeln!(out, "{key} \"\"");
            }
            for value in values {
                let _ = writeln!(out, "{key} \"{}\"", escape(value));
            }
        }
        out
    }

    /// Set (or, with an empty value, clear) one key.
    pub fn set(&mut self, key: &str, value: &str) {
        if key == "triggers" {
            let entry = self.values.entry(key.to_owned()).or_default();
            if value.is_empty() {
                entry.clear();
            } else {
                entry.push(value.to_owned());
            }
        } else if value.is_empty() {
            self.values.remove(key);
        } else {
            self.values.insert(key.to_owned(), vec![value.to_owned()]);
        }
    }

    #[must_use]
    pub fn get(&self, key: &str) -> Option<&[String]> {
        self.values.get(key).map(Vec::as_slice)
    }

    /// Write to `path`, creating parent folders.
    ///
    /// # Errors
    /// Returns the I/O error when the file cannot be written.
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(path, self.render())
    }
}

fn parse_doublet(line: &str) -> Option<(String, String)> {
    let line = line
        .strip_prefix('(')
        .and_then(|inner| inner.strip_suffix(')'))
        .unwrap_or(line)
        .trim();
    let split = line.find(|character: char| character.is_whitespace() || character == ':')?;
    let key = line[..split].trim().to_owned();
    let rest = line[split..].trim_start_matches(':').trim();
    let value = if let Some(quoted) = rest.strip_prefix('"') {
        unescape(quoted.strip_suffix('"')?)
    } else if let Some(quoted) = rest.strip_prefix('\'') {
        quoted.strip_suffix('\'')?.to_owned()
    } else {
        rest.to_owned()
    };
    (!key.is_empty()).then_some((key, value))
}

fn escape(value: &str) -> String {
    value.replace('\\', "\\\\").replace('"', "\\\"")
}

fn unescape(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut chars = value.chars();
    while let Some(character) = chars.next() {
        if character == '\\'
            && let Some(next) = chars.next()
        {
            out.push(next);
        } else {
            out.push(character);
        }
    }
    out
}

/// How per-command containers are started.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SandboxRunner {
    Docker,
    Start,
    Disabled,
}

/// Fully resolved settings for one conversation scope.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BotSettings {
    pub state_dir: PathBuf,
    pub owner_id: Option<i64>,
    pub owner_bootstrap: bool,
    pub admin_ids: Vec<i64>,
    pub private_allowed: bool,
    pub public_allowed: bool,
    pub deny_notice: bool,
    pub triggers: Vec<String>,
    pub guest_enabled: bool,
    pub inline_enabled: bool,
    pub agreement_enabled: bool,
    pub agreement_version: String,
    pub agreement_file: Option<PathBuf>,
    pub agreement_operator: String,
    pub agreement_contact: String,
    pub agreement_terms_url: String,
    pub agreement_privacy_url: String,
    pub agreement_reconsent_on_text_change: bool,
    pub agreement_store: Option<PathBuf>,
    pub execution_enabled: bool,
    pub execution_auto_run: bool,
    pub sandbox_runner: SandboxRunner,
    pub sandbox_image: String,
    pub sandbox_allowed_images: Vec<String>,
    pub sandbox_network_enabled: bool,
    pub sandbox_memory: String,
    pub sandbox_cpus: String,
    pub sandbox_pids: u32,
    pub sandbox_timeout_seconds: u64,
    pub sandbox_pull_timeout_seconds: u64,
    pub sandbox_docker: String,
    pub sandbox_start: String,
    pub idle_reset: bool,
    pub idle_reset_minutes: u64,
    pub retention_days: u64,
    pub inbound_attachments: bool,
    pub attachments_require_agreement: bool,
    pub max_inbound_bytes: u64,
    pub allowed_types: Vec<String>,
    pub outbound_attachments: bool,
    pub max_outbound_bytes: u64,
    pub auto_send_produced: bool,
    pub question_log: bool,
    pub question_log_lino: bool,
    pub question_log_hourly: bool,
    pub question_log_dir: PathBuf,
    pub question_log_retention_days: u64,
    pub question_log_redact: bool,
    pub html: bool,
    pub thinking_animation: bool,
    pub thinking_max_edits: usize,
    /// Problems met while resolving (unknown keys, invalid values, refused
    /// scoped overrides). Reported by `/settings`; never fatal.
    pub problems: Vec<String>,
}

/// Telegram's own `sendDocument` ceiling.
pub const TELEGRAM_OUTBOUND_LIMIT_BYTES: u64 = 50 * 1024 * 1024;
/// Telegram's own `getFile` ceiling.
pub const TELEGRAM_INBOUND_LIMIT_BYTES: u64 = 20 * 1024 * 1024;

impl BotSettings {
    /// Built-in defaults with the given state folder.
    #[must_use]
    pub fn defaults(state_dir: impl Into<PathBuf>) -> Self {
        let mut settings = Self::blank(state_dir.into());
        for spec in KEYS {
            if spec.key == "state_dir" || spec.key == "question_log.dir" {
                continue;
            }
            let _ = settings.apply(spec.key, &[spec.default.to_owned()]);
        }
        settings.problems.clear();
        settings
    }

    fn blank(state_dir: PathBuf) -> Self {
        Self {
            question_log_dir: state_dir.join("logs"),
            state_dir,
            owner_id: None,
            owner_bootstrap: true,
            admin_ids: Vec::new(),
            private_allowed: false,
            public_allowed: true,
            deny_notice: false,
            triggers: Vec::new(),
            guest_enabled: true,
            inline_enabled: false,
            agreement_enabled: true,
            agreement_version: String::from("1"),
            agreement_file: None,
            agreement_operator: String::new(),
            agreement_contact: String::new(),
            agreement_terms_url: String::new(),
            agreement_privacy_url: String::new(),
            agreement_reconsent_on_text_change: true,
            agreement_store: None,
            execution_enabled: true,
            execution_auto_run: true,
            sandbox_runner: SandboxRunner::Docker,
            sandbox_image: String::from(DEFAULT_SANDBOX_IMAGE),
            sandbox_allowed_images: Vec::new(),
            sandbox_network_enabled: false,
            sandbox_memory: String::new(),
            sandbox_cpus: String::new(),
            sandbox_pids: 256,
            sandbox_timeout_seconds: 60,
            sandbox_pull_timeout_seconds: 900,
            sandbox_docker: String::from("docker"),
            sandbox_start: String::from("$"),
            idle_reset: true,
            idle_reset_minutes: 60,
            retention_days: 7,
            inbound_attachments: true,
            attachments_require_agreement: true,
            max_inbound_bytes: TELEGRAM_INBOUND_LIMIT_BYTES,
            allowed_types: Vec::new(),
            outbound_attachments: true,
            max_outbound_bytes: TELEGRAM_OUTBOUND_LIMIT_BYTES,
            auto_send_produced: false,
            question_log: true,
            question_log_lino: false,
            question_log_hourly: false,
            question_log_redact: true,
            question_log_retention_days: 30,
            html: true,
            thinking_animation: true,
            thinking_max_edits: 4,
            problems: Vec::new(),
        }
    }

    /// Global settings: defaults, then the global file, then the environment.
    /// `lookup` abstracts `std::env::var` so tests stay hermetic.
    #[must_use]
    pub fn global(lookup: &dyn Fn(&str) -> Option<String>) -> Self {
        let state_directory = lookup(&environment_name("state_dir"))
            .filter(|value| !value.trim().is_empty())
            .map_or_else(default_state_directory, |value| expand_home(&value));
        let mut settings = Self::defaults(state_directory.clone());
        let configuration_path = lookup("FORMAL_AI_TELEGRAM_CONFIG")
            .filter(|value| !value.trim().is_empty())
            .map_or_else(
                || state_directory.join("settings.lino"),
                |value| expand_home(&value),
            );
        let (file, problems) = RawSettings::load(&configuration_path);
        settings.problems.extend(problems);
        settings.apply_layer(&file, None);
        for spec in KEYS {
            if spec.key == "state_dir" {
                continue;
            }
            if let Some(value) = lookup(&environment_name(spec.key)) {
                let values = if spec.key == "triggers" {
                    value
                        .split('\n')
                        .map(str::to_owned)
                        .filter(|v| !v.is_empty())
                        .collect()
                } else {
                    vec![value]
                };
                if let Err(problem) = settings.apply(spec.key, &values) {
                    settings.problems.push(problem);
                }
            }
        }
        settings
    }

    /// Global settings from the process environment.
    #[must_use]
    pub fn from_environment() -> Self {
        Self::global(&|name| std::env::var(name).ok())
    }

    /// Path of the editable global settings file.
    #[must_use]
    pub fn global_file(&self) -> PathBuf {
        std::env::var("FORMAL_AI_TELEGRAM_CONFIG")
            .ok()
            .filter(|value| !value.trim().is_empty())
            .map_or_else(
                || self.state_dir.join("settings.lino"),
                |value| expand_home(&value),
            )
    }

    /// Settings for one conversation: the global settings overlaid with the
    /// conversation's scoped file, honouring each key's [`KeyScope`].
    #[must_use]
    pub fn scoped(&self, scoped: &RawSettings) -> Self {
        let mut settings = self.clone();
        settings.apply_layer(scoped, Some(self));
        settings
    }

    fn apply_layer(&mut self, layer: &RawSettings, global: Option<&Self>) {
        for (key, values) in &layer.values {
            let Some(spec) = key_specification(key) else {
                continue;
            };
            if let Some(global) = global {
                match spec.scope {
                    KeyScope::Global => {
                        self.problems
                            .push(super::say("settings_pinned_ignored", &[("key", key)]));
                        continue;
                    }
                    KeyScope::RestrictOnly => {
                        let mut candidate = self.clone();
                        if let Err(problem) = candidate.apply(key, values) {
                            self.problems.push(problem);
                            continue;
                        }
                        if candidate.relaxes(global, key) {
                            self.problems
                                .push(super::say("settings_restrict_only", &[("key", key)]));
                            continue;
                        }
                    }
                    KeyScope::Scoped => {}
                }
            }
            if let Err(problem) = self.apply(key, values) {
                self.problems.push(problem);
            }
        }
    }

    /// Whether `self` is more permissive than `global` for a restrict-only key.
    fn relaxes(&self, global: &Self, key: &str) -> bool {
        match key {
            "guest.enabled" => self.guest_enabled && !global.guest_enabled,
            "attachments.require_agreement" => {
                global.attachments_require_agreement && !self.attachments_require_agreement
            }
            "execution.enabled" => self.execution_enabled && !global.execution_enabled,
            "execution.auto_run" => self.execution_auto_run && !global.execution_auto_run,
            "sandbox.timeout_seconds" => {
                self.sandbox_timeout_seconds > global.sandbox_timeout_seconds
            }
            "workspace.retention_days" => {
                global.retention_days != 0
                    && (self.retention_days == 0 || self.retention_days > global.retention_days)
            }
            "attachments.inbound" => self.inbound_attachments && !global.inbound_attachments,
            "attachments.max_inbound_bytes" => self.max_inbound_bytes > global.max_inbound_bytes,
            "attachments.outbound" => self.outbound_attachments && !global.outbound_attachments,
            "attachments.max_outbound_bytes" => self.max_outbound_bytes > global.max_outbound_bytes,
            "question_log.enabled" => self.question_log && !global.question_log,
            _ => false,
        }
    }

    /// Apply one key.
    ///
    /// # Errors
    /// Returns a human-readable problem for an unknown key or invalid value.
    pub fn apply(&mut self, key: &str, values: &[String]) -> Result<(), String> {
        let value = values.last().map_or("", |value| value.trim());
        let invalid = || super::say("settings_invalid_value", &[("key", key), ("value", value)]);
        match key {
            "state_dir" => self.state_dir = expand_home(value),
            "owner_id" => {
                self.owner_id = if value.is_empty() {
                    None
                } else {
                    Some(value.parse().map_err(|_| invalid())?)
                };
            }
            "owner.bootstrap" => self.owner_bootstrap = parse_bool(value).ok_or_else(invalid)?,
            "admin_ids" => {
                self.admin_ids = split_list(value)
                    .iter()
                    .map(|id| id.parse::<i64>())
                    .collect::<Result<_, _>>()
                    .map_err(|_| invalid())?;
            }
            "access.private" => self.private_allowed = parse_allow(value).ok_or_else(invalid)?,
            "access.public" => self.public_allowed = parse_allow(value).ok_or_else(invalid)?,
            "access.deny_notice" => self.deny_notice = parse_bool(value).ok_or_else(invalid)?,
            "triggers" => {
                for pattern in values {
                    regex::Regex::new(pattern).map_err(|error| {
                        super::say(
                            "settings_invalid_trigger",
                            &[("pattern", pattern), ("error", &error.to_string())],
                        )
                    })?;
                }
                self.triggers = values.iter().filter(|v| !v.is_empty()).cloned().collect();
            }
            "guest.enabled" => self.guest_enabled = parse_bool(value).ok_or_else(invalid)?,
            "inline.enabled" => self.inline_enabled = parse_bool(value).ok_or_else(invalid)?,
            "agreement.enabled" => {
                self.agreement_enabled = parse_bool(value).ok_or_else(invalid)?
            }
            "agreement.version" => {
                if value.is_empty() {
                    return Err(invalid());
                }
                value.clone_into(&mut self.agreement_version);
            }
            "agreement.file" => {
                self.agreement_file = (!value.is_empty()).then(|| expand_home(value));
            }
            "agreement.operator" => value.clone_into(&mut self.agreement_operator),
            "agreement.contact" => value.clone_into(&mut self.agreement_contact),
            "agreement.terms_url" | "agreement.privacy_url" => {
                if !value.is_empty()
                    && (!url::Url::parse(value).is_ok_and(|url| {
                        url.scheme() == "https"
                            && url.has_host()
                            && url.username().is_empty()
                            && url.password().is_none()
                    }) || value.chars().any(|character| {
                        character.is_whitespace()
                            || matches!(character, '<' | '>' | '(' | ')' | '[' | ']' | '"' | '\\')
                    }))
                {
                    return Err(invalid());
                }
                if key == "agreement.terms_url" {
                    value.clone_into(&mut self.agreement_terms_url);
                } else {
                    value.clone_into(&mut self.agreement_privacy_url);
                }
            }
            "agreement.reconsent_on_text_change" => {
                self.agreement_reconsent_on_text_change = parse_bool(value).ok_or_else(invalid)?;
            }
            "agreement.store" => {
                self.agreement_store = (!value.is_empty() && value != "<state_dir>/consent.lino")
                    .then(|| expand_home(value));
            }
            "execution.enabled" => {
                self.execution_enabled = parse_bool(value).ok_or_else(invalid)?
            }
            "execution.auto_run" => {
                self.execution_auto_run = parse_bool(value).ok_or_else(invalid)?
            }
            "sandbox.runner" => {
                self.sandbox_runner = match value.to_ascii_lowercase().as_str() {
                    "docker" => SandboxRunner::Docker,
                    "start" => SandboxRunner::Start,
                    "disabled" | "none" | "off" => SandboxRunner::Disabled,
                    _ => return Err(invalid()),
                };
            }
            "sandbox.image" => {
                if value.is_empty() || value.starts_with('-') {
                    return Err(invalid());
                }
                value.clone_into(&mut self.sandbox_image);
            }
            "sandbox.allowed_images" => self.sandbox_allowed_images = split_list(value),
            "sandbox.network" => {
                self.sandbox_network_enabled = match value.to_ascii_lowercase().as_str() {
                    "none" | "denied" | "off" => false,
                    "bridge" | "required" | "on" => true,
                    _ => return Err(invalid()),
                };
            }
            "sandbox.memory" => self.sandbox_memory = limit_value(value).ok_or_else(invalid)?,
            "sandbox.cpus" => self.sandbox_cpus = limit_value(value).ok_or_else(invalid)?,
            "sandbox.pids" => self.sandbox_pids = value.parse().map_err(|_| invalid())?,
            "sandbox.timeout_seconds" => {
                self.sandbox_timeout_seconds = positive(value).ok_or_else(invalid)?;
            }
            "sandbox.pull_timeout_seconds" => {
                self.sandbox_pull_timeout_seconds = positive(value).ok_or_else(invalid)?;
            }
            "sandbox.docker" => program(value, &mut self.sandbox_docker).ok_or_else(invalid)?,
            "sandbox.start" => program(value, &mut self.sandbox_start).ok_or_else(invalid)?,
            "workspace.idle_reset" => self.idle_reset = parse_bool(value).ok_or_else(invalid)?,
            "workspace.idle_reset_minutes" => {
                self.idle_reset_minutes = positive(value).ok_or_else(invalid)?;
            }
            "workspace.retention_days" => {
                self.retention_days = value.parse().map_err(|_| invalid())?;
            }
            "attachments.inbound" => {
                self.inbound_attachments = parse_bool(value).ok_or_else(invalid)?
            }
            "attachments.require_agreement" => {
                self.attachments_require_agreement = parse_bool(value).ok_or_else(invalid)?;
            }
            "attachments.max_inbound_bytes" => {
                self.max_inbound_bytes = value
                    .parse::<u64>()
                    .map_err(|_| invalid())?
                    .min(TELEGRAM_INBOUND_LIMIT_BYTES);
            }
            "attachments.allowed_types" => self.allowed_types = split_list(value),
            "attachments.outbound" => {
                self.outbound_attachments = parse_bool(value).ok_or_else(invalid)?;
            }
            "attachments.max_outbound_bytes" => {
                self.max_outbound_bytes = value
                    .parse::<u64>()
                    .map_err(|_| invalid())?
                    .min(TELEGRAM_OUTBOUND_LIMIT_BYTES);
            }
            "attachments.auto_send_produced" => {
                self.auto_send_produced = parse_bool(value).ok_or_else(invalid)?;
            }
            "question_log.enabled" => self.question_log = parse_bool(value).ok_or_else(invalid)?,
            "question_log.format" => {
                self.question_log_lino = match value.to_ascii_lowercase().as_str() {
                    "jsonl" | "json" => false,
                    "lino" => true,
                    _ => return Err(invalid()),
                };
            }
            "question_log.dir" => {
                if !value.is_empty() && value != "<state_dir>/logs" {
                    self.question_log_dir = expand_home(value);
                }
            }
            "question_log.rotation" => {
                self.question_log_hourly = match value {
                    "hourly" => true,
                    "daily" => false,
                    _ => return Err(invalid()),
                };
            }
            "question_log.retention_days" => {
                self.question_log_retention_days = value.parse().map_err(|_| invalid())?;
            }
            "question_log.redact" => {
                self.question_log_redact = parse_bool(value).ok_or_else(invalid)?
            }
            "render.parse_mode" => {
                self.html = match value.to_ascii_lowercase().as_str() {
                    "html" => true,
                    "plain" | "none" | "text" => false,
                    _ => return Err(invalid()),
                };
            }
            "thinking.animation" => {
                self.thinking_animation = parse_bool(value).ok_or_else(invalid)?
            }
            "thinking.max_edits" => {
                self.thinking_max_edits = value.parse().map_err(|_| invalid())?
            }
            _ => return Err(super::say("settings_unknown_key", &[("key", key)])),
        }
        Ok(())
    }

    /// Whether `image` may be used for a sandbox container.
    #[must_use]
    pub fn image_allowed(&self, image: &str) -> bool {
        self.sandbox_allowed_images
            .iter()
            .any(|allowed| allowed == image)
    }

    /// Location of the agreement decisions.
    #[must_use]
    pub fn consent_file(&self) -> PathBuf {
        self.agreement_store
            .clone()
            .unwrap_or_else(|| self.state_dir.join("consent.lino"))
    }

    /// Whether a MIME type is in the inbound allowlist.
    #[must_use]
    pub fn type_allowed(&self, mime: &str) -> bool {
        let mime = mime.to_ascii_lowercase();
        self.allowed_types.iter().any(|allowed| {
            let allowed = allowed.to_ascii_lowercase();
            allowed == "*"
                || allowed == mime
                || allowed
                    .strip_suffix('*')
                    .is_some_and(|prefix| mime.starts_with(prefix))
        })
    }

    /// Human-readable effective value of a key, for `/settings`.
    #[must_use]
    pub fn display(&self, key: &str) -> String {
        match key {
            "state_dir" => self.state_dir.display().to_string(),
            "owner_id" => self.owner_id.map(|id| id.to_string()).unwrap_or_default(),
            "owner.bootstrap" => self.owner_bootstrap.to_string(),
            "admin_ids" => join(&self.admin_ids),
            "access.private" => allow_word(self.private_allowed).to_owned(),
            "access.public" => allow_word(self.public_allowed).to_owned(),
            "access.deny_notice" => self.deny_notice.to_string(),
            "triggers" => self.triggers.join(" | "),
            "guest.enabled" => self.guest_enabled.to_string(),
            "inline.enabled" => self.inline_enabled.to_string(),
            "agreement.enabled" => self.agreement_enabled.to_string(),
            "agreement.version" => self.agreement_version.clone(),
            "agreement.file" => self
                .agreement_file
                .as_ref()
                .map(|path| path.display().to_string())
                .unwrap_or_default(),
            "agreement.operator" => self.agreement_operator.clone(),
            "agreement.contact" => self.agreement_contact.clone(),
            "agreement.terms_url" => self.agreement_terms_url.clone(),
            "agreement.privacy_url" => self.agreement_privacy_url.clone(),
            "agreement.reconsent_on_text_change" => {
                self.agreement_reconsent_on_text_change.to_string()
            }
            "agreement.store" => self.consent_file().display().to_string(),
            "execution.enabled" => self.execution_enabled.to_string(),
            "execution.auto_run" => self.execution_auto_run.to_string(),
            "sandbox.runner" => match self.sandbox_runner {
                SandboxRunner::Docker => "docker",
                SandboxRunner::Start => "start",
                SandboxRunner::Disabled => "disabled",
            }
            .to_owned(),
            "sandbox.image" => self.sandbox_image.clone(),
            "sandbox.allowed_images" => self.sandbox_allowed_images.join(","),
            "sandbox.network" => if self.sandbox_network_enabled {
                "bridge"
            } else {
                "none"
            }
            .to_owned(),
            "sandbox.memory" => self.sandbox_memory.clone(),
            "sandbox.cpus" => self.sandbox_cpus.clone(),
            "sandbox.pids" => self.sandbox_pids.to_string(),
            "sandbox.timeout_seconds" => self.sandbox_timeout_seconds.to_string(),
            "sandbox.pull_timeout_seconds" => self.sandbox_pull_timeout_seconds.to_string(),
            "sandbox.docker" => self.sandbox_docker.clone(),
            "sandbox.start" => self.sandbox_start.clone(),
            "workspace.idle_reset" => self.idle_reset.to_string(),
            "workspace.idle_reset_minutes" => self.idle_reset_minutes.to_string(),
            "workspace.retention_days" => self.retention_days.to_string(),
            "attachments.inbound" => self.inbound_attachments.to_string(),
            "attachments.require_agreement" => self.attachments_require_agreement.to_string(),
            "attachments.max_inbound_bytes" => self.max_inbound_bytes.to_string(),
            "attachments.allowed_types" => self.allowed_types.join(","),
            "attachments.outbound" => self.outbound_attachments.to_string(),
            "attachments.max_outbound_bytes" => self.max_outbound_bytes.to_string(),
            "attachments.auto_send_produced" => self.auto_send_produced.to_string(),
            "question_log.enabled" => self.question_log.to_string(),
            "question_log.format" => if self.question_log_lino {
                "lino"
            } else {
                "jsonl"
            }
            .to_owned(),
            "question_log.dir" => self.question_log_dir.display().to_string(),
            "question_log.rotation" => if self.question_log_hourly {
                "hourly"
            } else {
                "daily"
            }
            .to_owned(),
            "question_log.retention_days" => self.question_log_retention_days.to_string(),
            "question_log.redact" => self.question_log_redact.to_string(),
            "render.parse_mode" => if self.html { "HTML" } else { "plain" }.to_owned(),
            "thinking.animation" => self.thinking_animation.to_string(),
            "thinking.max_edits" => self.thinking_max_edits.to_string(),
            _ => String::new(),
        }
    }
}

fn join(ids: &[i64]) -> String {
    ids.iter()
        .map(ToString::to_string)
        .collect::<Vec<_>>()
        .join(",")
}

const fn allow_word(allowed: bool) -> &'static str {
    if allowed { "allow" } else { "deny" }
}

fn split_list(value: &str) -> Vec<String> {
    value
        .split(',')
        .map(str::trim)
        .filter(|item| !item.is_empty())
        .map(str::to_owned)
        .collect()
}

/// Parse the boolean spellings the rest of the crate accepts.
#[must_use]
pub fn parse_bool(value: &str) -> Option<bool> {
    match value.trim().to_ascii_lowercase().as_str() {
        "1" | "true" | "yes" | "on" | "enabled" => Some(true),
        "0" | "false" | "no" | "off" | "disabled" => Some(false),
        _ => None,
    }
}

fn parse_allow(value: &str) -> Option<bool> {
    match value.trim().to_ascii_lowercase().as_str() {
        "allow" | "allowed" => Some(true),
        "deny" | "denied" => Some(false),
        other => parse_bool(other),
    }
}

fn positive(value: &str) -> Option<u64> {
    value.parse::<u64>().ok().filter(|value| *value > 0)
}

/// A docker resource value: digits, dots and one unit letter.
fn limit_value(value: &str) -> Option<String> {
    (!value.is_empty()
        && value
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '.')
        && value.starts_with(|character: char| character.is_ascii_digit()))
    .then(|| value.to_owned())
}

fn program(value: &str, slot: &mut String) -> Option<()> {
    if value.is_empty() || value.starts_with('-') || value.contains(char::is_whitespace) {
        return None;
    }
    value.clone_into(slot);
    Some(())
}

fn default_state_directory() -> PathBuf {
    std::env::var_os("HOME")
        .map_or_else(
            || PathBuf::from(".formal-ai"),
            |home| PathBuf::from(home).join(".formal-ai"),
        )
        .join("telegram")
}

fn expand_home(value: &str) -> PathBuf {
    if let Some(rest) = value.strip_prefix("~/")
        && let Some(home) = std::env::var_os("HOME")
    {
        return PathBuf::from(home).join(rest);
    }
    PathBuf::from(value)
}
