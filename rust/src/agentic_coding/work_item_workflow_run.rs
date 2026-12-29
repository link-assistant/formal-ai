//! Validate workflow citations against the repository and the original run.

use super::{ToolAttempt, Value, bindings};
use regex::Regex;
use std::sync::OnceLock;

pub(super) struct RepositoryWorkflowRun<'a> {
    number: &'a str,
    url: &'a str,
    repository: &'a str,
    pub(super) api_url: String,
}

/// An Actions citation can provide structured evidence about a workflow in this repository.
pub(super) fn repository_workflow_run<'a>(
    url: &'a str,
    repository: Option<&'a str>,
) -> Option<RepositoryWorkflowRun<'a>> {
    static RUN: OnceLock<Regex> = OnceLock::new();
    let repository = repository?;
    let captures = RUN
        .get_or_init(|| {
            Regex::new(r"\Ahttps://github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)/actions/runs/([1-9][0-9]*)\z")
                .expect("StaticWorkflowRunUrlPattern")
        })
        .captures(url)?;
    if !captures[1].eq_ignore_ascii_case(repository) {
        return None;
    }
    let number = captures.get(2)?.as_str();
    Some(RepositoryWorkflowRun {
        number,
        url,
        repository,
        api_url: format!("https://api.github.com/repos/{repository}/actions/runs/{number}"),
    })
}

impl RepositoryWorkflowRun<'_> {
    /// Use complete machine data with the identity of the original cited run.
    pub(super) fn record(&self, attempt: Option<&ToolAttempt>) -> Option<Value> {
        let attempt =
            attempt.filter(|attempt| attempt.succeeded && attempt.detail.len() <= 262_144)?;
        let record: Value = serde_json::from_str(&attempt.detail).ok()?;
        let hash = record["head_sha"].as_str()?;
        let number = record["id"].as_u64()?;
        if number > 9_007_199_254_740_991
            || number.to_string() != self.number
            || record["html_url"] != self.url
            || !record["repository"]["full_name"]
                .as_str()?
                .eq_ignore_ascii_case(self.repository)
            || hash.len() != 40
            || !hash
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        {
            return None;
        }
        Some(record)
    }

    /// Keep the failing run's revision distinct from the current checkout's source digest.
    pub(super) fn source_path<'a>(&self, record: &'a Value, audit: bool) -> Option<&'a str> {
        let path = record["path"].as_str()?;
        let status = record["status"].as_str()?;
        let failed = status == "completed"
            && matches!(
                record["conclusion"].as_str(),
                Some("failure" | "timed_out" | "startup_failure")
            );
        if !(failed || audit && matches!(status, "completed" | "queued" | "in_progress"))
            || !record["head_repository"]["full_name"]
                .as_str()?
                .eq_ignore_ascii_case(self.repository)
            || !bindings::workflow_path(path)
        {
            return None;
        }
        Some(path)
    }
}
