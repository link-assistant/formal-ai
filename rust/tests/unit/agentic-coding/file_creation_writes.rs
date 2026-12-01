//! Regression coverage for issue #681 — a natural-language *file-creation* request
//! must emit a `write` `tool_call` on the target, never a `read` on the (nonexistent)
//! file it is being asked to create.
//!
//! The umbrella issue is #680 ("no `tool_call` at all"); this issue is the distinct
//! *wrong-tool* correctness bug: a `write`/`create`/`save`/`generate` request was
//! being routed to the file-read recipe because the read-intent classifier matched
//! the word "content" in *"with the content …"* and the read recipe was consulted
//! before the write path.

use formal_ai::agentic_coding::general_planner::compose_general_change_plan;
use formal_ai::agentic_coding::{AgenticPlan, PlannedToolCall, plan_chat_step, run_agentic_task};
use formal_ai::protocol::ChatMessage;

use crate::observed_plan_event;

fn single_call(messages: &[ChatMessage], tools: &[&str]) -> PlannedToolCall {
    let prompt = messages[0].content.plain_text();
    observed_plan_event::before_target(&prompt, tools).1
}

fn arguments(call: &PlannedToolCall) -> serde_json::Value {
    serde_json::from_str(&call.arguments).expect("tool arguments should be JSON")
}

/// The exact reproduction from the issue: both `write` and `read` are advertised,
/// and the request is a file-creation. The planner must pick `write`, targeting the
/// requested path with the requested content — never `read`.
#[test]
fn file_creation_request_emits_write_not_read() {
    let messages = vec![ChatMessage::user(
        "Create a file named hello.txt with the content hello world",
    )];
    let tools = ["write", "read"];
    let call = single_call(&messages, &tools);
    assert_eq!(
        call.tool, "write",
        "a file-creation request must route to the write tool, not read"
    );
    let args = arguments(&call);
    // Named auxiliary I/O has completed; this is the requested target write.
    let path_str = &call.arguments;
    assert!(
        path_str.contains("hello.txt"),
        "write arguments must reference the target: {args}"
    );
    assert_eq!(args["path"], "hello.txt");
    assert_eq!(args["content"], "hello world");
}

/// The write intent must win even when only a `read` tool is advertised: the planner
/// must not emit a `read` `tool_call` against the file it was asked to create. It is
/// acceptable to decline (no write tool available), but never to misroute to read.
#[test]
fn file_creation_never_routes_to_read_even_when_only_read_is_advertised() {
    let messages = vec![ChatMessage::user(
        "Create a file named hello.txt with the content hello world",
    )];
    let tools = ["read"];
    match plan_chat_step(&messages, &tools) {
        Some(AgenticPlan::ToolCalls(calls)) => {
            for call in calls {
                assert_ne!(
                    call.tool, "read",
                    "must never read the file it was asked to create"
                );
            }
        }
        // Declining (no write tool) or a prose final answer is acceptable.
        Some(AgenticPlan::Final(_)) | None => {}
    }
}

/// The write path itself must recognise the "named …" + "with the content …"
/// phrasing so a `write` tool advertised alone still creates the file.
#[test]
fn general_change_plan_handles_named_and_with_the_content_phrasing() {
    let plan =
        compose_general_change_plan("Create a file named hello.txt with the content hello world")
            .expect("write plan for the issue's phrasing");
    assert_eq!(plan.target, "hello.txt");
    assert_eq!(plan.content, "hello world");
}

/// Generality: a spread of create/write/save/generate phrasings, each with a
/// different filename and content, must all route to `write` and carry the target.
#[test]
fn diverse_write_phrasings_all_route_to_write() {
    let cases = [
        (
            "Create a file named notes.txt with the content first draft",
            "notes.txt",
            "first draft",
        ),
        (
            "Save a file called report.md with the text quarterly summary",
            "report.md",
            "quarterly summary",
        ),
        (
            "Write hello.py saying print('hi')",
            "hello.py",
            "print('hi')",
        ),
        (
            "Generate a file named data.json containing {\"ok\": true}",
            "data.json",
            "{\"ok\": true}",
        ),
    ];
    for (prompt, target, content) in cases {
        let plan = compose_general_change_plan(prompt)
            .unwrap_or_else(|| panic!("write plan expected for {prompt:?}"));
        assert_eq!(plan.target, target, "target for {prompt:?}");
        assert_eq!(plan.content, content, "content for {prompt:?}");

        let messages = vec![ChatMessage::user(prompt)];
        let call = single_call(&messages, &["write", "read"]);
        assert_eq!(call.tool, "write", "{prompt:?} must route to write");
    }
}

