mod markdown;

use markdown::html_escape;
pub use markdown::{
    EXPANDABLE_QUOTE_LINES, balance_telegram_html_parts, telegram_html_from_markdown,
    telegram_plain_from_html,
};

use std::error::Error;
use std::fmt::{Display, Formatter, Write};

use serde::{Deserialize, Serialize};

use crate::attachment_context::{Attachment, compose_prompt_with_attachments};
use crate::engine::{ThinkingStep, naturalize_thinking_step_in, thinking_answer_language};
use crate::solver::{ExecutionSurface, SolverConfig, UniversalSolver};
use crate::telegram_bot::access::{BotIdentity, ChatKind, GateInput, MessageEntity, addressed};

const TEXT_ONLY_MESSAGE: &str = "I can only process Telegram text messages in this implementation. Send a text prompt or a message caption.";
const DEFAULT_API_BASE: &str = "https://api.telegram.org";
/// Telegram rejects `sendMessage` payloads whose text exceeds 4096 characters,
/// so the supplementary thinking blockquote (issue #488) is only appended when
/// the whole reply still fits within this budget.
const TELEGRAM_MAX_MESSAGE_LEN: usize = 4096;
/// Bytes kept free in each split part for tags closed at its end and reopened
/// at the start of the next part (issue #1677 fence-aware splitting).
const TELEGRAM_SPLIT_TAG_RESERVE: usize = 160;
/// Crate version advertised by the `/version` bot command. Tracks
/// `Cargo.toml` automatically so every release reports the right number
/// without manual bumps (issue #72).
const FORMAL_AI_VERSION: &str = env!("CARGO_PKG_VERSION");
const DEFAULT_POLL_TIMEOUT_SECONDS: u32 = 30;
const DEFAULT_POLL_LIMIT: u32 = 100;
const POLL_CONNECT_TIMEOUT_PADDING_SECONDS: u32 = 10;
/// Minimum gap between consecutive `editMessageText` calls on the same chat
/// (issue #488). Telegram throttles bots to roughly one message-affecting
/// operation per chat per second; this debounce keeps the progressive thinking
/// stream within that budget without surprising the user with bursts.
const TELEGRAM_THINKING_EDIT_DEBOUNCE_MS: u64 = 1_200;
/// Cap on the number of intermediate edits we stream while the answer is being
/// composed (issue #488). With the debounce above this keeps the visible
/// "thinking" phase under ~5 s, matching the upper bound the issue asks for.
const TELEGRAM_THINKING_MAX_EDITS: usize = 4;
/// Initial placeholder shown the moment the thinking bubble appears on
/// Telegram, before the first thinking step is rendered. Mirrors the web UI's
/// "Reading the request…" pending phase (issue #488).
const TELEGRAM_THINKING_INITIAL_PLACEHOLDER: &str = "<i>\u{1F4AD} Reading the request…</i>";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TelegramWebhookReply {
    pub method: &'static str,
    pub chat_id: i64,
    pub text: String,
    pub parse_mode: &'static str,
    pub reply_parameters: TelegramReplyParameters,
}

/// One debounced `editMessageText` call that progressively reveals the
/// solver's thinking inside Telegram (issue #488).
///
/// Each edit replaces the live thinking message with a richer snapshot of the
/// solver's reasoning; the runtime sleeps `delay_before_ms` between edits so
/// the stream stays within Telegram's per-chat rate limits and still feels
/// "alive" rather than a single instant dump.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TelegramThinkingEdit {
    pub text: String,
    pub parse_mode: &'static str,
    pub delay_before_ms: u64,
}

