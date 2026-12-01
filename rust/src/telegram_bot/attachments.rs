//! Inbound and outbound attachments (issue #1677 §9).
//!
//! Inbound files are fetched with `getFile` into `workspace/inbox/`, after
//! checking the configured size and MIME limits (Telegram's own `getFile`
//! ceiling is 20 MB). Text-like files are excerpted into the solver prompt so
//! answers are grounded in the file content, and the file stays in the
//! playground for `/run` commands. Outbound files go out with `sendDocument`;
//! anything above 50 MB (or the configured limit) is refused honestly.

use std::path::{Path, PathBuf};

use crate::attachment_context::Attachment;

use super::settings::{BotSettings, TELEGRAM_INBOUND_LIMIT_BYTES, TELEGRAM_OUTBOUND_LIMIT_BYTES};
use super::workspace::{Conversation, INBOX_FOLDER};

/// Bytes of a text file put into the solver prompt.
pub const EXCERPT_BYTES: usize = 16 * 1024;

/// A file referenced by a Telegram message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InboundFile {
    pub file_id: String,
    pub name: String,
    pub mime_type: String,
    pub size: Option<u64>,
}

impl InboundFile {
    /// Files of a raw Telegram message (`document`, largest `photo`, `audio`,
    /// `voice`, `video`).
    #[must_use]
    pub fn from_message(message: &serde_json::Value) -> Vec<Self> {
        let message_number = message
            .get("message_id")
            .and_then(serde_json::Value::as_i64)
            .unwrap_or_default();
        let mut files = Vec::new();
        for (kind, fallback_mime, extension) in [
            ("document", "application/octet-stream", ""),
            ("audio", "audio/mpeg", ".mp3"),
            ("voice", "audio/ogg", ".ogg"),
            ("video", "video/mp4", ".mp4"),
        ] {
            if let Some(object) = message.get(kind) {
                files.extend(Self::from_object(
                    object,
                    kind,
                    message_number,
                    fallback_mime,
                    extension,
                ));
            }
        }
        if let Some(largest) = message
            .get("photo")
            .and_then(serde_json::Value::as_array)
            .and_then(|sizes| {
                sizes.iter().max_by_key(|size| {
                    size.get("file_size")
                        .and_then(serde_json::Value::as_u64)
                        .unwrap_or_default()
                })
            })
        {
            files.extend(Self::from_object(
                largest,
                "photo",
                message_number,
                "image/jpeg",
                ".jpg",
            ));
        }
        files
    }

    fn from_object(
        object: &serde_json::Value,
        kind: &str,
        message_id: i64,
        fallback_mime: &str,
        extension: &str,
    ) -> Option<Self> {
        let text = |key: &str| {
            object
                .get(key)
                .and_then(serde_json::Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_owned)
        };
        Some(Self {
            file_id: text("file_id")?,
            name: text("file_name").unwrap_or_else(|| format!("{kind}_{message_id}{extension}")),
            mime_type: text("mime_type").unwrap_or_else(|| fallback_mime.to_owned()),
            size: object.get("file_size").and_then(serde_json::Value::as_u64),
        })
    }
}

/// Keep only safe file-name characters; never empty, never a dot file.
#[must_use]
pub fn safe_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    let cleaned: String = base
        .chars()
        .map(|character| {
            if character.is_alphanumeric() || matches!(character, '.' | '-' | '_') {
                character
            } else {
                '_'
            }
        })
        .take(120)
        .collect();
    let cleaned = cleaned.trim_start_matches('.').to_owned();
    if cleaned.is_empty() {
        String::from("file")
    } else {
        cleaned
    }
}

