//! Render a complete issue-report body from an exported conversation (#839).
//!
//! Issue #838 was filed by a shell heredoc that concatenated one intro line
//! with `tail -c 12000` of a proxy trace. Nothing about that pipeline could be
//! tested, and the byte cut landed mid-record. This subcommand replaces it: it
//! exports the session through the same code path as `formal-ai context export`
//! (so an unresolvable or empty session fails loudly), then renders the six
//! standard sections through [`formal_ai::issue_report`], the builder the web
//! reporter shares. The generated script only has to run it and hand the file
//! to `gh issue create`.

use std::error::Error;
use std::path::{Path, PathBuf};
use std::process::Command;

use clap::{Args, Subcommand, ValueEnum};
use formal_ai::conversation_context::conversation_context_to_lino;
use formal_ai::dialog_conversation::{CONFIGURATION_ROLES, thread_key};
use formal_ai::issue_report::{
    COUNT_PLACEHOLDER, ReportAttachment, ReportBody, ReportField, ReportLabels, ReportTurn,
    truncate_records,
};
use serde_json::Value;

use crate::cli_context::{ContextSource, exported_context, write_output};

#[cfg(test)]
#[path = "../tests/source/source_tests/cli_report/production_tests.rs"]
mod tests;

/// Largest context attached inline before the full copy moves to a gist.
///
/// GitHub accepts a 65 536-character issue body, and this was 50 000 of them:
/// a gist was a fallback for the very largest captures rather than the normal
/// home of a transcript. Issue #1105 (RC2) is what that produced -- a filed
/// issue carrying 45 KB of pasted session log, under the threshold and so
/// inline, which no reader scrolls through and which buries the report's own
/// six sections. A reader can take in a couple of screens of context; past
/// that the transcript belongs behind a link, with an excerpt left in place.
/// The `--max-inline-bytes` flag still raises it for a caller who wants the
/// old behaviour.
const DEFAULT_INLINE_BYTES: usize = 20_000;
/// Largest excerpt kept in the body once the full context lives in a gist.
const DEFAULT_EXCERPT_BYTES: usize = 12_000;
/// Conservative whole-body budget below GitHub's 65,536-character limit.
///
/// Bytes are stricter than characters for non-ASCII conversations. Keeping a
/// little headroom also protects the caller if GitHub counts the final newline
/// or normalizes the Markdown body differently.
const MAX_ISSUE_BODY_BYTES: usize = 60_000;
/// Surface recorded when the caller does not name one.
const DEFAULT_SURFACE: &str = "agentic-cli";
/// Fence info string of the attached context block.
const LINO: &str = "lino";
/// Punctuation between a trace key and its value. Format, not prose: both sides
/// are machine facts the export produced.
const TRACE_SEPARATOR: &str = ": ";
const ERROR_PLACEHOLDER: &str = "{error}";
const SESSION_PLACEHOLDER: &str = "{session}";
const SOURCE_PLACEHOLDER: &str = "{source}";
const URL_PLACEHOLDER: &str = "{url}";

#[derive(Debug, Args)]
pub struct ReportArgs {
    #[command(subcommand)]
    action: ReportAction,
}

#[derive(Debug, Subcommand)]
enum ReportAction {
    /// Render the issue-report body for one session, context included.
    Body(ReportBodyOptions),
    /// Prepare complete context and submit one GitHub issue without a shell script.
    CreateIssue {
        #[command(flatten)]
        options: ReportBodyOptions,
        /// Explicit owner/name destination for the authorized report.
        #[arg(long)]
        repo: String,
        /// Issue title selected from the reporting conversation.
        #[arg(long)]
        title: String,
    },
}

#[derive(Debug, Args)]
struct ReportBodyOptions {
    /// Session to report; `latest` resolves the session this shell is in.
    #[arg(long, default_value = "latest")]
    session: String,
    /// Which capture to export.
    #[arg(long, value_enum, default_value_t = ContextSource::Both)]
    source: ContextSource,
    /// `OpenCode` `SQLite` database path.
    #[arg(long)]
    db: Option<PathBuf>,
    /// Explicit Formal AI dialog-log directory.
    #[arg(long)]
    log_dir: Option<PathBuf>,
    /// Output path for the Markdown body, or `-` for stdout.
    #[arg(short, long, default_value = "-")]
    output: PathBuf,
    /// Also keep the exported Links Notation context at this path.
    #[arg(long)]
    context_output: Option<PathBuf>,
    /// Link harness, server, and merged captures as three distinct files.
    #[arg(long)]
    separate_context_links: bool,
    /// Which surface is filing this report.
    #[arg(long, default_value = DEFAULT_SURFACE)]
    surface: String,
    /// Largest context attached inline, in bytes.
    #[arg(long, default_value_t = DEFAULT_INLINE_BYTES)]
    max_inline_bytes: usize,
    /// Largest excerpt kept inline once the full context is attached.
    #[arg(long, default_value_t = DEFAULT_EXCERPT_BYTES)]
    max_excerpt_bytes: usize,
    /// Where a context too large to inline is attached in full.
    #[arg(long, value_enum, default_value_t = OversizeContext::Gist)]
    oversize: OversizeContext,
    /// Visibility of that gist. Conversations are private by default.
    #[arg(long, value_enum, default_value_t = GistVisibility::Secret)]
    gist_visibility: GistVisibility,
}