impl TelegramThinkingEdit {
    /// Encode the edit as the JSON body Telegram's `editMessageText` expects.
    /// `chat_id` and `message_id` are supplied by the runtime once the initial
    /// `sendMessage` reports the live thinking message's id.
    #[must_use]
    pub fn to_edit_message_body(&self, chat_id: i64, message_id: i64) -> String {
        let mut value = serde_json::Map::new();
        value.insert(String::from("chat_id"), serde_json::Value::from(chat_id));
        value.insert(
            String::from("message_id"),
            serde_json::Value::from(message_id),
        );
        value.insert(
            String::from("text"),
            serde_json::Value::from(self.text.clone()),
        );
        value.insert(
            String::from("parse_mode"),
            serde_json::Value::from(self.parse_mode),
        );
        serde_json::to_string(&serde_json::Value::Object(value))
            .unwrap_or_else(|_| String::from("{}"))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TelegramReplyParameters {
    pub message_id: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TelegramWebhookError {
    InvalidJson(String),
}

impl Display for TelegramWebhookError {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidJson(message) => {
                write!(formatter, "invalid Telegram update JSON: {message}")
            }
        }
    }
}

impl Error for TelegramWebhookError {}

#[derive(Debug, Deserialize)]
struct TelegramUpdate {
    #[serde(default)]
    update_id: Option<i64>,
    #[serde(default)]
    message: Option<TelegramMessage>,
    #[serde(default)]
    edited_message: Option<TelegramMessage>,
    #[serde(default)]
    channel_post: Option<TelegramMessage>,
    #[serde(default)]
    edited_channel_post: Option<TelegramMessage>,
}

impl TelegramUpdate {
    fn into_message(self) -> Option<TelegramMessage> {
        self.message
            .or(self.edited_message)
            .or(self.channel_post)
            .or(self.edited_channel_post)
    }
}

#[derive(Debug, Deserialize)]
struct TelegramMessage {
    message_id: i64,
    chat: TelegramChat,
    #[serde(default)]
    text: Option<String>,
    #[serde(default)]
    caption: Option<String>,
    #[serde(default)]
    entities: Vec<MessageEntity>,
    #[serde(default)]
    caption_entities: Vec<MessageEntity>,
    #[serde(default)]
    reply_to_message: Option<Box<Self>>,
    #[serde(default)]
    from: Option<TelegramUser>,
    #[serde(default)]
    document: Option<TelegramDocument>,
    #[serde(default)]
    photo: Vec<TelegramPhotoSize>,
    #[serde(default)]
    audio: Option<TelegramDocument>,
    #[serde(default)]
    voice: Option<TelegramDocument>,
    #[serde(default)]
    video: Option<TelegramDocument>,
}

/// A Telegram `document` attachment (any uploaded file).
#[derive(Debug, Deserialize)]
struct TelegramDocument {
    #[serde(default)]
    file_name: Option<String>,
    #[serde(default)]
    mime_type: Option<String>,
    #[serde(default)]
    file_size: Option<u64>,
}

/// One size of a Telegram `photo`. Photos arrive as an array of increasing
/// resolutions; the largest carries the most representative size metadata.
#[derive(Debug, Deserialize)]
struct TelegramPhotoSize {
    #[serde(default)]
    file_size: Option<u64>,
}

impl TelegramMessage {
    /// Collect every attached file on this message as shared
    /// [`Attachment`](crate::attachment_context::Attachment) metadata, so the
    /// solver receives the same `Attached files:` context every other surface
    /// builds. Telegram delivers the file's own caption separately, so no text
    /// excerpt is available here — the solver still recognises the attachment by
    /// name and MIME type and requests the local file text.
    fn attachments(&self) -> Vec<Attachment> {
        let mut attachments = Vec::new();
        if let Some(document) = &self.document {
            attachments.push(document.as_attachment("document", self.message_id, ""));
        }
        if let Some(audio) = &self.audio {
            attachments.push(audio.as_attachment("audio", self.message_id, "audio/mpeg"));
        }
        if let Some(voice) = &self.voice {
            attachments.push(voice.as_attachment("voice", self.message_id, "audio/ogg"));
        }
        if let Some(video) = &self.video {
            attachments.push(video.as_attachment("video", self.message_id, "video/mp4"));
        }
        if !self.photo.is_empty() {
            let largest = self
                .photo
                .iter()
                .max_by_key(|size| size.file_size.unwrap_or(0));
            let mut attachment =
                Attachment::new(format!("photo_{}.jpg", self.message_id), "image/jpeg");
            if let Some(size) = largest.and_then(|size| size.file_size) {
                attachment = attachment.with_size(size);
            }
            attachments.push(attachment);
        }
        attachments
    }
}

impl TelegramDocument {
    /// Convert a Telegram file object into a shared [`Attachment`], defaulting a
    /// missing name to `<kind>_<message_id>` and a missing MIME type to
    /// `fallback_mime` (or octet-stream when that is empty too).
    fn as_attachment(&self, kind: &str, message_id: i64, fallback_mime: &str) -> Attachment {
        let name = self
            .file_name
            .clone()
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| format!("{kind}_{message_id}"));
        let mime = self
            .mime_type
            .clone()
            .filter(|mime| !mime.trim().is_empty())
            .unwrap_or_else(|| fallback_mime.to_owned());
        let mut attachment = Attachment::new(name, mime);
        if let Some(size) = self.file_size {
            attachment = attachment.with_size(size);
        }
        attachment
    }
}

