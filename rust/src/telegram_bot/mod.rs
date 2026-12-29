//! Docker-first Telegram coding assistant (issue #1677).
//!
//! The stateful long-polling bot. It reuses the stateless Telegram surface
//! (`crate::telegram`: Markdown → HTML rendering, reply splitting, the
//! solver) and adds everything a public bot needs:
//!
//! * reply gating for groups, supergroups and channels ([`access`]);
//! * owner/admin roles and private-chat default-deny ([`access`]);
//! * a versioned Terms/Privacy agreement with Accept/Decline ([`agreement`]);
//! * a persistent per-conversation playground executed in ephemeral,
//!   resource-limited containers ([`workspace`], [`sandbox`]);
//! * scoped Links Notation settings ([`settings`]);
//! * inbound and outbound attachments ([`attachments`]);
//! * a pseudonymous, consent-gated question log ([`question_log`]);
//! * Guest Mode (`guest_message` → `answerGuestQuery`) and optional inline
//!   mode.
//!
//! All Bot API traffic goes through [`api::BotApi`], so the whole flow is
//! testable with a recording fake.

pub mod access;
pub mod agreement;
pub mod api;
pub mod attachments;
mod commands;
pub mod flow;
pub mod keys;
pub mod question_log;
pub mod sandbox;
pub mod settings;
pub mod workspace;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde_json::{Value, json};

pub use api::{ApiError, BotApi, CurlBotApi};

use access::{BotIdentity, RoleStore};

thread_local! {
    /// Language of the update being handled (a `crate::language` slug);
    /// [`say`] and [`localized`] render in it. Set per update by
    /// [`TelegramBot::handle_update`], English otherwise.
    static REPLY_LANGUAGE: std::cell::RefCell<String> = std::cell::RefCell::new(String::from("en"));
}

/// The language the bot answers an update in: the language of its prose
/// when it has any (a command such as `/help` has none), otherwise the
/// sender's Telegram `language_code` when the seed knows it, otherwise
/// English. The solver's own answer still follows the prompt.
#[must_use]
pub fn update_language(update: &Value) -> String {
    let Some(payload) = update
        .as_object()
        .and_then(|object| object.values().find(|value| value.is_object()))
    else {
        return String::from("en");
    };
    let prose = ["text", "caption", "query"]
        .iter()
        .find_map(|field| payload.get(*field).and_then(Value::as_str))
        .filter(|text| !text.trim_start().starts_with('/'))
        .and_then(crate::language::detect_prose);
    let client = payload
        .pointer("/from/language_code")
        .and_then(Value::as_str)
        .and_then(|code| code.split(['-', '_']).next())
        .map(str::to_ascii_lowercase)
        .and_then(|code| crate::language::from_slug(&code));
    prose
        .or(client)
        .map_or_else(|| String::from("en"), |language| language.slug().to_owned())
}

/// Run `body` with replies rendered in `language`, restoring the previous
/// language afterwards.
pub fn with_reply_language<T>(language: &str, body: impl FnOnce() -> T) -> T {
    let previous = REPLY_LANGUAGE.with(|current| current.replace(language.to_owned()));
    let result = body();
    REPLY_LANGUAGE.with(|current| *current.borrow_mut() = previous);
    result
}

/// Render the response `intent` in the current reply language, filling each
/// `{slot}` from `values` in one pass. A language the seed has no row for
/// falls back to the English template (and a missing intent to its id).
#[must_use]
pub fn localized(intent: &str, values: &[(&str, &str)]) -> String {
    REPLY_LANGUAGE.with(|language| {
        crate::seed::response_for(intent, &language.borrow()).map_or_else(
            || crate::seed::report_text(intent, values),
            |template| crate::seed::fill_template_once(&template, values),
        )
    })
}

/// Render the bot's template `telegram-bot-<name>` (underscores in `name`
/// become dashes) from the response seed
/// (`data/seed/multilingual-responses-telegram-bot*.lino`) in the current
/// reply language, filling each `{slot}` from `values`. User-facing wording
/// lives in the seed, not in Rust (R379).
#[must_use]
pub fn say(name: &str, values: &[(&str, &str)]) -> String {
    localized(&format!("telegram-bot-{}", name.replace('_', "-")), values)
}
use agreement::ConsentStore;
use settings::{BotSettings, RawSettings};
use workspace::{Conversation, guest_scope_identifier, now_unix, scope_identifier};

/// Update types the bot asks for when the operator did not choose a list.
pub const DEFAULT_ALLOWED_UPDATES: &[&str] = &[
    "message",
    "edited_message",
    "channel_post",
    "edited_channel_post",
    "callback_query",
    "guest_message",
    "inline_query",
];