/// What to do with a context too large to attach inline.
#[derive(Debug, Clone, Copy, ValueEnum, PartialEq, Eq)]
enum OversizeContext {
    /// Upload the complete context as a gist and link it from the body.
    Gist,
    /// Keep only the record-safe excerpt; the complete context stays local.
    Excerpt,
}

/// Visibility of the gist an oversize context is uploaded to.
///
/// `gh gist create` defaults to secret, but a report may carry a whole
/// conversation, so the choice is stated here rather than inherited (#839, §7).
#[derive(Debug, Clone, Copy, ValueEnum, PartialEq, Eq)]
enum GistVisibility {
    /// Unlisted: reachable only through the link in the issue.
    Secret,
    /// Listed on the reporter's profile and indexable.
    Public,
}

pub fn run_report(args: ReportArgs) -> Result<(), Box<dyn Error>> {
    match args.action {
        ReportAction::Body(options) => run_report_body(options),
        ReportAction::CreateIssue {
            options,
            repo,
            title,
        } => create_report_issue(options, &repo, &title),
    }
}

fn run_report_body(options: ReportBodyOptions) -> Result<(), Box<dyn Error>> {
    let ReportBodyOptions {
        session,
        source,
        db,
        log_dir,
        output,
        context_output,
        separate_context_links,
        surface,
        max_inline_bytes,
        max_excerpt_bytes,
        oversize,
        gist_visibility,
    } = options;
    let (session, context) = exported_context(&session, source, db.as_deref(), log_dir.as_deref())?;
    let lino = conversation_context_to_lino(&session, &context);
    let context_path = context_path(context_output, &session);
    std::fs::write(&context_path, &lino)?;
    let settings = AttachmentSettings {
        max_inline_bytes,
        max_excerpt_bytes,
        oversize,
        gist_visibility,
    };
    let attachments = if separate_context_links && source == ContextSource::Both {
        separate_context_attachments(
            &session,
            db.as_deref(),
            log_dir.as_deref(),
            &context_path,
            &lino,
            gist_visibility,
        )?
    } else {
        vec![attach_context(&lino, &context_path, &session, &settings)?]
    };
    let body = bound_report_body(report_body(
        &session,
        source,
        &surface,
        &context,
        &lino,
        attachments,
    ));
    write_output(&output, &body.render())?;
    Ok(())
}

