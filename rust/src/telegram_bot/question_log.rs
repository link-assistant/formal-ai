//! Pseudonymous, consent-gated question log (issue #1677 §10).
//!
//! On by default. One record per handled question with the fields the issue
//! asks for: timestamp, scope pseudonym, role, question, intent, outcome and
//! errors. Telegram ids, user names and chat titles are never written; the
//! scope is the SHA-256 pseudonym used for the conversation folder. Text is
//! redacted (configured secrets, e-mail addresses, phone numbers, token-like
//! strings, Telegram bot tokens) before it touches the disk. Files rotate per
//! UTC day or hour and are deleted after `question_log.retention_days`.
//!
//! Opt-outs: the global `--silent` flag (or `FORMAL_AI_SILENT`), the
//! `question_log.enabled false` setting, and declining the agreement.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde_json::json;

use super::settings::BotSettings;

/// One question-log record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QuestionRecord<'a> {
    pub timestamp: u64,
    pub scope: &'a str,
    pub role: &'a str,
    pub question: &'a str,
    pub intent: &'a str,
    pub outcome: &'a str,
    pub errors: &'a [String],
}

fn patterns() -> &'static [(regex::Regex, &'static str)] {
    static PATTERNS: OnceLock<Vec<(regex::Regex, &'static str)>> = OnceLock::new();
    PATTERNS.get_or_init(|| {
        [
            (r"\b\d{6,12}:[A-Za-z0-9_-]{30,}\b", "[telegram-token]"),
            (r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "[email]"),
            (r"\+?\d[\d ()-]{8,}\d", "[phone]"),
            (
                r"\b(?:sk|ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_-]{16,}\b",
                "[token]",
            ),
            (r"\b[A-Za-z0-9_-]{40,}\b", "[token]"),
        ]
        .into_iter()
        .filter_map(|(pattern, label)| regex::Regex::new(pattern).ok().map(|re| (re, label)))
        .collect()
    })
}

/// Mask personal data and secrets in free text.
#[must_use]
pub fn redact_text(text: &str) -> String {
    let scrubbed = crate::dialog_log::structured_log::redact(&json!(text));
    let mut text = scrubbed.as_str().unwrap_or_default().to_owned();
    for (pattern, label) in patterns() {
        text = pattern.replace_all(&text, *label).into_owned();
    }
    text
}

/// Whether question logging is active for this process and settings.
#[must_use]
pub fn enabled(settings: &BotSettings) -> bool {
    settings.question_log && crate::dialog_log::verbose_enabled()
}

/// Day stamp (`YYYY-MM-DD`, UTC) for a Unix time.
#[must_use]
pub fn day_stamp(unix: u64) -> String {
    let days = i64::try_from(unix / 86_400).unwrap_or_default();
    // Civil-from-days (Howard Hinnant), proleptic Gregorian, UTC.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

/// File the record for `unix` goes to.
#[must_use]
pub fn log_file(settings: &BotSettings, unix: u64) -> PathBuf {
    let extension = if settings.question_log_lino {
        "lino"
    } else {
        "jsonl"
    };
    let day = day_stamp(unix);
    let stamp = if settings.question_log_hourly {
        let hour = (unix / 3_600) % 24;
        format!("{day}-{hour:02}")
    } else {
        day
    };
    settings
        .question_log_dir
        .join(format!("questions-{stamp}.{extension}"))
}

/// Format one record (without the trailing newline).
#[must_use]
pub fn format_record(settings: &BotSettings, record: &QuestionRecord<'_>) -> String {
    let clean = |text: &str| {
        if settings.question_log_redact {
            redact_text(text)
        } else {
            text.to_owned()
        }
    };
    let value = json!({
        "timestamp": record.timestamp,
        "scope": record.scope,
        "role": record.role,
        "question": clean(record.question),
        "intent": record.intent,
        "outcome": record.outcome,
        "errors": record.errors.iter().map(|error| clean(error)).collect::<Vec<_>>(),
    });
    if settings.question_log_lino {
        crate::dialog_log::structured_log::encode(&value).unwrap_or_else(|_| value.to_string())
    } else {
        value.to_string()
    }
}

/// Append one record when logging is enabled. Returns the file written.
pub fn append(settings: &BotSettings, record: &QuestionRecord<'_>) -> Option<PathBuf> {
    if !enabled(settings) {
        return None;
    }
    let path = log_file(settings, record.timestamp);
    let line = format_record(settings, record);
    let result = (|| -> std::io::Result<()> {
        std::fs::create_dir_all(&settings.question_log_dir)?;
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)?;
        writeln!(file, "{line}")
    })();
    match result {
        Ok(()) => Some(path),
        Err(error) => {
            crate::diagnostic!("error"; "telegram-bot: question log write failed: {error}");
            None
        }
    }
}

/// Delete question-log files older than the retention period (0 keeps all).
#[must_use]
pub fn cleanup(dir: &Path, retention_days: u64, now: u64) -> Vec<PathBuf> {
    let mut removed = Vec::new();
    if retention_days == 0 {
        return removed;
    }
    let oldest_kept = day_stamp(now.saturating_sub(retention_days.saturating_mul(86_400)));
    let Ok(entries) = std::fs::read_dir(dir) else {
        return removed;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some((stamp, extension)) = name
            .strip_prefix("questions-")
            .and_then(|rest| rest.rsplit_once('.'))
        else {
            continue;
        };
        let Some(day) = stamp.get(..10) else { continue };
        if !day.bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 4 | 7) {
                byte == b'-'
            } else {
                byte.is_ascii_digit()
            }
        }) {
            continue;
        }
        let suffix = &stamp[10..];
        let supported = matches!(extension, "jsonl" | "lino")
            && (suffix.is_empty()
                || suffix.strip_prefix('-').is_some_and(|hour| {
                    hour.len() == 2 && hour.parse::<u8>().is_ok_and(|value| value < 24)
                }));
        if supported && day < oldest_kept.as_str() && std::fs::remove_file(entry.path()).is_ok() {
            removed.push(entry.path());
        }
    }
    removed
}
