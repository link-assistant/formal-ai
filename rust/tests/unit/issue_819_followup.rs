//! Follow-up regressions for issue #819 report multiselect.

use formal_ai::agentic_coding::{AgenticPlan, PlannedToolCall, plan_chat_step};
use formal_ai::protocol::{ChatMessage, ToolCall};
use serde_json::Value;
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;

fn one_call(messages: &[ChatMessage], tools: &[&str]) -> PlannedToolCall {
    let Some(AgenticPlan::ToolCalls(calls)) = plan_chat_step(messages, tools) else {
        panic!("expected a tool call");
    };
    assert_eq!(calls.len(), 1);
    calls.into_iter().next().unwrap()
}

fn arguments(call: &PlannedToolCall) -> Value {
    serde_json::from_str(&call.arguments).expect("tool arguments are JSON")
}

/// The shell command of the next planned report step.
fn plan_command(messages: &[ChatMessage]) -> (PlannedToolCall, String) {
    let call = one_call(messages, &["request_user_input", "bash"]);
    assert_eq!(call.tool, "bash");
    let command = arguments(&call)["command"]
        .as_str()
        .expect("shell command")
        .to_owned();
    (call, command)
}

/// Append the planned call and its result, the way a harness would.
fn record_result(messages: &mut Vec<ChatMessage>, call: PlannedToolCall, output: &str) {
    let id = format!("report_{}", messages.len());
    messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
        id.clone(),
        call.tool,
        call.arguments,
    )]));
    messages.push(ChatMessage::tool_result(id, "bash", output));
}

/// Plan the next report command and feed its result back into the transcript.
///
/// #839 §8 retired the "single combined command": every selected destination is
/// its own executable step now, so the planner only reaches the next one once
/// the previous command has answered.
fn next_command(messages: &mut Vec<ChatMessage>, output: &str) -> String {
    let (call, command) = plan_command(messages);
    record_result(messages, call, output);
    command
}

#[test]
fn local_find_without_matches_is_explained_in_every_supported_language() {
    let cases = [
        // language: "en"
        (
            "Find willow-archive folder on my desktop",
            "willow-archive was not found after exact, substring, and nearby-name checks within ${FORMAL_AI_DESKTOP_DIR:-$HOME/Desktop}. No wider location was searched.",
        ),
        (
            "Найди папку willow-archive на моём рабочем столе",
            "willow-archive не найден после точной проверки, поиска по части имени и проверки близких имён в ${FORMAL_AI_DESKTOP_DIR:-$HOME/Desktop}. За пределами этой области поиск не выполнялся.",
        ),
        (
            "मेरे डेस्कटॉप पर willow-archive फ़ोल्डर खोजें",
            "${FORMAL_AI_DESKTOP_DIR:-$HOME/Desktop} में सटीक, आंशिक और निकटतम नाम की जाँच के बाद willow-archive नहीं मिला। इसके बाहर खोज नहीं की गई।",
        ),
        (
            "在我的桌面上查找 willow-archive 文件夹",
            "在 ${FORMAL_AI_DESKTOP_DIR:-$HOME/Desktop} 内完成精确、子串和近似名称检查后仍未找到 willow-archive。未搜索更大的范围。",
        ),
    ];
    for (prompt, expected) in cases {
        for empty_result in [
            r#"{"output":"","exit_code":0}"#,
            "(no output)",
            "(Bash completed with no output)",
        ] {
            let mut messages = vec![ChatMessage::user(prompt)];
            for stage in ["exact_empty", "substring_empty", "inventory_empty"] {
                let find = one_call(&messages, &["bash", "websearch"]);
                assert_eq!(find.tool, "bash");
                messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
                    stage.to_owned(),
                    find.tool,
                    find.arguments,
                )]));
                messages.push(ChatMessage::tool_result(stage, "bash", empty_result));
            }

            let Some(AgenticPlan::Final(answer)) =
                plan_chat_step(&messages, &["bash", "websearch"])
            else {
                panic!("empty find result should produce a final explanation");
            };
            assert_eq!(answer, expected, "prompt={prompt}");
            let lower = answer.to_ascii_lowercase();
            assert!(!lower.contains("without output"), "{answer}");
            assert!(!lower.contains("(no output)"), "{answer}");
        }
    }
}

