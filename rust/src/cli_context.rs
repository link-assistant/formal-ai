//! Conversation export and general JSON → Links Notation CLI commands (#822).

use std::error::Error;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;

use clap::{Args, Subcommand, ValueEnum};
use formal_ai::conversation_context::strip_system_reminders;
use formal_ai::dialog_conversation::append_with_overlap;
use serde_json::{Value, json};

mod harness;
#[cfg(test)]
#[path = "../tests/source/source_tests/cli_context/production_tests.rs"]
mod tests;

const ERROR_PLACEHOLDER: &str = "{error}";
const SESSION_PLACEHOLDER: &str = "{session}";
const VARIABLE_PLACEHOLDER: &str = "{variable}";
/// Punctuation between the two sides of a both-sources failure. Format, not
/// prose: each side already carries its own seed-grounded sentence.
const ERROR_JOIN: &str = "; ";
const HARNESS_SIDE: &str = ContextSource::Harness.name();
const SERVER_SIDE: &str = ContextSource::Server.name();
const USER_ROLE: &str = "user";

/// Session argument resolved from the harness itself rather than typed by hand.
const LATEST_SESSION: &str = "latest";
/// Environment override for the session id, matching the HTTP header (#839).
const SESSION_ENV: &str = "FORMAL_AI_DIALOG_ID";
/// Slot the seeded `latest`-was-guessed notice fills with the chosen dialog
/// (issue #1105, RC6). Split so it does not read as a formatting argument to a
/// macro that is not one; `VARIABLE_PLACEHOLDER` above is reused for the other.
const RECORDED_PLACEHOLDER: &str = concat!("{", "recorded", "}");

#[derive(Debug, Args)]
pub struct ContextArgs {
    #[command(subcommand)]
    action: ContextAction,
}

#[derive(Debug, Subcommand)]
enum ContextAction {
    /// Convert arbitrary JSON to native Links Notation.
    JsonToLino {
        /// JSON input path, or `-` for stdin.
        #[arg(long, default_value = "-")]
        path: PathBuf,
        /// Output path, or `-` for stdout.
        #[arg(short, long, default_value = "-")]
        output: PathBuf,
    },
    /// Export one complete agentic conversation.
    Export {
        /// Harness or Formal AI conversation/session identifier.
        #[arg(long)]
        session: String,
        /// Context source. `auto` prefers Formal AI's canonical server capture.
        #[arg(long, value_enum, default_value_t = ContextSource::Auto)]
        source: ContextSource,
        /// `OpenCode` `SQLite` database path (for `opencode` or harness fallback).
        #[arg(long)]
        db: Option<PathBuf>,
        /// Explicit Formal AI dialog-log directory.
        #[arg(long)]
        log_dir: Option<PathBuf>,
        /// Output format; Links Notation is the default.
        #[arg(long, value_enum, default_value_t = ContextFormat::Lino)]
        format: ContextFormat,
        /// Output path, or `-` for stdout.
        #[arg(short, long, default_value = "-", conflicts_with = "save")]
        output: PathBuf,
        /// Save into a new directory under the system temporary directory and
        /// print the saved file's path (issue #1654: one readable report
        /// command instead of a `set -eu`/`mktemp`/`printf` script).
        #[arg(long)]
        save: bool,
    },
    /// Print the harness session identifier this shell is currently inside.
    ///
    /// A report must export the session the user is actually in (#839), so the
    /// generated script resolves the id here instead of hashing a message.
    Session {
        /// `OpenCode` `SQLite` database path.
        #[arg(long)]
        db: Option<PathBuf>,
    },
    /// Store one complete conversation so this Formal AI instance can learn.
    Learn {
        /// Formal AI conversation/session identifier; `latest` resolves the
        /// session this shell is in, exactly as `export` and `report` do.
        #[arg(long, default_value = LATEST_SESSION)]
        session: String,
        /// `OpenCode` `SQLite` database path, used to resolve `latest`.
        #[arg(long)]
        db: Option<PathBuf>,
        /// Explicit Formal AI dialog-log directory.
        #[arg(long)]
        log_dir: Option<PathBuf>,
        /// `text` prints one sentence in the conversation's language; `json`
        /// prints the machine-readable learning result.
        #[arg(long, value_enum, default_value_t = LearnFormat::Text)]
        format: LearnFormat,
    },
}

/// How `context learn` prints its result (issue #1666: pretty JSON shown to
/// the user by the shell tool was not an answer).
#[derive(Debug, Clone, Copy, ValueEnum, PartialEq, Eq)]
pub enum LearnFormat {
    Text,
    Json,
}

