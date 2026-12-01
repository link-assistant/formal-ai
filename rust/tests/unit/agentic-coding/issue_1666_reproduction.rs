//! Issue #1666: the report's reproduction told the dialog three times. OpenCode
//! sends a title-generation side request with its own system prompt, and every
//! replayed assistant turn echoes the `reasoning_content` the stored reply never
//! carried, so the exact-envelope overlap found nothing to share and appended
//! the cumulative history again. The JS twin is
//! `rust/tests/web/issue-1668/conversation-threads.test.mjs`.

use formal_ai::dialog_conversation::{
    append_with_overlap, same_turn, thread_key, transcript_from_chunks,
};
use serde_json::{Value, json};

const MAIN_PROMPT: &str = "You are opencode, an interactive CLI tool.\nRules follow.";
const TITLE_PROMPT: &str = "You are a title generator. You output ONLY a thread title.";

fn system(text: &str) -> Value {
    json!({"role": "system", "content": text})
}

fn user(text: &str) -> Value {
    json!({"role": "user", "content": text})
}

fn assistant(text: &str) -> Value {
    json!({"role": "assistant", "content": text})
}

fn replayed(text: &str, reasoning: &str) -> Value {
    json!({"role": "assistant", "content": text, "reasoning_content": reasoning})
}

/// The four requests behind the #1666 report, each with the reply appended.
fn issue_1666_requests() -> Vec<Vec<Value>> {
    vec![
        vec![
            system(MAIN_PROMPT),
            user("Привет"),
            assistant("Здравствуйте! Чем могу помочь?"),
        ],
        vec![
            system(TITLE_PROMPT),
            user("Generate a title for this conversation:\n"),
            user("Привет"),
            assistant("Привет"),
        ],
        vec![
            system(MAIN_PROMPT),
            user("Привет"),
            replayed("Здравствуйте! Чем могу помочь?", "Прочитать запрос."),
            user("Как какать?"),
            assistant("Как какать: …"),
        ],
        vec![
            system(MAIN_PROMPT),
            user("Привет"),
            replayed("Здравствуйте! Чем могу помочь?", "Прочитать запрос."),
            user("Как какать?"),
            json!({"role": "assistant", "content": [{"type": "text", "text": "Как какать: …"}]}),
            user("Отправь отчёт об ошибке."),
            assistant("Задам пару коротких вопросов."),
        ],
    ]
}

#[test]
fn each_turn_appears_once_and_the_side_request_follows_the_conversation() {
    assert_eq!(
        transcript_from_chunks(issue_1666_requests()),
        vec![
            system(MAIN_PROMPT),
            user("Привет"),
            assistant("Здравствуйте! Чем могу помочь?"),
            user("Как какать?"),
            assistant("Как какать: …"),
            user("Отправь отчёт об ошибке."),
            assistant("Задам пару коротких вопросов."),
            system(TITLE_PROMPT),
            user("Generate a title for this conversation:\n"),
            user("Привет"),
            assistant("Привет"),
        ]
    );
}

#[test]
fn incremental_requests_without_a_system_prompt_continue_the_last_thread() {
    assert_eq!(
        transcript_from_chunks(vec![
            vec![user("one"), assistant("1")],
            vec![user("two"), assistant("2")],
            vec![system(TITLE_PROMPT), user("title?"), assistant("t")],
            vec![user("again"), assistant("a")],
        ]),
        vec![
            user("one"),
            assistant("1"),
            user("two"),
            assistant("2"),
            system(TITLE_PROMPT),
            user("title?"),
            assistant("t"),
            user("again"),
            assistant("a"),
        ]
    );
    assert!(transcript_from_chunks(Vec::<Vec<Value>>::new()).is_empty());
}

#[test]
fn the_thread_is_named_by_the_first_line_of_its_system_prompt() {
    assert_eq!(
        thread_key(&[system(MAIN_PROMPT)]).as_deref(),
        Some("You are opencode, an interactive CLI tool.")
    );
    assert_eq!(
        thread_key(&[json!({"role": "Developer", "content": [{"type": "text", "text": "\n  Be brief.\nMore"}]})])
            .as_deref(),
        Some("Be brief.")
    );
    assert_eq!(thread_key(&[user("Привет"), system(MAIN_PROMPT)]), None);
    assert_eq!(thread_key(&[]), None);
    assert_eq!(
        thread_key(&[json!({"role": "system", "content": [{"type": "image_url"}]})]),
        None
    );
}

#[test]
fn a_replayed_turn_is_the_same_turn_but_a_different_answer_is_not() {
    assert!(same_turn(
        &assistant("Здравствуйте!"),
        &replayed("Здравствуйте!", "Прочитать запрос.")
    ));
    assert!(same_turn(
        &user("Привет"),
        &json!({"role": "user", "content": [{"type": "text", "text": "При"}, {"type": "text", "text": "вет"}]})
    ));
    assert!(!same_turn(&assistant("Привет"), &user("Привет")));
    assert!(!same_turn(&assistant("Привет"), &assistant("Пока")));
    assert!(!same_turn(
        &json!({"role": "user", "content": [{"type": "image_url", "image_url": {"url": "a"}}]}),
        &json!({"role": "user", "content": [{"type": "image_url", "image_url": {"url": "b"}}]})
    ));
    let call = |arguments: &str| {
        json!({"role": "assistant", "content": "", "tool_calls": [
            {"id": "call_1", "type": "function", "function": {"name": "bash", "arguments": arguments}}
        ]})
    };
    assert!(!same_turn(
        &call("{\"command\":\"ls\"}"),
        &call("{\"command\":\"pwd\"}")
    ));

    let mut transcript = vec![user("Привет"), assistant("Здравствуйте!")];
    append_with_overlap(
        &mut transcript,
        vec![
            user("Привет"),
            replayed("Здравствуйте!", "r"),
            user("Как дела?"),
        ],
    );
    assert_eq!(
        transcript,
        vec![
            user("Привет"),
            assistant("Здравствуйте!"),
            user("Как дела?")
        ]
    );
}
