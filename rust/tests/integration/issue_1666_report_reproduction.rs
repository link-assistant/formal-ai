//! Issue #1666: the "Reproduction of dialog" of a `--source both` report told
//! the conversation three times — once from the harness, then twice more from
//! the server, whose transcript repeated its history after OpenCode's
//! title-generation side request and showed that request as user turns.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use formal_ai::dialog_log::write_dialog_exchange;
use serde_json::{Value, json};

const SESSION: &str = "ses_issue1666";
const MAIN_PROMPT: &str = "You are opencode, an interactive CLI tool.";
const TITLE_PROMPT: &str = "You are a title generator. You output ONLY a thread title.";
const GREETING: &str = "Здравствуйте! Чем могу помочь?";
const HOW_TO: &str = "Как какать?";
const HOW_TO_ANSWER: &str = "Расслабьтесь и ровно дышите.";
const REPORT: &str = "Отправь отчёт об ошибке.";
const REPORT_ANSWER: &str = "Задам пару коротких вопросов.";

fn temporary_directory(label: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("clock after epoch")
        .as_nanos();
    let directory = std::env::temp_dir().join(format!(
        "formal-ai-issue-1666-{}-{label}-{nonce}",
        std::process::id()
    ));
    fs::create_dir_all(&directory).expect("temporary directory");
    directory
}