/// Which capture a context export reads from.
#[derive(Debug, Clone, Copy, ValueEnum, PartialEq, Eq)]
pub enum ContextSource {
    /// Prefer Formal AI's own capture, fall back to the harness.
    Auto,
    /// The conversation the coding harness itself stored.
    Harness,
    /// The conversation Formal AI's server recorded.
    Server,
    /// Both captures merged into one document.
    Both,
    /// `OpenCode`'s `SQLite` database, named explicitly.
    Opencode,
}

impl ContextSource {
    /// The `--source` value this variant was selected by.
    pub(crate) const fn name(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Harness => "harness",
            Self::Server => "server",
            Self::Both => "both",
            Self::Opencode => "opencode",
        }
    }
}

#[derive(Debug, Clone, Copy, ValueEnum, PartialEq, Eq)]
enum ContextFormat {
    Lino,
    Json,
}

pub fn run_context(args: ContextArgs) -> Result<(), Box<dyn Error>> {
    match args.action {
        ContextAction::JsonToLino { path, output } => {
            let source = read_input(&path)?;
            let value: Value = serde_json::from_str(&source)?;
            write_output(&output, &formal_ai::json_lino::json_to_lino(&value))?;
        }
        ContextAction::Export {
            session,
            source,
            db,
            log_dir,
            format,
            output,
            save,
        } => {
            let (session, context) =
                exported_context(&session, source, db.as_deref(), log_dir.as_deref())?;
            let text = render_context(&session, &context, format)?;
            if save {
                let path = save_export(&session, source, format, &text)?;
                write_output(Path::new("-"), &format!("{}\n", path.display()))?;
            } else {
                write_output(&output, &text)?;
            }
        }
        ContextAction::Session { db } => {
            let session = resolve_session(LATEST_SESSION, db.as_deref())?;
            write_output(Path::new("-"), &format!("{session}\n"))?;
        }
        ContextAction::Learn {
            session,
            db,
            log_dir,
            format,
        } => {
            // Issue #1105 (RC4): `--session latest` reached this arm verbatim
            // and was looked up as a conversation literally named "latest",
            // which never exists -- so the one command that teaches Formal AI
            // from a session could not name the session the user was in, while
            // `export` beside it resolved the same word correctly. One
            // resolver, used by every subcommand that takes a session.
            let session = resolve_session(&session, db.as_deref())?;
            let result = formal_ai::conversation_context::learn_from_conversation(
                &session,
                log_dir.as_deref(),
            )?;
            let text = match format {
                LearnFormat::Json => serde_json::to_string_pretty(&result)?,
                LearnFormat::Text => learn_sentence(&result),
            };
            write_output(Path::new("-"), &format!("{text}\n"))?;
        }
    }
    Ok(())
}

/// The one-sentence confirmation of `context learn`, in the conversation's
/// language.
fn learn_sentence(result: &Value) -> String {
    let language = result["language"].as_str().unwrap_or("en");
    let intent = if result["queued_for_dreaming"] == true {
        "context-learn-queued"
    } else {
        "context-learn-not-queued"
    };
    formal_ai::seed::localized_response(intent, language).unwrap_or_else(|| intent.to_owned())
}

/// Export one conversation, failing loudly when the requested source is empty.
///
/// Silent source substitution is what made #838 look successful while it
/// attached 271 KB of base64 proxy frames, so every branch below either returns
/// the source that was asked for or an error naming what went wrong (#839).
/// Returns the resolved session id beside the document, because `latest` only
/// becomes a real identifier here and the report body has to name it.
pub fn exported_context(
    session: &str,
    source: ContextSource,
    db: Option<&Path>,
    log_dir: Option<&Path>,
) -> Result<(String, Value), Box<dyn Error>> {
    let mut failure = None;
    for candidate in session_candidates(session, source, db, log_dir)? {
        let exported = context_document(&candidate, source, db, log_dir)
            .and_then(|context| ensure_records(&candidate, source, &context).map(|()| context));
        match exported {
            Ok(context) => return Ok((candidate, context)),
            Err(error) => failure = Some(error),
        }
    }
    Err(failure.unwrap_or_else(|| unresolved_session().into()))
}

