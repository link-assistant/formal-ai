//! Confirm and execute agentic report requests with complete context (#822).

use std::fmt::Write as _;

use serde_json::json;

use super::planner::{AgenticPlan, Capability, Progress, plan_one, tool_for};
use crate::engine::normalize_prompt;
use crate::issue_report::{ReportTurn, TitleSettings, issue_title};
use crate::portable_string_contracts::quote_shell_word as shell_quote;
use crate::protocol::{ChatMessage, MessageContent, system_prompt_text};
use crate::{language, seed};

const REPORT_SUBMIT_COMMAND: &str = "formal-ai report create-issue";
const CONTEXT_EXPORT_COMMAND: &str = "formal-ai context export";
const CONTEXT_LEARN_COMMAND: &str = "formal-ai context learn";
const REPOSITORY_FLAG: &str = " --repo ";
const CONTEXT_SESSION_FLAG: &str = " --session ";
const SOURCE_FLAG: &str = " --source ";
/// Makes `context export` pick a surviving directory outside the CWD (#945)
/// and print the saved path, so the export is one readable command (#1654).
const SAVE_FLAG: &str = " --save";
const SEPARATE_CONTEXT_LINKS_FLAG: &str = " --separate-context-links";
const SURFACE_FLAG: &str = " --surface ";
const TITLE_FLAG: &str = " --title ";
/// Surface recorded in the report body's User Context section.
const AGENTIC_SURFACE: &str = "agentic-cli";
/// Session argument that makes the CLI resolve the live harness session.
const LATEST_SESSION: &str = "latest";
const LANGUAGES: [&str; 5] = ["en", "ru", "hi", "zh", "es"];
const TARGET_QUESTION: &str = "agentic_report_target_question";
const CONTENTS_QUESTION: &str = "agentic_report_contents_question";
const TARGET_PRESETS: &str = "agentic-report-target-presets";
const TARGET_PRESET_QUESTION: &str = "agentic-report-target-preset-question";
/// Question tools that accept one answer from at most three options.
const SINGLE_CHOICE_QUESTION_TOOLS: [&str; 1] = ["request_user_input"];
/// Client receipt lines that describe the tool call rather than its result.
const RECEIPT_NOISE_PREFIXES: &str = "report-issue-receipt-noise-prefixes";
const SANDBOX_DENIAL_MARKERS: &str = "report-issue-sandbox-denial-markers";
/// Shell diagnostics for a program that is not on `PATH` (bash, dash, zsh).
const MISSING_COMMAND_MARKERS: &str = "report-issue-missing-command-markers";
const FAILURE_DETAIL_LINES: usize = 3;
const FAILURE_DETAIL_CHARS: usize = 240;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ReportTarget {
    HarnessLog,
    ServerLog,
    GithubIssue,
    FormalAi,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ReportContents {
    Both,
    Harness,
    Server,
}

/// Continue the report flow for clients that send no callable tools.
pub(crate) fn plan_text_report_flow(messages: &[ChatMessage]) -> Option<AgenticPlan> {
    let system = system_prompt_text(messages);
    let marker = config("aider-whole-file-format");
    if marker.is_empty() || !system.contains(&marker) {
        return plan_report_flow(messages, &[]);
    }
    let notices = config("aider-report-injected-file-notices");
    let acknowledgment = config("aider-injected-acknowledgment");
    let mut conversation = Vec::with_capacity(messages.len());
    let mut messages = messages.iter().peekable();
    while let Some(message) = messages.next() {
        if !message.role.eq_ignore_ascii_case("user") {
            conversation.push(message.clone());
            continue;
        }
        let text = message
            .content
            .user_request_text_without_system_echo(&system);
        if notices.lines().any(|prefix| text.starts_with(prefix))
            && !acknowledgment.is_empty()
            && messages.peek().is_some_and(|next| {
                next.role.eq_ignore_ascii_case("assistant")
                    && next.content.plain_text().starts_with(&acknowledgment)
            })
        {
            messages.next();
        } else {
            let mut message = message.clone();
            message.content = MessageContent::Text(text);
            conversation.push(message);
        }
    }
    plan_report_flow(&conversation, &[])
}

/// Continue a report confirmation/execution flow, or return `None` when the
/// conversation has no active report request.
pub(super) fn plan_report_flow(
    messages: &[ChatMessage],
    tool_names: &[&str],
) -> Option<AgenticPlan> {
    let report_index = messages.iter().rposition(|message| {
        message.role.eq_ignore_ascii_case("user")
            && is_report_intent(&message.content.user_request_text())
    })?;
    // A completed report remains in long-running agentic histories. Do not let
    // it hijack later unrelated requests after the assistant acknowledged it.
    // Responses and Gemini can put narration and its call in separate messages.
    if messages
        .iter()
        .enumerate()
        .skip(report_index + 1)
        .any(|(index, message)| {
            message.role.eq_ignore_ascii_case("assistant")
                && message.tool_calls.is_empty()
                && messages
                    .get(index + 1)
                    .is_none_or(|next| next.tool_calls.is_empty())
                && !message.content.plain_text().trim().is_empty()
                && !is_report_question(&message.content.plain_text())
        })
    {
        return None;
    }
    let report_prompt = messages[report_index].content.user_request_text();
    let language = language::detect(&report_prompt).slug();
    let choices = messages
        .iter()
        .enumerate()
        .skip(report_index + 1)
        .filter(|(_, message)| {
            message.role.eq_ignore_ascii_case("user") || message.role.eq_ignore_ascii_case("tool")
        });
    let targets = choices.clone().find_map(|(index, message)| {
        let targets = parse_targets(message, &messages[index - 1], language);
        (!targets.is_empty()).then_some((targets, index))
    });

    // A question tool that already answered without a usable choice (Codex
    // `exec` rejects `request_user_input`) must not be asked again: the
    // numbered question ends the turn instead of looping (issue #1654).
    let unusable_answer = |after: usize| {
        choices
            .clone()
            .any(|(index, message)| index > after && message.role.eq_ignore_ascii_case("tool"))
    };
    let Some((targets, target_index)) = targets else {
        let question_tools: &[&str] = if unusable_answer(report_index) {
            &[]
        } else {
            tool_names
        };
        return Some(ask_or_render(
            question_tools,
            language,
            "report_target",
            TARGET_QUESTION,
            "agentic_report_target_options",
            true,
        ));
    };

    let explicit_contents = choices
        .clone()
        .filter(|(index, _)| *index > target_index)
        .find_map(|(index, message)| parse_contents(message, &messages[index - 1], language));
    let selected_harness = targets.contains(&ReportTarget::HarnessLog);
    let selected_server = targets.contains(&ReportTarget::ServerLog);
    let inferred_contents = match (selected_harness, selected_server) {
        (true, true) => Some(ReportContents::Both),
        (true, false) => Some(ReportContents::Harness),
        (false, true) => Some(ReportContents::Server),
        (false, false) => None,
    };
    let contents = explicit_contents.or(inferred_contents);
    if targets.contains(&ReportTarget::GithubIssue) && contents.is_none() {
        let question_tools: &[&str] = if unusable_answer(target_index) {
            &[]
        } else {
            tool_names
        };
        return Some(ask_or_render(
            question_tools,
            language,
            "report_contents",
            CONTENTS_QUESTION,
            "agentic_report_contents_options",
            false,
        ));
    }

    // Earlier harness commands are part of the context being reported, not the
    // execution of this confirmation flow. Injected reminders after the
    // receipt also do not start a new turn.
    let report_turns: Vec<_> = messages[report_index + 1..]
        .iter()
        .filter(|message| {
            !message.role.eq_ignore_ascii_case("user")
                || !message.content.user_request_text().is_empty()
        })
        .cloned()
        .collect();
    let progress = Progress::scan(&report_turns);
    let dialog_id = dialog_id();
    let commands = commands_for_targets(
        &targets,
        contents.unwrap_or(ReportContents::Both),
        messages,
        report_index,
        &dialog_id,
    );
    // One destination per command, so a failed export cannot be hidden behind a
    // filed issue. The turn is only finished once every command has answered.
    let Some(command) = commands.get(progress.run_outputs.len()) else {
        return Some(AgenticPlan::Final(report_finished(
            &targets,
            &progress.run_outputs,
            language,
        )));
    };
    if let Some(tool) = tool_for(tool_names, Capability::Run) {
        // Reporting needs the network and the Formal AI log directory, which a
        // read-only client sandbox denies (issue #1654: Codex `mktemp` and the
        // log directory both failed with `Operation not permitted`). Clients
        // whose run tool declares `sandbox_permissions` ask the user once with
        // the localized reason; schema projection drops both members for
        // clients that do not declare them.
        return Some(plan_one(
            tool,
            json!({
                "command": command,
                "sandbox_permissions": "require_escalated",
                "justification": localized("agentic-report-escalation-justification", language),
            })
            .to_string(),
        ));
    }
    if dialog_id == LATEST_SESSION {
        return Some(AgenticPlan::Final(render(
            "issue-report-session-missing",
            &[],
        )));
    }
    let actions = commands[progress.run_outputs.len()..]
        .iter()
        .map(|command| command.replace('\n', "; "))
        .collect::<Vec<_>>()
        .join("\n\n");
    Some(AgenticPlan::Final(render(
        "issue-report-manual",
        &[("commands", &actions)],
    )))
}

fn ask_or_render(
    tool_names: &[&str],
    language: &str,
    id: &str,
    question_intent: &str,
    options_intent: &str,
    multiple: bool,
) -> AgenticPlan {
    if let Some(tool) = tool_for(tool_names, Capability::AskUser) {
        // Codex `request_user_input` is single-choice with at most three
        // options (issue #1654), so a multi-choice question offers presets
        // whose labels still name the original options.
        let single_choice = SINGLE_CHOICE_QUESTION_TOOLS.contains(&tool);
        let (question_intent, options_intent, multiple) = if single_choice && multiple {
            (TARGET_PRESET_QUESTION, TARGET_PRESETS, false)
        } else {
            (question_intent, options_intent, multiple)
        };
        let question = localized(question_intent, language);
        let options = localized_options(options_intent, language);
        let options = options
            .iter()
            .map(|(label, description)| {
                json!({
                    "label": label,
                    "description": description,
                })
            })
            .collect::<Vec<_>>();
        return plan_one(
            tool,
            json!({
                "questions": [{
                    "header": localized("agentic-report-question-header", language),
                    "id": id,
                    "question": question,
                    "options": options,
                    // OpenCode's `question` reads `multiple`; Claude Code's
                    // AskUserQuestion reads `multiSelect` (issue #1632). Each
                    // client ignores the other's field.
                    "multiple": multiple,
                    "multiSelect": multiple,
                }]
            })
            .to_string(),
        );
    }

    let options = localized_options(options_intent, language);
    let mut text = localized(question_intent, language);
    // Preserve every choice and description within clients' concise output limits.
    text.push('\n');
    for (index, (label, description)) in options.iter().enumerate() {
        if index > 0 {
            text.push_str("  ");
        }
        let _ = write!(text, "{}. {label} — {description}", index + 1);
    }
    AgenticPlan::Final(text)
}

fn localized(intent: &str, language: &str) -> String {
    seed::localized_response(intent, language).unwrap_or_default()
}

fn localized_options(intent: &str, language: &str) -> Vec<(String, String)> {
    seed::response_values_for(intent, language)
        .or_else(|| seed::response_values_for(intent, "en"))
        .unwrap_or_default()
        .as_chunks::<2>()
        .0
        .iter()
        .map(|[label, value]| (label.clone(), value.clone()))
        .collect()
}

fn is_report_question(text: &str) -> bool {
    LANGUAGES.into_iter().any(|language| {
        [TARGET_QUESTION, CONTENTS_QUESTION]
            .into_iter()
            .any(|intent| text.contains(&localized(intent, language)))
    })
}

fn parse_targets(
    message: &ChatMessage,
    previous: &ChatMessage,
    language: &str,
) -> Vec<ReportTarget> {
    let matches = option_matcher(
        message,
        previous,
        &localized(TARGET_QUESTION, language),
        "agentic_report_target_options",
        true,
    );
    [
        (ReportTarget::HarnessLog, 0, "harness_log"),
        (ReportTarget::ServerLog, 1, "server_log"),
        (ReportTarget::GithubIssue, 2, "github_issue"),
        (ReportTarget::FormalAi, 3, "formal_ai"),
    ]
    .into_iter()
    .filter_map(|(target, option_index, machine_value)| {
        matches(option_index, machine_value).then_some(target)
    })
    .collect()
}

fn parse_contents(
    message: &ChatMessage,
    previous: &ChatMessage,
    language: &str,
) -> Option<ReportContents> {
    let matches = option_matcher(
        message,
        previous,
        &localized(CONTENTS_QUESTION, language),
        "agentic_report_contents_options",
        false,
    );
    if matches(0, "both_logs") {
        return Some(ReportContents::Both);
    }
    if matches(1, "harness_log") {
        return Some(ReportContents::Harness);
    }
    matches(2, "server_log").then_some(ReportContents::Server)
}

fn option_matcher(
    message: &ChatMessage,
    previous: &ChatMessage,
    question: &str,
    intent: &'static str,
    multiple: bool,
) -> impl Fn(usize, &str) -> bool + use<> {
    let user = message.role.eq_ignore_ascii_case("user");
    let text = if user {
        message.content.user_request_text()
    } else {
        message.content.plain_text()
    };
    let answers = if user && multiple {
        text.split(',').map(normalize_prompt).collect::<Vec<_>>()
    } else {
        vec![normalize_prompt(&text)]
    };
    let numbered = user
        && previous.role.eq_ignore_ascii_case("assistant")
        && previous
            .content
            .plain_text()
            .trim_start()
            .starts_with(&format!("{question}\n1. "));
    move |index, value| {
        let matches = |option: &str| {
            let option = normalize_prompt(option);
            answers.iter().any(|answer| {
                if user {
                    *answer == option
                } else {
                    answer.contains(&option)
                }
            })
        };
        matches(value)
            || (numbered && matches(&(index + 1).to_string()))
            || LANGUAGES.into_iter().any(|language| {
                localized_options(intent, language)
                    .get(index)
                    .is_some_and(|(label, _)| matches(label))
            })
    }
}

/// Whether `task` asks to report/file an issue. Paths and identifiers are left
/// out first: `cli_report_form.rs` and `GITHUB_URL_LIMIT` are no report verb
/// and subject (issue #1668).
pub(super) fn is_report_intent(task: &str) -> bool {
    let lexicon = seed::lexicon();
    let whole = normalize_prompt(task);
    let task = language::prose_words(task);
    let (document_intent, residue) = report_document_intent(lexicon, &normalize_prompt(&task));
    if document_intent {
        return true;
    }
    let normalized = normalize_prompt(&residue);
    let action = lexicon.mentions_role(seed::ROLE_AGENT_ACTION_REPORT_VERB, &normalized);
    let bare_action = lexicon
        .words_for_role(seed::ROLE_AGENT_ACTION_REPORT_VERB)
        .iter()
        // A bare verb counts only when it is the whole prompt: "Create
        // sample.txt" leaves "create" once its path is cut out, yet asks for
        // a file.
        .any(|word| normalize_prompt(word) == whole);
    bare_action
        || (action
            && lexicon.mentions_role(seed::ROLE_AGENT_ACTION_REPORT_SUBJECT, &normalized)
            && report_action_governs_subject(lexicon, &normalized))
}

/// Widest gap, in characters, between a verb and the report document it governs.
const REPORT_DOCUMENT_GAP: usize = 12;

/// Issue #1668: "Составь отчёт об ошибке", "Отчёт об ошибке", "बग रिपोर्ट
/// बनाओ" name the report document. The document phrase is a noun, so it is
/// cut out of the prompt (the returned residue) before the verb/subject rule
/// runs; otherwise "What is a bug report?" would read "report" as the verb.
/// The document alone, or governed by a compose/send/report verb at most
/// [`REPORT_DOCUMENT_GAP`] characters before it (or ending the prompt right
/// after it, for verb-final languages), asks for a Formal AI bug report.
fn report_document_intent(lexicon: &seed::Lexicon, normalized: &str) -> (bool, String) {
    let chars: Vec<char> = normalized.chars().collect();
    let spaced = chars.iter().any(|character| character.is_whitespace());
    let occurrences = |role: &str| {
        let mut found = Vec::new();
        for word in lexicon.words_for_role(role) {
            let word: Vec<char> = normalize_prompt(&word).chars().collect();
            if word.is_empty() {
                continue;
            }
            for (start, window) in chars.windows(word.len()).enumerate() {
                let end = start + word.len();
                let bounded = !spaced
                    || ((start == 0 || chars[start - 1].is_whitespace())
                        && (end == chars.len() || chars[end].is_whitespace()));
                if bounded && window == word.as_slice() {
                    found.push((start, end));
                }
            }
        }
        found
    };
    let documents = occurrences(seed::ROLE_AGENT_ACTION_REPORT_DOCUMENT);
    if documents.is_empty() {
        return (false, normalized.to_owned());
    }
    let inside = |index: usize| {
        documents
            .iter()
            .any(|&(start, end)| (start..end).contains(&index))
    };
    let residue: String = chars
        .iter()
        .enumerate()
        .map(|(index, &character)| if inside(index) { ' ' } else { character })
        .collect();
    let verbs = [
        seed::ROLE_AGENT_ACTION_REPORT_VERB,
        seed::ROLE_AGENT_ACTION_REPORT_COMPOSE_VERB,
    ]
    .into_iter()
    .flat_map(occurrences)
    .filter(|&(start, end)| !(start..end).any(inside))
    .collect::<Vec<_>>();
    let governed = documents.iter().any(|&(document_start, document_end)| {
        verbs.iter().any(|&(verb_start, verb_end)| {
            (verb_end <= document_start && document_start - verb_end <= REPORT_DOCUMENT_GAP)
                || (verb_start >= document_end
                    && verb_start - document_end <= REPORT_DOCUMENT_GAP
                    && verb_end == chars.len())
        })
    });
    (governed || residue.trim().is_empty(), residue)
}

/// Give chat surfaces without exportable sessions the Formal AI issue form.
pub(crate) fn issue_form_for_prompt(prompt: &str) -> Option<String> {
    is_report_intent(prompt).then(|| {
        let instruction = localized(
            "agentic-report-open-issue-form",
            language::detect(prompt).slug(),
        );
        let url = format!("https://github.com/{}/issues/new", formal_ai_repo());
        format!("{instruction}\n{url}")
    })
}

fn report_action_governs_subject(lexicon: &seed::Lexicon, normalized: &str) -> bool {
    let padded = format!(" {normalized} ");
    let matches_for = |role| {
        lexicon
            .words_for_role(role)
            .iter()
            .filter_map(|word| {
                let word = normalize_prompt(word);
                padded
                    .find(&format!(" {word} "))
                    .or_else(|| {
                        (!normalized.contains(char::is_whitespace))
                            .then(|| normalized.find(&word))
                            .flatten()
                    })
                    .map(|position| (position, word))
            })
            .collect::<Vec<_>>()
    };
    let actions = matches_for(seed::ROLE_AGENT_ACTION_REPORT_VERB);
    let subjects = matches_for(seed::ROLE_AGENT_ACTION_REPORT_SUBJECT);
    let ambiguous_actions = [
        seed::ROLE_FILE_WRITE_ACTION_CUE,
        seed::ROLE_FILE_WRITE_TARGET_CUE,
    ]
    .into_iter()
    .flat_map(|role| lexicon.words_for_role(role))
    .map(|word| normalize_prompt(&word))
    .collect::<Vec<_>>();

    actions.iter().any(|(action_position, action)| {
        subjects.iter().any(|(subject_position, _)| {
            let distance = action_position.abs_diff(*subject_position);
            let natural_order = action_position < subject_position;
            if ambiguous_actions
                .iter()
                .any(|candidate| candidate == action)
            {
                natural_order && distance <= 16
            } else {
                distance <= 32
            }
        })
    })
}

/// One shell script per destination, GitHub last.
///
/// #838 packed every destination into one `set -eu` line, so the exports and
/// the filing shared a single exit status and a single tool result: whichever
/// step failed, the narration reported what the *last* one printed. Separate
/// commands keep each destination's output attributable, and filing last means
/// the issue is only created once the exports it describes have succeeded.
fn commands_for_targets(
    targets: &[ReportTarget],
    contents: ReportContents,
    messages: &[ChatMessage],
    report_index: usize,
    dialog_id: &str,
) -> Vec<String> {
    execution_order(targets)
        .iter()
        .map(|target| command_for(*target, contents, messages, report_index, dialog_id))
        .collect()
}

/// The order the targets' commands run in: the GitHub issue last, so a filed
/// issue can quote exports that already succeeded.
///
/// `report_finished` pairs each command's output with the target that produced
/// it, so both must read this one function -- pairing against the caller's
/// order would name the wrong destination in a failure (issue #1105, RC7).
fn execution_order(targets: &[ReportTarget]) -> Vec<ReportTarget> {
    let mut ordered = targets.to_vec();
    ordered.sort_by_key(|target| usize::from(*target == ReportTarget::GithubIssue));
    ordered
}

fn command_for(
    target: ReportTarget,
    contents: ReportContents,
    messages: &[ChatMessage],
    report_index: usize,
    dialog_id: &str,
) -> String {
    match target {
        ReportTarget::GithubIssue => github_command(contents, messages, report_index, dialog_id),
        ReportTarget::HarnessLog => export_command(dialog_id, ReportContents::Harness),
        ReportTarget::ServerLog => export_command(dialog_id, ReportContents::Server),
        ReportTarget::FormalAi => learning_command(dialog_id),
    }
}

/// Export a session log into a surviving directory outside the CWD (#945).
///
/// Issue #1654: the harness shows this command to the user before it runs, and
/// the old `set -eu` / `command -v` / `mktemp` / `printf` script was unreadable.
/// `--save` makes the CLI create the export directory and print the saved
/// path itself, so the whole destination is one `formal-ai` command.
fn export_command(dialog_id: &str, contents: ReportContents) -> String {
    let mut command = CONTEXT_EXPORT_COMMAND.to_owned();
    command.push_str(CONTEXT_SESSION_FLAG);
    command.push_str(&shell_quote(dialog_id));
    command.push_str(SOURCE_FLAG);
    command.push_str(source_name(contents));
    command.push_str(SAVE_FLAG);
    command
}

fn learning_command(dialog_id: &str) -> String {
    let mut command = CONTEXT_LEARN_COMMAND.to_owned();
    command.push_str(CONTEXT_SESSION_FLAG);
    command.push_str(&shell_quote(dialog_id));
    command
}

pub(super) fn report_command_intent(command: &str) -> Option<&'static str> {
    for line in command.lines() {
        if line
            .strip_prefix(REPORT_SUBMIT_COMMAND)
            .is_some_and(|arguments| arguments.starts_with(CONTEXT_SESSION_FLAG))
        {
            return Some("agentic-action-report-github");
        }
        if line
            .strip_prefix(CONTEXT_LEARN_COMMAND)
            .is_some_and(|arguments| arguments.starts_with(CONTEXT_SESSION_FLAG))
        {
            return Some("agentic-action-report-learn");
        }
        if let Some((source, _)) = line
            .strip_prefix(CONTEXT_EXPORT_COMMAND)
            .and_then(|arguments| arguments.strip_prefix(CONTEXT_SESSION_FLAG))
            .and_then(|arguments| arguments.split_once(SOURCE_FLAG))
            .and_then(|(_, source)| source.split_once(SAVE_FLAG))
        {
            match source {
                "harness" => return Some("agentic-action-report-harness"),
                "server" => return Some("agentic-action-report-server"),
                _ => {}
            }
        }
    }
    None
}

