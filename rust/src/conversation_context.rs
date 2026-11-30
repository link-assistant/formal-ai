//! Full agentic conversation export for reports and diagnostic tools (#822).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use crate::dialog_conversation::{
    append_with_overlap, load_conversation_records, transcript_from_records, turns_in_exchange,
};
use crate::dialog_log::DialogExchangeLog;
use crate::memory_sync::SyncStore;

/// Environment variable containing the complete per-dialog exchange logs.
pub const DIALOG_LOG_DIRECTORY_ENV: &str = "FORMAL_AI_DIALOG_LOG_DIR";
const VARIABLE_PLACEHOLDER: &str = "{variable}";

/// Resolve the server-log directory configured for this process.
#[must_use]
pub fn configured_dialog_log_directory() -> Option<PathBuf> {
    Some(crate::dialog_log::retained_directory())
}

/// The most recently recorded dialog, from an explicit or configured directory.
///
/// Used to resolve `latest` where the harness cannot answer (#839, §2.1): the
/// server knows which dialog it just served, and that record is the caller's
/// own conversation, not a guess.
#[must_use]
pub fn latest_recorded_dialog(directory: Option<&Path>) -> Option<String> {
    if let Some(path) = directory {
        return crate::dialog_conversation::latest_conversation_id(path);
    }
    crate::dialog_conversation::latest_conversation_id(&configured_dialog_log_directory()?)
}

/// Load a complete conversation by its stable dialog/session identifier.
pub fn load_conversation_context(dialog_id: &str) -> io::Result<Value> {
    let directory = configured_dialog_log_directory().ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::NotFound,
            config("context_dialog_log_unavailable")
                .replace(VARIABLE_PLACEHOLDER, DIALOG_LOG_DIRECTORY_ENV),
        )
    })?;
    load_conversation_context_from(&directory, dialog_id)
}

/// Explicit-directory variant used by embeddings and deterministic tests.
pub fn load_conversation_context_from(directory: &Path, dialog_id: &str) -> io::Result<Value> {
    if dialog_id.is_empty()
        || !dialog_id
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '-'))
    {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "dialog id contains unsafe path characters",
        ));
    }
    let exchanges = read_exchanges(directory, dialog_id)?;
    let records = load_conversation_records(directory, dialog_id)?;
    if exchanges.is_empty() && records.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            "dialog log contains no exchanges",
        ));
    }

    // The conversation record is the conversation (#839); reassembling turns
    // from proxy frames stays as the fallback for dialogs captured before it
    // existed, or by an embedding application that only writes traces.
    let (messages, messages_source) = if records.is_empty() {
        (assemble_transcript(&exchanges), "http-proxy-trace")
    } else {
        (transcript_from_records(&records), "conversation-record")
    };
    let first_timestamp = exchanges
        .first()
        .map_or_else(
            || records.first().map(|row| row.timestamp_unix_ms),
            |row| Some(row.timestamp_unix_ms),
        )
        .unwrap_or(0);
    let last_timestamp = exchanges
        .last()
        .map_or_else(
            || records.last().map(|row| row.timestamp_unix_ms),
            |row| Some(row.timestamp_unix_ms),
        )
        .unwrap_or(0);
    let server_logs = exchanges
        .iter()
        .map(serde_json::to_value)
        .collect::<Result<Vec<_>, _>>()
        .map_err(io::Error::other)?;

    Ok(json!({
        "metadata": {
            "dialog_id": dialog_id,
            "source": "formal-ai-server-dialog-log",
            "format": "complete-agentic-conversation",
            "messages_source": messages_source,
            "message_count": messages.len(),
            "exchange_count": server_logs.len(),
            "first_timestamp_unix_ms": first_timestamp,
            "last_timestamp_unix_ms": last_timestamp,
        },
        "messages": messages,
        "server_logs": server_logs,
    }))
}

/// Read legacy exchanges before typed records, matching the JavaScript reader.
/// Missing captures are allowed; malformed existing captures are errors.
fn read_exchanges(directory: &Path, dialog_id: &str) -> io::Result<Vec<DialogExchangeLog>> {
    let mut exchanges = Vec::new();
    for (extension, typed) in [("jsonl", false), ("lino", true)] {
        let text = match fs::read_to_string(directory.join(format!("{dialog_id}.{extension}"))) {
            Ok(text) => text,
            Err(error) if error.kind() == io::ErrorKind::NotFound => continue,
            Err(error) => return Err(error),
        };
        if typed && !text.is_empty() && !text.ends_with('\n') {
            return Err(io::Error::other("unterminated_dialog_log"));
        }
        for line in text.split_terminator('\n') {
            let exchange = if typed {
                let value = crate::dialog_log::structured_log::decode_dialog(line)?;
                serde_json::from_value(value).map_err(io::Error::other)?
            } else {
                if line.trim().is_empty() {
                    continue;
                }
                serde_json::from_str(line).map_err(io::Error::other)?
            };
            exchanges.push(exchange);
        }
    }
    Ok(exchanges)
}