/// A named CLI action keeps its mutation visible to host approval. No uncertain
/// issue submission is retried; prepared body/context stay local on failure.
fn create_report_issue(
    mut options: ReportBodyOptions,
    repo: &str,
    title: &str,
) -> Result<(), Box<dyn Error>> {
    if repo.split('/').count() != 2
        || !repo.split('/').all(|part| {
            !part.is_empty()
                && part
                    .chars()
                    .all(|character| character.is_ascii_alphanumeric() || "_.-".contains(character))
        })
    {
        return Err(config("issue-report-destination-invalid").into());
    }
    if title.trim().is_empty() || title.len() > 1024 {
        return Err(config("issue-report-title-invalid").into());
    }
    which::which("gh").map_err(|error| {
        formal_ai::seed::fill_template_once(
            &config("issue-report-submit-unavailable"),
            &[("error", &error.to_string())],
        )
    })?;
    // Issue #1668: a signed-out `gh` cannot upload a gist or file the issue,
    // so the body keeps an inline excerpt and the prefilled form is offered.
    let signed_in = crate::cli_report_form::gh_signed_in();
    if !signed_in {
        options.oversize = OversizeContext::Excerpt;
        options.separate_context_links = false;
    }
    let directory = create_report_directory()?;
    if options.output == Path::new("-") {
        options.output = directory.join("body.md");
    }
    if options.context_output.is_none() {
        options.context_output = Some(directory.join("context.lino"));
    }
    let body = options.output.clone();
    run_report_body(options)?;
    if !signed_in {
        let location = body.display().to_string();
        let note = formal_ai::seed::fill_template_once(
            &config("issue-report-form-truncated"),
            &[("body", &location)],
        );
        let rendered = std::fs::read_to_string(&body)?;
        println!(
            "{}",
            crate::cli_report_form::prefilled_issue_url(repo, title, &rendered, &note)
        );
        return Err(formal_ai::seed::fill_template_once(
            &config("issue-report-signed-out"),
            &[("body", &location)],
        )
        .into());
    }
    let mut command = Command::new("gh");
    command
        .args([
            "issue",
            "create",
            "--repo",
            repo,
            "--title",
            title,
            "--body-file",
        ])
        .arg(&body);
    let output = formal_ai::bounded_process::command_output(
        command,
        std::time::Duration::from_secs(120),
        65_536,
        65_536,
    )
    .map_err(|failure| {
        std::io::Error::new(
            failure.kind(),
            formal_ai::seed::fill_template_once(
                &config("issue-report-submit-uncertain"),
                &[
                    ("body", &body.display().to_string()),
                    ("error", &failure.to_string()),
                ],
            ),
        )
    })?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let prefix = format!("https://github.com/{repo}/issues/");
    let url = stdout.lines().map(str::trim).find(|line| {
        line.strip_prefix(&prefix).is_some_and(|number| {
            number.parse::<u64>().is_ok_and(|value| value > 0)
                && number.bytes().all(|byte| byte.is_ascii_digit())
        })
    });
    if output.status.success()
        && let Some(url) = url
    {
        println!("{url}");
        Ok(())
    } else {
        Err(formal_ai::seed::fill_template_once(
            &config("issue-report-submit-uncertain"),
            &[
                ("body", &body.display().to_string()),
                ("error", String::from_utf8_lossy(&output.stderr).trim()),
            ],
        )
        .into())
    }
}

fn create_report_directory() -> Result<PathBuf, Box<dyn Error>> {
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_nanos();
    for attempt in 0..8 {
        let directory = std::env::temp_dir().join(format!(
            "formal-ai-report-{}-{nonce}-{attempt}",
            std::process::id()
        ));
        let mut builder = std::fs::DirBuilder::new();
        builder.recursive(false);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        match builder.create(&directory) {
            Ok(()) => return Ok(directory),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.into()),
        }
    }
    Err(config("issue-report-directory-collisions").into())
}

/// Keep the GitHub document bounded while the complete context stays attached.
///
/// The attachment already moves oversized context to a gist, but the readable
/// transcript can independently contain a multi-megabyte tool result. Prefer
/// the dialog over optional assembly metadata, then omit whole oldest turns
/// until the body fits. [`ReportBody::earlier_omitted`] makes that loss explicit
/// and the full Links Notation export remains available through the attachment.
fn bound_report_body(mut body: ReportBody) -> ReportBody {
    if body.render().len() <= MAX_ISSUE_BODY_BYTES {
        return body;
    }

    body.reasoning_trace.clear();
    while !body.turns.is_empty() && body.render().len() > MAX_ISSUE_BODY_BYTES {
        body.turns.remove(0);
        body.earlier_omitted += 1;
    }
    body
}

/// Where the exported context is written; a report always leaves the complete
/// export on disk so a truncated body never becomes the only copy.
fn context_path(requested: Option<PathBuf>, session: &str) -> PathBuf {
    requested.unwrap_or_else(|| std::env::temp_dir().join(context_filename(session)))
}

fn context_filename(session: &str) -> String {
    format!("formal-ai-context-{}.lino", safe_session_component(session))
}

fn safe_session_component(session: &str) -> String {
    session
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() || character == '-' || character == '_' {
                character
            } else {
                '-'
            }
        })
        .collect()
}

fn report_body(
    session: &str,
    source: ContextSource,
    surface: &str,
    context: &Value,
    lino: &str,
    attachments: Vec<ReportAttachment>,
) -> ReportBody {
    let mut labels = ReportLabels::from_seed();
    labels.trace_heading = config("issue_report_export_heading");
    let turns = report_turns(context);
    ReportBody {
        labels,
        environment: vec![
            ReportField::new(config("issue_report_version_label"), version()),
            ReportField::new(config("issue_report_session_label"), session),
            ReportField::new(config("issue_report_source_label"), source.name()),
            ReportField::new(
                config("issue_report_records_label"),
                turns.len().to_string(),
            ),
            ReportField::new(config("issue_report_bytes_label"), lino.len().to_string()),
            ReportField::new(
                config("issue_report_timestamp_label"),
                formal_ai::memory::isoformat_now(),
            ),
        ],
        user_context: vec![
            ReportField::new(config("issue_report_surface_label"), surface),
            ReportField::new(config("issue_report_language_label"), ui_language()),
        ],
        turns,
        earlier_omitted: 0,
        reasoning_trace: export_trace(context),
        attachments,
    }
}