/// A named local CLI action owns preparation and one bounded GitHub mutation.
/// Its explicit create-issue name remains visible to the host approval layer.
fn github_command(
    contents: ReportContents,
    messages: &[ChatMessage],
    report_index: usize,
    dialog_id: &str,
) -> String {
    let mut command = REPORT_SUBMIT_COMMAND.to_owned();
    command.push_str(CONTEXT_SESSION_FLAG);
    command.push_str(&shell_quote(dialog_id));
    command.push_str(SOURCE_FLAG);
    command.push_str(source_name(contents));
    command.push_str(SURFACE_FLAG);
    command.push_str(AGENTIC_SURFACE);
    command.push_str(REPOSITORY_FLAG);
    command.push_str(&shell_quote(&formal_ai_repo()));
    command.push_str(TITLE_FLAG);
    command.push_str(&shell_quote(&report_title(messages, report_index)));
    if contents == ReportContents::Both {
        command.push_str(SEPARATE_CONTEXT_LINKS_FLAG);
    }
    command
}

/// The destination a failed command was reporting to, named in the answer.
fn target_label(target: ReportTarget, language: &str) -> String {
    let index = match target {
        ReportTarget::HarnessLog => 0,
        ReportTarget::ServerLog => 1,
        ReportTarget::GithubIssue => 2,
        ReportTarget::FormalAi => 3,
    };
    seed::response_values_for("agentic-report-target-labels", language)
        .or_else(|| seed::response_values_for("agentic-report-target-labels", "en"))
        .and_then(|labels| labels.get(index).cloned())
        .unwrap_or_default()
}