/// Seconds between maintenance sweeps (idle reset, retention cleanup).
const MAINTENANCE_INTERVAL_SECONDS: u64 = 300;

/// The stateful bot.
pub struct TelegramBot<A: BotApi> {
    pub api: A,
    /// Global settings (defaults, global file, environment).
    pub settings: BotSettings,
    pub identity: BotIdentity,
    pub roles: RoleStore,
    pub consent: ConsentStore,
    guest_consent: std::collections::BTreeMap<String, agreement::GuestConsent>,
    /// Clock in Unix seconds (tests inject a fixed clock).
    pub clock: Box<dyn Fn() -> u64 + Send>,
    next_maintenance: u64,
}

impl<A: BotApi> TelegramBot<A> {
    /// Build a bot over `api` with `settings`, loading roles and consent from
    /// the state folder.
    #[must_use]
    pub fn new(api: A, settings: BotSettings) -> Self {
        let roles = RoleStore::load(&settings.state_dir.join("roles.lino"));
        let consent = ConsentStore::load(&settings.consent_file());
        Self {
            api,
            settings,
            identity: BotIdentity::default(),
            roles,
            consent,
            guest_consent: std::collections::BTreeMap::new(),
            clock: Box::new(now_unix),
            next_maintenance: 0,
        }
    }

    pub(crate) fn now(&self) -> u64 {
        (self.clock)()
    }

    /// Ask Telegram who the bot is (`getMe`).
    ///
    /// # Errors
    /// Returns the Bot API error.
    pub fn connect(&mut self) -> Result<(), ApiError> {
        let result = self.api.call("getMe", &json!({}))?;
        let body = json!({"ok": true, "result": result}).to_string();
        self.identity = BotIdentity::from_get_me(&body).unwrap_or_default();
        if self.settings.guest_enabled && !self.identity.supports_guest_queries {
            crate::diagnostic!("error"; "{}", say("guest_mode_off", &[]));
        }
        Ok(())
    }

    /// Settings for one chat: global settings overlaid with the chat's scoped
    /// file, without creating the conversation folder.
    #[must_use]
    pub fn settings_for_chat(&self, chat_id: i64) -> BotSettings {
        self.settings_for_scope(&scope_identifier(chat_id))
    }

    pub(super) fn settings_for_guest(&self, chat_id: i64) -> BotSettings {
        self.settings_for_scope(&guest_scope_identifier(chat_id))
    }

    fn settings_for_scope(&self, scope: &str) -> BotSettings {
        let path = workspace::conversations_directory(&self.settings.state_dir)
            .join(scope)
            .join("settings.lino");
        let (raw, problems) = RawSettings::load(&path);
        let mut scoped = self.settings.scoped(&raw);
        scoped.problems.extend(problems);
        scoped
    }

    /// Fetch and handle one batch of updates; returns the next offset.
    ///
    /// # Errors
    /// Returns the `getUpdates` error (handler errors are logged instead).
    pub fn poll_once(
        &mut self,
        offset: Option<i64>,
        timeout: u32,
        limit: u32,
        allowed_updates: &[String],
    ) -> Result<Option<i64>, ApiError> {
        let allowed: Vec<String> = if allowed_updates.is_empty() {
            DEFAULT_ALLOWED_UPDATES
                .iter()
                .filter(|&&kind| {
                    kind != "guest_message"
                        || (self.settings.guest_enabled && self.identity.supports_guest_queries)
                })
                .map(|kind| (*kind).to_owned())
                .collect()
        } else {
            allowed_updates.to_vec()
        };
        let mut body = json!({"timeout": timeout, "limit": limit, "allowed_updates": allowed});
        if let Some(offset) = offset {
            body["offset"] = json!(offset);
        }
        let updates = self.api.call("getUpdates", &body)?;
        let mut next = offset;
        for update in updates.as_array().map_or(&[][..], Vec::as_slice) {
            if let Some(id) = update.get("update_id").and_then(Value::as_i64) {
                next = Some(next.map_or(id + 1, |current| current.max(id + 1)));
            }
            self.handle_update(update);
        }
        let now = self.now();
        if now >= self.next_maintenance {
            self.maintenance(now);
            self.next_maintenance = now + MAINTENANCE_INTERVAL_SECONDS;
        }
        Ok(next)
    }

    /// Handle one update of any supported kind, replying in the language
    /// of the update ([`update_language`]).
    pub fn handle_update(&mut self, update: &Value) {
        with_reply_language(&update_language(update), || self.dispatch_update(update));
    }