/// The session ids `latest` may stand for, most authoritative first.
///
/// An explicit id is the only candidate — a report must never quietly export a
/// different conversation than the one it was asked for. `latest` asks the
/// harness first, and for a source that reads Formal AI's own capture it also
/// offers the dialog the server last recorded, so a machine with no harness
/// database (a CI runner, an embedding application) can still export the
/// conversation it is inside (#839, §2.1). `--source harness` and
/// `--source opencode` name the harness, so there the harness failure stands.
fn session_candidates(
    session: &str,
    source: ContextSource,
    db: Option<&Path>,
    log_dir: Option<&Path>,
) -> Result<Vec<String>, Box<dyn Error>> {
    let session = session.trim();
    if !session.is_empty() && session != LATEST_SESSION {
        return Ok(vec![session.to_owned()]);
    }
    if let Some(declared) = declared_session() {
        return Ok(vec![declared]);
    }
    if source == ContextSource::Opencode {
        return Ok(vec![opencode_session(db)?]);
    }
    if source == ContextSource::Harness {
        return Ok(vec![harness_session(db)?]);
    }

    // Issue #1105 (RC6): the newest dialog file on disk is not "this caller's
    // conversation", it is whichever conversation was written to most recently
    // by any client of this server. The reported session exported a different
    // conversation than the one being reported on, and nothing said so. It
    // stays as the last candidate, because with one client it is right and it
    // is all there is -- but a caller that can be identified is never guessed
    // at: the harness answer and `FORMAL_AI_DIALOG_ID` are both tried first,
    // and when the recorded fallback is what answered, the caller is told.
    let harness = harness_session(db);
    let mut candidates: Vec<String> = harness.as_ref().ok().cloned().into_iter().collect();
    if let Some(recorded) = formal_ai::conversation_context::latest_recorded_dialog(log_dir)
        && !candidates.contains(&recorded)
    {
        if candidates.is_empty() {
            // The guessed identity must remain visible at info/warn verbosity.
            // Explicit error-only or silent logging is still the caller's opt-out.
            formal_ai::diagnostic!("warn";
                "{}",
                formal_ai::seed::agent_info()
                    .remove("context_session_guessed_notice")
                    .unwrap_or_default()
                    .replace(RECORDED_PLACEHOLDER, &recorded)
                    .replace(VARIABLE_PLACEHOLDER, SESSION_ENV)
            );
        }
        candidates.push(recorded);
    }
    if candidates.is_empty() {
        return Err(harness.err().unwrap_or_else(|| unresolved_session().into()));
    }
    Ok(candidates)
}

fn context_document(
    session: &str,
    source: ContextSource,
    db: Option<&Path>,
    log_dir: Option<&Path>,
) -> Result<Value, Box<dyn Error>> {
    match source {
        ContextSource::Harness => harness_context(session, db, log_dir),
        ContextSource::Opencode => opencode_context(session, db),
        ContextSource::Server => Ok(load_server_context(session, log_dir)?),
        ContextSource::Auto => load_server_context(session, log_dir)
            .map_or_else(|_| harness_context(session, db, log_dir), Ok),
        ContextSource::Both => merged_context(session, db, log_dir),
    }
}

/// Reject a document that carries no conversation instead of exporting silence.
fn ensure_records(
    session: &str,
    source: ContextSource,
    context: &Value,
) -> Result<(), Box<dyn Error>> {
    let messages = context
        .get("messages")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);
    if messages > 0 {
        return Ok(());
    }
    // `--source server` may legitimately hold only transport frames; every
    // other source promises turns, and zero turns is a failure, not a report.
    if source == ContextSource::Server
        && context
            .get("server_logs")
            .and_then(Value::as_array)
            .is_some_and(|logs| !logs.is_empty())
    {
        return Ok(());
    }
    Err(config("context_export_empty")
        .replace(SESSION_PLACEHOLDER, session)
        .into())
}

fn load_server_context(session: &str, log_dir: Option<&Path>) -> std::io::Result<Value> {
    log_dir.map_or_else(
        || formal_ai::conversation_context::load_conversation_context(session),
        |directory| {
            formal_ai::conversation_context::load_conversation_context_from(directory, session)
        },
    )
}

fn render_context(
    session: &str,
    context: &Value,
    format: ContextFormat,
) -> Result<String, Box<dyn Error>> {
    if format == ContextFormat::Json {
        return Ok(format!("{}\n", serde_json::to_string_pretty(context)?));
    }
    Ok(formal_ai::conversation_context::conversation_context_to_lino(session, context))
}

/// Read the conversation the harness itself stored for this session.
fn harness_context(
    session: &str,
    db: Option<&Path>,
    log_dir: Option<&Path>,
) -> Result<Value, Box<dyn Error>> {
    if db.is_none()
        && let Some(harness) = harness::current()
    {
        return harness.export(session, log_dir);
    }
    opencode_context(session, db)
}