#[derive(Debug, Deserialize)]
struct TelegramChat {
    id: i64,
    #[serde(default, rename = "type")]
    kind: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TelegramUser {
    #[serde(default)]
    id: Option<i64>,
    #[serde(default)]
    is_bot: bool,
}

/// Issue #1677: the stateless webhook gates public chats like the polling
/// bot, minus per-chat triggers. Only a mention, a reply to a bot message or a
/// bot command addresses the bot; the old chat-title heuristic is gone. When
/// `FORMAL_AI_TELEGRAM_BOT_USERNAME` is set, mentions and `/cmd@name` must
/// name this bot.
fn message_addresses_bot(message: &TelegramMessage, username: Option<&str>) -> bool {
    let bot = BotIdentity {
        username: username.map(str::to_owned),
        ..BotIdentity::default()
    };
    let (text, entities) = message.text_and_entities();
    let input = GateInput {
        chat: ChatKind::parse(message.chat.kind.as_deref()),
        text: text.unwrap_or_default(),
        entities,
        reply_to: message.reply_to_message.as_ref().map(|reply| {
            let from = reply.from.as_ref();
            (
                from.and_then(|user| user.id),
                from.is_some_and(|user| user.is_bot),
            )
        }),
    };
    addressed(&input, &bot, &[]).is_addressed()
}

pub fn handle_telegram_webhook(
    body: &str,
) -> Result<Option<TelegramWebhookReply>, TelegramWebhookError> {
    let update = serde_json::from_str::<TelegramUpdate>(body)
        .map_err(|error| TelegramWebhookError::InvalidJson(error.to_string()))?;
    let Some(message) = update.into_message() else {
        return Ok(None);
    };

    let username = configured_bot_username();
    Ok(message_addresses_bot(&message, username.as_deref())
        .then(|| compose_telegram_reply(&message, username.as_deref()).reply))
}

fn configured_bot_username() -> Option<String> {
    std::env::var("FORMAL_AI_TELEGRAM_BOT_USERNAME")
        .ok()
        .map(|name| name.trim().trim_start_matches('@').to_owned())
        .filter(|name| !name.is_empty())
}

impl TelegramMessage {
    fn text_and_entities(&self) -> (Option<&str>, &[MessageEntity]) {
        match self.text.as_deref() {
            Some(text) => (Some(text), &self.entities),
            None => (self.caption.as_deref(), &self.caption_entities),
        }
    }
}

/// Drop a leading `@bot` mention (issue #1677) so the solver sees the question.
fn strip_mention_entity<'a>(
    text: &'a str,
    entities: &[MessageEntity],
    username: Option<&str>,
) -> &'a str {
    let Some(entity) = entities
        .iter()
        .find(|entity| entity.kind == "mention" && entity.offset == 0)
    else {
        return text;
    };
    let mention = crate::telegram_bot::access::entity_text(text, entity);
    let Some(name) = mention.strip_prefix('@') else {
        return text;
    };
    if name.is_empty()
        || !name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
        || username.is_some_and(|own| !own.eq_ignore_ascii_case(name))
    {
        return text;
    }
    text.strip_prefix(mention.as_str())
        .map_or(text, |rest| rest.trim_start_matches([',', ':']).trim())
}

/// Final reply text plus the thinking steps that produced it (issue #488).
///
/// The polling code needs both the rendered answer (final edit) and the
/// thinking steps (progressive intermediate edits), so this struct keeps them
/// together and lets the solver run once per Telegram update.
struct TelegramReplyBundle {
    reply: TelegramWebhookReply,
    thinking_steps: Vec<ThinkingStep>,
    /// Reply parts 2..N for an answer over Telegram's per-message limit.
    /// The webhook response body is a single Telegram action and carries part
    /// 1 only; the polling runtime delivers these as follow-up messages.
    continuation_parts: Vec<String>,
}