/// Why an inbound file was not downloaded.
#[must_use]
pub fn inbound_refusal(settings: &BotSettings, file: &InboundFile) -> Option<String> {
    if !settings.inbound_attachments {
        return Some(super::say("inbound_disabled", &[("name", &file.name)]));
    }
    if !settings.type_allowed(&file.mime_type) {
        return Some(super::say(
            "inbound_type_refused",
            &[("name", &file.name), ("type", &file.mime_type)],
        ));
    }
    let limit = settings.max_inbound_bytes.min(TELEGRAM_INBOUND_LIMIT_BYTES);
    match file.size {
        Some(size) if size > limit => Some(super::say(
            "inbound_too_large",
            &[
                ("name", &file.name),
                (
                    "size",
                    &crate::attachment_context::human_readable_size(size),
                ),
                (
                    "limit",
                    &crate::attachment_context::human_readable_size(limit),
                ),
            ],
        )),
        _ => None,
    }
}

/// Target path for an inbound file (unique within the inbox).
#[must_use]
pub fn inbox_path(conversation: &Conversation, name: &str) -> PathBuf {
    let inbox = conversation.workspace.join(INBOX_FOLDER);
    let name = safe_file_name(name);
    let mut candidate = inbox.join(&name);
    let mut counter = 1;
    while candidate.exists() {
        let (stem, extension) = name
            .rsplit_once('.')
            .map_or((name.as_str(), String::new()), |(stem, ext)| {
                (stem, format!(".{ext}"))
            });
        candidate = inbox.join(format!("{stem}-{counter}{extension}"));
        counter += 1;
    }
    candidate
}

/// Whether a file's bytes look like text worth excerpting.
#[must_use]
pub fn looks_textual(mime: &str, bytes: &[u8]) -> bool {
    let mime = mime.to_ascii_lowercase();
    let top_level = mime.split_once('/').map_or(mime.as_str(), |(top, _)| top);
    let declared = top_level == "text"
        || [
            "json",
            "xml",
            "yaml",
            "toml",
            "javascript",
            "x-python",
            "x-sh",
            "csv",
            "markdown",
            "x-rust",
        ]
        .iter()
        .any(|kind| mime.contains(kind));
    let sample = &bytes[..bytes.len().min(4096)];
    // A sample cut inside a multi-byte character still counts as UTF-8.
    let utf8 = match std::str::from_utf8(sample) {
        Ok(_) => true,
        Err(error) => error.error_len().is_none(),
    };
    utf8 && !sample.contains(&0) && (declared || top_level != "image")
}

/// Build the solver attachment, with a text excerpt for text-like files.
#[must_use]
pub fn grounded_attachment(file: &InboundFile, stored: &Path) -> Attachment {
    let bytes = std::fs::read(stored).unwrap_or_default();
    let mut attachment = Attachment::new(file.name.clone(), file.mime_type.clone())
        .with_size(u64::try_from(bytes.len()).unwrap_or(u64::MAX));
    if !bytes.is_empty() && looks_textual(&file.mime_type, &bytes) {
        let mut end = bytes.len().min(EXCERPT_BYTES);
        while end > 0 && std::str::from_utf8(&bytes[..end]).is_err() {
            end -= 1;
        }
        let mut excerpt = String::from_utf8_lossy(&bytes[..end]).into_owned();
        if end < bytes.len() {
            excerpt.push_str("\n…");
        }
        attachment = attachment.with_excerpt(excerpt);
    }
    attachment
}

/// Why an outbound file cannot be sent.
#[must_use]
pub fn outbound_refusal(settings: &BotSettings, path: &Path, shown: &str) -> Option<String> {
    if !settings.outbound_attachments {
        return Some(super::say("outbound_disabled", &[("name", shown)]));
    }
    let size = std::fs::metadata(path)
        .map(|meta| meta.len())
        .unwrap_or_default();
    let limit = settings
        .max_outbound_bytes
        .min(TELEGRAM_OUTBOUND_LIMIT_BYTES);
    (size > limit).then(|| {
        super::say(
            "outbound_too_large",
            &[
                ("name", shown),
                (
                    "size",
                    &crate::attachment_context::human_readable_size(size),
                ),
                (
                    "limit",
                    &crate::attachment_context::human_readable_size(limit),
                ),
            ],
        )
    })
}

/// Parse the `file_path` from a `getFile` response.
#[must_use]
pub fn file_path_from_get_file(body: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(body).ok()?;
    value
        .get("result")?
        .get("file_path")?
        .as_str()
        .map(str::to_owned)
}
