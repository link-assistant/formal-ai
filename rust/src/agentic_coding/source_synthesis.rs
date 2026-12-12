//! Derive a deliverable from observed local sources: the read-then-author
//! synthesis capability (architect note 2026-12-12, direction 2). Rust twin of
//! `js/agentic/source_synthesis.mjs`.
//!
//! When a request names local sources to read and a deliverable to write whose
//! content is described as derived from those sources, the deliverable is
//! synthesized from the observed source contents instead of echoing them or
//! re-reading. The derivation is selected by the deliverable's nature, read from
//! the request's own words; nothing here names a project or a file.

use super::capability_router::tool_for;
use super::file_read::{file_read_task_for, FileReadTask};
use super::planner::{AgenticPlan, Capability, plan_one, write_arguments};
use super::progress::Progress;
use super::requirement_extraction::extract_requirements;
use crate::protocol::ChatMessage;
use std::collections::HashSet;

/// The source paths a read residual names, or an empty list when it names none.
/// Mirrors `fn synthesis_sources`.
pub fn synthesis_sources(residual: &str) -> Vec<String> {
    match file_read_task_for(residual) {
        Some(FileReadTask::Direct { path, .. }) => vec![path],
        Some(FileReadTask::DirectMany { paths, .. }) => paths,
        _ => Vec::new(),
    }
}

/// Whether the request describes the deliverable as a list of requirements. The
/// requirement-extraction derivation is selected by this, through the request's
/// own words; it is not tied to any project. Mirrors `fn is_requirements_deliverable`.
pub fn is_requirements_deliverable(request: &str) -> bool {
    regex::Regex::new(r"(?i)\brequirements?\b").is_ok_and(|cue| cue.is_match(request))
}

/// The requirements the observed sources state, each once, in order.
/// Mirrors `fn derive_requirements`.
pub fn derive_requirements(contents: &[String]) -> Vec<String> {
    let mut kept = Vec::new();
    let mut seen = HashSet::new();
    for content in contents {
        for requirement in extract_requirements(content) {
            if seen.insert(requirement.clone()) {
                kept.push(requirement);
            }
        }
    }
    kept
}

/// The deliverable body: one requirement per bullet, in source order.
/// Mirrors `fn render_requirements`.
pub fn render_requirements(requirements: &[String]) -> String {
    let joined = requirements
        .iter()
        .map(|requirement| format!("- {requirement}"))
        .collect::<Vec<_>>()
        .join("\n");
    format!("{joined}\n")
}

/// Plan the deliverable write once every named source is observed. Returns
/// `None` — the caller plans the reads or the residual as before — when the
/// request is not a source-anchored authoring task, a source is not yet observed,
/// or no derivation applies. The JavaScript twin takes the parsed delivery as one
/// obligation; here its `target` and `residual` are passed directly.
/// Mirrors `fn plan_source_synthesis_step`.
pub fn plan_source_synthesis_step(
    request: &str,
    target: &str,
    residual: &str,
    messages: &[ChatMessage],
    tool_names: &[&str],
) -> Option<AgenticPlan> {
    if target.is_empty() {
        return None;
    }
    let write_tool = tool_for(tool_names, Capability::Write)?;
    let sources = synthesis_sources(residual);
    if sources.is_empty() {
        return None;
    }
    if !is_requirements_deliverable(request) {
        return None;
    }
    let progress = Progress::scan(messages);
    let mut contents = Vec::new();
    for path in &sources {
        let observation = progress.source_read_for(path)?;
        if observation.error.is_some() || observation.source.is_none() {
            return None;
        }
        contents.push(observation.source.clone().unwrap_or_default());
    }
    let requirements = derive_requirements(&contents);
    if requirements.is_empty() {
        return None;
    }
    Some(plan_one(write_tool, write_arguments(target, &render_requirements(&requirements))))
}
