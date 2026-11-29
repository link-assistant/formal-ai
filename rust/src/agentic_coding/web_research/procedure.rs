//! Client-side research for a how-to procedure the solver could not verify
//! (issue #1654).
//!
//! The solver's own lookup can fail where the client's tools still work: the
//! server may run offline, behind a proxy, or with a read-only cache. Ending
//! the turn with "I could not verify any steps" while the client advertises a
//! web search was the regression the issue reported, so the unverified reply
//! hands the procedure to the client's search and fetch tools. Claude Code
//! defers those tools behind its loader, so the loader is called first.

use super::*;

/// The solver's reply when its own procedure lookup found no verified steps.
const UNVERIFIED_PROCEDURE_LINK: &str = "response:procedural_how_to";
/// The evidence link that names the task the solver recognised.
const PROCEDURE_REQUEST_LINK: &str = "procedural_how_to:request:";
/// Claude Code defers `WebSearch` and `WebFetch` behind this loader.
const DEFERRED_TOOL_LOADER: &str = "ToolSearch";
const DEFERRED_WEB_TOOLS_QUERY: &str = "select:WebSearch,WebFetch";
/// A procedure answer needs at least this many steps before research stops.
const MINIMUM_PROCEDURE_STEPS: usize = 2;
const MAXIMUM_PROCEDURE_STEPS: usize = 10;
const MAXIMUM_PROCEDURE_STEP_CHARACTERS: usize = 300;

/// Research an unverified how-to procedure with the client's own web tools.
///
/// `tool_names` are the client-executable tools: a hosted tool (Codex
/// `web_search`) is never run by the client and must be excluded by the
/// caller. Returns `None` when the answer is not an unverified procedure,
/// when the client has no way to search, or when the research is spent
/// without a page that lists steps — the solver's own honest reply stands.
#[must_use]
pub(crate) fn plan_unverified_procedure_research(
    messages: &[ChatMessage],
    tool_names: &[&str],
    symbolic_answer: &crate::engine_answer::SymbolicAnswer,
) -> Option<AgenticPlan> {
    if symbolic_answer.intent != "procedural_how_to"
        || !symbolic_answer
            .evidence_links
            .iter()
            .any(|link| link == UNVERIFIED_PROCEDURE_LINK)
    {
        return None;
    }
    let task = crate::protocol::latest_user_request(messages)?;
    let query = trim_question_punctuation(&task);
    if query.is_empty() {
        return None;
    }
    if tool_for(tool_names, Capability::Search).is_none() {
        return plan_deferred_web_tools(messages, tool_names);
    }
    let progress = Progress::scan(messages);
    if progress
        .latest_failure()
        .is_some_and(|failure| failure.capability == Capability::Search)
    {
        return None;
    }
    let language = crate::language::detect(&task).slug();
    let subject = procedure_subject(symbolic_answer).unwrap_or_else(|| query.clone());
    if let Some(read) = procedure_answer(
        &query,
        &subject,
        language,
        &progress,
        MINIMUM_PROCEDURE_STEPS,
    ) {
        return Some(AgenticPlan::Final(read));
    }
    let step = plan_web_research_step(messages, tool_names, &query, false);
    if !matches!(step, Some(AgenticPlan::Final(_))) {
        return step;
    }
    // The research is spent: answer from whatever page gave steps, or keep the
    // solver's own honest reply rather than a snippet in another language.
    procedure_answer(&query, &subject, language, &progress, 1).map(AgenticPlan::Final)
}

/// Whether this turn's tool calls are all web research (or the deferred
/// loader of web tools), so the next round belongs to
/// [`plan_unverified_procedure_research`] rather than to a generic
/// continuation that would echo the loader's output or answer with an
/// unlocalized snippet.
#[must_use]
pub(crate) fn researching_procedure(messages: &[ChatMessage]) -> bool {
    let start = super::super::planner::evidence_window_start(messages);
    let mut calls = messages[start.min(messages.len())..]
        .iter()
        .flat_map(|message| message.tool_calls.iter())
        .peekable();
    calls.peek().is_some()
        && calls.all(|call| {
            let name = call.function.name.as_str();
            name == DEFERRED_TOOL_LOADER
                || matches!(
                    super::super::planner::tool_capability(name),
                    Some(Capability::Search | Capability::Fetch)
                )
        })
}

