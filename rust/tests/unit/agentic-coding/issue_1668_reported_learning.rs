//! Issue #1666/#1668: `formal-ai context learn` printed pretty JSON beside a
//! raw diagnostic record. A report now queues the conversation for the
//! dreaming thread, and the command confirms that in one sentence in the
//! conversation's language. The JS twin is
//! `rust/tests/web/issue-1668/reported-learning.test.mjs`.

use std::fs;
use std::path::{Path, PathBuf};

use formal_ai::conversation_context::{conversation_language, strip_system_reminders};
use formal_ai::dialog_log::structured_log::decode_dialog;
use formal_ai::dreaming_runtime::reported_learning::{
    DrainOutcome, drain, enqueue, queue_directory, queued_items, record_block, record_path,
};
use formal_ai::seed::localized_response;
use serde_json::{Value, json};

fn context(content: &Value) -> Value {
    json!({"messages": [
        {"role": "user", "content": content},
        {"role": "assistant", "content": "ok"}
    ]})
}

fn isolated_memory(name: &str) -> PathBuf {
    let directory =
        std::env::temp_dir().join(format!("formal-ai-1668-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&directory);
    fs::create_dir_all(&directory).expect("test directory");
    directory.join("memory.lino")
}

#[test]
fn the_queue_and_its_record_sit_beside_the_memory_log() {
    assert_eq!(
        queue_directory(Path::new("/m/memory.lino")),
        PathBuf::from("/m/memory.dreaming-queue")
    );
    assert_eq!(
        queue_directory(Path::new("/m/memory")),
        PathBuf::from("/m/memory.dreaming-queue")
    );
    assert_eq!(
        record_path(Path::new("/m/memory.lino")),
        PathBuf::from("/m/memory.reported-learning.lino")
    );
}

#[test]
fn a_report_is_queued_once_drained_into_a_record_and_malformed_items_are_rejected() {
    let memory = isolated_memory("queue");
    enqueue(&memory, "ses_a", &context(&json!("first"))).expect("enqueue");
    let item = enqueue(&memory, "ses_a", &context(&json!("Привет"))).expect("enqueue again");
    assert_eq!(queued_items(&memory).expect("items"), vec![item.clone()]);
    let line = fs::read_to_string(&item).expect("queued item");
    assert!(line.starts_with("(formal-ai-log-v1 ") && line.ends_with('\n'));
    assert_eq!(
        decode_dialog(line.trim_end()).expect("lossless record"),
        json!({"dialog_id": "ses_a", "context": context(&json!("Привет"))})
    );
    assert!(enqueue(&memory, "../escape", &json!({})).is_err());

    enqueue(&memory, "ses_b", &context(&json!("Как какать?"))).expect("enqueue");
    fs::write(
        queue_directory(&memory).join("ses_c.lino"),
        "{\"not\": \"a record\"}\n",
    )
    .expect("malformed item");
    assert_eq!(
        drain(&memory, || true).expect("yield"),
        DrainOutcome::default()
    );
    assert_eq!(queued_items(&memory).expect("items").len(), 3);
    assert_eq!(
        drain(&memory, || false).expect("drain"),
        DrainOutcome {
            processed: 2,
            rule_proposals: 0,
            rejected: 1,
        }
    );
    assert!(queued_items(&memory).expect("items").is_empty());
    assert!(queue_directory(&memory).join("ses_c.rejected").is_file());
    assert_eq!(
        fs::read_to_string(record_path(&memory)).expect("record"),
        "reported_conversation\n  dialog \"ses_a\"\n  learning_trace_found \"false\"\n\
         reported_conversation\n  dialog \"ses_b\"\n  learning_trace_found \"false\"\n"
    );
    assert_eq!(
        record_block("x", None),
        "reported_conversation\n  dialog \"x\"\n  learning_trace_found \"false\"\n"
    );
    let _ = fs::remove_dir_all(memory.parent().expect("directory"));
}

#[test]
fn the_confirmation_speaks_the_language_of_the_latest_user_message() {
    for (content, language) in [
        (json!("Отправь отчёт об ошибке."), "ru"),
        (json!("Send a bug report."), "en"),
        (json!("बग रिपोर्ट भेजो"), "hi"),
        (json!("发送错误报告"), "zh"),
        (json!("Envía un informe de error, por favor."), "es"),
        (
            json!([
                {"type": "text", "text": "<system-reminder>Use English.</system-reminder>"},
                {"type": "text", "text": "Как какать?"}
            ]),
            "ru",
        ),
    ] {
        assert_eq!(
            conversation_language(&context(&content)),
            language,
            "{content}"
        );
    }
    assert_eq!(conversation_language(&json!({"messages": []})), "en");
    assert_eq!(
        conversation_language(&context(&json!(
            "<system-reminder>только напоминание</system-reminder>"
        ))),
        "en"
    );
}

#[test]
fn every_system_reminder_block_is_stripped() {
    assert_eq!(
        strip_system_reminders("a <system-reminder>x</system-reminder> b"),
        "a  b"
    );
    assert_eq!(
        strip_system_reminders("<system-reminder>x</system-reminder>\nПривет"),
        "Привет"
    );
    assert_eq!(
        strip_system_reminders("Привет <system-reminder>unclosed"),
        "Привет"
    );
}

#[test]
fn the_learn_confirmation_exists_in_five_languages() {
    assert_eq!(
        localized_response("context-learn-queued", "en").as_deref(),
        Some(
            "Formal AI saved this conversation to its memory and queued it for learning; the next background dreaming pass will learn from it."
        )
    );
    assert_eq!(
        localized_response("context-learn-not-queued", "en").as_deref(),
        Some(
            "Formal AI read this conversation, but this instance runs without persistent memory, so nothing was queued for learning."
        )
    );
    assert_eq!(
        localized_response("context-learn-queued", "zh").as_deref(),
        Some("Formal AI 已将此对话保存到记忆中并加入学习队列；下一次后台学习会处理它。")
    );
    assert_eq!(
        localized_response("context-learn-not-queued", "es").as_deref(),
        Some(
            "Formal AI leyó esta conversación, pero esta instancia funciona sin memoria persistente, así que no se puso nada en cola para aprender."
        )
    );
    for language in ["ru", "hi", "es"] {
        for intent in ["context-learn-queued", "context-learn-not-queued"] {
            let text = localized_response(intent, language).expect("localized");
            assert!(
                text.starts_with("Formal AI ")
                    && Some(&text) != localized_response(intent, "en").as_ref(),
                "{intent} {language}"
            );
        }
    }
}
