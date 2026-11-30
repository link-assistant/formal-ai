//! Issue #1668 (shot 07): Codex takes one question per `request_user_input`
//! call (the single-select fallback), so the report flow asks in rounds, and
//! every round repeated "Задам пару коротких вопросов, чтобы всё сделать
//! правильно." Only the first question round of a user turn says it now.
//! Twin of `rust/tests/web/issue-1668/question-rounds.test.mjs`.

use formal_ai::protocol::{ChatCompletionRequest, ChatMessage};
use formal_ai::{SolverConfig, UniversalSolver, create_chat_completion_with_solver};

const PROMPT: &str = "Отправь отчёт об ошибке";
const INTRO: &str = "Задам пару коротких вопросов, чтобы всё сделать правильно.";

fn step(messages: &serde_json::Value) -> ChatMessage {
    let tools: Vec<serde_json::Value> = ["request_user_input", "exec_command"]
        .iter()
        .map(|name| {
            serde_json::json!({"type": "function", "function": {"name": name, "parameters": {"type": "object"}}})
        })
        .collect();
    let request: ChatCompletionRequest = serde_json::from_value(serde_json::json!({
        "model": "formal-ai",
        "messages": messages,
        "tools": tools,
    }))
    .unwrap();
    let solver = UniversalSolver::new(SolverConfig {
        agent_mode: true,
        ..SolverConfig::default()
    });
    create_chat_completion_with_solver(&request, &solver).choices[0]
        .message
        .clone()
}

#[test]
fn a_later_question_round_repeats_no_intro() {
    let mut messages = vec![serde_json::json!({"role": "user", "content": PROMPT})];
    let first = step(&serde_json::Value::Array(messages.clone()));
    assert_eq!(first.content.plain_text(), INTRO);
    let [ask] = first.tool_calls.as_slice() else {
        panic!("one question call: {first:?}");
    };
    assert_eq!(ask.function.name, "request_user_input");
    let arguments: serde_json::Value = serde_json::from_str(&ask.function.arguments).unwrap();
    let question = &arguments["questions"][0];
    let label = question["options"][0]["label"].as_str().unwrap();
    let id = question["id"].as_str().unwrap();
    messages.push(serde_json::json!({
        "role": "assistant",
        "content": INTRO,
        "tool_calls": [{"id": ask.id, "type": "function", "function": {"name": ask.function.name, "arguments": ask.function.arguments}}],
    }));
    messages.push(serde_json::json!({
        "role": "tool",
        "tool_call_id": ask.id,
        "name": "request_user_input",
        "content": serde_json::json!({"answers": {id: {"answers": [label]}}}).to_string(),
    }));
    let second = step(&serde_json::Value::Array(messages));
    assert_eq!(second.content.plain_text(), "", "{second:?}");
    assert_eq!(second.tool_calls[0].function.name, "request_user_input");
}
