use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use formal_ai::dialog_log::{DialogExchangeLog, write_dialog_exchange};

fn isolated_directory(test_name: &str) -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock after Unix epoch")
        .as_nanos();
    std::env::temp_dir().join(format!(
        "formal-ai-dialog-log-{}-{test_name}-{nonce}",
        std::process::id()
    ))
}

#[test]
fn full_exchanges_from_one_dialog_append_to_one_file() {
    let directory = isolated_directory("full-exchanges");
    let header = [("X-Formal-AI-Dialog-ID", "issue-781-reproduction")];
    let request =
        r#"{"model":"formal-ai","messages":[{"role":"user","content":"Find a charger"}]}"#;
    let response = r#"{"choices":[{"message":{"content":"I will search","tool_calls":[]}}]}"#;

    let first = write_dialog_exchange(
        &directory,
        "POST",
        "/v1/chat/completions",
        &header,
        request,
        200,
        "application/json",
        response,
    )
    .expect("first dialog log row");
    let second = write_dialog_exchange(
        &directory,
        "POST",
        "/v1/chat/completions",
        &header,
        request,
        200,
        "application/json",
        response,
    )
    .expect("second dialog log row");

    assert_eq!(first, second);
    let rows = fs::read_to_string(&first).expect("dialog log file");
    assert_eq!(rows.lines().count(), 2);
    for row in rows.lines() {
        let record: DialogExchangeLog = serde_json::from_value(
            formal_ai::dialog_log::structured_log::decode_dialog(row)
                .expect("valid typed Links Notation row"),
        )
        .expect("lossless dialog exchange");
        assert_eq!(record.exchange.request_body.as_deref(), Some(request));
        assert_eq!(record.exchange.response_body.as_deref(), Some(response));
    }
    fs::remove_dir_all(directory).expect("remove isolated test directory");
}

#[test]
fn expanded_histories_share_the_first_user_prompt_id() {
    let directory = isolated_directory("expanded-history");
    let first_request = r#"{"messages":[{"role":"user","content":"Find a charger"}]}"#;
    let next_request = r#"{"messages":[{"role":"user","content":"Find a charger"},{"role":"assistant","content":"Searching"},{"role":"tool","content":"result"}]}"#;

    let first = write_dialog_exchange(
        &directory,
        "POST",
        "/v1/chat/completions",
        &[],
        first_request,
        200,
        "application/json",
        "{}",
    )
    .expect("first dialog log row");
    let next = write_dialog_exchange(
        &directory,
        "POST",
        "/v1/chat/completions",
        &[],
        next_request,
        200,
        "application/json",
        "{}",
    )
    .expect("expanded-history dialog log row");

    assert_eq!(first, next);
    fs::remove_dir_all(directory).expect("remove isolated test directory");
}

#[test]
fn auto_mode_classifier_exchanges_stay_out_of_the_conversation_record() {
    // Issue #1654: Claude Code's security-monitor transcript appeared as a user
    // turn and `<block>no` as an agent turn in the report's reproduction.
    let directory = isolated_directory("auto-mode-classifier");
    let header = [("X-Formal-AI-Dialog-ID", "issue-1654-classifier")];
    let classifier = serde_json::json!({
        "model": "formal-ai",
        "system": [{"type": "text", "text":
            "You are a security monitor for autonomous AI coding agents. Answer <block>no</block> to allow."}],
        "messages": [{"role": "user", "content": "<transcript>\n{\"user\":\"hello\"}\n</transcript>"}],
        "stop_sequences": ["</block>"],
    })
    .to_string();
    let verdict =
        r#"{"type":"message","role":"assistant","content":[{"type":"text","text":"<block>no"}]}"#;
    let trace = write_dialog_exchange(
        &directory,
        "POST",
        "/v1/messages",
        &header,
        &classifier,
        200,
        "application/json",
        verdict,
    )
    .expect("classifier exchange is still traced");
    assert!(
        trace.exists(),
        "the proxy trace keeps the classifier exchange"
    );
    let conversation =
        formal_ai::dialog_conversation::conversation_log_path(&directory, "issue-1654-classifier");
    assert!(
        !conversation.exists(),
        "no dialog turns are recorded for a classifier exchange"
    );

    let dialog = r#"{"model":"formal-ai","system":"You are Claude Code.","messages":[{"role":"user","content":"hello"}]}"#;
    let answer = r#"{"type":"message","role":"assistant","content":[{"type":"text","text":"Hi"}]}"#;
    write_dialog_exchange(
        &directory,
        "POST",
        "/v1/messages",
        &header,
        dialog,
        200,
        "application/json",
        answer,
    )
    .expect("dialog exchange");
    assert!(
        conversation.exists(),
        "an ordinary exchange still records its turns"
    );
    fs::remove_dir_all(directory).expect("remove isolated test directory");
}

#[test]
fn a_request_keeps_the_diagnostics_it_emitted_with_its_exchange() {
    // Issue #1654: the exported sessions of #1648, #1652 and #1653 showed every
    // request and reply but not which wikiHow lookups failed, because those
    // diagnostics went only to the process-wide log.
    use formal_ai::dialog_log::{DialogScope, configure_verbose, structured_log};

    let directory = isolated_directory("exchange-diagnostics");
    let dialog = "issue-1654-diagnostics";
    let header = [("X-Formal-AI-Dialog-ID", dialog)];
    let request = r#"{"model":"formal-ai","messages":[{"role":"user","content":"Как какать?"}]}"#;
    let reply = r#"{"type":"message","role":"assistant","content":[{"type":"text","text":"…"}]}"#;
    let write = || {
        write_dialog_exchange(
            &directory,
            "POST",
            "/v1/messages",
            &header,
            request,
            200,
            "application/json",
            reply,
        )
        .expect("dialog exchange row")
    };
    let file = temp_env::with_vars(
        [
            ("FORMAL_AI_SILENT", None::<&str>),
            ("FORMAL_AI_EPHEMERAL", None),
            ("FORMAL_AI_LOG_LEVEL", Some("debug")),
        ],
        || {
            configure_verbose(true);
            let file = {
                let _scope = DialogScope::begin(&header);
                structured_log::event(
                    "debug",
                    "procedure.retrieval",
                    || "wikihow lookup failed".to_owned(),
                    || serde_json::json!({ "detail": "ru.wikihow.com HTTP 500" }),
                );
                write();
                write()
            };
            structured_log::event(
                "debug",
                "server",
                || "outside any request".to_owned(),
                || serde_json::json!({}),
            );
            write();
            file
        },
    );

    let rows = fs::read_to_string(&file).expect("dialog log file");
    let records = rows
        .lines()
        .map(|row| {
            serde_json::from_value::<DialogExchangeLog>(
                structured_log::decode_dialog(row).expect("valid typed Links Notation row"),
            )
            .expect("lossless dialog exchange")
        })
        .collect::<Vec<_>>();
    assert_eq!(
        records
            .iter()
            .map(|record| record.diagnostics.len())
            .collect::<Vec<_>>(),
        [1, 0, 0],
        "only the exchange served after the diagnostic keeps it"
    );
    let diagnostic = &records[0].diagnostics[0];
    assert_eq!(diagnostic["dialog_id"], dialog);
    assert_eq!(diagnostic["component"], "procedure.retrieval");
    assert!(
        diagnostic["metadata"].to_string().contains("HTTP 500"),
        "the failure detail is kept: {diagnostic}"
    );
    fs::remove_dir_all(directory).expect("remove isolated test directory");
}