    fn dispatch_update(&mut self, update: &Value) {
        for kind in [
            "message",
            "edited_message",
            "channel_post",
            "edited_channel_post",
        ] {
            if let Some(message) = update.get(kind) {
                self.handle_message(message);
                return;
            }
        }
        if let Some(query) = update.get("callback_query") {
            self.handle_callback(query);
        } else if let Some(message) = update.get("guest_message") {
            self.handle_guest_message(message);
        } else if let Some(query) = update.get("inline_query") {
            self.handle_inline_query(query);
        }
    }

    /// Idle reset and retention cleanup for every conversation.
    ///
    /// Idle reset removes the conversation's containers (the folder stays,
    /// so a later turn resumes in the same playground); retention cleanup
    /// deletes conversation folders and question-log files that expired.
    pub fn maintenance(&mut self, now: u64) {
        let conversations = workspace::conversations_directory(&self.settings.state_dir);
        if let Ok(entries) = std::fs::read_dir(&conversations) {
            for entry in entries.flatten() {
                let root = entry.path();
                if !entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                    continue;
                }
                let conversation = Conversation::at(&root);
                let (raw, _) = RawSettings::load(&conversation.settings_file());
                let settings = self.settings.scoped(&raw);
                if conversation.retention_due(now, settings.retention_days) {
                    let result = sandbox::remove_scope_containers(&settings, &conversation.scope)
                        .and_then(|()| conversation.forget().map_err(|error| error.to_string()));
                    if let Err(error) = result {
                        crate::diagnostic!("error"; "telegram-bot: cannot remove expired conversation: {error}");
                    }
                } else {
                    Self::reset_idle(&settings, &conversation, now);
                }
            }
        }
        let _ = question_log::cleanup(
            &self.settings.question_log_dir,
            self.settings.question_log_retention_days,
            now,
        );
    }

    fn reset_idle(settings: &BotSettings, conversation: &Conversation, now: u64) {
        if settings.idle_reset && conversation.idle_reset_pending(now, settings.idle_reset_minutes)
        {
            match sandbox::remove_scope_containers(settings, &conversation.scope) {
                Ok(()) => conversation.mark_idle_reset(now),
                Err(error) => {
                    crate::diagnostic!("error"; "telegram-bot: cannot reset idle execution containers: {error}")
                }
            }
        }
    }

    pub(super) fn touch_conversation(&self, settings: &BotSettings, conversation: &Conversation) {
        let now = self.now();
        Self::reset_idle(settings, conversation, now);
        conversation.touch(now);
    }

    /// Call a Bot API method, logging (not propagating) failures.
    pub(crate) fn call_logged(&mut self, method: &str, body: &Value) -> Option<Value> {
        match self.api.call(method, body) {
            Ok(result) => Some(result),
            Err(error) => {
                crate::diagnostic!("error"; "telegram-bot: {method} failed: {error}");
                None
            }
        }
    }

    /// Send one text message, rendered as HTML when `html`, falling back to
    /// plain text when Telegram rejects the formatting. Returns the sent
    /// message id.
    pub(crate) fn send_text(
        &mut self,
        chat_id: i64,
        text: &str,
        html: bool,
        reply_to: Option<i64>,
        markup: Option<&Value>,
    ) -> Option<i64> {
        let mut body = json!({"chat_id": chat_id, "text": text, "link_preview_options": {"is_disabled": true}});
        if html {
            body["parse_mode"] = json!("HTML");
        }
        if let Some(message_id) = reply_to {
            body["reply_parameters"] =
                json!({"message_id": message_id, "allow_sending_without_reply": true});
        }
        if let Some(markup) = markup {
            body["reply_markup"] = markup.clone();
        }
        match self.api.call("sendMessage", &body) {
            Ok(result) => result.get("message_id").and_then(Value::as_i64),
            Err(error) if html && error.is_formatting_error() => {
                crate::diagnostic!("error";
                    "telegram-bot: HTML rejected ({error}); resending as plain text");
                body["text"] = json!(crate::telegram::telegram_plain_from_html(text));
                body.as_object_mut()
                    .map(|object| object.remove("parse_mode"));
                self.call_logged("sendMessage", &body)
                    .and_then(|result| result.get("message_id").and_then(Value::as_i64))
            }
            Err(error) => {
                crate::diagnostic!("error"; "telegram-bot: sendMessage failed: {error}");
                None
            }
        }
    }

    /// Edit a message, with the same plain-text fallback.
    pub(crate) fn edit_text(
        &mut self,
        chat_id: i64,
        message_id: i64,
        text: &str,
        html: bool,
    ) -> bool {
        let mut body = json!({"chat_id": chat_id, "message_id": message_id, "text": text,
            "link_preview_options": {"is_disabled": true}});
        if html {
            body["parse_mode"] = json!("HTML");
        }
        match self.api.call("editMessageText", &body) {
            Ok(_) => true,
            Err(error) if html && error.is_formatting_error() => {
                body["text"] = json!(crate::telegram::telegram_plain_from_html(text));
                body.as_object_mut()
                    .map(|object| object.remove("parse_mode"));
                self.call_logged("editMessageText", &body).is_some()
            }
            Err(error) => {
                crate::diagnostic!("error"; "telegram-bot: editMessageText failed: {error}");
                false
            }
        }
    }

    /// Send a Markdown reply (split into parts), optionally replacing a
    /// thinking bubble with the first part.
    pub(crate) fn send_markdown(
        &mut self,
        chat_id: i64,
        markdown: &str,
        settings: &BotSettings,
        reply_to: Option<i64>,
        bubble: Option<i64>,
    ) {
        let parts = crate::telegram::render_bot_reply(markdown, None, &[], settings.html);
        self.send_parts(chat_id, &parts, settings.html, reply_to, bubble);
    }

    pub(crate) fn send_parts(
        &mut self,
        chat_id: i64,
        parts: &[String],
        html: bool,
        reply_to: Option<i64>,
        bubble: Option<i64>,
    ) {
        for (index, part) in parts.iter().enumerate() {
            if index == 0
                && let Some(bubble) = bubble
                && self.edit_text(chat_id, bubble, part, html)
            {
                continue;
            }
            self.send_text(
                chat_id,
                part,
                html,
                if index == 0 { reply_to } else { None },
                None,
            );
        }
    }

    /// Thinking animation: a placeholder bubble edited through progressive
    /// snapshots. Returns the bubble id, or `None` when disabled.
    pub(crate) fn animate_thinking(
        &mut self,
        chat_id: i64,
        reply_to: Option<i64>,
        settings: &BotSettings,
        steps: &[crate::engine::ThinkingStep],
    ) -> Option<i64> {
        if !settings.thinking_animation || !settings.html || steps.is_empty() {
            return None;
        }
        let bubble = self.send_text(
            chat_id,
            crate::telegram::THINKING_PLACEHOLDER,
            true,
            reply_to,
            None,
        )?;
        for snapshot in crate::telegram::thinking_snapshots(steps, settings.thinking_max_edits) {
            self.api.sleep(Duration::from_millis(
                crate::telegram::THINKING_EDIT_DEBOUNCE_MS,
            ));
            self.edit_text(chat_id, bubble, &snapshot, true);
        }
        self.api.sleep(Duration::from_millis(
            crate::telegram::THINKING_EDIT_DEBOUNCE_MS,
        ));
        Some(bubble)
    }
}