const fn source_name(contents: ReportContents) -> &'static str {
    match contents {
        ReportContents::Both => "both",
        ReportContents::Harness => "harness",
        ReportContents::Server => "server",
    }
}

/// The session to export.
///
/// Until #839 this was an FNV hash of the conversation's first user message, so
/// #838 asked for `dialog_a57762f1eb61e809` while the session it meant was
/// `ses_06ac01b87ffeW5XnFmtYE8Amil`, and any two conversations that opened with
/// the same sentence asked for the same export. The request being served
/// carries the real id in `x-formal-ai-dialog-id`; when it does not, `latest`
/// makes the CLI resolve the session this shell is actually inside.
fn dialog_id() -> String {
    crate::dialog_log::current_dialog_id()
        .map(|id| id.trim().to_owned())
        .filter(|id| !id.is_empty())
        .unwrap_or_else(|| LATEST_SESSION.to_owned())
}

fn report_title(messages: &[ChatMessage], report_index: usize) -> String {
    issue_title(
        &title_turns(messages, report_index),
        &TitleSettings::from_seed(),
    )
}

/// The user turns the title convention may quote (#839, §4).
///
/// Only the turn that opened *this* report flow is marked report-invoking: an
/// earlier report request that the agent already answered is part of the story
/// being reported, which is why issue #826's title ends with `Зарепорти баг`.
fn title_turns(messages: &[ChatMessage], report_index: usize) -> Vec<ReportTurn> {
    messages[..=report_index]
        .iter()
        .enumerate()
        .filter(|(_, message)| message.role.eq_ignore_ascii_case("user"))
        .map(|(index, message)| ReportTurn {
            report_invoking: index == report_index,
            ..ReportTurn::new(message.role.as_str(), message.content.user_request_text())
        })
        .collect()
}

/// Narrate what the destinations reported, over every command that ran.
fn report_finished(targets: &[ReportTarget], run_outputs: &[String], language: &str) -> String {
    let mut failures = Vec::new();
    let mut created = None;
    let mut github_failed = false;
    let mut sandbox_blocked = false;
    let mut command_missing = false;
    let mut prefilled = None;
    let prefix = format!("https://github.com/{}/issues/", formal_ai_repo());
    let form_prefix = format!("{prefix}new?");
    for (target, raw) in execution_order(targets).into_iter().zip(run_outputs) {
        let payload = super::tool_result::observed_payload(raw).unwrap_or_default();
        let failed = payload.trim().is_empty()
            || super::tool_result::step_outcome(raw) == super::tool_result::StepOutcome::Failed
            || super::tool_result::step_outcome(&payload)
                == super::tool_result::StepOutcome::Failed;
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

fn formal_ai_repo() -> String {
    config("repository")
}

fn config(key: &str) -> String {
    seed::agent_info_value(key).unwrap_or_else(|| key.to_owned())
}

fn render(key: &str, values: &[(&str, &str)]) -> String {
    values.iter().fold(config(key), |text, (name, value)| {
        text.replace(&format!("{{{name}}}"), value)
    })
}
