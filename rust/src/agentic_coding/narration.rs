//! User-visible explanations emitted immediately before agentic tool calls.

use serde_json::Value;

use super::capability_router::classify_tool;
use super::planner::Capability;
use super::planner::PlannedToolCall;

/// The narration for `calls` in a turn whose earlier steps already called
/// the `earlier` tools: a question round after another one in the same turn
/// says nothing, so a client that takes one question per call (the Codex
/// single-select fallback) does not hear "Let me ask you a few questions"
/// before every question (issue #1668). Mirrors `turnActionNarration`.
#[must_use]
pub fn turn_action_narration<'tool>(
    prompt: &str,
    calls: &[PlannedToolCall],
    earlier: impl IntoIterator<Item = &'tool str>,
) -> String {
    let asks = |tool: &str| classify_tool(tool) == Some(Capability::AskUser);
    let repeated_round =
        calls.first().is_some_and(|call| asks(call.tool.as_str())) && earlier.into_iter().any(asks);
    if repeated_round {
        String::new()
    } else {
        tool_action_narration(prompt, calls)
    }
}

/// Render a concise, localized explanation for an imminent agentic action.
///
/// Natural language stays in the seed catalog. The planner selects the concrete
/// tool; this layer classifies it into a capability and picks a natural, spoken
/// sentence for that capability. It never echoes the raw command that will run —
/// `OpenCode` already prints the command itself when the step executes, so the
/// narration only needs to say, in plain words, *what* it is about to do and
/// *why* (issue #819).
pub fn tool_action_narration(prompt: &str, calls: &[PlannedToolCall]) -> String {
    const TARGET_SLOT: &str = concat!("{", "target", "}");
    const SUBJECT_SLOT: &str = concat!("{", "subject", "}");

    let language = crate::language::detect(prompt).slug();
    let Some(first) = calls.first() else {
        return String::new();
    };
    let capability = classify_tool(&first.tool);

    // A local filesystem lookup gets a location-aware, command-free sentence
    // ("Let me look on your Desktop for …") built from the same extraction the
    // `find` command builder uses, so narration and action always agree.
    if capability == Some(Capability::Run) {
        let command = super::tool_result::command_argument(&first.arguments);
        if let Some(intent) = command
            .as_deref()
            .and_then(super::report_issue::report_command_intent)
        {
            return localized(intent, language).unwrap_or_default();
        }
        if let Some(found) = super::local_search::narration_for(prompt)
            && let Some(template) = localized(&found.intent, language)
        {
            return template.replace(SUBJECT_SLOT, found.subject.trim());
        }
        if let Some(intent) = program_command_intent(prompt, &first.arguments) {
            return localized(intent, language).unwrap_or_default();
        }
        if let Some(action) = command.as_deref().and_then(shell_action_name) {
            return localized("agentic-action-run-program-name", language)
                .unwrap_or_default()
                .replace(TARGET_SLOT, &action);
        }
    }

    let intent = capability.map_or("agentic_action_generic", capability_intent);
    let template = localized(intent, language).unwrap_or_default();
    let target = tool_action_target(&first.arguments);
    template.replace(TARGET_SLOT, &target)
}

/// Show a known subcommand when available and keep operands out of narration.
fn shell_action_name(command: &str) -> Option<String> {
    let mut words = command.split_whitespace();
    let program = words.next()?.rsplit('/').next()?;
    let valid = program.len() <= 48
        && program
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        && program
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.'));
    if !valid {
        return None;
    }
    let words: Vec<_> = std::iter::once(program).chain(words.take(2)).collect();
    let known = crate::seed::shell_intent_vocabulary();
    for count in (2..=words.len()).rev() {
        let action = words[..count].join(" ");
        if known.intents.iter().any(|intent| intent.command == action) {
            return Some(action);
        }
    }
    Some(program.to_owned())
}

/// The seed intent that carries the natural sentence for a capability.
///
/// Capabilities that share a spoken shape reuse one sentence: fetching and
/// reading both "open" a resource, and every write-like capability "updates" a
/// file. Capabilities whose sentence would otherwise expose the raw command
/// (`Run`) or take no target (`AskUser`) map to argument-free phrasings.
const fn capability_intent(capability: Capability) -> &'static str {
    match capability {
        Capability::Search => "agentic_action_search",
        Capability::Fetch | Capability::Read | Capability::ReadMany => "agentic_action_read",
        Capability::Grep => "agentic_action_search_code",
        Capability::Write | Capability::Edit | Capability::MultiEdit => "agentic_action_edit",
        Capability::Run => "agentic_action_run",
        Capability::AskUser => "agentic_action_ask_user",
        Capability::Glob | Capability::ListDir | Capability::Todo | Capability::Subagent => {
            "agentic_action_generic"
        }
    }
}

/// Look up `intent` in the requested language, falling back to English so a
/// missing translation still yields a sentence rather than silence.
fn localized(intent: &str, language: &str) -> Option<String> {
    crate::seed::localized_response(intent, language)
}

/// Give typed program recipe commands their own spoken action. The language
/// catalog is the authority for which command checks/compiles a program and
/// which command executes it, so unrelated shell calls retain generic
/// narration and no command spelling is hardcoded here.
fn program_command_intent(prompt: &str, arguments: &str) -> Option<&'static str> {
    let normalized = prompt.to_lowercase();
    let task = crate::coding::program_task_by_alias(&normalized)?;
    let catalog = crate::coding::program_language_by_alias(&normalized)?;
    // Issue #1165 R1165-6: a pair the documentation route answers runs with
    // the commands its documented program binds.
    let language =
        crate::coding::program_spec(task.slug, catalog.slug).map_or(catalog, |spec| spec.language);
    let command = super::tool_result::command_argument(arguments)?;
    if language.execution.check_command.as_deref() == Some(command.as_str()) {
        Some("agentic_action_compile_program")
    } else if *language.execution.run_command == *command {
        Some("agentic_action_run_program")
    } else {
        None
    }
}

fn tool_action_target(arguments: &str) -> String {
    const TARGET_FIELDS: &[&str] = &[
        "url",
        "query",
        "path",
        "file_path",
        "filePath",
        "command",
        "prompt",
        "pattern",
        "target",
        "title",
        "name",
    ];

    fn first_text(value: &Value) -> Option<&str> {
        match value {
            Value::String(text) if !text.trim().is_empty() => Some(text),
            Value::Array(values) => values.iter().find_map(first_text),
            Value::Object(values) => TARGET_FIELDS
                .iter()
                .find_map(|field| values.get(*field).and_then(first_text))
                .or_else(|| values.values().find_map(first_text)),
            _ => None,
        }
    }

    let parsed = serde_json::from_str::<Value>(arguments).ok();
    let target = parsed
        .as_ref()
        .and_then(first_text)
        .unwrap_or(arguments)
        .trim();
    let mut shortened = target.chars().take(160).collect::<String>();
    if target.chars().count() > 160 {
        shortened.push('…');
    }
    shortened
}