/// Store a reported conversation in shared memory, stage any learning trace,
/// and queue the conversation for the next dreaming pass (issue #1668).
///
/// `directory` is optional so both the HTTP server and the local CLI use the
/// same implementation while tests and diagnostic tools can select a fixture.
/// `language` is the language of the conversation's latest user message, so a
/// caller can confirm the report in the language the user wrote in.
pub fn learn_from_conversation(dialog_id: &str, directory: Option<&Path>) -> io::Result<Value> {
    let context = directory.map_or_else(
        || load_conversation_context(dialog_id),
        |path| load_conversation_context_from(path, dialog_id),
    )?;
    let document = conversation_context_to_lino(dialog_id, &context);
    let staged = crate::self_improvement::learn_from_reported_conversation(&context);
    let mut store = SyncStore::open();
    let events_recorded =
        store.record_chat_exchange(&format!("agentic_report_{dialog_id}"), &document)?;
    // An ephemeral instance keeps nothing, so it queues nothing either.
    let queued = !crate::solver_config::ephemeral_enabled();
    if queued {
        crate::dreaming_runtime::reported_learning::enqueue(
            &crate::shared_memory::shared_memory_path(),
            dialog_id,
            &context,
        )?;
    }
    Ok(json!({
        "dialog_id": dialog_id,
        "learned": true,
        "events_recorded": events_recorded,
        "learning_trace_found": staged.is_some(),
        "rule_proposals": staged.as_ref().map_or(0, |run| run.learning.proposals.len()),
        "awaiting_human_review": staged.as_ref().is_some_and(|run| run.awaiting_human_review),
        "promoted": false,
        "queued_for_dreaming": queued,
        "language": conversation_language(&context),
    }))
}

/// The language slug of the latest user message that carries text.
#[must_use]
pub fn conversation_language(context: &Value) -> &'static str {
    let text = context
        .get("messages")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .rev()
        .filter(|message| message.get("role").and_then(Value::as_str) == Some("user"))
        .find_map(|message| message_text(message.get("content")?));
    let language = text.map_or_else(crate::language::fallback_language, |text| {
        crate::language::detect(&text)
    });
    if language == crate::language::Language::Unknown {
        crate::language::fallback_language().slug()
    } else {
        language.slug()
    }
}

fn message_text(content: &Value) -> Option<String> {
    let text = match content {
        Value::String(text) => text.clone(),
        Value::Array(parts) => parts
            .iter()
            .filter_map(|part| part.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join(" "),
        _ => return None,
    };
    let text = strip_system_reminders(&text);
    (!text.trim().is_empty()).then_some(text)
}

/// Agentic clients splice `<system-reminder>` blocks into user turns; they are
/// harness text, not what the user wrote (issue #1667).
#[must_use]
pub fn strip_system_reminders(text: &str) -> String {
    const OPEN: &str = "<system-reminder>";
    const CLOSE: &str = "</system-reminder>";
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find(OPEN) {
        out.push_str(&rest[..start]);
        rest = rest[start..]
            .find(CLOSE)
            .map_or("", |end| &rest[start + end + CLOSE.len()..]);
    }
    out.push_str(rest);
    out.trim().to_owned()
}

/// Render a context document in the default Links Notation representation.
#[must_use]
pub fn conversation_context_to_lino(dialog_id: &str, context: &Value) -> String {
    let nested = crate::json_lino::json_to_lino(context);
    let mut output = String::from("conversation");
    output.push(' ');
    output.push_str(dialog_id);
    output.push('\n');
    for line in nested.lines() {
        output.push_str("  ");
        output.push_str(line);
        output.push('\n');
    }
    output
}

fn config(key: &str) -> String {
    crate::seed::agent_info_value(key).unwrap_or_else(|| key.to_owned())
}

fn assemble_transcript(exchanges: &[DialogExchangeLog]) -> Vec<Value> {
    let mut transcript = Vec::new();
    for record in exchanges {
        append_with_overlap(
            &mut transcript,
            turns_in_exchange(
                record.exchange.request_body.as_deref(),
                record.exchange.response_body.as_deref(),
            ),
        );
    }
    transcript
}