fn compose_telegram_reply(
    message: &TelegramMessage,
    username: Option<&str>,
) -> TelegramReplyBundle {
    let (text, entities) = message.text_and_entities();
    let raw_text = text.map(|text| strip_mention_entity(text, entities, username));
    // Fold any attached document/photo/media into the same `Attached files:`
    // context every other surface builds, so an attachment-only message (or a
    // caption plus a file) reaches the solver as a grounded prompt (issue #535).
    let attachments = message.attachments();
    let prompt = compose_prompt_with_attachments(raw_text, &attachments);

    let (reply_text, trace_id, thinking, steps) =
        prompt.filter(|text| !text.trim().is_empty()).map_or_else(
            || (String::from(TEXT_ONLY_MESSAGE), None, None, Vec::new()),
            |prompt| {
                let trimmed = prompt.trim();
                if is_version_command(trimmed) {
                    return (version_reply_text(), None, None, Vec::new());
                }
                if let Some(report) =
                    raw_text.and_then(crate::agentic_coding::issue_form_for_prompt)
                {
                    return (report, None, None, Vec::new());
                }
                if let Some(answer) =
                    crate::telegram_runtime::execute_telegram_code_request_from_environment(trimmed)
                        .answer()
                {
                    return (answer.to_owned(), None, None, Vec::new());
                }
                let symbolic = telegram_solver().solve(trimmed);
                let trace = symbolic
                    .evidence_links
                    .iter()
                    .find_map(|link| link.strip_prefix("trace:").map(str::to_owned));
                let thinking = telegram_thinking_blockquote(&symbolic.thinking_steps);
                (symbolic.answer, trace, thinking, symbolic.thinking_steps)
            },
        );

    let mut text = telegram_html_from_markdown(&reply_text);
    let trace_footer = trace_id.map(|trace| format!("\n\n/trace {trace}"));

    // Append the collapsed thinking blockquote after the answer, but only while
    // the whole reply (answer + thinking + trace footer) still fits inside
    // Telegram's 4096-character limit; the reasoning is supplementary, so it is
    // dropped rather than risk a rejected `sendMessage` (issue #488).
    if let Some(thinking) = thinking {
        let trace_len = trace_footer.as_deref().map_or(0, str::len);
        if text.len() + "\n\n".len() + thinking.len() + trace_len <= TELEGRAM_MAX_MESSAGE_LEN {
            text.push_str("\n\n");
            text.push_str(&thinking);
        }
    }
    if let Some(footer) = trace_footer {
        text.push_str(&footer);
    }

    let (text, continuation_parts) = label_telegram_reply_parts(text);

    TelegramReplyBundle {
        continuation_parts,
        reply: TelegramWebhookReply {
            method: "sendMessage",
            chat_id: message.chat.id,
            text,
            parse_mode: "HTML",
            reply_parameters: TelegramReplyParameters {
                message_id: message.message_id,
            },
        },
        thinking_steps: steps,
    }
}

/// Label long replies after splitting so the first message advertises the
/// additional messages and each continuation identifies its place.
fn label_telegram_reply_parts(text: String) -> (String, Vec<String>) {
    if text.len() <= TELEGRAM_MAX_MESSAGE_LEN {
        return (text, Vec::new());
    }
    // At most one part per input byte. Reserve space for both numbers even
    // when the final part count has more digits than the first part number.
    let digits = text.len().ilog10() as usize + 1;
    let label_bytes = "\n\n[part /]".len() + 2 * digits;
    // Issue #1677: parts are re-balanced so a split never leaves a fenced code
    // block (or any other tag) open; reserve room for the reopened tags.
    let mut parts = markdown::balance_telegram_html_parts(split_telegram_reply_parts(
        &text,
        TELEGRAM_MAX_MESSAGE_LEN - label_bytes - TELEGRAM_SPLIT_TAG_RESERVE,
    ));
    let total = parts.len();
    let first = parts.remove(0);
    for (index, part) in parts.iter_mut().enumerate() {
        *part = format!("[part {}/{}] {}", index + 2, total, part);
    }
    (format!("{first}\n\n[part 1/{total}]"), parts)
}

#[cfg(test)]
#[path = "../tests/source/source_tests/telegram/reply_parts.rs"]
mod reply_parts_tests;