fn opencode_context(session: &str, db: Option<&Path>) -> Result<Value, Box<dyn Error>> {
    let output = run_extractor(&[session, "--format", "json"], db).map_err(|error| {
        config("context_harness_unavailable")
            .replace(SESSION_PLACEHOLDER, session)
            .replace(ERROR_PLACEHOLDER, &error.to_string())
    })?;
    Ok(serde_json::from_slice(&output)?)
}

/// Merge harness and server records into one document (#839, §7).
///
/// Both sides describe the same conversation from different vantage points, so
/// the merged transcript overlays them and each sub-document keeps everything
/// that is not a turn. A side that is unavailable is reported in the metadata
/// rather than dropped without trace.
fn merged_context(
    session: &str,
    db: Option<&Path>,
    log_dir: Option<&Path>,
) -> Result<Value, Box<dyn Error>> {
    let harness = harness_context(session, db, log_dir);
    let server = load_server_context(session, log_dir);
    if let (Err(harness_error), Err(server_error)) = (&harness, &server) {
        return Err(config("context_harness_unavailable")
            .replace(SESSION_PLACEHOLDER, session)
            .replace(
                ERROR_PLACEHOLDER,
                &format!("{harness_error}{ERROR_JOIN}{server_error}"),
            )
            .into());
    }

    let mut messages = Vec::new();
    let mut harness_document = harness.as_ref().ok().cloned();
    let mut server_document = server.as_ref().ok().cloned();
    // Issue #1666: the two sides store the same turns in different shapes —
    // the harness keeps reasoning parts, the server keeps tool calls and tool
    // results — so no overlap was found and the reproduction told the dialog
    // twice. When the server saw every user turn the harness did, its
    // transcript is the complete one; the harness keeps its own turns.
    let harness_covered =
        server_covers_harness(harness_document.as_ref(), server_document.as_ref());
    let harness_count = if harness_covered {
        document_messages(harness_document.as_ref()).len()
    } else {
        take_messages(harness_document.as_mut(), &mut messages)
    };
    let server_count = take_messages(server_document.as_mut(), &mut messages);
    let transcript_sources: Vec<&str> = [
        (HARNESS_SIDE, harness_count > 0 && !harness_covered),
        (SERVER_SIDE, server_count > 0),
    ]
    .into_iter()
    .filter_map(|(side, included)| included.then_some(side))
    .collect();

    Ok(json!({
        "metadata": {
            "dialog_id": session,
            "source": "formal-ai-merged-context",
            "format": "complete-agentic-conversation",
            "message_count": messages.len(),
            "harness_message_count": harness_count,
            "server_message_count": server_count,
            "transcript_sources": transcript_sources,
            "harness_error": harness.as_ref().err().map(ToString::to_string),
            "server_error": server.as_ref().err().map(ToString::to_string),
        },
        "messages": messages,
        "harness": harness_document,
        "server": server_document,
    }))
}

fn document_messages(document: Option<&Value>) -> &[Value] {
    document
        .and_then(|value| value.get("messages"))
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
}

/// The text of every user turn, as the person typed it.
fn user_texts(messages: &[Value]) -> Vec<String> {
    messages
        .iter()
        .filter(|message| {
            message
                .get("role")
                .or_else(|| message.pointer("/data/role"))
                .and_then(Value::as_str)
                .is_some_and(|role| role.eq_ignore_ascii_case(USER_ROLE))
        })
        .map(|message| strip_system_reminders(&crate::cli_report::message_text(message)))
        .filter(|text| !text.is_empty())
        .collect()
}

/// Whether the server transcript already carries every user turn of the harness.
fn server_covers_harness(harness: Option<&Value>, server: Option<&Value>) -> bool {
    let harness_turns = user_texts(document_messages(harness));
    let server_turns = user_texts(document_messages(server));
    !harness_turns.is_empty() && harness_turns.iter().all(|text| server_turns.contains(text))
}

/// Move a sub-document's turns into the merged transcript, overlapping repeats.
fn take_messages(document: Option<&mut Value>, transcript: &mut Vec<Value>) -> usize {
    let Some(object) = document.and_then(Value::as_object_mut) else {
        return 0;
    };
    let Some(Value::Array(messages)) = object.remove("messages") else {
        return 0;
    };
    let count = messages.len();
    append_with_overlap(transcript, messages);
    count
}