/// Whole-task end-to-end: driving the full agentic loop for the issue's exact
/// request writes the target file with the requested content and never reads the
/// absent target. Auxiliary event reads preserve prior history. This is the behaviour the issue reported as broken ("finishes with
/// `File not found` and writes nothing").
#[test]
fn file_creation_end_to_end_writes_the_target_and_never_reads_the_absent_target() {
    let outcome = run_agentic_task("Create a file named hello.txt with the content hello world")
        .expect("workspace");
    assert!(!outcome.hit_turn_cap, "loop should complete: {outcome:?}");

    let tools: Vec<&str> = outcome
        .steps
        .iter()
        .map(|step| step.tool.as_str())
        .collect();
    let names_target = |arguments: &str| {
        serde_json::from_str::<serde_json::Value>(arguments).is_ok_and(|args| {
            ["path", "filePath", "file_path"]
                .iter()
                .any(|key| args[*key] == "hello.txt")
        })
    };
    let target_write = outcome
        .steps
        .iter()
        .position(|step| step.tool == "write_file" && names_target(&step.arguments))
        .expect("the exclusive target write is observed");
    assert!(
        !outcome.steps[..target_write].iter().any(|step| {
            (step.tool == "read" || step.tool == "read_file") && names_target(&step.arguments)
        }),
        "the absent target must not be read before its write: {tools:?}"
    );
    let verification = outcome.steps[target_write + 1..]
        .iter()
        .find(|step| {
            (step.tool == "read" || step.tool == "read_file") && names_target(&step.arguments)
        })
        .expect("fresh target read after the actual write");
    assert_eq!(
        verification.result,
        formal_ai::agentic_coding::tool_result::complete_owned_source_read_frame("hello world"),
        "verification must preserve the complete actual target bytes"
    );
    assert!(
        tools.iter().any(|tool| tool == &"write_file"),
        "the target must be created with a write: {tools:?}"
    );

    // The requested target is written with the requested content.
    let wrote_target = outcome.steps.iter().any(|step| {
        step.tool == "write_file"
            && step.arguments.contains("hello.txt")
            && step.arguments.contains("hello world")
    });
    assert!(
        wrote_target,
        "hello.txt must be written with its content: {outcome:?}"
    );

    // The verification step reads the freshly-written file back and sees the content.
    assert!(
        outcome
            .steps
            .iter()
            .any(|step| step.result.contains("hello world")),
        "verification should observe the written content: {outcome:?}"
    );
}

#[test]
fn explicit_literal_payloads_preserve_adjacent_terminal_marks() {
    for (prompt, bytes) in [
        (
            "Create file status.txt containing exactly: symbols #!?",
            "symbols #!?",
        ),
        (
            "Create file status.txt containing exactly: café？",
            "café？",
        ),
        (
            "Create file status.txt containing exactly: ready।",
            "ready।",
        ),
    ] {
        let plan = compose_general_change_plan(prompt).expect("literal plan");
        assert_eq!(plan.content, bytes);
        let (_, call) =
            observed_plan_event::before_target(prompt, &["read_file", "write_file", "run_command"]);
        assert_eq!(arguments(&call)["content"], bytes);
    }
}

/// Issue #1668: "Create a file sum.mjs with a function sum that returns the
/// sum of a and b." wrote the sentence itself into `sum.mjs`. Unquoted content
/// that starts with a code construct describes code still to be written; content
/// a content noun introduces is stored as stated. Twin of the create-module case
/// in rust/tests/web/issue-1668/sub-agent-tasks.test.mjs.
#[test]
fn a_described_function_is_no_literal_file_content() {
    for prompt in [
        "Create a file sum.mjs with a function sum that returns the sum of a and b.",
        "Создай файл sum.mjs с функцией sum, которая возвращает сумму a и b.",
        "Crea el archivo sum.mjs con una función sum que devuelve la suma de a y b.",
    ] {
        assert!(compose_general_change_plan(prompt).is_none(), "{prompt}");
        let messages = vec![ChatMessage::user(prompt)];
        if let Some(AgenticPlan::ToolCalls(calls)) = plan_chat_step(
            &messages,
            &["bash", "edit", "grep", "list", "read", "write"],
        ) {
            assert!(calls.iter().all(|call| call.tool != "write"), "{prompt}");
        }
    }
    for (prompt, content) in [
        (
            "Create a file notes.md with the text a function sum that returns a sum.",
            "a function sum that returns a sum.",
        ),
        ("Create hello.txt with hello world", "hello world"),
        // A quoted payload is the text to store, even when it starts with a
        // code construct (PR #1188 dogfood).
        ("Write 'function f() {}' to f.js", "function f() {}"),
    ] {
        let plan = compose_general_change_plan(prompt).expect("literal plan");
        assert_eq!(plan.content, content, "{prompt}");
    }
}