/// An `OpenCode` database holding one session of `(role, [(part type, text)])`.
fn create_opencode_session(path: &Path, messages: &Value) {
    let script = r"
import json, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.execute('CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, model TEXT, version TEXT, time_created INTEGER, time_updated INTEGER)')
db.execute('CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)')
db.execute('CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)')
session = sys.argv[2]
db.execute('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?)', (session, '/workspace', 'formal-ai', '1.18.4', 1, 1))
for order, (role, parts) in enumerate(json.loads(sys.argv[3])):
    message = 'msg_%02d' % order
    db.execute('INSERT INTO message VALUES (?, ?, ?, ?, ?)', (message, session, order + 1, order + 1, json.dumps({'role': role})))
    for index, (kind, text) in enumerate(parts):
        db.execute('INSERT INTO part VALUES (?, ?, ?, ?, ?, ?)', ('prt_%02d_%d' % (order, index), message, session, order + 1, order + 1, json.dumps({'type': kind, 'text': text})))
db.commit()
";
    let output = Command::new("python3")
        .args(["-c", script])
        .arg(path)
        .arg(SESSION)
        .arg(messages.to_string())
        .output()
        .expect("create SQLite fixture");
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

/// Record one request the way the running server would.
fn record_request(directory: &Path, messages: &Value, reply: &str) {
    let request = json!({"model": "formal-ai", "messages": messages}).to_string();
    let response =
        json!({"choices": [{"message": {"role": "assistant", "content": reply}}]}).to_string();
    write_dialog_exchange(
        directory,
        "POST",
        "/v1/chat/completions",
        &[("X-Formal-AI-Dialog-ID", SESSION)],
        &request,
        200,
        "application/json",
        &response,
    )
    .expect("dialog fixture");
}

/// The harness and server captures of the #1666 session, shortened.
fn issue_1666_fixture(directory: &Path) -> PathBuf {
    let database = directory.join("opencode.db");
    create_opencode_session(
        &database,
        &json!([
            ["user", [["text", "Привет"]]],
            [
                "assistant",
                [
                    ["reasoning", "Прочитать запрос: «Привет»."],
                    ["text", GREETING]
                ]
            ],
            ["user", [["text", HOW_TO]]],
            ["assistant", [["text", HOW_TO_ANSWER]]],
            ["user", [["text", REPORT]]],
            ["assistant", [["text", REPORT_ANSWER]]]
        ]),
    );
    let system = |text: &str| json!({"role": "system", "content": text});
    let user = |text: &str| json!({"role": "user", "content": text});
    let replayed = |text: &str| json!({"role": "assistant", "content": text, "reasoning_content": "Прочитать запрос."});
    record_request(
        directory,
        &json!([system(MAIN_PROMPT), user("Привет")]),
        GREETING,
    );
    record_request(
        directory,
        &json!([
            system(TITLE_PROMPT),
            user("Generate a title for this conversation:\n"),
            user("Привет")
        ]),
        "Привет",
    );
    record_request(
        directory,
        &json!([
            system(MAIN_PROMPT),
            user("Привет"),
            replayed(GREETING),
            user(HOW_TO)
        ]),
        HOW_TO_ANSWER,
    );
    record_request(
        directory,
        &json!([
            system(MAIN_PROMPT),
            user("Привет"),
            replayed(GREETING),
            user(HOW_TO),
            replayed(HOW_TO_ANSWER),
            user(REPORT)
        ]),
        REPORT_ANSWER,
    );
    database
}

fn run(directory: &Path, database: &Path, args: &[&str]) -> std::process::Output {
    Command::new(env!("CARGO_BIN_EXE_formal-ai"))
        .arg("--silent")
        .args(args)
        .args(["--session", SESSION, "--source", "both", "--db"])
        .arg(database)
        .arg("--log-dir")
        .arg(directory)
        .env_remove("FORMAL_AI_DIALOG_ID")
        .env("FORMAL_AI_DIALOG_LOG_DIR", directory)
        .output()
        .expect("run formal-ai")
}

#[test]
fn the_reproduction_tells_each_turn_once_without_the_title_request() {
    let directory = temporary_directory("report");
    let database = issue_1666_fixture(&directory);
    let body_path = directory.join("body.md");
    let output = run(
        &directory,
        &database,
        &[
            "report",
            "body",
            "--output",
            body_path.to_str().expect("path"),
        ],
    );
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let body = fs::read_to_string(&body_path).expect("report body");
    let start = body
        .find("## Reproduction of dialog")
        .expect("reproduction");
    let section = &body[start..];
    let section = &section[..section[3..]
        .find("\n## ")
        .map_or(section.len(), |end| end + 3)];
    let turns: Vec<&str> = section
        .lines()
        .filter(|line| line.starts_with("U: ") || line.starts_with("A: "))
        .collect();
    assert_eq!(
        turns,
        [
            "U: Привет".to_owned(),
            format!("A: {GREETING}"),
            format!("U: {HOW_TO}"),
            format!("A: {HOW_TO_ANSWER}"),
            format!("U: {REPORT}"),
            format!("A: {REPORT_ANSWER}"),
        ],
        "{section}"
    );
    assert!(!section.contains("Generate a title"), "{section}");
    fs::remove_dir_all(directory).expect("cleanup");
}

#[test]
fn the_server_transcript_stands_in_for_a_harness_it_fully_covers() {
    let directory = temporary_directory("export");
    let database = issue_1666_fixture(&directory);
    let output = run(
        &directory,
        &database,
        &["context", "export", "--format", "json"],
    );
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let context: Value = serde_json::from_slice(&output.stdout).expect("merged context JSON");
    assert_eq!(context["metadata"]["transcript_sources"], json!(["server"]));
    assert_eq!(context["metadata"]["harness_message_count"], json!(6));
    assert_eq!(
        context["harness"]["messages"].as_array().map(Vec::len),
        Some(6),
        "the harness keeps its own turns, reasoning included"
    );
    let roles_and_texts: Vec<(String, String)> = context["messages"]
        .as_array()
        .expect("transcript")
        .iter()
        .map(|message| {
            (
                message["role"].as_str().unwrap_or_default().to_owned(),
                message["content"].as_str().unwrap_or_default().to_owned(),
            )
        })
        .collect();
    let expected: Vec<(String, String)> = [
        ("system", MAIN_PROMPT),
        ("user", "Привет"),
        ("assistant", GREETING),
        ("user", HOW_TO),
        ("assistant", HOW_TO_ANSWER),
        ("user", REPORT),
        ("assistant", REPORT_ANSWER),
        ("system", TITLE_PROMPT),
        ("user", "Generate a title for this conversation:\n"),
        ("user", "Привет"),
        ("assistant", "Привет"),
    ]
    .into_iter()
    .map(|(role, text)| (role.to_owned(), text.to_owned()))
    .collect();
    assert_eq!(roles_and_texts, expected);
    fs::remove_dir_all(directory).expect("cleanup");
}
