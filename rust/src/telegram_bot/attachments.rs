//! Inbound and outbound attachments (issue #1677 §9).
//!
//! Inbound files are fetched with `getFile` into `workspace/inbox/`, after
//! checking the configured size and MIME limits (Telegram's own `getFile`
//! ceiling is 20 MB). Text-like files are excerpted into the solver prompt so
//! answers are grounded in the file content, and the file stays in the
//! playground for `/run` commands. Outbound files go out with `sendDocument`;
//! anything above 50 MB (or the configured limit) is refused honestly.

use std::fs::File;
use std::io::{self, Read};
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

/// MIME types for which the solver can extract a text excerpt.
pub(super) fn textual_type(mime: &str) -> bool {
    let essence = mime.split(';').next().unwrap_or(mime).trim();
    let Some((kind, subtype)) = essence.split_once('/') else {
        return false;
    };
    kind.eq_ignore_ascii_case("text")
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
        .any(|format| subtype.eq_ignore_ascii_case(format))
        || subtype.rsplit_once('+').is_some_and(|(_, format)| {
            ["json", "xml", "yaml"]
                .iter()
                .any(|name| format.eq_ignore_ascii_case(name))
        })
}

/// Read a bounded excerpt from a downloaded attachment. A binary file
/// labeled as text is rejected before it is moved into the workspace.
///
/// # Errors
/// Returns an error if the file cannot be read or its declared text is binary.
pub fn grounded_attachment(file: &InboundFile, stored: &Path) -> io::Result<Attachment> {
    let content = File::open(stored)?;
    let size = content.metadata()?.len();
    let mut attachment = Attachment::new(file.name.clone(), file.mime_type.clone()).with_size(size);
    if textual_type(&file.mime_type) {
        let mut bytes = Vec::new();
        content.take(EXCERPT_BYTES as u64).read_to_end(&mut bytes)?;
        let truncated = size > bytes.len() as u64;
        let excerpt = match std::str::from_utf8(&bytes) {
            Ok(text) => text,
            Err(error) if truncated && error.error_len().is_none() => {
                std::str::from_utf8(&bytes[..error.valid_up_to()]).map_err(io::Error::other)?
            }
            Err(_) => {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    super::say(
                        "inbound_type_refused",
                        &[("name", &file.name), ("type", "binary")],
                    ),
                ));
            }
        };
        if excerpt
            .chars()
            .any(|character| character.is_control() && !matches!(character, '\n' | '\r' | '\t'))
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                super::say(
                    "inbound_type_refused",
                    &[("name", &file.name), ("type", "binary")],
                ),
            ));
        }
        let mut excerpt = excerpt.to_owned();
        if truncated {
            excerpt.push_str("\n…");
        }
        attachment = attachment.with_excerpt(excerpt);
    }
    Ok(attachment)
}

/// Why an outbound file cannot be sent.
#[must_use]
pub fn outbound_refusal(settings: &BotSettings, size: u64, shown: &str) -> Option<String> {
    if !settings.outbound_attachments {
        return Some(super::say("outbound_disabled", &[("name", shown)]));
    }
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