/// Split a composed reply into parts that each fit within the byte limit,
/// breaking at line boundaries when one exists
/// and never mid-character. A reply at or under the limit comes back as one
/// unchanged part.
pub(crate) fn split_telegram_reply_parts(text: &str, limit: usize) -> Vec<String> {
    if text.len() <= limit {
        return vec![text.to_owned()];
    }
    let mut parts: Vec<String> = Vec::new();
    let mut current = String::new();
    for line in text.split_inclusive('\n') {
        let mut rest = line;
        while !rest.is_empty() {
            if rest.len() <= limit - current.len() {
                current.push_str(rest);
                break;
            }
            if current.is_empty() {
                let mut end = limit.min(rest.len());
                while !rest.is_char_boundary(end) {
                    end -= 1;
                }
                end = avoid_splitting_markup(rest, end);
                current.push_str(&rest[..end]);
                rest = &rest[end..];
            }
            parts.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        parts.push(current);
    }
    parts
}

/// Move a mid-line cut back before an unfinished `<tag …>` or `&entity;`, so
/// a split never breaks Telegram HTML markup in half.
fn avoid_splitting_markup(text: &str, end: usize) -> usize {
    let head = &text[..end];
    let tag_open = head.rfind('<').filter(|open| !head[*open..].contains('>'));
    let entity_open = head
        .rfind('&')
        .filter(|open| !head[*open..].contains(';') && end - open < 8);
    match tag_open.into_iter().chain(entity_open).min() {
        Some(cut) if cut > 0 => cut,
        _ => end,
    }
}

/// Render the solver's concrete thinking steps as a Telegram expandable
/// blockquote (issue #488).
///
/// Telegram's native `<blockquote expandable>` is collapsed by default and
/// expands on tap, which is a direct, native fit for the issue's "show the
/// reasoning, collapsed, with an expand affordance" requirement on a non-UI
/// surface. The lines are the same concrete meta-language descriptions every
/// other surface renders (the CLI `--thinking` trace, the OpenAI and Anthropic
/// APIs), written in the language the answer is written in (issue #889) exactly
/// like the browser UI's own localized trace. Returns `None` when there is
/// nothing to show so callers can skip the separator entirely.
fn telegram_thinking_blockquote(steps: &[ThinkingStep]) -> Option<String> {
    if steps.is_empty() {
        return None;
    }
    let language = thinking_answer_language(steps);
    let mut body = String::new();
    for step in steps {
        let sentence = naturalize_thinking_step_in(&language, &step.step, &step.detail);
        if !body.is_empty() {
            body.push('\n');
        }
        body.push_str(&html_escape(&sentence));
    }
    Some(format!("<blockquote expandable>💭 {body}</blockquote>"))
}

/// One solver answer for the stateful bot (issue #1677).
#[derive(Debug, Clone)]
pub struct BotAnswer {
    /// Detected intent (logged in the question log).
    pub intent: String,
    /// Markdown answer text.
    pub markdown: String,
    /// Trace id for the `/trace` footer.
    pub trace: Option<String>,
    /// Thinking steps for the progressive animation.
    pub steps: Vec<ThinkingStep>,
    /// Generated program the bot may run in the conversation sandbox.
    pub recipe: Option<crate::engine::ExecutionRecipe>,
}

/// Solve one prompt the way the Telegram surface does, without the
/// process-global execution backend (the bot runs code in its own sandbox).
#[must_use]
pub fn solve_for_bot(prompt: &str, raw_text: Option<&str>) -> BotAnswer {
    let trimmed = prompt.trim();
    let plain = |intent: &str, markdown: String| BotAnswer {
        intent: intent.to_owned(),
        markdown,
        trace: None,
        steps: Vec::new(),
        recipe: None,
    };
    if trimmed.is_empty() {
        return plain("text_only", String::from(TEXT_ONLY_MESSAGE));
    }
    if is_version_command(trimmed) {
        return plain("version", version_reply_text());
    }
    if let Some(report) = raw_text.and_then(crate::agentic_coding::issue_form_for_prompt) {
        return plain("issue_form", report);
    }
    let symbolic = telegram_solver().solve(trimmed);
    let trace = symbolic
        .evidence_links
        .iter()
        .find_map(|link| link.strip_prefix("trace:").map(str::to_owned));
    BotAnswer {
        intent: symbolic.intent,
        markdown: symbolic.answer,
        trace,
        steps: symbolic.thinking_steps,
        recipe: symbolic.execution_recipe.map(|recipe| *recipe),
    }
}

/// Render a Markdown reply into Telegram message parts (issue #1677 §8).
///
/// With `html` the Markdown becomes Telegram HTML, the collapsed thinking
/// blockquote is appended when it fits, and split parts are re-balanced so
/// no tag (in particular a fenced code block) is left open across messages.
/// Without `html` the text is sent verbatim and split at line boundaries.
#[must_use]
pub fn render_bot_reply(
    markdown: &str,
    trace: Option<&str>,
    steps: &[ThinkingStep],
    html: bool,
) -> Vec<String> {
    let mut text = if html {
        telegram_html_from_markdown(markdown)
    } else {
        markdown.to_owned()
    };
    let footer = trace.map(|trace| format!("\n\n/trace {trace}"));
    if html && let Some(thinking) = telegram_thinking_blockquote(steps) {
        let footer_length = footer.as_deref().map_or(0, str::len);
        if text.len() + 2 + thinking.len() + footer_length <= TELEGRAM_MAX_MESSAGE_LEN {
            text.push_str("\n\n");
            text.push_str(&thinking);
        }
    }
    if let Some(footer) = footer {
        text.push_str(&footer);
    }
    if html {
        let (first, mut rest) = label_telegram_reply_parts(text);
        rest.insert(0, first);
        return rest;
    }
    if text.len() <= TELEGRAM_MAX_MESSAGE_LEN {
        return vec![text];
    }
    split_telegram_reply_parts(&text, TELEGRAM_MAX_MESSAGE_LEN - 32)
}

/// Progressive thinking snapshots (issue #488), capped at `max_edits`.
#[must_use]
pub fn thinking_snapshots(steps: &[ThinkingStep], max_edits: usize) -> Vec<String> {
    let total = steps.len();
    let cap = max_edits.min(total);
    let mut snapshots = Vec::new();
    let mut last_visible = 0;
    for index in 0..cap {
        let visible = ((index + 1) * total).div_ceil(cap).min(total);
        if visible == last_visible {
            continue;
        }
        last_visible = visible;
        if let Some(text) = telegram_thinking_blockquote(&steps[..visible])
            && text.len() <= TELEGRAM_MAX_MESSAGE_LEN
        {
            snapshots.push(text);
        }
    }
    snapshots
}

/// Placeholder shown before the first thinking snapshot.
pub const THINKING_PLACEHOLDER: &str = TELEGRAM_THINKING_INITIAL_PLACEHOLDER;
/// Debounce between thinking edits, in milliseconds.
pub const THINKING_EDIT_DEBOUNCE_MS: u64 = TELEGRAM_THINKING_EDIT_DEBOUNCE_MS;

fn telegram_solver() -> UniversalSolver {
    let mut config = SolverConfig::from_env();
    config.execution_surface = ExecutionSurface::Telegram;
    UniversalSolver::new(config)
}

fn is_version_command(text: &str) -> bool {
    let first_token = text.split_whitespace().next().unwrap_or("");
    let command = first_token.split('@').next().unwrap_or("");
    command.eq_ignore_ascii_case("/version")
}

fn version_reply_text() -> String {
    format!("formal-ai {FORMAL_AI_VERSION}")
}

/// Options that control how the long-polling loop talks to Telegram.
///
/// `api_base` is the Telegram Bot API root (`<https://api.telegram.org>` by default).
/// `token` is the bot token without the leading `bot` prefix.
/// `timeout_seconds` is forwarded to Telegram's `getUpdates` long-polling timeout.
/// `limit` is forwarded to Telegram's `getUpdates` limit parameter (1-100).
/// `allowed_updates` is forwarded as JSON to Telegram so the bot can restrict the
/// update types it receives.
#[derive(Debug, Clone)]
pub struct TelegramPollingConfig {
    pub api_base: String,
    pub token: String,
    pub timeout_seconds: u32,
    pub limit: u32,
    pub allowed_updates: Vec<String>,
}

impl TelegramPollingConfig {
    #[must_use]
    pub fn new(token: impl Into<String>) -> Self {
        Self {
            api_base: String::from(DEFAULT_API_BASE),
            token: token.into(),
            timeout_seconds: DEFAULT_POLL_TIMEOUT_SECONDS,
            limit: DEFAULT_POLL_LIMIT,
            allowed_updates: Vec::new(),
        }
    }

    #[must_use]
    pub fn get_updates_url(&self, offset: Option<i64>) -> String {
        let mut url = format!(
            "{}/bot{}/getUpdates?timeout={}&limit={}",
            self.api_base.trim_end_matches('/'),
            self.token,
            self.timeout_seconds,
            self.limit
        );
        if let Some(offset_value) = offset {
            let _ = write!(url, "&offset={offset_value}");
        }
        if !self.allowed_updates.is_empty() {
            let encoded = url_encode(&serialize_string_array(&self.allowed_updates));
            let _ = write!(url, "&allowed_updates={encoded}");
        }
        url
    }

    #[must_use]
    pub fn send_message_url(&self) -> String {
        format!(
            "{}/bot{}/sendMessage",
            self.api_base.trim_end_matches('/'),
            self.token
        )
    }

    #[must_use]
    pub fn edit_message_text_url(&self) -> String {
        format!(
            "{}/bot{}/editMessageText",
            self.api_base.trim_end_matches('/'),
            self.token
        )
    }

    #[must_use]
    pub const fn http_timeout_seconds(&self) -> u32 {
        self.timeout_seconds
            .saturating_add(POLL_CONNECT_TIMEOUT_PADDING_SECONDS)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TelegramPollingError {
    InvalidJson(String),
    UnexpectedResponse(String),
}

impl Display for TelegramPollingError {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidJson(message) => {
                write!(formatter, "invalid Telegram getUpdates JSON: {message}")
            }
            Self::UnexpectedResponse(message) => {
                write!(
                    formatter,
                    "unexpected Telegram getUpdates payload: {message}"
                )
            }
        }
    }
}

impl Error for TelegramPollingError {}

#[derive(Debug, Deserialize)]
struct GetUpdatesResponse {
    ok: bool,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    result: Option<Vec<serde_json::Value>>,
}

/// A reply built from a Telegram update that should be sent back through `sendMessage`.
///
/// On chats where the bot can post follow-up messages (polling mode), the
/// initial `sendMessage` posts the live thinking placeholder; the
/// `progressive_edits` chain then progressively reveals more reasoning via
/// `editMessageText` until the final edit replaces the bubble with the
/// composed answer (issue #488). The runtime sleeps each edit's
/// `delay_before_ms` between calls so the stream stays within Telegram's
/// per-chat rate limits.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct TelegramPollingReply {
    pub chat_id: i64,
    pub text: String,
    pub parse_mode: &'static str,
    pub reply_parameters: TelegramReplyParameters,
    /// Progressive `editMessageText` chain that walks the user through the
    /// solver's reasoning before the final answer lands. Skipped during
    /// serialization because it is runtime metadata, not a Telegram API field.
    #[serde(skip)]
    pub progressive_edits: Vec<TelegramThinkingEdit>,
    /// Reply parts 2..N of a chunked over-long answer, delivered by the
    /// polling runtime as follow-up `sendMessage` calls after the final edit.
    #[serde(skip)]
    pub continuation_parts: Vec<String>,
}