fn separate_context_attachments(
    session: &str,
    db: Option<&Path>,
    log_dir: Option<&Path>,
    merged_path: &Path,
    merged_lino: &str,
    visibility: GistVisibility,
) -> Result<Vec<ReportAttachment>, Box<dyn Error>> {
    let parent = merged_path.parent().unwrap_or_else(|| Path::new("."));
    let mut attachments = Vec::new();
    for (source, heading_key) in [
        (
            ContextSource::Harness,
            "issue_report_harness_context_heading",
        ),
        (ContextSource::Server, "issue_report_server_context_heading"),
        (ContextSource::Both, "issue_report_merged_context_heading"),
    ] {
        let (path, contents) = if source == ContextSource::Both {
            (merged_path.to_owned(), merged_lino.to_owned())
        } else {
            let path = parent.join(format!(
                "formal-ai-{}-context-{}.lino",
                source.name(),
                safe_session_component(session),
            ));
            let contents = match exported_context(session, source, db, log_dir) {
                Ok((resolved, context)) => conversation_context_to_lino(&resolved, &context),
                Err(error) => config("issue_report_context_export_failure")
                    .replace(SESSION_PLACEHOLDER, session)
                    .replace(SOURCE_PLACEHOLDER, source.name())
                    .replace(ERROR_PLACEHOLDER, &format!("{:?}", error.to_string())),
            };
            std::fs::write(&path, &contents)?;
            (path, contents)
        };
        debug_assert_ne!(contents, "");
        let url = upload_gist(&path, session, visibility)?;
        attachments.push(ReportAttachment {
            heading: config(heading_key),
            note: config("issue_report_context_link_intro").replace(URL_PLACEHOLDER, &url),
            language: String::new(),
            content: String::new(),
        });
    }
    Ok(attachments)
}

fn version() -> String {
    format!("{} ({})", env!("CARGO_PKG_VERSION"), std::env::consts::OS)
}

/// The locale this shell declares, or an empty value that drops the row.
fn ui_language() -> String {
    ["LC_ALL", "LC_MESSAGES", "LANG"]
        .into_iter()
        .find_map(|name| {
            std::env::var(name)
                .ok()
                .map(|value| value.trim().to_owned())
                .filter(|value| !value.is_empty())
        })
        .unwrap_or_default()
}

/// The reasoning trace of a CLI report is how the document was assembled: which
/// capture produced the turns, how many records each side contributed, and
/// which side failed. Claiming more than that would be invention.
fn export_trace(context: &Value) -> Vec<String> {
    context
        .get("metadata")
        .and_then(Value::as_object)
        .map(|metadata| {
            metadata
                .iter()
                .filter(|(_, value)| !value.is_null())
                .map(|(key, value)| match value {
                    Value::String(text) => format!("{key}{TRACE_SEPARATOR}{text}"),
                    other => format!("{key}{TRACE_SEPARATOR}{other}"),
                })
                .collect()
        })
        .unwrap_or_default()
}

/// The dialog's turns, without the client's side requests (issue #1666).
///
/// OpenCode asks the model for a conversation title in a request with its own
/// system prompt; that request rendered as `U: Generate a title for this
/// conversation:` in the middle of the reproduction. The first system prompt
/// names the conversation's thread, and every turn after a system prompt of
/// another thread is left to the attached context.
fn report_turns(context: &Value) -> Vec<ReportTurn> {
    let Some(messages) = context.get("messages").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut primary: Option<String> = None;
    let mut side_thread = false;
    let mut turns = Vec::new();
    for message in messages {
        if let Some(key) = thread_key(std::slice::from_ref(message)) {
            side_thread = *primary.get_or_insert_with(|| key.clone()) != key;
        } else if !side_thread && let Some(turn) = report_turn(message) {
            turns.push(turn);
        }
    }
    turns
}

