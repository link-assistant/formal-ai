//! Regression coverage for issue #822: complete agentic report context.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use formal_ai::agentic_coding::{AgenticPlan, plan_chat_step};
use formal_ai::dialog_log::write_dialog_exchange;
use formal_ai::json_lino::json_to_lino;
use formal_ai::protocol::{ChatMessage, ToolCall};
use formal_ai::server::handle_api_request;
use links_notation::parse_lino as parse_canonical_lino;
use serde_json::{Value, json};

fn isolated_directory(test_name: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock after Unix epoch")
        .as_nanos();
    std::env::temp_dir().join(format!(
        "formal-ai-issue-822-{}-{test_name}-{nonce}",
        std::process::id()
    ))
}

fn one_call(
    messages: &[ChatMessage],
    tools: &[&str],
) -> formal_ai::agentic_coding::PlannedToolCall {
    let Some(AgenticPlan::ToolCalls(calls)) = plan_chat_step(messages, tools) else {
        panic!(
            "expected one tool call, got {:?}",
            plan_chat_step(messages, tools)
        );
    };
    assert_eq!(calls.len(), 1);
    calls.into_iter().next().unwrap()
}

fn arguments(call: &formal_ai::agentic_coding::PlannedToolCall) -> Value {
    serde_json::from_str(&call.arguments).expect("tool arguments are JSON")
}

#[test]
fn report_asks_what_the_user_wants_before_collecting_any_context() {
    let messages = vec![
        ChatMessage::user("The tool result was ignored"),
        ChatMessage::assistant("I could not determine that."),
        ChatMessage::user("Report"),
    ];

    let call = one_call(&messages, &["request_user_input", "bash"]);
    assert_eq!(call.tool, "request_user_input");
    let args = arguments(&call);
    let labels = args["questions"][0]["options"]
        .as_array()
        .expect("report choices")
        .iter()
        .filter_map(|option| option["label"].as_str())
        .collect::<Vec<_>>()
        .join(" | ")
        .to_ascii_lowercase();
    for choice in ["harness log", "server log", "github issue", "formal ai"] {
        assert!(labels.contains(choice), "missing {choice:?} in {labels:?}");
    }
    assert!(!call.arguments.contains("gh issue create"));
    assert!(!call.arguments.contains("curl"));
}

#[test]
fn report_uses_a_plain_question_when_no_structured_question_tool_exists() {
    let messages = vec![ChatMessage::user("Report")];
    let Some(AgenticPlan::Final(question)) = plan_chat_step(&messages, &["bash"]) else {
        panic!("report should pause for a plain-text choice");
    };
    let lower = question.to_ascii_lowercase();
    for choice in ["harness log", "server log", "github issue", "formal ai"] {
        assert!(lower.contains(choice), "missing {choice:?} in {question:?}");
    }
    assert!(!question.contains("gh issue create"));
}

#[test]
fn github_report_asks_which_logs_to_include_before_filing() {
    let mut messages = vec![ChatMessage::user("Report this issue")];
    let first = one_call(&messages, &["request_user_input", "bash"]);
    messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
        "report_choice_1".to_owned(),
        first.tool.clone(),
        first.arguments,
    )]));
    messages.push(ChatMessage::tool_result(
        "report_choice_1",
        "request_user_input",
        r#"{"report_target":"github_issue"}"#,
    ));

    let second = one_call(&messages, &["request_user_input", "bash"]);
    assert_eq!(second.tool, "request_user_input");
    let serialized = second.arguments.to_ascii_lowercase();
    assert!(serialized.contains("harness"), "{serialized}");
    assert!(serialized.contains("server"), "{serialized}");
    assert!(serialized.contains("both"), "{serialized}");
    assert!(serialized.contains("trim"), "{serialized}");
    assert!(serialized.contains("link"), "{serialized}");
    assert!(!serialized.contains("gh issue create"));
}