impl TelegramPollingReply {
    /// Encode the reply as the JSON body Telegram's `sendMessage` expects.
    #[must_use]
    pub fn to_send_message_body(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| String::from("{}"))
    }
}

/// Extract `result.message_id` from a Telegram `sendMessage` response body.
///
/// The runtime targets the extracted id with follow-up `editMessageText`
/// calls (issue #488). Returns `None` when the response is missing/malformed —
/// callers then skip the progressive thinking stream and keep the initial
/// placeholder rather than risk garbled state.
#[must_use]
pub fn extract_sent_message_id(body: &str) -> Option<i64> {
    let value: serde_json::Value = serde_json::from_str(body).ok()?;
    value.get("ok").and_then(serde_json::Value::as_bool)?;
    value
        .get("result")
        .and_then(|result| result.get("message_id"))
        .and_then(serde_json::Value::as_i64)
}

/// Parsed slice of a Telegram `getUpdates` response.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedUpdatesBatch {
    pub replies: Vec<TelegramPollingReply>,
    pub next_offset: Option<i64>,
}

/// Parse a Telegram `getUpdates` response and convert each update into a reply.
///
/// The returned `next_offset` is `max(update_id) + 1` so the next `getUpdates`
/// call only returns new updates.
pub fn parse_get_updates_response(body: &str) -> Result<ParsedUpdatesBatch, TelegramPollingError> {
    let response = serde_json::from_str::<GetUpdatesResponse>(body)
        .map_err(|error| TelegramPollingError::InvalidJson(error.to_string()))?;

    if !response.ok {
        let description = response
            .description
            .unwrap_or_else(|| String::from("Telegram reported ok=false"));
        return Err(TelegramPollingError::UnexpectedResponse(description));
    }

    let updates = response.result.unwrap_or_default();
    let mut replies = Vec::new();
    let mut highest_update_id: Option<i64> = None;

    for raw in updates {
        let update_text = raw.to_string();
        let parsed = serde_json::from_value::<TelegramUpdate>(raw)
            .map_err(|error| TelegramPollingError::InvalidJson(error.to_string()))?;
        if let Some(id) = parsed.update_id {
            highest_update_id =
                Some(highest_update_id.map_or(id, |existing| std::cmp::max(existing, id)));
        }

        if let Some(message) = parsed.into_message() {
            replies.push(reply_for_polling_message(&message));
        } else {
            crate::diagnostic!("debug";
                "telegram-poll: ignoring update without a supported message field: {update_text}"
            );
        }
    }

    Ok(ParsedUpdatesBatch {
        replies,
        next_offset: highest_update_id.map(|id| id + 1),
    })
}

