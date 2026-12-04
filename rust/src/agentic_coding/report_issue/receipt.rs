//! Render the final report from observed destination receipts.

use super::super::tool_result;
use super::{ReportTarget, config, execution_order, formal_ai_repo, localized, target_label};
use crate::seed;

/// Client receipt lines that describe the tool call rather than its result.
const RECEIPT_NOISE_PREFIXES: &str = "report-issue-receipt-noise-prefixes";
const SANDBOX_DENIAL_MARKERS: &str = "report-issue-sandbox-denial-markers";
/// Shell diagnostics for a program that is not on `PATH` (bash, dash, zsh).
const MISSING_COMMAND_MARKERS: &str = "report-issue-missing-command-markers";
const FAILURE_DETAIL_LINES: usize = 3;
const FAILURE_DETAIL_CHARS: usize = 240;

/// Narrate what the destinations reported, over every command that ran.
pub(super) fn report_finished(
    targets: &[ReportTarget],
    run_outputs: &[String],
    language: &str,
) -> String {
    let mut failures = Vec::new();
    let mut created = None;
    let mut github_failed = false;
    let mut sandbox_blocked = false;
    let mut command_missing = false;
    let mut prefilled = None;
    let prefix = format!("https://github.com/{}/issues/", formal_ai_repo());
    let form_prefix = format!("{prefix}new?");
    for (target, raw) in execution_order(targets).into_iter().zip(run_outputs) {
        let payload = tool_result::observed_payload(raw).unwrap_or_default();
        let failed = payload.trim().is_empty()
            || tool_result::step_outcome(raw) == tool_result::StepOutcome::Failed
            || tool_result::step_outcome(&payload) == tool_result::StepOutcome::Failed;
        if target == ReportTarget::GithubIssue {
            let issue_link = (!failed)
                .then(|| {
                    payload.split_whitespace().find(|token| {
                        token.strip_prefix(&prefix).is_some_and(|number| {
                            !number.is_empty()
                                && !number.starts_with('0')
                                && number.bytes().all(|byte| byte.is_ascii_digit())
                        })
                    })
                })
                .flatten();
            created = issue_link.map(|url| {
                localized_or_configured(
                    "agentic-report-created-with-url",
                    language,
                    "issue_report_created_with_url",
                )
                .replace("{url}", url)
            });
            github_failed = created.is_none();
            // Issue #1668: a signed-out `gh` prints the prefilled issue form.
            prefilled = github_failed
                .then(|| {
                    raw.split_whitespace()
                        .find(|token| token.starts_with(&form_prefix))
                })
                .flatten()
                .map(|url| {
                    localized_or_configured(
                        "agentic-report-prefilled-form",
                        language,
                        "issue-report-prefilled-form",
                    )
                    .replace("{url}", url)
                });
            if prefilled.is_some() {
                continue;
            }
        }
        if failed || (target == ReportTarget::GithubIssue && github_failed) {
            sandbox_blocked |= markers(SANDBOX_DENIAL_MARKERS)
                .iter()
                .any(|marker| raw.contains(marker.as_str()));
            command_missing |= markers(MISSING_COMMAND_MARKERS)
                .iter()
                .any(|marker| raw.contains(marker.as_str()));
            let detail = readable_failure(raw).unwrap_or_else(|| {
                localized_or_configured(
                    "agentic-report-no-receipt",
                    language,
                    "issue-report-no-receipt",
                )
            });
            failures.push(format!("{}: {detail}", target_label(target, language)));
        }
    }
    if !failures.is_empty() {
        let heading = if github_failed && prefilled.is_none() {
            localized_or_configured("agentic-report-failed", language, "issue_report_failed")
        } else {
            localized_or_configured(
                "agentic-report-destinations-failed",
                language,
                "issue-report-destinations-failed",
            )
        };
        let detail = failures.join("\n");
        let mut failure = format!("{heading}\n\n```text\n{detail}\n```");
        if sandbox_blocked {
            failure.push_str("\n\n");
            failure.push_str(&localized("agentic-report-sandbox-blocked", language));
        }
        if command_missing {
            failure.push_str("\n\n");
            failure.push_str(&localized("agentic-report-command-missing", language));
        }
        return [created, prefilled, Some(failure)]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join("\n\n");
    }
    if let Some(reply) = created.or(prefilled) {
        return reply;
    }
    let trimmed = run_outputs
        .iter()
        .map(|output| output.trim())
        .filter(|output| !output.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    let exported = localized("agentic_report_exported", language);
    if trimmed.is_empty() {
        exported
    } else {
        format!("{exported}\n\n```text\n{trimmed}\n```")
    }
}

/// The `|`-separated marker list stored under `key` in
/// data/meta/agentic-messages.lino (the client diagnostics are seed data).
fn markers(key: &str) -> Vec<String> {
    crate::seed::agentic_message(key, &[])
        .split('|')
        .map(str::to_owned)
        .collect()
}

/// The client's own words about why an action failed, without receipt
/// metadata or structured log records (issue #1654: Codex showed raw
/// `formal-ai-log-v1` Lino objects to the user). The complete receipt stays in
/// the harness and server logs.
fn readable_failure(raw: &str) -> Option<String> {
    let noise = markers(RECEIPT_NOISE_PREFIXES);
    let lines = raw
        .lines()
        .map(str::trim)
        .filter(|line| {
            !line.is_empty()
                && *line != "Output:"
                && !noise.iter().any(|prefix| line.starts_with(prefix.as_str()))
        })
        .collect::<Vec<_>>();
    if lines.is_empty() {
        return None;
    }
    Some(
        lines[lines.len().saturating_sub(FAILURE_DETAIL_LINES)..]
            .iter()
            .map(|line| {
                if line.chars().count() > FAILURE_DETAIL_CHARS {
                    let mut short = line.chars().take(FAILURE_DETAIL_CHARS).collect::<String>();
                    short.push('…');
                    short
                } else {
                    (*line).to_owned()
                }
            })
            .collect::<Vec<_>>()
            .join("\n"),
    )
}

/// The reply in the user's language, or the English agent-info field.
fn localized_or_configured(intent: &str, language: &str, key: &str) -> String {
    seed::localized_response(intent, language).unwrap_or_else(|| config(key))
}