#[test]
fn opencode_report_destination_question_allows_multiple_selections() {
    let call = one_call(
        &[ChatMessage::user("Report this problem")],
        &["question", "bash"],
    );
    assert_eq!(call.tool, "question");
    let args = arguments(&call);
    assert_eq!(args["questions"][0]["multiple"], true, "{args}");
}

#[test]
fn codex_report_destination_question_offers_three_single_choice_presets() {
    let call = one_call(
        &[ChatMessage::user("Report this problem")],
        &["request_user_input", "bash"],
    );
    assert_eq!(call.tool, "request_user_input");
    let args = arguments(&call);
    let question = &args["questions"][0];
    assert_eq!(question["multiple"], false, "{args}");
    assert_eq!(question["multiSelect"], false, "{args}");
    assert_eq!(question["options"].as_array().unwrap().len(), 3, "{args}");
}

/// Claude Code's AskUserQuestion reads `multiSelect`, not OpenCode's
/// `multiple`; without it the "Select one or more" question rendered as a
/// single-choice picker (issue #1632).
#[test]
fn claude_report_destination_question_is_multi_select() {
    let call = one_call(
        &[ChatMessage::user("Report this problem")],
        &["AskUserQuestion", "Bash"],
    );
    assert_eq!(call.tool, "AskUserQuestion");
    let args = arguments(&call);
    assert_eq!(args["questions"][0]["multiSelect"], true, "{args}");
    assert!(
        args["questions"][0]["options"]
            .as_array()
            .is_some_and(|options| options.len() >= 2),
        "{args}"
    );
}

/// Every selected destination is fulfilled, one executable step at a time.
///
/// Until #839 all three were packed into one `set -eu` line sharing a single
/// exit status and a single tool result, so a failed export could hide behind a
/// filed issue. GitHub is planned last, once the exports it describes have run.
#[test]
fn every_selected_report_action_runs_as_its_own_executable_step() {
    let mut messages = vec![
        ChatMessage::user("The local folder search returned no result"),
        ChatMessage::user("Report"),
        ChatMessage::tool_result(
            "choose_reports",
            "request_user_input",
            r#"{"report_target":["Harness log","Server log","GitHub issue"]}"#,
        ),
    ];

    let harness = next_command(&mut messages, "exported");
    assert!(harness.contains("--source harness"), "{harness}");
    assert!(!harness.contains("gh issue create"), "{harness}");

    let server = next_command(&mut messages, "exported");
    assert!(server.contains("--source server"), "{server}");
    assert!(!server.contains("gh issue create"), "{server}");

    let github = next_command(&mut messages, "https://github.com/o/r/issues/1");
    assert!(github.contains("--source both"), "{github}");
    assert!(github.contains("formal-ai report create-issue"), "{github}");

    for command in [&harness, &server, &github] {
        assert!(!command.contains("curl"), "{command}");
    }
}

#[test]
fn narrated_question_tool_call_does_not_end_the_report_flow() {
    let mut messages = vec![
        ChatMessage::user("Report"),
        ChatMessage::assistant_tool_calls_with_content(
            "I'll ask which report destinations to use.",
            vec![ToolCall::function(
                "choose_reports",
                "request_user_input",
                r#"{"questions":[{"multiple":true}]}"#,
            )],
        ),
        ChatMessage::tool_result(
            "choose_reports",
            "request_user_input",
            r#"User selected "Harness log, Server log, GitHub issue"."#,
        ),
    ];

    let harness = next_command(&mut messages, "exported");
    assert!(harness.contains("--source harness"), "{harness}");

    let server = next_command(&mut messages, "exported");
    assert!(server.contains("--source server"), "{server}");

    let github = next_command(&mut messages, "https://github.com/o/r/issues/1");
    assert!(github.contains("formal-ai report create-issue"), "{github}");
}

