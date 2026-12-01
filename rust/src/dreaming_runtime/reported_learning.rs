//! The dreaming queue for reported conversations (issue #1668).
//!
//! `formal-ai context learn` (and `POST /v1/conversations/{id}/learn`) used to
//! do all its learning inline and print the result as JSON, which a shell
//! tool showed to the user beside unrelated diagnostics (issue #1666). Learning
//! from a report belongs to dreaming. A report now drops the conversation into
//! a queue beside the memory log and returns at once. The dreaming worker, a
//! separate low-priority thread in every long-running Formal AI process,
//! drains the queue whenever the core is idle.
//!
//! Each queue item is one lossless `formal-ai-log-v1` dialog record (the codec
//! `js/logging/typed-codec.mjs` shares), so the Rust and JavaScript servers
//! can drain each other's queue. Each drained item leaves a reviewable
//! `reported_conversation` block in `<memory>.reported-learning.lino`.
//! Promotion stays behind the human-gated `formal-ai improve --promote` step.
//! The JavaScript twin is `js/server/reported-learning.mjs`.

use std::fmt::Write as _;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use crate::dialog_log::structured_log::{decode_dialog, encode_dialog};

/// Extension of one queued conversation inside the queue directory.
const ITEM_EXTENSION: &str = "lino";
/// Extension a malformed queue item is renamed to, so it is kept for
/// inspection but never retried.
const REJECTED_EXTENSION: &str = "rejected";

/// What one drain pass did.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DrainOutcome {
    /// Queue items turned into a `reported_conversation` record.
    pub processed: usize,
    /// Learned-rule proposals across those items.
    pub rule_proposals: usize,
    /// Queue items that could not be decoded; renamed to `*.rejected`.
    pub rejected: usize,
}

/// The queue directory beside a memory log (`memory.dreaming-queue/`).
#[must_use]
pub fn queue_directory(memory_path: &Path) -> PathBuf {
    memory_path.with_extension("dreaming-queue")
}

/// The reviewable record the drain appends to (`memory.reported-learning.lino`).
#[must_use]
pub fn record_path(memory_path: &Path) -> PathBuf {
    memory_path.with_extension("reported-learning.lino")
}

/// Queue one reported conversation for the next dreaming pass.
///
/// Reporting the same dialog again replaces its queued item, so a user who
/// reports twice is learned from once, with the latest context.
///
/// # Errors
///
/// Returns an error for an unsafe dialog id, a context the lossless dialog
/// codec refuses, or a failed write.
pub fn enqueue(memory_path: &Path, dialog: &str, context: &Value) -> io::Result<PathBuf> {
    let path = item_path(memory_path, dialog)?;
    let line = encode_dialog(&json!({ "dialog_id": dialog, "context": context }))?;
    fs::create_dir_all(queue_directory(memory_path))?;
    crate::memory::write_locked_atomic(&path, &format!("{line}\n"))?;
    Ok(path)
}

/// The queued items, oldest dialog id first (a stable, deterministic order).
///
/// # Errors
///
/// Returns an error when the queue directory exists but cannot be read.
pub fn queued_items(memory_path: &Path) -> io::Result<Vec<PathBuf>> {
    let entries = match fs::read_dir(queue_directory(memory_path)) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error),
    };
    let mut items = Vec::new();
    for entry in entries {
        let path = entry?.path();
        if path.extension().and_then(|extension| extension.to_str()) == Some(ITEM_EXTENSION) {
            items.push(path);
        }
    }
    items.sort();
    Ok(items)
}

/// Learn from every queued conversation, stopping early when `should_yield`
/// reports foreground work, so a drain never delays a live request.
///
/// # Errors
///
/// Returns an error when the queue or the record cannot be read or written.
/// A malformed item is not an error: it is renamed to `*.rejected` and the
/// drain continues.
pub fn drain(memory_path: &Path, should_yield: impl Fn() -> bool) -> io::Result<DrainOutcome> {
    let mut outcome = DrainOutcome::default();
    for item in queued_items(memory_path)? {
        if should_yield() {
            break;
        }
        let decoded = fs::read_to_string(&item).and_then(|text| decode_dialog(text.trim_end()));
        let Some((dialog, context)) = decoded.ok().and_then(split_item) else {
            crate::diagnostic!("warn"; "[dreaming] rejected reported conversation {}", item.display());
            fs::rename(&item, item.with_extension(REJECTED_EXTENSION))?;
            outcome.rejected += 1;
            continue;
        };
        let staged = crate::self_improvement::learn_from_reported_conversation(&context);
        let block = record_block(&dialog, staged.as_ref().map(|run| &run.learning));
        append_record(memory_path, &block)?;
        fs::remove_file(&item)?;
        outcome.processed += 1;
        outcome.rule_proposals += staged.map_or(0, |run| run.learning.proposals.len());
    }
    Ok(outcome)
}

/// One `reported_conversation` block: the dialog, whether it carried a
/// learning trace, and the learning run it produced.
#[must_use]
pub fn record_block(
    dialog: &str,
    learning: Option<&crate::self_improvement::LearningRun>,
) -> String {
    let mut out = String::from("reported_conversation\n");
    let _ = writeln!(out, "  dialog \"{dialog}\"");
    let _ = writeln!(out, "  learning_trace_found \"{}\"", learning.is_some());
    if let Some(run) = learning {
        for line in run.links_notation().lines() {
            let _ = writeln!(out, "  {line}");
        }
    }
    out
}

fn split_item(item: Value) -> Option<(String, Value)> {
    let Value::Object(mut object) = item else {
        return None;
    };
    let dialog = object.remove("dialog_id")?.as_str()?.to_owned();
    let context = object.remove("context")?;
    is_safe_dialog_name(&dialog).then_some((dialog, context))
}

fn append_record(memory_path: &Path, block: &str) -> io::Result<()> {
    let path = record_path(memory_path);
    let mut document = match fs::read_to_string(&path) {
        Ok(document) => document,
        Err(error) if error.kind() == io::ErrorKind::NotFound => String::new(),
        Err(error) => return Err(error),
    };
    document.push_str(block);
    crate::memory::write_locked_atomic(&path, &document)
}

fn item_path(memory_path: &Path, dialog: &str) -> io::Result<PathBuf> {
    if !is_safe_dialog_name(dialog) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "unsafe_dialog_path",
        ));
    }
    Ok(queue_directory(memory_path).join(format!("{dialog}.{ITEM_EXTENSION}")))
}

fn is_safe_dialog_name(dialog: &str) -> bool {
    !dialog.is_empty()
        && dialog
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '-'))
}
