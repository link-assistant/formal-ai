use clap::Parser;
use serde_json::json;

use super::{DEFAULT_SURFACE, ReportAction, export_trace, report_turns};
use crate::{Args, Command};

#[test]
fn body_parser_defaults_to_the_configured_surface() {
    let parsed = Args::try_parse_from(["formal-ai", "report", "body"]).expect("parse report body");
    let Some(Command::Report(report)) = parsed.command else {
        panic!("expected report command");
    };
    let ReportAction::Body(body) = report.action else {
        panic!("expected report body action");
    };
    assert_eq!(body.surface, DEFAULT_SURFACE);
}

#[test]
fn export_trace_formats_metadata_without_null_fields() {
    let context = json!({"metadata": {"source": "server", "messages": 3, "error": null}});
    let mut trace = export_trace(&context);
    trace.sort();
    assert_eq!(trace, ["messages: 3", "source: server"]);
}

#[test]
fn report_turns_leave_out_the_client_system_prompt() {
    // Issue #1654: OpenCode's system prompt rendered as an agent turn.
    let context = json!({"messages": [
        {"role": "system", "content": "You are opencode, an interactive CLI tool."},
        {"role": "developer", "content": "Follow the repository rules."},
        {"role": "user", "content": "Привет"},
        {"role": "assistant", "content": "Здравствуйте!"},
    ]});
    let turns = report_turns(&context);
    let roles: Vec<&str> = turns.iter().map(|turn| turn.role.as_str()).collect();
    assert_eq!(roles, ["user", "assistant"]);
}

/// The body the prefilled issue form opens with (issue #1668).
fn form_body(url: &str) -> String {
    url::Url::parse(url)
        .expect("prefilled form URL")
        .query_pairs()
        .find(|(key, _)| key == "body")
        .map(|(_, value)| value.into_owned())
        .expect("body parameter")
}

#[test]
fn signed_out_report_prefills_the_whole_body_when_it_fits() {
    let body = "## Request\n\nОтчёт об ошибке\n";
    let url = crate::cli_report_form::prefilled_issue_url(
        "link-assistant/formal-ai",
        "Report",
        body,
        "note",
    );
    assert!(
        url.starts_with(
            "https://github.com/link-assistant/formal-ai/issues/new?title=Report&body="
        )
    );
    assert_eq!(form_body(&url), body);
}

#[test]
fn signed_out_report_cuts_a_long_body_at_a_line_and_closes_its_fence() {
    // Issue #1668: the form URL must stay inside GitHub's 8192-character limit.
    let body = format!(
        "## Context\n\n```lino\n{}```\n",
        "(record \"текст\")\n".repeat(2000)
    );
    let url = crate::cli_report_form::prefilled_issue_url(
        "link-assistant/formal-ai",
        "Report",
        &body,
        "The rest is in body.md",
    );
    assert!(url.chars().count() <= 8192 - 16, "{}", url.len());
    let prefilled = form_body(&url);
    assert!(prefilled.starts_with("## Context\n\n```lino\n(record"));
    assert!(
        prefilled.ends_with("```\n\nThe rest is in body.md"),
        "{prefilled}"
    );
    assert!(prefilled.len() > 1000, "the cut keeps as much as fits");
}