/// Claude Code returns a multi-select AskUserQuestion answer as one
/// comma-joined string; every chosen destination is still fulfilled (#1632).
#[test]
fn claude_multi_select_answer_runs_every_selected_destination() {
    let mut messages = vec![
        ChatMessage::user("Report"),
        ChatMessage::tool_result(
            "choose_reports",
            "AskUserQuestion",
            r#"User has answered your questions: "What would you like to report? Select one or more."="Harness log, GitHub issue". You can now continue with the user's answers in mind."#,
        ),
    ];

    let harness = next_command(&mut messages, "exported");
    assert!(harness.contains("--source harness"), "{harness}");

    let github = next_command(&mut messages, "https://github.com/o/r/issues/1");
    assert!(github.contains("formal-ai report create-issue"), "{github}");
}

/// The planned steps are not just well-formed strings — they run.
///
/// Each destination is executed on its own and its real stdout is fed back into
/// the transcript, so this covers the full loop: plan, execute, observe, plan
/// the next one. #838 filed an issue whose exports had never been verified.
#[cfg(unix)]
#[test]
fn every_planned_report_step_executes_its_selected_action() {
    let mut messages = vec![
        ChatMessage::user("A local search did not explain its empty result"),
        ChatMessage::user("Report"),
        ChatMessage::tool_result(
            "choose_reports",
            "request_user_input",
            r#"{"report_target":["Harness log","Server log","GitHub issue"]}"#,
        ),
    ];
    let root = std::env::temp_dir().join(format!(
        "formal-ai-issue-819-multiselect-{}",
        std::process::id()
    ));
    let bin = root.join("bin");
    std::fs::create_dir_all(&bin).expect("fake bin");
    let capture = root.join("actions.log");
    for (name, script) in [
        (
            "formal-ai",
            r#"#!/bin/sh
printf 'formal-ai %s\n' "$*" >> "$REPORT_CAPTURE"
if [ "$1 $2" = "report create-issue" ]; then exec gh issue create; fi
save=
while [ "$#" -gt 0 ]; do
  if [ "$1" = "--save" ]; then save=1; fi
  shift
done
[ -n "$save" ] || exit 2
printf '/tmp/formal-ai-export.fake/formal-ai-harness-latest.lino\n'
"#,
        ),
        (
            "gh",
            r#"#!/bin/sh
printf 'gh %s\n' "$*" >> "$REPORT_CAPTURE"
if [ "$1 $2" = "issue create" ]; then
  printf 'https://github.com/link-assistant/formal-ai/issues/99999\n'
fi
"#,
        ),
    ] {
        let path = bin.join(name);
        std::fs::write(&path, script).expect("fake executable");
        let mut permissions = std::fs::metadata(&path).unwrap().permissions();
        permissions.set_mode(0o755);
        std::fs::set_permissions(path, permissions).unwrap();
    }
    let path = format!(
        "{}:{}",
        bin.display(),
        std::env::var("PATH").unwrap_or_default()
    );
    let mut last_stdout = String::new();
    for step in 0..3 {
        let (call, command) = plan_command(&messages);
        let output = std::process::Command::new("bash")
            .args(["-c", &command])
            .current_dir(&root)
            .env("PATH", &path)
            .env("REPORT_CAPTURE", &capture)
            .output()
            .expect("execute report step");
        assert!(
            output.status.success(),
            "step {step} ({command}) failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        // The planner reads back what the command really printed, so a step
        // that produced nothing cannot be narrated as a success.
        last_stdout = String::from_utf8_lossy(&output.stdout).into_owned();
        record_result(&mut messages, call, &last_stdout);
    }

    let actions = std::fs::read_to_string(&capture).expect("action capture");
    assert!(actions.contains("formal-ai context export"), "{actions}");
    assert!(actions.contains("--source harness"), "{actions}");
    assert!(actions.contains("--source server"), "{actions}");
    assert!(actions.contains("--source both"), "{actions}");
    assert!(
        actions.contains("formal-ai report create-issue"),
        "{actions}"
    );
    assert!(actions.contains("gh issue create"), "{actions}");
    assert!(last_stdout.contains("/issues/99999"), "{last_stdout}");
    std::fs::remove_dir_all(root).expect("remove report fixture");
}
