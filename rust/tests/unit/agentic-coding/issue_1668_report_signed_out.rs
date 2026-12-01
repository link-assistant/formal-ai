//! Issue #1668 (shot-07): `formal-ai report create-issue` ran with a signed-out
//! `gh`, and the reply echoed its raw English error under "Не удалось создать
//! задачу на GitHub.". The command now prints a prefilled issue form, and the
//! reply links that form in the dialog language instead of dumping the error.
//! Twin of `rust/tests/web/issue-1668/report-signed-out.test.mjs`.
use formal_ai::agentic_coding::{AgenticPlan, plan_chat_step};
use formal_ai::{ChatMessage, ToolCall};

const FORM: &str =
    "https://github.com/link-assistant/formal-ai/issues/new?title=Report&body=%23%23+Request";

fn signed_out_output() -> String {
    format!(
        "Process exited with code 1\nOutput:\n{FORM}\nError: GitHub CLI is not signed in, so the \
         issue was not filed. Open the prefilled issue form printed above to submit it; the \
         complete report is at /tmp/formal-ai-report/body.md. To file issues directly, run \
         `gh auth login` or set GH_TOKEN."
    )
}

/// Run the text-fallback report flow; only the create-issue step fails.
fn report_with_signed_out_gh(turns: &[&str]) -> String {
    let mut messages: Vec<ChatMessage> = turns
        .iter()
        .enumerate()
        .map(|(index, turn)| {
            if index % 2 == 1 {
                ChatMessage::assistant(*turn)
            } else {
                ChatMessage::user(*turn)
            }
        })
        .collect();
    let Some(AgenticPlan::Final(question)) = plan_chat_step(&messages, &["Bash"]) else {
        panic!("expected the numbered report question");
    };
    messages.push(ChatMessage::assistant(question));
    messages.push(ChatMessage::user("1, 2, 3, 4"));
    for step in 0..6 {
        match plan_chat_step(&messages, &["Bash"]).expect("report step") {
            AgenticPlan::Final(answer) => return answer,
            AgenticPlan::ToolCalls(calls) => {
                let call = &calls[0];
                let id = format!("step-{step}");
                let submits = call.arguments.contains("formal-ai report create-issue");
                messages.push(ChatMessage::assistant_tool_calls(vec![ToolCall::function(
                    &id,
                    &call.tool,
                    &call.arguments,
                )]));
                messages.push(if submits {
                    ChatMessage::tool_result_error(id, &call.tool, signed_out_output())
                } else {
                    ChatMessage::tool_result(id, &call.tool, "ok: /tmp/formal-ai-export.x/a.lino")
                });
            }
        }
    }
    panic!("the report flow did not finish");
}

#[test]
fn a_signed_out_gh_yields_the_prefilled_issue_form_in_the_dialog_language() {
    for (turns, reply) in [
        (
            ["How to sleep?", "I don't know.", "Report a bug"],
            "GitHub CLI is not signed in, so the issue was not filed.",
        ),
        (
            ["Как какать?", "Не знаю.", "Отправь отчёт об ошибке"],
            "GitHub CLI не авторизован, поэтому задача не создана.",
        ),
        (
            ["¿Cómo dormir?", "No lo sé.", "Reporta este error"],
            "GitHub CLI no tiene una sesión iniciada",
        ),
    ] {
        let answer = report_with_signed_out_gh(&turns);
        assert!(answer.starts_with(reply), "{answer}");
        assert!(answer.contains(FORM), "{answer}");
        for raw in ["```", "Process exited", "Error:", "Alternatively"] {
            assert!(!answer.contains(raw), "{raw:?} leaked into {answer}");
        }
    }
}