/// Resolve `latest` to the session this shell is actually inside (#839, §2.1).
fn resolve_session(session: &str, db: Option<&Path>) -> Result<String, Box<dyn Error>> {
    let session = session.trim();
    if !session.is_empty() && session != LATEST_SESSION {
        return Ok(session.to_owned());
    }
    if let Some(declared) = declared_session() {
        return Ok(declared);
    }
    harness_session(db)
}

/// The session id this process was told to use, if any.
fn declared_session() -> Option<String> {
    std::env::var(SESSION_ENV)
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

/// Ask the harness which session this shell is inside.
fn harness_session(db: Option<&Path>) -> Result<String, Box<dyn Error>> {
    if db.is_none()
        && let Some(harness) = harness::current()
    {
        return Ok(harness.latest()?);
    }
    opencode_session(db)
}

fn opencode_session(db: Option<&Path>) -> Result<String, Box<dyn Error>> {
    let output = run_extractor(&[LATEST_SESSION, "--resolve-only"], db)?;
    let resolved = String::from_utf8(output)?.trim().to_owned();
    if resolved.is_empty() {
        return Err(unresolved_session().into());
    }
    Ok(resolved)
}

fn unresolved_session() -> String {
    config("context_session_unresolved").replace(VARIABLE_PLACEHOLDER, SESSION_ENV)
}

/// Run the harness extractor, returning its stdout or its own diagnostic.
fn run_extractor(args: &[&str], db: Option<&Path>) -> Result<Vec<u8>, Box<dyn Error>> {
    const EXTRACTOR: &str = include_str!("../embedded/scripts/opencode-conversation-to-lino.py");
    let mut command = Command::new("python3");
    command.args(["-c", EXTRACTOR]).args(args);
    if let Some(path) = db {
        command.arg("--db").arg(path);
    }
    let result = formal_ai::bounded_process::command_output(
        command,
        std::time::Duration::from_secs(120),
        64 * 1024 * 1024,
        16 * 1024 * 1024,
    )
    .map_err(|failure| std::io::Error::new(failure.kind(), failure))?;
    if !result.status.success() {
        let diagnostic = String::from_utf8_lossy(&result.stderr);
        let message =
            config("context_opencode_export_failed").replace(ERROR_PLACEHOLDER, diagnostic.trim());
        return Err(message.into());
    }
    Ok(result.stdout)
}

fn config(key: &str) -> String {
    formal_ai::seed::agent_info()
        .remove(key)
        .unwrap_or_else(|| key.to_owned())
}

fn read_input(path: &Path) -> Result<String, Box<dyn Error>> {
    if path.as_os_str() == "-" {
        let mut input = String::new();
        std::io::stdin().read_to_string(&mut input)?;
        Ok(input)
    } else {
        Ok(std::fs::read_to_string(path)?)
    }
}

/// Write one export into a fresh directory outside the caller's working
/// directory (#945) that survives the command, and return the file's path.
fn save_export(
    session: &str,
    source: ContextSource,
    format: ContextFormat,
    text: &str,
) -> Result<PathBuf, Box<dyn Error>> {
    let extension = match format {
        ContextFormat::Lino => "lino",
        ContextFormat::Json => "json",
    };
    let safe_session: String = session
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.') {
                character
            } else {
                '_'
            }
        })
        .collect();
    let directory = fresh_export_directory()?;
    let path = directory.join(format!(
        "formal-ai-{}-{safe_session}.{extension}",
        source.name()
    ));
    std::fs::write(&path, text)?;
    Ok(path)
}

/// `mktemp -d` without a shell: a new, uniquely named directory under the
/// system temporary directory (`TMPDIR` when set).
fn fresh_export_directory() -> Result<PathBuf, Box<dyn Error>> {
    let root = std::env::temp_dir();
    let process = std::process::id();
    let mut last_error = None;
    for attempt in 0_u32..16 {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.subsec_nanos());
        let candidate = root.join(format!("formal-ai-export.{process:x}{nanos:x}{attempt:x}"));
        match std::fs::create_dir(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {
                last_error = Some(error);
            }
            Err(error) => return Err(Box::new(error)),
        }
    }
    Err(Box::new(last_error.unwrap_or_else(|| {
        std::io::Error::other("no fresh export directory")
    })))
}

pub fn write_output(path: &Path, text: &str) -> Result<(), Box<dyn Error>> {
    if path.as_os_str() == "-" {
        std::io::stdout().write_all(text.as_bytes())?;
    } else {
        std::fs::write(path, text)?;
    }
    Ok(())
}