fn reply_for_polling_message(message: &TelegramMessage) -> TelegramPollingReply {
    let username = configured_bot_username();
    let bundle = compose_telegram_reply(message, username.as_deref());
    let progressive_edits = build_progressive_thinking_edits(
        &bundle.thinking_steps,
        bundle.reply.text.clone(),
        bundle.reply.parse_mode,
    );
    TelegramPollingReply {
        chat_id: bundle.reply.chat_id,
        // Issue #488: on the polling surface the live thinking placeholder is
        // the initial message; the rendered answer arrives via the final
        // `editMessageText`. When progressive edits are present the placeholder
        // replaces the answer text in the initial `sendMessage` body.
        text: if progressive_edits.is_empty() {
            bundle.reply.text
        } else {
            String::from(TELEGRAM_THINKING_INITIAL_PLACEHOLDER)
        },
        parse_mode: bundle.reply.parse_mode,
        reply_parameters: bundle.reply.reply_parameters,
        progressive_edits,
        continuation_parts: bundle.continuation_parts,
    }
}

/// Build the progressive `editMessageText` chain (issue #488).
///
/// Splits the solver's thinking steps into at most
/// `TELEGRAM_THINKING_MAX_EDITS` snapshots, where each snapshot reveals one
/// more group of steps than the previous, then ends with a final edit that
/// replaces the live bubble with the fully composed answer (which already
/// carries the collapsed expandable blockquote when it fits within
/// Telegram's 4096-character budget).
///
/// Returns an empty vector when there are no steps to stream so callers can
/// stay on the single-`sendMessage` fast path.
fn build_progressive_thinking_edits(
    steps: &[ThinkingStep],
    final_text: String,
    parse_mode: &'static str,
) -> Vec<TelegramThinkingEdit> {
    if steps.is_empty() {
        return Vec::new();
    }

    let mut edits = Vec::new();
    let total = steps.len();
    let cap = TELEGRAM_THINKING_MAX_EDITS.min(total);
    let mut last_visible = 0;
    for snapshot_index in 0..cap {
        let visible = ((snapshot_index + 1) * total).div_ceil(cap).min(total);
        if visible == last_visible {
            continue;
        }
        last_visible = visible;
        let Some(text) = telegram_thinking_blockquote(&steps[..visible]) else {
            continue;
        };
        // Edits whose text would exceed Telegram's 4096-char limit are
        // dropped; the live bubble keeps the latest legal snapshot until the
        // final answer lands.
        if text.len() > TELEGRAM_MAX_MESSAGE_LEN {
            continue;
        }
        edits.push(TelegramThinkingEdit {
            text,
            parse_mode,
            delay_before_ms: TELEGRAM_THINKING_EDIT_DEBOUNCE_MS,
        });
    }
    // Final edit: hand off from the live thinking bubble to the composed
    // answer (which already includes the collapsed thinking blockquote when
    // it fits within Telegram's 4096-char budget).
    edits.push(TelegramThinkingEdit {
        text: final_text,
        parse_mode,
        delay_before_ms: TELEGRAM_THINKING_EDIT_DEBOUNCE_MS,
    });
    edits
}

fn serialize_string_array(values: &[String]) -> String {
    let mut buffer = String::from("[");
    for (index, value) in values.iter().enumerate() {
        if index > 0 {
            buffer.push(',');
        }
        buffer.push('"');
        for character in value.chars() {
            match character {
                '"' | '\\' => {
                    buffer.push('\\');
                    buffer.push(character);
                }
                _ => buffer.push(character),
            }
        }
        buffer.push('"');
    }
    buffer.push(']');
    buffer
}

fn url_encode(input: &str) -> String {
    let mut encoded = String::with_capacity(input.len());
    for byte in input.bytes() {
        let character = byte as char;
        if character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.' | '~') {
            encoded.push(character);
        } else {
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    encoded
}