#[test]
fn confirmed_github_report_fetches_complete_lino_context_after_both_questions() {
    let mut messages = vec![
        ChatMessage::user("Run the failing reproduction"),
        ChatMessage::assistant_tool_calls(vec![ToolCall::function(
            "old_run".to_owned(),
            "bash".to_owned(),
            r#"{"command":"false"}"#.to_owned(),
        )]),
        ChatMessage::tool_result("old_run", "bash", "exit status 1"),
        ChatMessage::user("Report issue"),
    ];
    messages.push(ChatMessage::tool_result(
        "choose_target",
        "request_user_input",
        r#"{"report_target":"github_issue"}"#,
    ));
    messages.push(ChatMessage::tool_result(
        "choose_contents",
        "request_user_input",
        r#"{"report_contents":"both_logs"}"#,
    ));

    let call = one_call(&messages, &["request_user_input", "bash"]);
    assert_eq!(call.tool, "bash");
    let command = arguments(&call)["command"].as_str().unwrap().to_owned();
    // The named CLI action prepares complete context in a private directory,
    // then submits one bounded issue mutation without a compound shell script.
    assert!(
        command.starts_with("formal-ai report create-issue "),
        "{command}"
    );
    assert!(command.contains("--source both"), "{command}");
    assert!(command.contains("--separate-context-links"), "{command}");
    assert!(
        command.contains("--repo 'link-assistant/formal-ai'"),
        "{command}"
    );
    assert!(!command.contains("mktemp"), "{command}");
    // #839 §2.3: byte-offset truncation cut Links Notation mid-record, so no
    // step may slice the context on its way into the body.
    assert!(!command.contains("tail -c"), "{command}");
    assert!(!command.contains("head -c"), "{command}");
    assert!(!command.contains("sed '1d'"), "{command}");
    assert!(!command.contains("exit status 1"), "{command}");
}

#[test]
fn harness_export_waits_for_confirmation_and_ignores_prior_run_results() {
    let messages = vec![
        ChatMessage::user("Try a command"),
        ChatMessage::assistant_tool_calls(vec![ToolCall::function(
            "old_run".to_owned(),
            "bash".to_owned(),
            r#"{"command":"pwd"}"#.to_owned(),
        )]),
        ChatMessage::tool_result("old_run", "bash", "/workspace"),
        ChatMessage::user("Report"),
        ChatMessage::user("Harness log"),
    ];
    let call = one_call(&messages, &["request_user_input", "bash"]);
    let command = arguments(&call)["command"].as_str().unwrap().to_owned();
    // Issue #1654: the export is one readable command the user can approve at
    // a glance, not a `set -eu` / `command -v` / `mktemp` / `printf` script.
    assert_eq!(
        command,
        "formal-ai context export --session 'latest' --source harness --save"
    );
}

#[test]
fn server_log_confirmation_exports_only_the_matching_server_log() {
    let messages = vec![
        ChatMessage::user("A server response was incomplete"),
        ChatMessage::user("Report"),
        ChatMessage::user("Server log"),
    ];
    let call = one_call(&messages, &["request_user_input", "bash"]);
    let command = arguments(&call)["command"].as_str().unwrap().to_owned();
    assert!(command.contains("formal-ai context export"), "{command}");
    assert!(command.contains("--source server"), "{command}");
    assert!(!command.contains("gh issue create"), "{command}");
}

#[test]
fn formal_ai_confirmation_submits_the_matching_context_for_learning() {
    let messages = vec![
        ChatMessage::user("The answer omitted a required field"),
        ChatMessage::user("Report"),
        ChatMessage::user("Report to Formal AI"),
    ];
    let call = one_call(&messages, &["request_user_input", "bash"]);
    let command = arguments(&call)["command"].as_str().unwrap().to_owned();
    assert!(command.contains("formal-ai context learn"), "{command}");
    assert!(command.contains("--session"), "{command}");
    assert!(!command.contains("gh issue create"), "{command}");
}

#[test]
fn report_confirmation_is_available_in_every_supported_language() {
    let english = ("Report this problem", "en");
    for (prompt, language) in [
        english,
        ("Сообщи об этой проблеме", "ru"),
        ("इस समस्या की रिपोर्ट करें", "hi"),
        ("报告这个问题", "zh"),
    ] {
        let call = one_call(&[ChatMessage::user(prompt)], &["question", "bash"]);
        assert_eq!(
            call.tool, "question",
            "language={language}, prompt={prompt:?}"
        );
        assert!(
            call.arguments.contains("report_target"),
            "language={language}, prompt={prompt:?}"
        );
    }
}