/// Load deferred web tools once per turn.
fn plan_deferred_web_tools(messages: &[ChatMessage], tool_names: &[&str]) -> Option<AgenticPlan> {
    if !tool_names.contains(&DEFERRED_TOOL_LOADER) {
        return None;
    }
    let start = super::super::planner::evidence_window_start(messages);
    let called = messages[start.min(messages.len())..].iter().any(|message| {
        message
            .tool_calls
            .iter()
            .any(|call| call.function.name == DEFERRED_TOOL_LOADER)
    });
    (!called).then(|| {
        plan_one(
            DEFERRED_TOOL_LOADER,
            json!({ "query": DEFERRED_WEB_TOOLS_QUERY, "max_results": 2 }).to_string(),
        )
    })
}

/// The task the solver itself recognised.
fn procedure_subject(symbolic_answer: &crate::engine_answer::SymbolicAnswer) -> Option<String> {
    symbolic_answer
        .evidence_links
        .iter()
        .find_map(|link| link.strip_prefix(PROCEDURE_REQUEST_LINK))
        .map(str::trim)
        .filter(|subject| !subject.is_empty())
        .map(str::to_owned)
}

/// Numbered steps from the first fetched page that yields `minimum` of them,
/// under the seeded heading of the dialog language, citing only that page.
fn procedure_answer(
    query: &str,
    subject: &str,
    language: &str,
    progress: &Progress,
    minimum: usize,
) -> Option<String> {
    progress.fetched_pages.iter().find_map(|(url, evidence)| {
        let steps = procedure_steps(query, evidence.trim());
        if steps.len() < minimum {
            return None;
        }
        let heading = seed::localized_response("how_to_guide_heading", language)
            .unwrap_or_default()
            .replace("{task}", subject);
        let numbered = steps
            .iter()
            .enumerate()
            .map(|(index, text)| format!("{}. {text}", index + 1))
            .collect::<Vec<_>>()
            .join("\n");
        let sources =
            seed::localized_response("how_to_guide_sources_heading", language).unwrap_or_default();
        Some(
            [heading, numbered, format!("{sources}\n- {url}")]
                .into_iter()
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join("\n\n"),
        )
    })
}

/// The page's own numbered list, else its relevant sentences.
fn procedure_steps(query: &str, evidence: &str) -> Vec<String> {
    let listed = numbered_items(evidence);
    let steps = if listed.len() >= MINIMUM_PROCEDURE_STEPS {
        listed
    } else {
        crate::summarization::formalize(&extract_answer(query, evidence))
            .into_iter()
            .map(|statement| statement.text.trim().to_owned())
            .collect()
    };
    steps
        .into_iter()
        .filter(|text| !text.is_empty())
        .take(MAXIMUM_PROCEDURE_STEPS)
        .map(|text| truncate_chars(&text, MAXIMUM_PROCEDURE_STEP_CHARACTERS))
        .collect()
}

static LIST_MARKER: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
    regex::Regex::new(r"(^|\s)([0-9]{1,2})[.)]\s+").expect("list marker pattern compiles")
});

/// The items of a list numbered 1, 2, 3, ... in the order they appear.
fn numbered_items(text: &str) -> Vec<String> {
    let mut markers: Vec<(usize, usize)> = Vec::new();
    for captures in LIST_MARKER.captures_iter(text) {
        let (Some(whole), Some(lead), Some(number)) =
            (captures.get(0), captures.get(1), captures.get(2))
        else {
            continue;
        };
        if number.as_str().parse::<usize>().ok() != Some(markers.len() + 1) {
            continue;
        }
        markers.push((whole.start() + lead.len(), whole.end()));
    }
    markers
        .iter()
        .enumerate()
        .map(|(index, &(_, start))| {
            let end = markers.get(index + 1).map_or(text.len(), |&(next, _)| next);
            let item = &text[start..end];
            let paragraph = item.find("\n\n").map_or(item, |at| &item[..at]);
            paragraph.split_whitespace().collect::<Vec<_>>().join(" ")
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::numbered_items;

    #[test]
    fn numbered_items_reads_an_inline_list_in_order() {
        let items = numbered_items("intro 1. first 2) second 13 steps 3. third");
        assert_eq!(items, ["first", "second 13 steps", "third"]);
    }
}