fn report_turn(message: &Value) -> Option<ReportTurn> {
    let role = message
        .get("role")
        .and_then(Value::as_str)
        .unwrap_or("assistant");
    // Issue #1654: a client's system prompt (OpenCode's "You are opencode, …")
    // configures the agent; it is not a turn of the dialog, yet it rendered as
    // an `A:` line in the report's reproduction.
    if CONFIGURATION_ROLES
        .iter()
        .any(|configuration| role.eq_ignore_ascii_case(configuration))
    {
        return None;
    }
    let text = message_text(message);
    let text = text.trim();
    (!text.is_empty()).then(|| ReportTurn::new(role, text))
}

/// Read a turn's text out of every shape the exporters store.
///
/// The server records OpenAI/Responses/Gemini envelopes; the harness records
/// `parts` rows whose payload sits under `data`. Both reach this function, so
/// neither surface silently loses its turns.
pub(crate) fn message_text(message: &Value) -> String {
    let mut pieces: Vec<String> = Vec::new();
    for key in ["content", "parts"] {
        if let Some(value) = message.get(key) {
            collect_text(value, &mut pieces);
        }
    }
    if let Some(calls) = message.get("tool_calls").and_then(Value::as_array) {
        for call in calls {
            let name = call
                .pointer("/function/name")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let arguments = call
                .pointer("/function/arguments")
                .and_then(Value::as_str)
                .unwrap_or_default();
            pieces.push(format!("{name}({arguments})"));
        }
    }
    pieces.join("\n")
}

fn collect_text(value: &Value, pieces: &mut Vec<String>) {
    match value {
        Value::String(text) => pieces.push(text.clone()),
        Value::Array(items) => {
            for item in items {
                collect_text(item, pieces);
            }
        }
        Value::Object(object) => {
            for key in ["text", "content", "data"] {
                if let Some(child) = object.get(key) {
                    collect_text(child, pieces);
                    return;
                }
            }
        }
        _ => {}
    }
}

struct AttachmentSettings {
    max_inline_bytes: usize,
    max_excerpt_bytes: usize,
    oversize: OversizeContext,
    gist_visibility: GistVisibility,
}

/// Attach the context: whole when it fits, otherwise a record-safe excerpt
/// beside the complete copy.
///
/// The excerpt is cut on record boundaries and states how many records it
/// dropped, because #838 attached a byte slice that began inside a base64 body
/// and claimed to be the conversation.
fn attach_context(
    lino: &str,
    path: &Path,
    session: &str,
    settings: &AttachmentSettings,
) -> Result<ReportAttachment, Box<dyn Error>> {
    let heading = config("issue_report_context_heading");
    if lino.len() <= settings.max_inline_bytes {
        return Ok(ReportAttachment {
            heading,
            note: config("issue_report_context_note"),
            language: String::from(LINO),
            content: lino.to_owned(),
        });
    }

    let label = config("issue_report_omitted_records");
    let excerpt = truncate_records(lino, settings.max_excerpt_bytes, &label);
    let note = match settings.oversize {
        OversizeContext::Gist => {
            let url = upload_gist(path, session, settings.gist_visibility)?;
            config("issue_report_context_gist_note").replace(URL_PLACEHOLDER, &url)
        }
        OversizeContext::Excerpt => config("issue_report_context_excerpt_note")
            .replace(COUNT_PLACEHOLDER, &excerpt.omitted.to_string()),
    };
    Ok(ReportAttachment {
        heading,
        note,
        language: String::from(LINO),
        content: excerpt.text,
    })
}

/// Upload the complete context and return the gist URL.
fn upload_gist(
    path: &Path,
    session: &str,
    visibility: GistVisibility,
) -> Result<String, Box<dyn Error>> {
    let mut command = Command::new("gh");
    command.args(["gist", "create", "--filename"]).arg(
        path.file_name()
            .and_then(|name| name.to_str())
            .map_or_else(|| context_filename(session), str::to_owned),
    );
    if visibility == GistVisibility::Public {
        command.arg("--public");
    }
    let output = formal_ai::bounded_process::command_output(
        {
            command.arg(path);
            command
        },
        std::time::Duration::from_secs(120),
        64 * 1024 * 1024,
        16 * 1024 * 1024,
    )
    .map_err(|failure| std::io::Error::new(failure.kind(), failure))?;
    let url = String::from_utf8_lossy(&output.stdout)
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| line.starts_with("https://"))
        .map(ToOwned::to_owned);
    match url {
        Some(url) if output.status.success() => Ok(url),
        _ => Err(config("issue_report_gist_failed")
            .replace(
                ERROR_PLACEHOLDER,
                String::from_utf8_lossy(&output.stderr).trim(),
            )
            .into()),
    }
}

fn config(key: &str) -> String {
    formal_ai::seed::agent_info()
        .remove(key)
        .unwrap_or_else(|| key.to_owned())
}