#[test]
fn generic_json_to_lino_uses_native_sequences_and_lossless_safe_scalars() {
    let source = json!({
        "messages": [
            {"role": "user", "content": "scheme:value\r\nnext\tcell"},
            {"role": "assistant", "content": "both 'single' and \"double\""}
        ],
        "parts": [
            {"type": "tool-call", "arguments": {"path": "a:b"}},
            {"type": "tool-result", "content": "complete"}
        ],
        "unsafe:key": {"space key": "preserved"}
    });
    let lino = json_to_lino(&source);

    assert_eq!(lino.matches("  message\n").count(), 2, "{lino}");
    assert_eq!(lino.matches("  part\n").count(), 2, "{lino}");
    assert!(!lino.contains("entry"), "{lino}");
    assert!(lino.contains("\"scheme:value\\r\\nnext\\tcell\""), "{lino}");
    assert!(lino.contains("\"a:b\""), "{lino}");
    assert!(lino.contains("b64:"), "{lino}");
    assert!(lino.contains("name \"unsafe:key\""), "{lino}");
    assert!(lino.contains("name \"space key\""), "{lino}");
    assert!(!lino.contains("messages 0"), "{lino}");
    assert!(!lino.contains("parts 0"), "{lino}");
    parse_canonical_lino(&lino).expect("generic export must satisfy the canonical grammar");
}

/// Run `body` with `variables` set in the process environment, then put the
/// environment back the way it was.
///
/// Edition 2024 made `std::env::set_var` unsafe, and it is right to: `cargo
/// test` runs these tests on threads that share one environment, so a test
/// that sets a variable is writing into every other test's world. This crate
/// forbids unsafe code, so the override is scoped by `temp-env` instead —
/// whose reentrant lock is held for the closure and is what now serialises the
/// two tests below, in place of the mutex this file used to keep by hand.
fn with_environment<R>(variables: &[(&str, PathBuf)], body: impl FnOnce() -> R) -> R {
    let scoped: Vec<(&str, Option<&Path>)> = variables
        .iter()
        .map(|(name, value)| (*name, Some(value.as_path())))
        .collect();
    temp_env::with_vars(scoped, body)
}

#[test]
fn conversation_api_returns_full_transcript_server_logs_and_metadata_as_lino_by_default() {
    let directory = isolated_directory("conversation-api");
    with_environment(&[("FORMAL_AI_DIALOG_LOG_DIR", directory.clone())], || {
        let headers = [("X-Formal-AI-Dialog-ID", "issue-822-full-context")];
        let request = json!({
            "model": "formal-ai",
            "messages": [
                {"role": "user", "content": "Use every turn"},
                {"role": "assistant", "content": null, "tool_calls": [{
                    "id": "call_1",
                    "type": "function",
                    "function": {"name": "bash", "arguments": "{\\\"command\\\":\\\"printf secret\\\"}"}
                }]},
                {"role": "tool", "tool_call_id": "call_1", "content": "secret-tool-output"}
            ]
        })
        .to_string();
        let path = write_dialog_exchange(
            &directory,
            "POST",
            "/v1/chat/completions",
            &headers,
            &request,
            200,
            "application/json",
            r#"{"id":"response_1","choices":[]}"#,
        )
        .expect("dialog log");
        let dialog_id = path.file_stem().unwrap().to_str().unwrap();
        assert_eq!(dialog_id, "issue-822-full-context");

        let lino = handle_api_request(
            "GET",
            &format!("/api/formal-ai/v1/conversations/{dialog_id}"),
            "",
        );
        assert_eq!(lino.status_code, 200, "{}", lino.body);
        assert_eq!(lino.content_type, "text/plain");
        for expected in [
            "conversation",
            "metadata",
            "message",
            "tool_calls",
            "secret-tool-output",
            "server_logs",
            "response_1",
        ] {
            assert!(
                lino.body.contains(expected),
                "missing {expected:?}: {}",
                lino.body
            );
        }
        parse_canonical_lino(&lino.body).expect("conversation export must be canonical LiNo");

        let json_response = handle_api_request(
            "GET",
            &format!("/api/formal-ai/v1/conversations/{dialog_id}?format=json"),
            "",
        );
        assert_eq!(json_response.status_code, 200, "{}", json_response.body);
        assert_eq!(json_response.content_type, "application/json");
        let exported: Value = serde_json::from_str(&json_response.body).expect("JSON opt-in");
        assert_eq!(exported["metadata"]["dialog_id"], dialog_id);
        assert_eq!(exported["messages"][2]["content"], "secret-tool-output");
        assert_ne!(
            exported["server_logs"].as_array().unwrap().as_slice(),
            [] as [serde_json::Value; 0]
        );

        fs::remove_dir_all(&directory).expect("remove test directory");
    });
}

