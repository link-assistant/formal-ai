//! Issue #1668 G133: the sub-agent task `Create a JavaScript file sum.mjs that
//! exports a function sum(a, b) returning a + b.` names its module before the
//! function. The closed arithmetic declaration owns that frame too, so the
//! planner reads the module, writes the declared function and runs the
//! language's syntax check; `.mjs` is a seeded JavaScript suffix, so the
//! acceptance check discharges the program file. The JS twin is the
//! `create-module (G133)` case of
//! `rust/tests/web/issue-1668/sub-agent-tasks.test.mjs`.

use formal_ai::agentic_coding::task_acceptance::{check_task, specify_task};
use formal_ai::agentic_coding::{AgenticPlan, plan_chat_step};
use formal_ai::protocol::{ChatMessage, ToolCall};
use serde_json::{Value, json};

const TOOLS: [&str; 4] = ["read", "write", "edit", "bash"];
const TASK: &str =
    "Create a JavaScript file sum.mjs that exports a function sum(a, b) returning a + b.";
const SOURCE: &str = "export function sum(a, b) {\n  return a + b;\n}\n";

/// The tools `prompt` calls with their arguments, and the final answer.
fn drive(prompt: &str) -> (Vec<(String, Value)>, Option<String>) {
    let mut messages = vec![ChatMessage::user(prompt)];
    let mut called = Vec::new();
    for index in 0..6 {
        match plan_chat_step(&messages, &TOOLS) {
            Some(AgenticPlan::ToolCalls(calls)) => {
                let call = calls[0].clone();
                let arguments: Value =
                    serde_json::from_str(&call.arguments).expect("tool arguments are JSON");
                let result = match call.tool.as_str() {
                    "read" => "Error: File not found: sum.mjs",
                    "write" => "Wrote file successfully.",
                    _ => "",
                };
                called.push((call.tool.clone(), arguments));
                let id = format!("call_{index}");
                messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
                    id.clone(),
                    call.tool.clone(),
                    call.arguments.clone(),
                )]));
                messages.push(ChatMessage::tool_result(id, call.tool, result.to_owned()));
            }
            Some(AgenticPlan::Final(answer)) => return (called, Some(answer)),
            None => break,
        }
    }
    (called, None)
}

#[test]
fn a_declared_module_names_the_function_it_exports() {
    let (called, answer) = drive(TASK);
    let tools = called
        .iter()
        .map(|(tool, _)| tool.as_str())
        .collect::<Vec<_>>();
    assert_eq!(tools, ["read", "write", "bash"], "{called:?}");
    assert_eq!(called[1].1["path"], "sum.mjs");
    assert_eq!(called[1].1["content"], SOURCE);
    assert_eq!(called[2].1["command"], "node --check sum.mjs");
    let answer = answer.expect("a final answer");
    assert!(!answer.contains("not complete"), "{answer}");
    assert!(!answer.contains("contradicted"), "{answer}");
}

#[test]
fn a_declared_module_with_unconsumed_scope_writes_nothing() {
    for prompt in [
        format!("{TASK} Deploy it."),
        format!("Do not write. {TASK}"),
        TASK.replace("JavaScript", "Python"),
        TASK.replace("a + b", "a + c"),
        TASK.replace("Create", "I will create"),
    ] {
        let (called, _) = drive(&prompt);
        assert!(
            called
                .iter()
                .all(|(tool, _)| !["write", "edit", "bash"].contains(&tool.as_str())),
            "{prompt}: {called:?}"
        );
    }
}

#[test]
fn a_seeded_javascript_suffix_is_the_requested_program_file() {
    let specification = specify_task(TASK);
    let report = check_task(
        &specification,
        &json!({
            "task_identity": specification["task_identity"],
            "files": [{ "path": "sum.mjs", "source": SOURCE }],
            "program_path": "sum.mjs",
        }),
    );
    let verdicts = report["verdicts"]
        .as_array()
        .expect("verdicts")
        .iter()
        .map(|verdict| format!("{} {}", verdict["verdict"], verdict["justification"]))
        .collect::<Vec<_>>();
    assert_eq!(verdicts, [r#""discharged" "extension_matches""#]);
    assert_eq!(report["complete"], true);
}