/// Run the bot with long polling until `cancellation` is set.
///
/// # Errors
/// Returns an error when `getMe` fails at start-up (an invalid token).
pub fn run_telegram_bot(
    config: &crate::telegram::TelegramPollingConfig,
    cancellation: &Arc<AtomicBool>,
) -> Result<(), ApiError> {
    let settings = BotSettings::from_environment();
    for problem in &settings.problems {
        crate::diagnostic!("error"; "telegram-bot settings: {problem}");
    }
    let api = CurlBotApi::new(&config.api_base, &config.token, config.timeout_seconds);
    let mut bot = TelegramBot::new(api, settings);
    bot.connect()?;
    crate::diagnostic!("error";
        "formal-ai telegram bot started: @{} state_dir={} runner={} guest_mode={}",
        bot.identity.username.as_deref().unwrap_or("?"),
        bot.settings.state_dir.display(),
        sandbox::backend_label(&bot.settings),
        bot.identity.supports_guest_queries);
    let mut offset = None;
    let mut failures: u32 = 0;
    while !cancellation.load(Ordering::SeqCst) {
        match bot.poll_once(
            offset,
            config.timeout_seconds,
            config.limit,
            &config.allowed_updates,
        ) {
            Ok(next) => {
                offset = next;
                failures = 0;
            }
            Err(error) => {
                failures = failures.saturating_add(1);
                let backoff = Duration::from_secs(u64::from(failures.min(6)) * 5);
                crate::diagnostic!("error"; "telegram-bot: getUpdates failed: {error}; retrying in {}s", backoff.as_secs());
                std::thread::sleep(backoff);
            }
        }
    }
    Ok(())
}