#[test]
fn conversation_learning_endpoint_stages_structured_server_trace_for_review() {
    let directory = isolated_directory("conversation-learning");
    let memory_path = directory.join("memory.lino");
    with_environment(
        &[
            ("FORMAL_AI_DIALOG_LOG_DIR", directory.clone()),
            ("FORMAL_AI_MEMORY_PATH", memory_path),
        ],
        || {
            let headers = [("X-Formal-AI-Dialog-ID", "issue-822-learning")];
            let request = json!({
                "model": "formal-ai",
                "messages": [{
                    "role": "user",
                    "content": "List the files but sort the results in reverse order"
                }]
            })
            .to_string();
            let response = json!({
            "choices": [],
            "learning_trace": {"events": [
                {"kind": "selected_rule", "payload": "initial unknown reason no_seed_route next try_rule_synthesis"},
                {"kind": "rule_synthesis_candidate", "payload": "rule_synthesis_candidate\n  id reverse_sort_list_files\n  base_task list_files\n  modifier reverse_sort\n  resolved_task list_files_reverse_sort"},
                {"kind": "rule_verification", "payload": "rule_verification\n  fixture list_files_output_order\n  status passed"}
            ]}
        })
        .to_string();
            write_dialog_exchange(
                &directory,
                "POST",
                "/v1/chat/completions",
                &headers,
                &request,
                200,
                "application/json",
                &response,
            )
            .expect("dialog log");

            let staged = handle_api_request(
                "POST",
                "/api/formal-ai/v1/conversations/issue-822-learning/learn",
                "",
            );
            assert_eq!(staged.status_code, 200, "{}", staged.body);
            let body: Value = serde_json::from_str(&staged.body).expect("learning response");
            assert_eq!(body["learning_trace_found"], true);
            assert_eq!(body["rule_proposals"], 1);
            assert_eq!(body["awaiting_human_review"], true);
            assert_eq!(body["promoted"], false, "uploading must not imply approval");
            // Issue #1668: the report is queued for the dreaming thread, which
            // leaves a reviewable record and empties the queue.
            assert_eq!(body["queued_for_dreaming"], true);
            assert_eq!(body["language"], "en");
            let queued = directory.join("memory.dreaming-queue/issue-822-learning.lino");
            assert!(queued.is_file(), "missing {}", queued.display());
            // `drain_reported_conversations` yields to foreground requests,
            // which parallel tests may hold; drain without yielding here.
            let drained = formal_ai::dreaming_runtime::reported_learning::drain(
                &directory.join("memory.lino"),
                || false,
            )
            .expect("drain the dreaming queue");
            assert_eq!(
                drained,
                formal_ai::dreaming_runtime::reported_learning::DrainOutcome {
                    processed: 1,
                    rule_proposals: 1,
                    rejected: 0,
                }
            );
            assert!(!queued.exists());
            let record = fs::read_to_string(directory.join("memory.reported-learning.lino"))
                .expect("reported learning record");
            assert!(
                record.starts_with(
                    "reported_conversation\n  dialog \"issue-822-learning\"\n  learning_trace_found \"true\"\n  self_improvement_run\n"
                ),
                "{record}"
            );

            fs::remove_dir_all(&directory).expect("remove test directory");
        },
    );
}

#[test]
fn opencode_extractor_is_shipped_with_the_crate() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../scripts/opencode-conversation-to-lino.py");
    assert!(path.is_file(), "missing extractor at {}", path.display());
    assert!(
        fs::read_to_string(path)
            .expect("extractor source")
            .contains("mode=ro"),
        "OpenCode SQLite access must be read-only"
    );
}
